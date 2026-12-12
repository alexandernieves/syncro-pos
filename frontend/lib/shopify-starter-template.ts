/**
 * Generates a self-contained Shopify-style COD landing page HTML document
 * compatible with ShopifyVisualBuilder (WYSIWYG editor) and syncro-shop's
 * ShopifyCloneFrame runtime bridge.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type StarterTemplateInput = {
  title: string;
  description?: string;
  price: number;
  promoPrice?: number | null;
  images?: string[];
  accentColor?: string;
};

export function buildShopifyStarterHtml({
  title,
  description,
  price,
  promoPrice,
  images = [],
  accentColor = "#111827",
}: StarterTemplateInput): string {
  const safeTitle = escapeHtml((title || "Producto Exclusivo").trim());
  const safeDesc = escapeHtml(
    (
      description ||
      "Diseño pensado para darte resultados desde el primer uso. Calidad verificada, envío rápido a tu puerta y pago 100% al recibir."
    ).trim(),
  );

  const effectivePrice = promoPrice && promoPrice > 0 && promoPrice < price ? promoPrice : price > 0 ? price : 29.99;
  const compareAt =
    promoPrice && promoPrice > 0 && promoPrice < price
      ? price
      : Math.round(effectivePrice * 1.35 * 100) / 100;
  const discountPct = compareAt > effectivePrice ? Math.round(((compareAt - effectivePrice) / compareAt) * 100) : 25;

  const pack2Total = (effectivePrice * 2 * 0.85).toFixed(2);
  const pack3Total = (effectivePrice * 3 * 0.75).toFixed(2);

  const gallery =
    images.length > 0
      ? images.slice(0, 6)
      : ["https://placehold.co/900x900/f8fafc/334155?text=Foto+del+Producto"];

  const slidesHtml = gallery
    .map(
      (src, i) => `
      <div class="product__media-item ${i === 0 ? "is-active" : ""}" style="${i === 0 ? "" : "display:none;"}">
        <img src="${escapeHtml(src)}" alt="${safeTitle}" />
      </div>`,
    )
    .join("");

  const thumbsHtml =
    gallery.length > 1
      ? `<div class="sc-thumbs">
          ${gallery
            .map(
              (src, i) => `
            <button type="button" class="thumbnail-list__item ${i === 0 ? "syncro-thumb-active" : ""}">
              <img src="${escapeHtml(src)}" alt="${safeTitle} ${i + 1}" />
            </button>`,
            )
            .join("")}
        </div>`
      : "";

  const secondImg = escapeHtml(gallery[1] || gallery[0]);

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style id="syncro-clone-base">
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111827;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    line-height: 1.5;
    overflow-x: hidden;
  }
  img { max-width: 100%; height: auto; }
  #syncro-cloned-main {
    width: 100%;
    padding-bottom: 32px;
  }
  .sc-container {
    max-width: 1080px;
    margin: 0 auto;
    padding: 20px 18px;
  }
  .sc-hero {
    display: grid;
    grid-template-columns: 1fr;
    gap: 24px;
    align-items: start;
  }
  @media (min-width: 768px) {
    .sc-container { padding: 34px 24px; }
    .sc-hero { grid-template-columns: 1.05fr 1fr; gap: 40px; }
  }
  .product__media-item {
    border-radius: 20px;
    overflow: hidden;
    border: 1px solid #e5e7eb;
    background: #f9fafb;
    aspect-ratio: 1 / 1;
  }
  .product__media-item img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .sc-thumbs {
    display: flex;
    gap: 10px;
    margin-top: 12px;
    overflow-x: auto;
    padding-bottom: 4px;
  }
  .thumbnail-list__item {
    width: 68px;
    height: 68px;
    padding: 0;
    border-radius: 12px;
    overflow: hidden;
    border: 2px solid #e5e7eb;
    background: #fff;
    cursor: pointer;
    flex-shrink: 0;
  }
  .thumbnail-list__item.syncro-thumb-active {
    border-color: ${accentColor};
  }
  .thumbnail-list__item img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .sc-rating {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 700;
    color: #111827;
    margin-bottom: 8px;
  }
  .sc-stars { color: #f59e0b; letter-spacing: 1px; font-size: 15px; }
  .sc-title {
    font-size: 28px;
    font-weight: 900;
    line-height: 1.12;
    margin: 0 0 12px;
    letter-spacing: -0.02em;
  }
  @media (min-width: 768px) {
    .sc-title { font-size: 34px; }
  }
  .sc-price-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 14px;
  }
  .sc-price {
    font-size: 28px;
    font-weight: 900;
    color: #111827;
  }
  .sc-compare {
    font-size: 17px;
    color: #9ca3af;
    text-decoration: line-through;
    font-weight: 600;
  }
  .badge {
    display: inline-block;
    background: ${accentColor};
    color: #ffffff;
    font-size: 11px;
    font-weight: 800;
    padding: 4px 10px;
    border-radius: 999px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .sc-desc {
    font-size: 15px;
    color: #4b5563;
    margin: 0 0 18px;
    line-height: 1.6;
  }
  .sc-bullets {
    list-style: none;
    padding: 0;
    margin: 0 0 20px;
    display: grid;
    gap: 8px;
  }
  .sc-bullets li {
    font-size: 14px;
    font-weight: 600;
    color: #1f2937;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .sc-bundles-title {
    font-size: 12px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #6b7280;
    margin: 0 0 10px;
  }
  .sc-bundles {
    display: grid;
    gap: 10px;
    margin-bottom: 18px;
  }
  .quantity-breaks__item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 13px 15px;
    border-radius: 14px;
    border: 2px solid #e5e7eb;
    background: #ffffff;
    cursor: pointer;
    transition: border-color 0.15s, background-color 0.15s;
  }
  .quantity-breaks__item.syncro-bundle-active,
  .quantity-breaks__item.selected {
    border-color: ${accentColor};
    background: #fff7ed;
  }
  .sc-bundle-left {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .sc-bundle-name {
    font-size: 14px;
    font-weight: 800;
    color: #111827;
  }
  .sc-bundle-sub {
    font-size: 12px;
    color: #059669;
    font-weight: 700;
  }
  .sc-bundle-price {
    font-size: 16px;
    font-weight: 900;
    color: #111827;
    white-space: nowrap;
  }
  .product-form__submit {
    width: 100%;
    border: none;
    border-radius: 14px;
    background: ${accentColor};
    color: #ffffff;
    font-size: 16px;
    font-weight: 900;
    padding: 16px 22px;
    cursor: pointer;
    letter-spacing: 0.03em;
    box-shadow: 0 12px 24px -8px rgba(17, 24, 39, 0.35);
    transition: transform 0.12s ease;
  }
  .product-form__submit:active { transform: scale(0.985); }
  .sc-trust-strip {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin-top: 14px;
    padding: 12px;
    border-radius: 14px;
    background: #f9fafb;
    border: 1px solid #f3f4f6;
    text-align: center;
    font-size: 11px;
    font-weight: 700;
    color: #374151;
  }
  .sc-section {
    max-width: 1080px;
    margin: 28px auto 0;
    padding: 28px 18px;
  }
  .sc-section-head {
    text-align: center;
    max-width: 640px;
    margin: 0 auto 22px;
  }
  .sc-section-head h2 {
    font-size: 24px;
    font-weight: 900;
    margin: 0 0 8px;
    line-height: 1.15;
  }
  .sc-section-head p {
    font-size: 14px;
    color: #6b7280;
    margin: 0;
  }
  .sc-cards-3 {
    display: grid;
    grid-template-columns: 1fr;
    gap: 14px;
  }
  @media (min-width: 768px) {
    .sc-cards-3 { grid-template-columns: repeat(3, 1fr); gap: 18px; }
  }
  .sc-card {
    border-radius: 18px;
    border: 1px solid #e5e7eb;
    padding: 20px;
    background: #ffffff;
  }
  .sc-card h3 {
    font-size: 16px;
    font-weight: 800;
    margin: 8px 0 6px;
  }
  .sc-card p {
    font-size: 13px;
    color: #4b5563;
    margin: 0;
    line-height: 1.55;
  }
  .sc-split {
    display: grid;
    grid-template-columns: 1fr;
    gap: 24px;
    align-items: center;
    background: #f8fafc;
    border-radius: 24px;
    padding: 22px;
    border: 1px solid #e2e8f0;
  }
  @media (min-width: 768px) {
    .sc-split { grid-template-columns: 1fr 1fr; padding: 34px; gap: 36px; }
  }
  .sc-split img {
    width: 100%;
    border-radius: 16px;
    object-fit: cover;
    aspect-ratio: 4 / 3;
    display: block;
  }
  .sc-faq details {
    border: 1px solid #e5e7eb;
    border-radius: 14px;
    padding: 14px 18px;
    margin-bottom: 10px;
    background: #ffffff;
  }
  .sc-faq summary {
    font-weight: 800;
    font-size: 14px;
    cursor: pointer;
    list-style: none;
  }
  .sc-faq details p {
    font-size: 13px;
    color: #4b5563;
    margin: 10px 0 0;
    line-height: 1.6;
  }
</style>
<style id="syncro-clone-theme"></style>
</head>
<body>
<main id="syncro-cloned-main">
  <section class="sc-container">
    <div class="sc-hero">
      <div>
        ${slidesHtml}
        ${thumbsHtml}
      </div>

      <div>
        <div class="sc-rating">
          <span class="sc-stars">★★★★★</span>
          <span>4.9/5 · +320 pedidos entregados</span>
        </div>

        <h1 class="sc-title">${safeTitle}</h1>

        <div class="sc-price-row">
          <span class="sc-price">$${effectivePrice.toFixed(2)}</span>
          <span class="sc-compare">$${compareAt.toFixed(2)}</span>
          <span class="badge">AHORRAS ${discountPct}% HOY</span>
        </div>

        <p class="sc-desc">${safeDesc}</p>

        <ul class="sc-bullets">
          <li>✓ Pagas en efectivo o transferencia solo al recibir</li>
          <li>✓ Despacho prioritario y confirmación directa</li>
          <li>✓ Calidad garantizada con soporte personalizado</li>
        </ul>

        <p class="sc-bundles-title">Elige tu oferta</p>
        <div class="sc-bundles">
          <div class="quantity-breaks__item syncro-bundle-active selected" data-quantity-break="1">
            <div class="sc-bundle-left">
              <input type="radio" name="pack" checked />
              <div>
                <div class="sc-bundle-name">Lleva 1 unidad</div>
                <div class="sc-bundle-sub">Envío rápido · Pago al recibir</div>
              </div>
            </div>
            <div class="sc-bundle-price">$${effectivePrice.toFixed(2)}</div>
          </div>

          <div class="quantity-breaks__item" data-quantity-break="2">
            <div class="sc-bundle-left">
              <input type="radio" name="pack" />
              <div>
                <div class="sc-bundle-name">Lleva 2 unidades · Más vendido</div>
                <div class="sc-bundle-sub">Ahorra 15% extra en este pack</div>
              </div>
            </div>
            <div class="sc-bundle-price">$${pack2Total}</div>
          </div>

          <div class="quantity-breaks__item" data-quantity-break="3">
            <div class="sc-bundle-left">
              <input type="radio" name="pack" />
              <div>
                <div class="sc-bundle-name">Lleva 3 unidades · Pack Familiar</div>
                <div class="sc-bundle-sub">Ahorra 25% extra hoy</div>
              </div>
            </div>
            <div class="sc-bundle-price">$${pack3Total}</div>
          </div>
        </div>

        <button type="button" class="product-form__submit">
          PEDIR AHORA · PAGO AL RECIBIR
        </button>

        <div class="sc-trust-strip">
          <div>🚚 Envío rápido</div>
          <div>💵 Pagas al recibir</div>
          <div>🛡️ Garantía directa</div>
        </div>
      </div>
    </div>
  </section>

  <section class="sc-section">
    <div class="sc-section-head">
      <h2>¿Por qué todos eligen ${safeTitle}?</h2>
      <p>Haz clic en cualquier tarjeta del constructor para personalizar tus beneficios y fotos.</p>
    </div>
    <div class="sc-cards-3">
      <div class="sc-card">
        <div style="font-size:22px;">⚡</div>
        <h3>Resultados desde el primer día</h3>
        <p>Práctico, resistente y diseñado para acompañarte en tu rutina diaria sin complicaciones.</p>
      </div>
      <div class="sc-card">
        <div style="font-size:22px;">📦</div>
        <h3>Entrega rápida sin riesgos</h3>
        <p>Pides en 30 segundos y cancelas únicamente cuando el repartidor te entrega en tus manos.</p>
      </div>
      <div class="sc-card">
        <div style="font-size:22px;">💎</div>
        <h3>Calidad comprobada</h3>
        <p>Cada unidad pasa revisión antes de salir y cuenta con garantía directa por defecto de fábrica.</p>
      </div>
    </div>
  </section>

  <section class="sc-section">
    <div class="sc-split">
      <img src="${secondImg}" alt="${safeTitle}" />
      <div>
        <h2 style="font-size:24px;font-weight:900;margin:0 0 10px;line-height:1.15;">Pensado para durar y lucir increíble</h2>
        <p style="font-size:14px;color:#4b5563;margin:0 0 16px;line-height:1.6;">
          Olvídate de pagar por adelantado o esperar semanas. Recibes atención directa y entrega prioritaria en tu ciudad.
        </p>
        <button type="button" class="product-form__submit" style="max-width:320px;">
          QUIERO EL MÍO HOY
        </button>
      </div>
    </div>
  </section>

  <section class="sc-section">
    <div class="sc-section-head">
      <h2>Opiniones reales de clientes</h2>
      <p>Edita o agrega más testimonios haciendo clic en cada reseña.</p>
    </div>
    <div class="sc-cards-3">
      <div class="sc-card">
        <div style="color:#f59e0b;font-size:13px;">★★★★★</div>
        <h3>Excelente calidad</h3>
        <p>“Llegó súper rápido y tal cual como en las fotos. Me encantó poder pagar al recibir.”</p>
        <p style="margin-top:8px;font-weight:700;font-size:12px;color:#111827;">Camila R. · Compra verificada</p>
      </div>
      <div class="sc-card">
        <div style="color:#f59e0b;font-size:13px;">★★★★★</div>
        <h3>Súper recomendado</h3>
        <p>“Pedí el pack de 2 con oferta y la atención por WhatsApp fue inmediata.”</p>
        <p style="margin-top:8px;font-weight:700;font-size:12px;color:#111827;">Andrés M. · Compra verificada</p>
      </div>
      <div class="sc-card">
        <div style="color:#f59e0b;font-size:13px;">★★★★★</div>
        <h3>Vale cada centavo</h3>
        <p>“Muy buen acabado y el repartidor fue muy puntual. Volvería a comprar.”</p>
        <p style="margin-top:8px;font-weight:700;font-size:12px;color:#111827;">Valeria P. · Compra verificada</p>
      </div>
    </div>
  </section>

  <section class="sc-section sc-faq">
    <div class="sc-section-head">
      <h2>Preguntas frecuentes</h2>
    </div>
    <details open>
      <summary>¿Cómo realizo el pago?</summary>
      <p>No necesitas tarjeta ni pagos por adelantado. Confirmas tu pedido aquí y pagas cuando lo recibes en tu dirección.</p>
    </details>
    <details>
      <summary>¿Cuánto tarda en llegar?</summary>
      <p>Despachamos con prioridad y coordinamos contigo la entrega directamente después de confirmar tu pedido.</p>
    </details>
    <details>
      <summary>¿Tiene garantía?</summary>
      <p>Sí, revisas tu producto al recibirlo y cuentas con garantía directa ante cualquier defecto de fábrica.</p>
    </details>
  </section>
</main>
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
  setTimeout(reportHeight, 200);
  setTimeout(reportHeight, 800);

  function bindGallery() {
    var mainSlides = Array.from(document.querySelectorAll('.product__media-item'));
    var thumbs = Array.from(document.querySelectorAll('.thumbnail-list__item'));
    thumbs.forEach(function(th, idx){
      if (th.dataset.syncroBound) return;
      th.dataset.syncroBound = '1';
      th.addEventListener('click', function(e){
        e.preventDefault();
        e.stopPropagation();
        mainSlides.forEach(function(s, si){
          s.style.display = si === idx ? '' : 'none';
          s.classList.toggle('is-active', si === idx);
        });
        thumbs.forEach(function(t){ t.classList.remove('syncro-thumb-active'); });
        th.classList.add('syncro-thumb-active');
        setTimeout(reportHeight, 80);
      }, true);
    });
  }
  bindGallery();

  document.addEventListener('click', function(e){
    var el = e.target;
    if (!el || !el.closest) return;
    if (el.closest('summary, details, .thumbnail-list__item')) return;

    var bundle = el.closest('.quantity-breaks__item, [data-quantity-break]');
    if (bundle) {
      var qAttr = bundle.getAttribute('data-quantity-break');
      var m = (bundle.textContent || '').match(/(?:lleva|pack|x)\\s*(\\d+)/i);
      selectedQty = Math.max(1, Math.min(20, parseInt(qAttr || (m && m[1]) || '1', 10) || 1));
      var parentGroup = bundle.parentElement;
      if (parentGroup) {
        parentGroup.querySelectorAll('.syncro-bundle-active, .selected').forEach(function(sib){
          sib.classList.remove('syncro-bundle-active', 'selected');
        });
        parentGroup.querySelectorAll('input[type="radio"]').forEach(function(r){ r.checked = false; });
      }
      bundle.classList.add('syncro-bundle-active', 'selected');
      var radio = bundle.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
      return;
    }

    var cta = el.closest('.product-form__submit, button[type="submit"], button.button, button.btn');
    if (cta) {
      e.preventDefault();
      e.stopPropagation();
      window.parent.postMessage({ type: 'syncro-clone-buy', quantity: selectedQty, variant: selectedVariant }, '*');
    }
  }, true);

  function applyImages(images) {
    if (!Array.isArray(images) || images.length === 0) return;
    var mainSlides = document.querySelectorAll('.product__media-item');
    mainSlides.forEach(function(slide, i){
      var img = slide.querySelector('img');
      if (i < images.length && img) {
        img.src = images[i];
        img.removeAttribute('srcset');
      }
    });
    var thumbs = document.querySelectorAll('.thumbnail-list__item');
    thumbs.forEach(function(th, i){
      var img = th.querySelector('img');
      if (i < images.length && img) {
        img.src = images[i];
        th.style.display = '';
      } else {
        th.style.display = 'none';
      }
    });
    setTimeout(reportHeight, 120);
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
          + '.product-form__submit, .badge { background-color: ' + ev.data.accentColor + ' !important; border-color: ' + ev.data.accentColor + ' !important; }\\n'
          + '.quantity-breaks__item.syncro-bundle-active, .thumbnail-list__item.syncro-thumb-active { border-color: ' + ev.data.accentColor + ' !important; }\\n';
      }
      el.textContent = css;
      setTimeout(reportHeight, 100);
    }
  });
})();
</script>
</body>
</html>`;
}
