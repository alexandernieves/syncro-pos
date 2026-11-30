import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

export type ImportedStorySection = {
  headline: string;
  subheadline: string;
  mediaUrl?: string;
};

export type ImportedThemeSuggestion = {
  accentColor: string;
  fontStyle: 'modern' | 'editorial' | 'bold' | 'minimal';
};

export type ImportedProductPreview = {
  sourceName: string;
  sourceUrl: string;
  isShopify?: boolean;
  shopifyCloneHtml?: string;
  blocked?: boolean;
  blockHint?: string;
  title: string;
  description: string;
  images: string[];
  videos: string[];
  rating: { average: number; count: number } | null;
  badges: string[];
  specifications: { label: string; value: string }[];
  benefits: { title: string; text?: string }[];
  faq: { question: string; answer: string }[];
  stories: ImportedStorySection[];
  reviews: { name: string; text: string; rating: number }[];
  suggestedTheme: ImportedThemeSuggestion;
  landingBlocks: Record<string, any>[];
};

const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[::1\]|172\.(1[6-9]|2\d|3[0-1])\.)/i;

function detectSourceName(url: URL): string {
  const h = url.hostname.toLowerCase();
  if (h.includes('amazon.')) return 'Amazon';
  if (h.includes('aliexpress.')) return 'AliExpress';
  if (h.includes('shein.')) return 'SHEIN';
  if (h.includes('mercadolibre.') || h.includes('mercadolivre.')) return 'Mercado Libre';
  if (h.includes('temu.')) return 'Temu';
  if (h.includes('walmart.')) return 'Walmart';
  if (h.includes('ebay.')) return 'eBay';
  return h.replace(/^www\./, '');
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function absolutizeUrl(raw: string, base: URL): string | null {
  try {
    const cleaned = raw.trim().replace(/^\/\//, 'https://');
    if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('blob:')) return null;
    const u = new URL(cleaned, base);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

function isGoodImageUrl(url: string): boolean {
  if (/\.svg(\?|$)|sprite|favicon|icon|avatar|pixel|blank|spinner|flag|badge|1x1|spacer|placeholder/i.test(url)) {
    return false;
  }
  return /\.(jpe?g|png|webp|gif)(\?|$)|images-amazon|alicdn|shein|mlstatic|shopify|cdn\.shopify|cloudfront|imgix|cloudinary/i.test(
    url,
  );
}

/** Canonical key to prevent duplicate Shopify/CDN thumbnails at different widths (?width=100 vs ?width=1000). */
function canonicalImageKey(url: string): string {
  try {
    const u = new URL(url);
    const cleanPath = u.pathname
      .replace(/_(pico|icon|thumb|small|compact|medium|large|grande|master|\d+x\d*|\d+x)(?=\.[a-z]+$)/i, '')
      .toLowerCase();
    return `${u.hostname.toLowerCase()}${cleanPath}`;
  } catch {
    return url.split('?')[0].toLowerCase();
  }
}

function addUniqueImage(map: Map<string, string>, url: string) {
  const key = canonicalImageKey(url);
  const existing = map.get(key);
  if (!existing) {
    map.set(key, url);
    return;
  }
  // Prefer higher-resolution URL (e.g. without tiny width=100 or _small)
  const existingTiny = /width=[1-4]\d\d\b|_(thumb|small|compact|icon)\./i.test(existing);
  const nextTiny = /width=[1-4]\d\d\b|_(thumb|small|compact|icon)\./i.test(url);
  if (existingTiny && !nextTiny) {
    map.set(key, url);
  }
}

/**
 * Detects Shopify stores and extracts a pixel-faithful, self-contained HTML+CSS+JS
 * clone of the ENTIRE <main> product view (gallery, title, stars, reviews count,
 * price, savings badge, emoji bullets, variant pills, quantity bundles, buy button,
 * and all below-the-fold sections) — excluding only <header> and <footer>.
 */
function extractShopifyClone(html: string, baseUrl: URL): { isShopify: boolean; cloneHtml?: string } {
  const isShopify =
    /cdn\.shopify\.com|\/cdn\/shop\/|myshopify\.com|Shopify\.theme|window\.Shopify|shopify-section|shopify-payment-button|<meta[^>]+name=["']shopify-/i.test(
      html,
    );
  if (!isShopify) return { isShopify: false };

  const origin = baseUrl.origin;
  const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html);

  // 1. Collect all stylesheets, preconnects (Google Fonts), and <style> blocks from <head>
  const headHtml = headMatch?.[1] ?? '';
  const headAssets: string[] = [];
  const assetMatches = headHtml.matchAll(
    /<link\b[^>]+rel=["'](?:stylesheet|preconnect|preload)["'][^>]*>|<style\b[^>]*>[\s\S]*?<\/style>/gi,
  );
  for (const m of assetMatches) {
    const tag = m[0];
    if (/as=["']script["']/i.test(tag)) continue;
    headAssets.push(tag);
  }

  // 2. Extract the full visual product content:
  //    a) Standard <main>...</main>
  //    b) Truncated <main>... (if huge page cut off </main>)
  //    c) Fallback to <body>...</body> stripping <header>, <footer>, <nav>
  const mainMatch = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html);
  let bodyFragment = '';
  if (mainMatch && mainMatch[1].trim().length > 250) {
    bodyFragment = mainMatch[1];
  } else {
    const openMain = /<main\b[^>]*>([\s\S]*)$/i.exec(html);
    if (openMain && openMain[1].trim().length > 250) {
      bodyFragment = openMain[1].replace(/<footer\b[\s\S]*$/i, '');
    } else {
      const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html) || /<body\b[^>]*>([\s\S]*)$/i.exec(html);
      if (!bodyMatch) return { isShopify: true };
      bodyFragment = bodyMatch[1]
        .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, '')
        .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, '')
        .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, '');
    }
  }

  // 3. Remove third-party <script> tags, noscript, cart drawers, and empty recommendation placeholders
  bodyFragment = bodyFragment
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '')
    .replace(/<product-recommendations\b[\s\S]*?<\/product-recommendations>/gi, '')
    .replace(/<shopify-accelerated-checkout\b[\s\S]*?<\/shopify-accelerated-checkout>/gi, '')
    .replace(/<div[^>]+class=["'][^"']*shopify-payment-button[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, '');

  // 4. Absolutize relative URLs & promote lazy-loaded images/GIFs so everything renders immediately
  const fixUrls = (chunk: string) =>
    chunk
      .replace(/\b(href|src|poster)=["']\/\/([^"']+)["']/gi, '$1="https://$2"')
      .replace(/\b(href|src|poster)=["']\/(?!\/)([^"']+)["']/gi, `$1="${origin}/$2"`)
      .replace(/\bdata-src=["'](\/\/[^"']+|https?:\/\/[^"']+|\/[^"']+)["']/gi, (_, u) => {
        const abs = u.startsWith('//') ? `https:${u}` : u.startsWith('/') ? `${origin}${u}` : u;
        return `src="${abs}"`;
      })
      .replace(/\bdata-srcset=["']([^"']+)["']/gi, (_, s) => `srcset="${s.replace(/(^|,\s*)\/\//g, '$1https://')}"`)
      .replace(/\bsrcset=["']([^"']+)["']/gi, (_, s) => `srcset="${s.replace(/(^|,\s*)\/\//g, '$1https://').replace(/(^|,\s*)\/(?!\/)/g, `$1${origin}/`)}"`)
      .replace(/url\(\s*['"]?\/\/([^'")]+)['"]?\s*\)/gi, 'url("https://$1")')
      .replace(/url\(\s*['"]?\/(?!\/)([^'")]+)['"]?\s*\)/gi, `url("${origin}/$1")`)
      .replace(/\bloading=["']lazy["']/gi, 'loading="eager"');

  const fixedHead = fixUrls(headAssets.join('\n'));
  const fixedBody = fixUrls(bodyFragment);

  // 5. Build self-contained cloned HTML document with interactive Syncro runtime JS
  const doc = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<base href="${origin}/" target="_blank" />
${fixedHead}
<style id="syncro-clone-base">
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    overflow-x: hidden !important;
    overflow-y: hidden !important;
    background: #ffffff !important;
    min-height: 0 !important;
    height: auto !important;
  }
  /* Force scroll-animated Shopify elements to be immediately visible */
  .scroll-trigger,
  .animate--slide-in,
  .animate--fade-in,
  .animate--ambient,
  [data-aos],
  .reveal {
    opacity: 1 !important;
    transform: none !important;
    visibility: visible !important;
  }
  /* Hide leftover Shopify cart/chat/header/footer overlays */
  header, footer, cart-drawer, cart-notification, .shopify-chat, #shopify-chat, .klaviyo-form, .announcement-bar, .shopify-payment-button {
    display: none !important;
  }
  img, video { max-width: 100%; height: auto; }
  /* Clean active thumbnail, bundle & variant highlights */
  .syncro-thumb-active { outline: 2px solid #111827 !important; outline-offset: 2px; opacity: 1 !important; }
  .syncro-bundle-active { outline: 2px solid #111827 !important; box-shadow: 0 0 0 3px rgba(17,24,39,0.12) !important; }
  .syncro-pill-active { background: #111827 !important; color: #ffffff !important; border-color: #111827 !important; }
  /* Built-in viral button & element animations */
  @keyframes syncroShine { 0% { left: -75%; } 100% { left: 135%; } }
  @keyframes syncroPulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.035); } }
  @keyframes syncroShake { 0%, 82%, 100% { transform: translateX(0); } 86% { transform: translateX(-4px); } 90% { transform: translateX(4px); } 94% { transform: translateX(-3px); } 98% { transform: translateX(3px); } }
  @keyframes syncroBounce { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
  @keyframes syncroFloat { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-6px); } }
  .syncro-anim-shine { position: relative !important; overflow: hidden !important; }
  .syncro-anim-shine::after { content: "" !important; position: absolute !important; top: 0; left: -75%; width: 45%; height: 100%; background: linear-gradient(120deg, transparent, rgba(255,255,255,0.48), transparent); transform: skewX(-22deg); animation: syncroShine 2.4s ease-in-out infinite; pointer-events: none; }
  .syncro-anim-pulse { animation: syncroPulse 1.8s ease-in-out infinite !important; }
  .syncro-anim-shake { animation: syncroShake 3.2s ease-in-out infinite !important; }
  .syncro-anim-bounce { animation: syncroBounce 1.5s ease-in-out infinite !important; }
  .syncro-anim-float { animation: syncroFloat 2.8s ease-in-out infinite !important; }
</style>
<style id="syncro-clone-theme"></style>
</head>
<body>
<main id="syncro-cloned-main">${fixedBody}</main>
<script>
(function(){
  var selectedQty = 1;
  var selectedVariant = '';

  function reportHeight() {
    var main = document.getElementById('syncro-cloned-main');
    var h = Math.max(
      main ? Math.ceil(main.scrollHeight) : 0,
      Math.ceil(document.body.scrollHeight),
      320
    );
    window.parent.postMessage({ type: 'syncro-clone-height', height: h }, '*');
  }
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(reportHeight).observe(document.body);
  }
  window.addEventListener('load', reportHeight);
  setTimeout(reportHeight, 250);
  setTimeout(reportHeight, 900);
  setTimeout(reportHeight, 2200);

  // 1. Interactive gallery thumbnails & sliders
  function bindGallery() {
    var mainSlides = Array.from(document.querySelectorAll('.product__media-item, .product-gallery__media-item, [data-media-id].slider__slide'));
    var thumbs = Array.from(document.querySelectorAll('.thumbnail-list__item, .product__media-toggle, [data-target]'));
    var mainImg = document.querySelector('.product__media-item.is-active img, .product__media-item img, .product-media-container img');

    thumbs.forEach(function(th, idx){
      if (th.dataset.syncroBound) return;
      th.dataset.syncroBound = '1';
      th.addEventListener('click', function(e){
        e.preventDefault();
        e.stopPropagation();
        var img = th.querySelector('img');
        if (img && img.src && mainImg) {
          mainImg.src = img.src;
          mainImg.removeAttribute('srcset');
        }
        if (mainSlides.length > idx) {
          mainSlides.forEach(function(s, si){
            s.classList.toggle('is-active', si === idx);
            if (si === idx && s.scrollIntoView) {
              try { s.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); } catch(_) {}
            }
          });
        }
        thumbs.forEach(function(t){ t.classList.remove('syncro-thumb-active'); });
        th.classList.add('syncro-thumb-active');
      }, true);
    });
  }
  bindGallery();

  // 2. Make Shopify slider/carousel prev-next buttons work natively
  document.querySelectorAll('slider-component, .slider-mobile-gutter, .slideshow-component').forEach(function(comp){
    var track = comp.querySelector('ul.slider, .slider, [id^="Slider-"]');
    var prev = comp.querySelector('button[name="previous"], .slider-button--prev');
    var next = comp.querySelector('button[name="next"], .slider-button--next');
    if (track && prev) prev.addEventListener('click', function(e){ e.preventDefault(); e.stopPropagation(); track.scrollBy({ left: -track.clientWidth * 0.85, behavior: 'smooth' }); }, true);
    if (track && next) next.addEventListener('click', function(e){ e.preventDefault(); e.stopPropagation(); track.scrollBy({ left: track.clientWidth * 0.85, behavior: 'smooth' }); }, true);
  });

  // 3. Interactive checkboxes, variant pills & bundle/quantity selectors
  document.addEventListener('click', function(e){
    var el = e.target;
    if (!el || !el.closest) return;

    // Allow native inputs (checkboxes, radios, selects), accordions & slider controls
    if (el.closest('summary, details, select, option, .slider-button, [name="previous"], [name="next"], .accordion, .thumbnail-list__item')) return;
    if (el.tagName && el.tagName.toLowerCase() === 'input' && (el.type === 'checkbox' || el.type === 'radio')) {
      var wrapB = el.closest('[class*="quantity-break"], [class*="bundle"], [class*="tier"], [class*="kaching"], .quantity-breaks__item, label');
      if (wrapB) {
        var mq = (wrapB.textContent || '').match(/(?:lleva|pack|buy|unidades|x)\s*(\d+)/i) || (wrapB.textContent || '').match(/(\d+)\s*(?:unidades|und|pzs)/i);
        if (mq) selectedQty = Math.max(1, Math.min(20, parseInt(mq[1], 10) || 1));
      }
      return;
    }

    // Quantity break / bundle card (Lleva 1, Lleva 2, Lleva 3, Lleva 4...)
    var bundle = el.closest('[class*="quantity-break"], [class*="bundle"], [class*="tier"], [class*="kaching"], .quantity-breaks__item, [data-quantity-break], [data-tier]');
    if (bundle) {
      var m = (bundle.textContent || '').match(/(?:lleva|pack|buy|x)\s*(\d+)/i) || (bundle.textContent || '').match(/(\d+)\s*(?:unidades|und|pzs)/i);
      if (m) selectedQty = Math.max(1, Math.min(20, parseInt(m[1], 10) || 1));
      var parentGroup = bundle.parentElement;
      if (parentGroup) {
        parentGroup.querySelectorAll('.syncro-bundle-active, .selected, .active, .is-selected').forEach(function(sib){
          sib.classList.remove('syncro-bundle-active', 'selected', 'active', 'is-selected');
        });
        parentGroup.querySelectorAll('input[type="radio"]').forEach(function(r){ r.checked = false; });
      }
      bundle.classList.add('syncro-bundle-active', 'selected');
      var radio = bundle.querySelector('input[type="radio"], input[type="checkbox"]');
      if (radio) {
        radio.checked = radio.type === 'checkbox' ? !radio.checked : true;
        radio.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    // Variant radio / pill label
    var label = el.closest('fieldset label, .product-form__input label, variant-radios label, variant-selects label');
    if (label) {
      var text = (label.textContent || '').trim();
      if (text) selectedVariant = text;
      var group = label.closest('fieldset, .product-form__input, variant-radios');
      if (group) {
        group.querySelectorAll('.syncro-pill-active').forEach(function(s){ s.classList.remove('syncro-pill-active'); });
      }
      label.classList.add('syncro-pill-active');
      var forId = label.getAttribute('for');
      var inp = forId ? document.getElementById(forId) : label.querySelector('input');
      if (inp) {
        inp.checked = inp.type === 'checkbox' ? !inp.checked : true;
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    // Buy / Add-to-Cart button or external link -> trigger Syncro Shop COD checkout!
    var cta = el.closest('button[type="submit"], button[name="add"], .product-form__submit, .add-to-cart, .atc-button, a.button, a.btn, button.button, button.btn, a[href]');
    if (cta) {
      e.preventDefault();
      e.stopPropagation();
      var qtyInput = document.querySelector('input[name="quantity"]');
      if (qtyInput && qtyInput.value) {
        var parsed = parseInt(qtyInput.value, 10);
        if (parsed > 0) selectedQty = parsed;
      }
      window.parent.postMessage({ type: 'syncro-clone-buy', quantity: selectedQty, variant: selectedVariant }, '*');
    }
  }, true);

  document.addEventListener('submit', function(e){
    e.preventDefault();
    window.parent.postMessage({ type: 'syncro-clone-buy', quantity: selectedQty, variant: selectedVariant }, '*');
  }, true);

  // 4. Sync selectedImages & live Theme (Color / Font) from parent
  function applyImages(images) {
    if (!Array.isArray(images) || images.length === 0) return;
    var mainImgs = document.querySelectorAll('.product__media-item img, .product-media-container img, .product-gallery__media-item img');
    if (mainImgs.length > 0) {
      mainImgs.forEach(function(img, i){
        var item = img.closest('.product__media-item, .product-gallery__media-item, li');
        if (i < images.length) {
          img.src = images[i];
          img.removeAttribute('srcset');
          if (item) item.style.display = '';
        } else if (item) {
          item.style.display = 'none';
        }
      });
    }
    var thumbItems = document.querySelectorAll('.thumbnail-list__item, .product-gallery__thumbnail');
    if (thumbItems.length > 0) {
      thumbItems.forEach(function(th, i){
        var img = th.querySelector('img');
        if (i < images.length && img) {
          img.src = images[i];
          img.removeAttribute('srcset');
          th.style.display = '';
        } else {
          th.style.display = 'none';
        }
      });
    }
    setTimeout(reportHeight, 150);
  }

  window.addEventListener('message', function(ev){
    if (!ev.data) return;
    if (ev.data.type === 'syncro-clone-images') {
      applyImages(ev.data.images);
      return;
    }
    if (ev.data.type === 'syncro-clone-theme') {
      var el = document.getElementById('syncro-clone-theme');
      if (!el) return;
      var css = '';
      if (ev.data.fontFamily) {
        css += 'body, h1, h2, h3, h4, h5, p, span, div, a, button { font-family: ' + ev.data.fontFamily + ' !important; }\\n';
      }
      if (ev.data.accentColor) {
        css += ':root { --color-button: ' + ev.data.accentColor + '; --color-link: ' + ev.data.accentColor + '; }\\n'
          + '.button, .btn, .product-form__submit, [class*="comparison"] th:nth-child(2), [class*="badge"] { background-color: ' + ev.data.accentColor + ' !important; border-color: ' + ev.data.accentColor + ' !important; }\\n';
      }
      el.textContent = css;
      setTimeout(reportHeight, 100);
    }
  });
})();
</script>
</body>
</html>`;

  // Keep payload safe for JSONB storage (up to 450KB for full <main> + <head> CSS)
  if (doc.length > 450_000) {
    return { isShopify: true, cloneHtml: doc.slice(0, 448_000) + '</main></body></html>' };
  }
  return { isShopify: true, cloneHtml: doc };
}

function extractFromHtml(html: string, baseUrl: URL) {
  const imageMap = new Map<string, string>();
  const videos = new Set<string>();
  let title = '';
  let description = '';
  let rating: { average: number; count: number } | null = null;
  const reviews: { name: string; text: string; rating: number }[] = [];
  const badges: string[] = [];

  // 1. Parse JSON-LD Product schema
  const ldMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const nodes = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.['@graph'])
          ? parsed['@graph']
          : [parsed];
      for (const node of nodes) {
        const t = Array.isArray(node?.['@type']) ? node['@type'].join(' ') : String(node?.['@type'] ?? '');
        if (!/product/i.test(t)) continue;
        if (!title && typeof node.name === 'string') title = decodeHtmlEntities(node.name);
        if (!description && typeof node.description === 'string') description = decodeHtmlEntities(node.description);
        const imgs = Array.isArray(node.image) ? node.image : node.image ? [node.image] : [];
        for (const im of imgs) {
          const u = typeof im === 'string' ? im : im?.url;
          const abs = u ? absolutizeUrl(u, baseUrl) : null;
          if (abs && isGoodImageUrl(abs)) addUniqueImage(imageMap, abs);
        }
        if (node.aggregateRating) {
          const avg = Number(node.aggregateRating.ratingValue);
          const cnt = Number(node.aggregateRating.reviewCount ?? node.aggregateRating.ratingCount ?? 0);
          if (Number.isFinite(avg) && avg > 0) {
            rating = { average: Math.min(5, Math.round(avg * 10) / 10), count: Math.max(1, Math.round(cnt)) };
            if (avg >= 4.6) badges.push('Mejor valorado');
          }
        }
        if (node.offers) {
          const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          if (offer?.priceValidUntil || offer?.highPrice) badges.push('En oferta');
        }
        const revs = Array.isArray(node.review) ? node.review : node.review ? [node.review] : [];
        for (const r of revs.slice(0, 8)) {
          const text = decodeHtmlEntities(String(r?.reviewBody ?? r?.description ?? ''));
          if (text.length >= 12) {
            const author =
              typeof r?.author === 'string'
                ? r.author
                : String(r?.author?.name ?? 'Cliente verificado');
            const rv = Number(r?.reviewRating?.ratingValue ?? 5);
            reviews.push({
              name: decodeHtmlEntities(author).slice(0, 50) || 'Cliente verificado',
              text: text.slice(0, 260),
              rating: Number.isFinite(rv) ? Math.max(1, Math.min(5, Math.round(rv))) : 5,
            });
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  }

  // 2. OpenGraph / Meta tags
  const metaContent = (prop: string) => {
    const r1 = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i').exec(html);
    if (r1) return decodeHtmlEntities(r1[1]);
    const r2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i').exec(html);
    return r2 ? decodeHtmlEntities(r2[1]) : '';
  };

  if (!title) title = metaContent('og:title') || metaContent('twitter:title');
  if (!title) {
    const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    if (tm) title = decodeHtmlEntities(tm[1]);
  }
  if (!description) description = metaContent('og:description') || metaContent('description');

  for (const prop of ['og:image', 'og:image:secure_url', 'twitter:image']) {
    const raw = metaContent(prop);
    const abs = raw ? absolutizeUrl(raw, baseUrl) : null;
    if (abs && isGoodImageUrl(abs)) addUniqueImage(imageMap, abs);
  }

  // 3. Extract ALL unique images & GIFs from <img>, data-src, data-old-hires, and Shopify JSON
  const imgAttrs = html.matchAll(
    /<img[^>]+(?:data-old-hires|data-zoom-image|data-original|data-src|src)=["']([^"']+)["'][^>]*>/gi,
  );
  for (const m of imgAttrs) {
    const abs = absolutizeUrl(m[1], baseUrl);
    if (abs && isGoodImageUrl(abs)) {
      addUniqueImage(imageMap, abs);
      if (imageMap.size >= 24) break;
    }
  }

  if (imageMap.size < 24) {
    const rawMedia = html.matchAll(
      /(?:https?:)?\/\/[^"'\s<>\\]+\.(?:gif|webp|jpe?g|png)(?:\?[^"'\s<>\\]*)?/gi,
    );
    for (const m of rawMedia) {
      const cleaned = m[0].replace(/\\u0026/g, '&').replace(/\\/g, '');
      const abs = absolutizeUrl(cleaned, baseUrl);
      if (abs && isGoodImageUrl(abs)) {
        if (/\.gif(\?|$)|\/products\/|\/files\/|images-amazon|alicdn|shein|mlstatic/i.test(abs)) {
          addUniqueImage(imageMap, abs);
          if (imageMap.size >= 24) break;
        }
      }
    }
  }

  const images = [...imageMap.values()];

  // 4. Extract videos (MP4, WebM, YouTube, Vimeo)
  const vidMatches = html.matchAll(
    /(?:https?:)?\/\/[^"'\s<>\\]+\.(?:mp4|webm|mov)(?:\?[^"'\s<>\\]*)?/gi,
  );
  for (const m of vidMatches) {
    const abs = absolutizeUrl(m[0].replace(/\\/g, ''), baseUrl);
    if (abs) {
      videos.add(abs);
      if (videos.size >= 6) break;
    }
  }
  const ytMatches = html.matchAll(
    /https?:\/\/(?:www\.)?(?:youtube\.com\/(?:embed|watch\?v=)|youtu\.be\/|player\.vimeo\.com\/video\/)[^"'\s<>]+/gi,
  );
  for (const m of ytMatches) {
    videos.add(m[0]);
    if (videos.size >= 6) break;
  }

  // 5. Structural signals + theme color hint so AI can clone the store's real layout
  const themeColorRaw = metaContent('theme-color');
  const themeColor = /^#[0-9a-f]{6}$/i.test(themeColorRaw) ? themeColorRaw : '';
  const layoutSignals = {
    hasSlider: /swiper|slick-slider|splide|carousel|flickity|glide/i.test(html),
    hasComparison: /compar|vs\.?\s|nosotros|otros|competencia|comparison-table/i.test(html),
    hasStats: /\b9[0-9]%|\b8[5-9]%|clientes satisfechos|satisfacción|resultados/i.test(html),
    hasGifOrVideo: videos.size > 0 || images.some((u) => /\.gif(\?|$)/i.test(u)),
    hasFaq: /preguntas frecuentes|faq|accordion/i.test(html),
    themeColor,
  };

  // 6. Clean visible text snippet for AI
  const bodyText = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  ).slice(0, 7500);

  const looksBlocked =
    /captcha|robot check|verify you are human|access denied|cf-challenge|are you a robot|punish\?x5secdata/i.test(
      html.slice(0, 25_000),
    ) && !title && images.length === 0;

  return {
    title,
    description,
    images: images.slice(0, 24),
    videos: [...videos].slice(0, 6),
    rating,
    reviews,
    badges: [...new Set(badges)],
    bodyText,
    looksBlocked,
    layoutSignals,
  };
}

@Injectable()
export class ProductImporterService {
  private readonly logger = new Logger(ProductImporterService.name);

  constructor(private readonly prisma: PrismaService) {}

  async previewImport(input: { url?: string; rawText?: string; productName?: string }): Promise<ImportedProductPreview> {
    const rawUrl = String(input?.url ?? '').trim();
    const rawText = String(input?.rawText ?? '').trim().slice(0, 8000);
    const fallbackName = String(input?.productName ?? '').trim();

    if (!rawUrl && !rawText) {
      throw new BadRequestException('Pega la URL de un producto o pega su descripción para importar.');
    }

    let parsedUrl: URL | null = null;
    let sourceName = 'Texto pegado';
    let extracted = {
      title: fallbackName,
      description: '',
      images: [] as string[],
      videos: [] as string[],
      rating: null as { average: number; count: number } | null,
      reviews: [] as { name: string; text: string; rating: number }[],
      badges: [] as string[],
      bodyText: rawText,
      looksBlocked: false,
      layoutSignals: {
        hasSlider: false,
        hasComparison: false,
        hasStats: false,
        hasGifOrVideo: false,
        hasFaq: false,
        themeColor: '',
      },
    };

    if (rawUrl) {
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        throw new BadRequestException('La URL no es válida. Asegúrate de incluir https://...');
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new BadRequestException('Solo se permiten enlaces http:// o https://');
      }
      if (PRIVATE_HOST_RE.test(parsedUrl.hostname)) {
        throw new BadRequestException('Esa dirección no está permitida.');
      }
      sourceName = detectSourceName(parsedUrl);

      let html = '';
      try {
        const res = await fetch(parsedUrl.toString(), {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'es-VE,es;q=0.9,en;q=0.8',
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) {
          html = (await res.text()).slice(0, 1_500_000);
        }
      } catch (err) {
        this.logger.warn(`Fetch directo falló para ${sourceName}: ${err instanceof Error ? err.message : 'err'}`);
      }

      let shopifyClone: { isShopify: boolean; cloneHtml?: string } = { isShopify: false };
      if (html) {
        extracted = extractFromHtml(html, parsedUrl);
        shopifyClone = extractShopifyClone(html, parsedUrl);
      } else {
        extracted.looksBlocked = true;
      }

      if ((extracted.looksBlocked || (!extracted.title && !extracted.description && extracted.images.length === 0)) && !rawText) {
        return {
          sourceName,
          sourceUrl: parsedUrl.toString(),
          isShopify: shopifyClone.isShopify,
          blocked: true,
          blockHint: `${sourceName} activó protección anti-bot en este enlace. Copia la descripción/reseñas desde tu navegador y pégalas aquí abajo para armar tu ficha al instante.`,
          title: fallbackName || 'Producto importado',
          description: '',
          images: [],
          videos: [],
          rating: null,
          badges: [],
          specifications: [],
          benefits: [],
          faq: [],
          stories: [],
          reviews: [],
          suggestedTheme: { accentColor: '#F05822', fontStyle: 'modern' },
          landingBlocks: [],
        };
      }

      const enriched = await this.enrichWithAi({
        sourceName,
        fallbackName,
        title: extracted.title,
        description: extracted.description,
        bodyText: rawText || extracted.bodyText,
        images: extracted.images,
        videos: extracted.videos,
        rating: extracted.rating,
        reviews: extracted.reviews,
        badges: extracted.badges,
        layoutSignals: extracted.layoutSignals,
      });

      // For Shopify URLs: replace landingBlocks with the exact HTML+CSS+JS clone of the store!
      const finalLandingBlocks =
        shopifyClone.isShopify && shopifyClone.cloneHtml
          ? [
              {
                id: 'shopify-clone',
                type: 'shopifyClone',
                html: shopifyClone.cloneHtml,
                sourceUrl: parsedUrl.toString(),
              },
            ]
          : enriched.landingBlocks;

      return {
        sourceName: shopifyClone.isShopify ? `${sourceName} (Shopify)` : sourceName,
        sourceUrl: parsedUrl.toString(),
        isShopify: shopifyClone.isShopify,
        shopifyCloneHtml: shopifyClone.cloneHtml,
        ...enriched,
        landingBlocks: finalLandingBlocks,
      };
    }

    const enriched = await this.enrichWithAi({
      sourceName,
      fallbackName,
      title: extracted.title,
      description: extracted.description,
      bodyText: rawText || extracted.bodyText,
      images: extracted.images,
      videos: extracted.videos,
      rating: extracted.rating,
      reviews: extracted.reviews,
      badges: extracted.badges,
      layoutSignals: extracted.layoutSignals,
    });

    return {
      sourceName,
      sourceUrl: '',
      isShopify: false,
      ...enriched,
    };
  }

  private async enrichWithAi(data: {
    sourceName: string;
    fallbackName: string;
    title: string;
    description: string;
    bodyText: string;
    images: string[];
    videos: string[];
    rating: { average: number; count: number } | null;
    reviews: { name: string; text: string; rating: number }[];
    badges: string[];
    layoutSignals: {
      hasSlider: boolean;
      hasComparison: boolean;
      hasStats: boolean;
      hasGifOrVideo: boolean;
      hasFaq: boolean;
      themeColor: string;
    };
  }): Promise<Omit<ImportedProductPreview, 'sourceName' | 'sourceUrl'>> {
    const key = process.env.OPENROUTER_API_KEY;
    const defaultAccent = data.layoutSignals.themeColor || '#F05822';
    const pickStoryMedia = (idx: number) =>
      data.videos[idx] || data.images[idx + 1] || data.images[idx] || data.images[0];

    const buildDefault = () => {
      const desc =
        data.description ||
        data.bodyText.slice(0, 500) ||
        `Descubre ${data.title || data.fallbackName}, disponible con pago al recibir.`;
      const stories: ImportedStorySection[] = [
        {
          headline: data.title || data.fallbackName || 'Diseñado para enamorar',
          subheadline: desc.split('.')[0] || 'Calidad premium con entrega rápida y pago al recibir.',
          mediaUrl: pickStoryMedia(0),
        },
      ];
      const blocks: Record<string, any>[] = [
        {
          id: randomUUID().slice(0, 8),
          type: 'text',
          title: stories[0].headline,
          body: stories[0].subheadline,
        },
        ...(stories[0].mediaUrl
          ? [{ id: randomUUID().slice(0, 8), type: data.videos[0] ? 'video' : 'image', url: stories[0].mediaUrl }]
          : []),
        {
          id: randomUUID().slice(0, 8),
          type: 'trust',
          items: [
            { icon: 'cash', title: 'Pagas al recibir', text: 'Sin tarjeta ni adelantos.' },
            { icon: 'truck', title: 'Envío rápido', text: 'Delivery o retiro en tienda.' },
            { icon: 'shield', title: 'Compra verificada', text: 'Confirmamos tu pedido en minutos.' },
          ],
        },
      ];
      return {
        title: data.title || data.fallbackName || 'Producto',
        description: desc,
        images: data.images,
        videos: data.videos,
        rating: data.rating,
        badges: data.badges,
        specifications: [],
        benefits: [],
        faq: [],
        stories,
        reviews: data.reviews.slice(0, 6),
        suggestedTheme: { accentColor: defaultAccent, fontStyle: 'modern' as const },
        landingBlocks: blocks,
      };
    };

    if (!key) return buildDefault();

    try {
      const prompt = `Eres un experto en clonar y optimizar tiendas Shopify COD de altísima conversión (estilo BebiLuna / Baby Pop / HogarChic / Dropshipping Viral).
Recibes datos reales y señales de estructura de un producto en "${data.sourceName}".
Tu objetivo es CLONAR lo más fielmente posible la estructura narrativa y visual de esa tienda usando nuestros bloques modulares de alta conversión.
Devuelve un JSON ESTRICTO (sin markdown) en español latinoamericano natural y persuasivo:
{
  "title": "Nombre comercial vendedor y atractivo del producto en español (máx 75 caracteres)",
  "description": "Descripción vendedora de 2 párrafos cortos enfocados en emoción y beneficios.",
  "badges": ["Hasta 2 etiquetas cortas basadas en datos, ej: Más valorado, Alta demanda"],
  "suggestedTheme": {
    "accentColor": "#Hex de 6 dígitos acorde a la marca/categoría (ej: #EC4899 bebé/belleza, #059669 salud/hogar, #111827 lujo/tech, #F05822 ofertas)",
    "fontStyle": "modern | editorial | bold | minimal"
  },
  "sectionOrder": ["Orden recomendado clonando la tienda usando claves: story:0, slider, story:1, stats, comparison, benefits, reviews, faq"],
  "stories": [
    {
      "headline": "Titular emocional grande estilo Shopify (ej: La pijama que hará que tu bebé sea el más adorable y moderno)",
      "subheadline": "Subtítulo cálido de 1-2 líneas explicando el beneficio principal"
    },
    {
      "headline": "Segundo titular fuerte centrado en comodidad, calidad o practicidad",
      "subheadline": "Subtítulo breve persuasivo"
    }
  ],
  "slider": {
    "title": "Titular del carrusel de características destacadas",
    "subtitle": "Subtítulo breve",
    "items": [
      {"title": "Característica 1", "text": "Beneficio concreto en 1 línea"},
      {"title": "Característica 2", "text": "Beneficio concreto en 1 línea"},
      {"title": "Característica 3", "text": "Beneficio concreto en 1 línea"}
    ]
  },
  "comparison": {
    "title": "¿Por qué elegir el nuestro?",
    "usLabel": "Nuestro producto",
    "othersLabel": "Otros genéricos",
    "rows": [
      {"feature": "Ventaja clave 1 del producto", "us": true, "others": false},
      {"feature": "Ventaja clave 2 del producto", "us": true, "others": false},
      {"feature": "Ventaja clave 3 del producto", "us": true, "others": false},
      {"feature": "Pago al recibir sin riesgos", "us": true, "others": false}
    ]
  },
  "stats": {
    "title": "Resultados comprobados por clientes",
    "subtitle": "Basado en compradores satisfechos",
    "items": [
      {"percent": 96, "label": "Destaca su calidad y suavidad desde el primer día"},
      {"percent": 94, "label": "Lo volvería a comprar o regalar"},
      {"percent": 98, "label": "Satisfecho con el pago al recibir"}
    ]
  },
  "specifications": [{"label": "Característica", "value": "Valor"}],
  "benefits": [{"title": "Beneficio corto", "text": "Explicación de 1 línea"}],
  "faq": [{"question": "Pregunta frecuente", "answer": "Respuesta clara"}],
  "reviews": [{"name": "Nombre", "text": "Reseña traducida al español", "rating": 5}]
}
Reglas:
- Traduce todo al español natural y persuasivo.
- Clona el tono y ritmo de la tienda original según sus señales de estructura.
- Usa reseñas reales extraídas si existen; si no había reseñas en la fuente, devuelve "reviews": [].
- Incluye siempre exactamente 2 "stories" emocionales potentes (titular grande centrado + foto/GIF/video gigante debajo).
- Incluye "slider" (3-4 cards), "comparison" (4 filas reales del producto) y "stats" (3 métricas coherentes) para maximizar la conversión COD.
- Máximo 6 especificaciones, 4 beneficios y 3 preguntas frecuentes.`;

      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'X-Title': 'Syncro Shop Product Importer',
        },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash',
          messages: [
            { role: 'system', content: prompt },
            {
              role: 'user',
              content: JSON.stringify({
                nombreActualEnPOS: data.fallbackName,
                tituloExtraido: data.title,
                descripcionExtraida: data.description,
                calificacion: data.rating,
                resenasExtraidas: data.reviews,
                senalesDeEstructura: data.layoutSignals,
                cantidadImagenes: data.images.length,
                cantidadVideos: data.videos.length,
                textoPagina: data.bodyText.slice(0, 5500),
              }),
            },
          ],
          response_format: { type: 'json_object' },
          max_tokens: 3000,
        }),
        signal: AbortSignal.timeout(35_000),
      });

      if (!res.ok) return buildDefault();
      const body = await res.json();
      const raw = String(body?.choices?.[0]?.message?.content ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
      const ai = JSON.parse(raw);

      const specs = Array.isArray(ai.specifications)
        ? ai.specifications
            .map((s: any) => ({ label: String(s?.label ?? '').trim().slice(0, 60), value: String(s?.value ?? '').trim().slice(0, 140) }))
            .filter((s: any) => s.label && s.value)
            .slice(0, 8)
        : [];

      const benefits = Array.isArray(ai.benefits)
        ? ai.benefits
            .map((b: any) => ({ title: String(b?.title ?? '').trim().slice(0, 80), text: String(b?.text ?? '').trim().slice(0, 180) }))
            .filter((b: any) => b.title)
            .slice(0, 5)
        : [];

      const faq = Array.isArray(ai.faq)
        ? ai.faq
            .map((f: any) => ({ question: String(f?.question ?? '').trim().slice(0, 120), answer: String(f?.answer ?? '').trim().slice(0, 260) }))
            .filter((f: any) => f.question && f.answer)
            .slice(0, 4)
        : [];

      const stories: ImportedStorySection[] = Array.isArray(ai.stories)
        ? ai.stories
            .map((s: any, idx: number) => ({
              headline: String(s?.headline ?? '').trim().slice(0, 130),
              subheadline: String(s?.subheadline ?? '').trim().slice(0, 240),
              mediaUrl: pickStoryMedia(idx),
            }))
            .filter((s: ImportedStorySection) => s.headline)
            .slice(0, 3)
        : [];

      const sliderItems = Array.isArray(ai.slider?.items)
        ? ai.slider.items
            .map((it: any, idx: number) => ({
              title: String(it?.title ?? '').trim().slice(0, 70),
              text: String(it?.text ?? '').trim().slice(0, 160),
              url: data.images[(idx + 2) % Math.max(1, data.images.length)] || data.images[0] || undefined,
            }))
            .filter((it: any) => it.title)
            .slice(0, 5)
        : [];

      const comparisonRows = Array.isArray(ai.comparison?.rows)
        ? ai.comparison.rows
            .map((r: any) => ({
              feature: String(r?.feature ?? '').trim().slice(0, 90),
              us: r?.us !== false,
              others: Boolean(r?.others === true),
            }))
            .filter((r: any) => r.feature)
            .slice(0, 6)
        : [];

      const statsItems = Array.isArray(ai.stats?.items)
        ? ai.stats.items
            .map((st: any) => ({
              percent: Math.max(50, Math.min(100, Math.round(Number(st?.percent ?? 95) || 95))),
              label: String(st?.label ?? '').trim().slice(0, 110),
            }))
            .filter((st: any) => st.label)
            .slice(0, 4)
        : [];

      const reviews =
        Array.isArray(ai.reviews) && ai.reviews.length > 0
          ? ai.reviews
              .map((r: any) => ({
                name: String(r?.name ?? 'Cliente verificado').trim().slice(0, 50),
                text: String(r?.text ?? '').trim().slice(0, 260),
                rating: Math.max(1, Math.min(5, Math.round(Number(r?.rating ?? 5) || 5))),
              }))
              .filter((r: any) => r.text)
              .slice(0, 6)
          : data.reviews.slice(0, 6);

      const badges = Array.isArray(ai.badges)
        ? [...new Set([...data.badges, ...ai.badges.map((b: any) => String(b).trim().slice(0, 30)).filter(Boolean)])].slice(0, 3)
        : data.badges;

      const rawAccent = String(ai.suggestedTheme?.accentColor ?? '').trim();
      const rawFont = String(ai.suggestedTheme?.fontStyle ?? '').trim();
      const suggestedTheme: ImportedThemeSuggestion = {
        accentColor: /^#[0-9a-f]{6}$/i.test(rawAccent) ? rawAccent : defaultAccent,
        fontStyle: (['modern', 'editorial', 'bold', 'minimal'].includes(rawFont) ? rawFont : 'modern') as ImportedThemeSuggestion['fontStyle'],
      };

      // Assemble cloned store layout following AI's detected section order
      const defaultOrder = ['story:0', 'slider', 'story:1', 'stats', 'comparison', 'benefits', 'reviews', 'faq'];
      const order: string[] =
        Array.isArray(ai.sectionOrder) && ai.sectionOrder.length > 0
          ? [...new Set([...ai.sectionOrder.map((k: any) => String(k).trim()), ...defaultOrder])]
          : defaultOrder;

      const landingBlocks: Record<string, any>[] = [];
      const pushStory = (idx: number) => {
        const st = stories[idx];
        if (!st) return;
        landingBlocks.push({
          id: randomUUID().slice(0, 8),
          type: 'text',
          title: st.headline,
          body: st.subheadline,
        });
        if (st.mediaUrl) {
          const isVid = /\.(mp4|webm|mov)(\?|$)|youtube\.com|youtu\.be|vimeo\.com/i.test(st.mediaUrl);
          landingBlocks.push({
            id: randomUUID().slice(0, 8),
            type: isVid ? 'video' : 'image',
            url: st.mediaUrl,
          });
        }
      };

      for (const section of order) {
        if (section === 'story:0') pushStory(0);
        else if (section === 'story:1') pushStory(1);
        else if (section === 'story:2') pushStory(2);
        else if (section === 'slider' && sliderItems.length > 0) {
          landingBlocks.push({
            id: randomUUID().slice(0, 8),
            type: 'slider',
            title: String(ai.slider?.title ?? 'Diseñado al detalle').trim().slice(0, 90),
            subtitle: String(ai.slider?.subtitle ?? '').trim().slice(0, 140) || undefined,
            items: sliderItems,
          });
        } else if (section === 'comparison' && comparisonRows.length > 0) {
          landingBlocks.push({
            id: randomUUID().slice(0, 8),
            type: 'comparison',
            title: String(ai.comparison?.title ?? '¿Por qué elegir el nuestro?').trim().slice(0, 90),
            usLabel: String(ai.comparison?.usLabel ?? 'Nuestro producto').trim().slice(0, 32),
            othersLabel: String(ai.comparison?.othersLabel ?? 'Otros').trim().slice(0, 32),
            rows: comparisonRows,
          });
        } else if (section === 'stats' && statsItems.length > 0) {
          landingBlocks.push({
            id: randomUUID().slice(0, 8),
            type: 'stats',
            title: String(ai.stats?.title ?? 'Resultados que enamoran').trim().slice(0, 90),
            subtitle: String(ai.stats?.subtitle ?? '').trim().slice(0, 140) || undefined,
            items: statsItems,
          });
        } else if (section === 'benefits' && benefits.length > 0) {
          landingBlocks.push({
            id: randomUUID().slice(0, 8),
            type: 'benefits',
            title: '¿Por qué te va a encantar?',
            items: benefits,
          });
        } else if (section === 'reviews' && reviews.length > 0) {
          landingBlocks.push({
            id: randomUUID().slice(0, 8),
            type: 'testimonials',
            title: data.rating
              ? `Valorado ★ ${data.rating.average.toFixed(1)} (${data.rating.count} opiniones)`
              : 'Lo que dicen quienes ya lo tienen',
            items: reviews,
          });
        } else if (section === 'faq' && faq.length > 0) {
          landingBlocks.push({
            id: randomUUID().slice(0, 8),
            type: 'faq',
            title: 'Preguntas frecuentes',
            items: faq,
          });
        }
      }

      landingBlocks.push({
        id: randomUUID().slice(0, 8),
        type: 'trust',
        items: [
          { icon: 'cash', title: 'Pagas al recibir', text: 'Sin tarjeta ni riesgos.' },
          { icon: 'truck', title: 'Envío rápido', text: 'Recibe en casa o retira en tienda.' },
          { icon: 'shield', title: 'Atención directa', text: 'Confirmamos tu pedido en minutos.' },
        ],
      });
      landingBlocks.push({
        id: randomUUID().slice(0, 8),
        type: 'cta',
        title: '¿Listo para recibirlo en tu puerta?',
        text: 'Haz tu pedido en 15 segundos y paga solo cuando lo tengas en tus manos.',
        buttonLabel: 'Pedir ahora',
      });

      return {
        title: String(ai.title || data.title || data.fallbackName || 'Producto').trim().slice(0, 120),
        description: String(ai.description || data.description || '').trim().slice(0, 2500),
        images: data.images,
        videos: data.videos,
        rating: data.rating,
        badges,
        specifications: specs,
        benefits,
        faq,
        stories,
        reviews,
        suggestedTheme,
        landingBlocks,
      };
    } catch (err) {
      this.logger.warn(`AI enrich fallback: ${err instanceof Error ? err.message : 'err'}`);
      return buildDefault();
    }
  }

  async applyImportAndPublish(
    businessId: string,
    productId: string,
    branchId: string | undefined,
    payload: {
      name?: string;
      description?: string;
      images?: string[];
      specifications?: { label: string; value: string }[];
      landingBlocks?: Record<string, any>[];
      publish?: boolean;
    },
  ) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, businessId },
      select: { id: true, syncroShopBranchId: true },
    });
    if (!product) throw new NotFoundException('Producto no encontrado');

    const safeName =
      typeof payload.name === 'string' && payload.name.trim().length >= 2
        ? payload.name.trim().slice(0, 160)
        : undefined;

    const safeImages = Array.isArray(payload.images)
      ? payload.images
          .map((u) => String(u ?? '').trim())
          .filter((u) => /^https?:\/\//i.test(u) || u.startsWith('/'))
          .slice(0, 12)
      : [];

    const safeSpecs = Array.isArray(payload.specifications)
      ? payload.specifications
          .map((s) => ({ label: String(s?.label ?? '').trim().slice(0, 80), value: String(s?.value ?? '').trim().slice(0, 200) }))
          .filter((s) => s.label && s.value)
          .slice(0, 15)
      : undefined;

    const safeBlocks = Array.isArray(payload.landingBlocks) ? payload.landingBlocks.slice(0, 24) : undefined;
    const shouldPublish = payload.publish !== false;

    return this.prisma.$transaction(async (tx) => {
      if (safeImages.length > 0) {
        await tx.productImage.deleteMany({ where: { productId } });
        await tx.productImage.createMany({
          data: safeImages.map((url, position) => ({
            productId,
            url,
            position,
          })),
        });
      }

      return tx.product.update({
        where: { id: productId },
        data: {
          ...(safeName ? { name: safeName } : {}),
          ...(typeof payload.description === 'string' && payload.description.trim()
            ? { description: payload.description.trim().slice(0, 4000) }
            : {}),
          ...(safeImages.length > 0 ? { image: safeImages[0] } : {}),
          ...(safeSpecs ? { specifications: safeSpecs as any } : {}),
          ...(safeBlocks ? { landingBlocks: safeBlocks as any } : {}),
          ...(shouldPublish
            ? {
                isPublishedOnSyncroShop: true,
                syncroShopBranchId: branchId || product.syncroShopBranchId || null,
              }
            : {}),
        },
        select: {
          id: true,
          name: true,
          image: true,
          description: true,
          isPublishedOnSyncroShop: true,
          isFeaturedOnSyncroShop: true,
          syncroShopBranchId: true,
        },
      });
    });
  }
}
