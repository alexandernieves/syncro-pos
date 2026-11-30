import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

export type ImportedProductPreview = {
  sourceName: string;
  sourceUrl: string;
  blocked?: boolean;
  blockHint?: string;
  title: string;
  description: string;
  images: string[];
  rating: { average: number; count: number } | null;
  badges: string[];
  specifications: { label: string; value: string }[];
  reviews: { name: string; text: string; rating: number }[];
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

function extractFromHtml(html: string, baseUrl: URL) {
  const images = new Set<string>();
  let title = '';
  let description = '';
  let rating: { average: number; count: number } | null = null;
  const reviews: { name: string; text: string; rating: number }[] = [];
  const badges: string[] = [];

  // 1. Parse JSON-LD Product schema (most reliable on Shopify, Amazon, MercadoLibre, WooCommerce)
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
          if (abs) images.add(abs);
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
        for (const r of revs.slice(0, 6)) {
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
      // Ignore malformed JSON-LD blocks
    }
  }

  // 2. OpenGraph / Meta tags fallback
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
    if (abs) images.add(abs);
  }

  // 3. Extract additional product images from <img> tags (skip tiny icons/sprites/svgs)
  const imgMatches = html.matchAll(/<img[^>]+(?:data-old-hires|data-src|src)=["']([^"']+)["'][^>]*>/gi);
  for (const m of imgMatches) {
    const src = m[1];
    if (/\.svg(\?|$)|sprite|logo|icon|avatar|pixel|blank|spinner|flag|badge|1x1/i.test(src)) continue;
    const abs = absolutizeUrl(src, baseUrl);
    if (abs && /\.(jpe?g|png|webp)(\?|$)|images-amazon|alicdn|shein|mlstatic|shopify|cdn/i.test(abs)) {
      images.add(abs);
      if (images.size >= 10) break;
    }
  }

  // 4. Clean visible text snippet for AI enrichment
  const bodyText = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  ).slice(0, 6500);

  const looksBlocked =
    /captcha|robot check|verify you are human|access denied|cf-challenge|are you a robot|punish\?x5secdata/i.test(
      html.slice(0, 25_000),
    ) && !title && images.size === 0;

  return {
    title,
    description,
    images: [...images].slice(0, 8),
    rating,
    reviews,
    badges: [...new Set(badges)],
    bodyText,
    looksBlocked,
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
      rating: null as { average: number; count: number } | null,
      reviews: [] as { name: string; text: string; rating: number }[],
      badges: [] as string[],
      bodyText: rawText,
      looksBlocked: false,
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
          signal: AbortSignal.timeout(14_000),
        });
        if (res.ok) {
          html = (await res.text()).slice(0, 500_000);
        }
      } catch (err) {
        this.logger.warn(`Fetch directo falló para ${sourceName}: ${err instanceof Error ? err.message : 'err'}`);
      }

      if (html) {
        extracted = extractFromHtml(html, parsedUrl);
      } else {
        extracted.looksBlocked = true;
      }

      // If blocked or empty, return clean fallback instruction (never bypass CAPTCHAs)
      if ((extracted.looksBlocked || (!extracted.title && !extracted.description && extracted.images.length === 0)) && !rawText) {
        return {
          sourceName,
          sourceUrl: parsedUrl.toString(),
          blocked: true,
          blockHint: `${sourceName} activó protección anti-bot en este enlace. Abre el producto en tu navegador, copia su descripción/reseñas y pégalo aquí abajo para que la IA arme tu ficha completa al instante.`,
          title: fallbackName || 'Producto importado',
          description: '',
          images: [],
          rating: null,
          badges: [],
          specifications: [],
          reviews: [],
          landingBlocks: [],
        };
      }
    }

    // Enrich & structure into high-converting Spanish Shopify COD content via OpenRouter AI
    const enriched = await this.enrichWithAi({
      sourceName,
      fallbackName,
      title: extracted.title,
      description: extracted.description,
      bodyText: rawText || extracted.bodyText,
      images: extracted.images,
      rating: extracted.rating,
      reviews: extracted.reviews,
      badges: extracted.badges,
    });

    return {
      sourceName,
      sourceUrl: parsedUrl?.toString() ?? '',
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
    rating: { average: number; count: number } | null;
    reviews: { name: string; text: string; rating: number }[];
    badges: string[];
  }): Promise<Omit<ImportedProductPreview, 'sourceName' | 'sourceUrl'>> {
    const key = process.env.OPENROUTER_API_KEY;
    const defaultResult = () => {
      const desc = data.description || data.bodyText.slice(0, 500) || `Descubre ${data.title || data.fallbackName}, disponible con pago al recibir.`;
      const blocks: Record<string, any>[] = [
        {
          id: randomUUID().slice(0, 8),
          type: 'trust',
          items: [
            { icon: 'cash', title: 'Pagas al recibir', text: 'Sin tarjeta ni adelantos.' },
            { icon: 'truck', title: 'Envío rápido', text: 'Delivery o retiro en tienda.' },
            { icon: 'shield', title: 'Compra verificada', text: 'Confirmamos tu pedido por llamada o WhatsApp.' },
          ],
        },
      ];
      if (data.reviews.length > 0) {
        blocks.unshift({
          id: randomUUID().slice(0, 8),
          type: 'testimonials',
          title: 'Opiniones de compradores',
          items: data.reviews.slice(0, 4),
        });
      }
      return {
        title: data.title || data.fallbackName || 'Producto',
        description: desc,
        images: data.images.slice(0, 5),
        rating: data.rating,
        badges: data.badges,
        specifications: [],
        reviews: data.reviews.slice(0, 5),
        landingBlocks: blocks,
      };
    };

    if (!key) return defaultResult();

    try {
      const prompt = `Eres un experto en e-commerce estilo Shopify COD (pago contra entrega) en español latinoamericano.
Recibes datos reales extraídos de una ficha de producto en "${data.sourceName}".
Genera un JSON ESTRICTO (sin markdown) para convertir esta ficha en una página de venta de altísima conversión en español natural y persuasivo:
{
  "title": "Nombre atractivo y claro en español (máx 80 caracteres)",
  "description": "Descripción vendedora en español de 2 a 3 párrafos cortos enfocados en beneficios reales del producto.",
  "badges": ["Hasta 2 etiquetas cortas basadas en los datos, ej: Más valorado, En oferta, Alta demanda"],
  "specifications": [{"label": "Característica", "value": "Valor"}],
  "benefits": [{"title": "Beneficio corto", "text": "Explicación breve de 1 línea"}],
  "faq": [{"question": "Pregunta frecuente de comprador", "answer": "Respuesta clara y tranquilizadora"}],
  "reviews": [{"name": "Nombre", "text": "Reseña en español", "rating": 5}]
}
Reglas:
- Traduce todo al español natural.
- Usa las reseñas reales extraídas si existen (traducidas al español); si no había reseñas en el texto fuente, devuelve "reviews": [] (NO inventes reseñas falsas).
- Máximo 6 especificaciones, 4 beneficios y 3 preguntas frecuentes.
- No inventes precios ni garantías que no estén en el texto.`;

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
                textoPagina: data.bodyText.slice(0, 5000),
              }),
            },
          ],
          response_format: { type: 'json_object' },
          max_tokens: 2200,
        }),
        signal: AbortSignal.timeout(35_000),
      });

      if (!res.ok) return defaultResult();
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

      const reviews =
        Array.isArray(ai.reviews) && ai.reviews.length > 0
          ? ai.reviews
              .map((r: any) => ({
                name: String(r?.name ?? 'Cliente verificado').trim().slice(0, 50),
                text: String(r?.text ?? '').trim().slice(0, 260),
                rating: Math.max(1, Math.min(5, Math.round(Number(r?.rating ?? 5) || 5))),
              }))
              .filter((r: any) => r.text)
              .slice(0, 5)
          : data.reviews.slice(0, 5);

      const badges = Array.isArray(ai.badges)
        ? [...new Set([...data.badges, ...ai.badges.map((b: any) => String(b).trim().slice(0, 30)).filter(Boolean)])].slice(0, 3)
        : data.badges;

      const landingBlocks: Record<string, any>[] = [];
      if (benefits.length > 0) {
        landingBlocks.push({
          id: randomUUID().slice(0, 8),
          type: 'benefits',
          title: '¿Por qué te va a encantar?',
          items: benefits,
        });
      }
      if (data.images.length >= 2 && ai.description) {
        landingBlocks.push({
          id: randomUUID().slice(0, 8),
          type: 'imageText',
          url: data.images[1],
          title: 'Diseñado para el día a día',
          body: String(ai.description).split('\n')[0].slice(0, 320),
          imageSide: 'left',
        });
      }
      if (reviews.length > 0) {
        landingBlocks.push({
          id: randomUUID().slice(0, 8),
          type: 'testimonials',
          title: data.rating
            ? `Valorado ★ ${data.rating.average.toFixed(1)} (${data.rating.count} opiniones)`
            : 'Lo que dicen quienes ya lo tienen',
          items: reviews,
        });
      }
      if (faq.length > 0) {
        landingBlocks.push({
          id: randomUUID().slice(0, 8),
          type: 'faq',
          title: 'Preguntas frecuentes',
          items: faq,
        });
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
        images: data.images.slice(0, 8),
        rating: data.rating,
        badges,
        specifications: specs,
        reviews,
        landingBlocks,
      };
    } catch (err) {
      this.logger.warn(`AI enrich fallback: ${err instanceof Error ? err.message : 'err'}`);
      return defaultResult();
    }
  }

  async applyImportAndPublish(
    businessId: string,
    productId: string,
    branchId: string | undefined,
    payload: {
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

    const safeImages = Array.isArray(payload.images)
      ? payload.images
          .map((u) => String(u ?? '').trim())
          .filter((u) => /^https?:\/\//i.test(u) || u.startsWith('/'))
          .slice(0, 5)
      : [];

    const safeSpecs = Array.isArray(payload.specifications)
      ? payload.specifications
          .map((s) => ({ label: String(s?.label ?? '').trim().slice(0, 80), value: String(s?.value ?? '').trim().slice(0, 200) }))
          .filter((s) => s.label && s.value)
          .slice(0, 15)
      : undefined;

    const safeBlocks = Array.isArray(payload.landingBlocks) ? payload.landingBlocks.slice(0, 12) : undefined;
    const shouldPublish = payload.publish !== false;

    const updated = await this.prisma.$transaction(async (tx) => {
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

    return updated;
  }
}
