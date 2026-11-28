import type { PublicCheckout } from "@/lib/checkout-form";

/** POS backend base URL. Only used from the Syncro Shop server, never from the browser. */
export const POS_API_URL = (process.env.POS_API_URL || "http://localhost:9100").replace(/\/$/, "");

export type ShopAdBanner = {
  id: "hero-left" | "center-top" | "center-bottom-left" | "center-bottom-right" | "right-tall";
  slotLabel: string;
  visible: boolean;
  eyebrow: string;
  title: string;
  ctaLabel: string;
  ctaStyle: "pill" | "link";
  href: string;
  badgeText: string;
  badgeColor: string;
  imageUrl: string;
  imageOpacity: number;
  bgColor: string;
  gradientEnabled: boolean;
  gradientDirection: "to-b" | "to-t" | "to-r" | "to-l" | "radial";
  gradientColor: string;
  gradientStrength: number;
  fontFamily: "sans" | "serif" | "display" | "mono" | "rounded" | "italic";
  titleSize: "sm" | "md" | "lg" | "xl";
  textColor: string;
  textAlign: "left" | "center" | "right";
  verticalAlign: "top" | "center" | "bottom";
};

export type ShopAdsConfig = {
  enabled: boolean;
  cards: ShopAdBanner[];
};

/** The merchant's purchase form and delivery options, or null if the store is not available. */
export async function getPublicCheckout(businessId: string): Promise<PublicCheckout | null> {
  try {
    const res = await fetch(`${POS_API_URL}/storefront/public/checkout/${encodeURIComponent(businessId)}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as PublicCheckout;
  } catch {
    return null;
  }
}

/** Public Syncro Shop Bento Ads configured in Syncro Central. */
export async function getPublicAds(): Promise<ShopAdsConfig | null> {
  try {
    const res = await fetch(`${POS_API_URL}/storefront/public/ads`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as ShopAdsConfig;
  } catch {
    return null;
  }
}
