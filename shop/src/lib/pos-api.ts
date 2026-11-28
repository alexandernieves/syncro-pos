import type { PublicCheckout } from "@/lib/checkout-form";

/** POS backend base URL. Only used from the Syncro Shop server, never from the browser. */
export const POS_API_URL = (process.env.POS_API_URL || "http://localhost:9100").replace(/\/$/, "");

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
