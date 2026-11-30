/**
 * Landing page blocks stored in Product.landingBlocks (JSON array).
 * The POS editor (syncro-pos/frontend/components/syncro-shop/landing-blocks-editor.tsx)
 * writes this same shape; keep both in sync.
 */
export type LandingFontStyle = "modern" | "editorial" | "bold" | "minimal";

export type ShopifyOrderModalConfig = {
  title?: string;
  subtitle?: string;
  buttonLabel?: string;
  buttonColor?: string;
};

export type ShopifyStickyBarConfig = {
  enabled?: boolean;
  buttonLabel?: string;
  buttonColor?: string;
  animation?: "none" | "shine" | "pulse" | "shake" | "bounce";
};

export type LandingBlock =
  | { id: string; type: "theme"; accentColor: string; fontStyle: LandingFontStyle }
  | {
      id: string;
      type: "shopifyClone";
      html: string;
      sourceUrl?: string;
      images?: string[];
      accentColor?: string;
      fontStyle?: LandingFontStyle;
      orderModal?: ShopifyOrderModalConfig;
      stickyBar?: ShopifyStickyBarConfig;
    }
  | { id: string; type: "image"; url: string; caption?: string }
  | { id: string; type: "video"; url: string; caption?: string }
  | { id: string; type: "text"; title?: string; body: string }
  | { id: string; type: "imageText"; url: string; title?: string; body: string; imageSide?: "left" | "right" }
  | { id: string; type: "benefits"; title?: string; items: { title: string; text?: string }[] }
  | { id: string; type: "slider"; title?: string; subtitle?: string; items: { title: string; text?: string; url?: string }[] }
  | { id: string; type: "comparison"; title?: string; usLabel?: string; othersLabel?: string; rows: { feature: string; us: boolean; others: boolean }[] }
  | { id: string; type: "stats"; title?: string; subtitle?: string; items: { percent: number; label: string }[] }
  | { id: string; type: "beforeAfter"; before: string; after: string; caption?: string }
  | { id: string; type: "faq"; title?: string; items: { question: string; answer: string }[] }
  | { id: string; type: "testimonials"; title?: string; items: { name: string; text: string; rating?: number }[] }
  | { id: string; type: "cta"; title: string; text?: string; buttonLabel?: string }
  | { id: string; type: "hero"; url: string; title: string; text?: string; buttonLabel?: string }
  | { id: string; type: "steps"; title?: string; items: { title: string; text?: string; url?: string }[] }
  | { id: string; type: "trust"; items: { icon: TrustIcon; title: string; text?: string }[] };

export type TrustIcon = "cash" | "truck" | "shield" | "return" | "star" | "clock";

const TYPES = new Set([
  "theme",
  "shopifyClone",
  "image",
  "video",
  "text",
  "imageText",
  "benefits",
  "slider",
  "comparison",
  "stats",
  "beforeAfter",
  "faq",
  "testimonials",
  "cta",
  "hero",
  "steps",
  "trust",
]);

/** Drops malformed blocks so a bad save never breaks the product page. */
export function parseLandingBlocks(value: unknown): LandingBlock[] {
  if (!Array.isArray(value)) return [];
  return value.filter((raw: unknown) => {
    if (!raw || typeof raw !== "object") return false;
    const b = raw as Record<string, unknown>;
    if (typeof b.type !== "string" || !TYPES.has(b.type)) return false;
    switch (b.type) {
      case "theme":
        return typeof b.accentColor === "string" && /^#[0-9a-f]{6}$/i.test(b.accentColor);
      case "shopifyClone":
        return typeof b.html === "string" && (b.html as string).length > 50;
      case "image":
      case "video":
        return typeof b.url === "string" && b.url.length > 0;
      case "text":
        return typeof b.body === "string" && (b.body as string).trim().length > 0;
      case "imageText":
        return typeof b.url === "string" && typeof b.body === "string";
      case "hero":
        return typeof b.url === "string" && typeof b.title === "string" && (b.title as string).trim().length > 0;
      case "benefits":
      case "slider":
      case "stats":
      case "faq":
      case "testimonials":
      case "steps":
      case "trust":
        return Array.isArray(b.items) && b.items.length > 0;
      case "comparison":
        return Array.isArray(b.rows) && b.rows.length > 0;
      case "beforeAfter":
        return typeof b.before === "string" && typeof b.after === "string";
      case "cta":
        return typeof b.title === "string" && (b.title as string).trim().length > 0;
    }
    return false;
  }) as LandingBlock[];
}

/** YouTube/Vimeo URL → embeddable URL, or null for direct video files and GIFs. */
export function videoEmbedUrl(url: string): string | null {
  const youtube = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  if (youtube) return `https://www.youtube-nocookie.com/embed/${youtube[1]}`;
  const vimeo = url.match(/vimeo\.com\/(\d+)/);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`;
  return null;
}
