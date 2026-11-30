"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { ShopifyCloneFrame } from "./shopify-clone-frame";
import { CheckoutForm } from "@/components/checkout/checkout-form";
import type {
  LandingFontStyle,
  ShopifyOrderModalConfig,
  ShopifyStickyBarConfig,
} from "@/lib/landing-blocks";
import type { PublicCheckout } from "@/lib/checkout-form";
import type { StorefrontVariant } from "@/lib/storefront";
import { formatUSD } from "@/lib/format";

type ShopifyFullPageCloneProps = {
  html: string;
  images?: string[];
  accentColor?: string;
  fontStyle?: LandingFontStyle;
  orderModal?: ShopifyOrderModalConfig;
  stickyBar?: ShopifyStickyBarConfig;
  productId: string;
  productName: string;
  productImage: string | null;
  variants: StorefrontVariant[];
  store: {
    businessId: string;
    name: string;
  };
  checkout: PublicCheckout | null;
  customer: { name: string; email: string; phone: string | null } | null;
};

/**
 * Full-page Shopify clone experience between Syncro Shop's Header and Footer.
 * Includes a slim sticky bottom CTA bar on scroll and an editable COD checkout modal.
 */
export function ShopifyFullPageClone({
  html,
  images,
  accentColor,
  fontStyle,
  orderModal,
  stickyBar,
  productId,
  productName,
  productImage,
  variants,
  store,
  checkout,
  customer,
}: ShopifyFullPageCloneProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [showSticky, setShowSticky] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [selectedVariantNote, setSelectedVariantNote] = useState("");

  useEffect(() => {
    const onScroll = () => setShowSticky(window.scrollY > 380);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const primaryVariant = variants[0];
  const unitPrice = primaryVariant ? (primaryVariant.promoPrice ?? primaryVariant.price) : 0;
  const thumb = (images && images[0]) || productImage || undefined;

  const handleBuyClick = ({ quantity: qty, variant }: { quantity: number; variant: string }) => {
    setQuantity(Math.max(1, qty));
    setSelectedVariantNote(variant);
    setSheetOpen(true);
  };

  const buyNowLine = primaryVariant
    ? {
        variantId: primaryVariant.id,
        productId,
        name: selectedVariantNote ? `${productName} (${selectedVariantNote})` : productName,
        variantName: selectedVariantNote || primaryVariant.name,
        price: unitPrice,
        quantity,
        image: thumb,
        isWeighable: false,
      }
    : null;

  const customizedFormConfig = useMemo(() => {
    if (!checkout) return null;
    return {
      ...checkout.form,
      ...(orderModal?.title ? { title: orderModal.title } : {}),
      ...(orderModal?.subtitle ? { subtitle: orderModal.subtitle } : {}),
      ...(orderModal?.buttonLabel ? { submitLabel: orderModal.buttonLabel } : {}),
      ...(orderModal?.buttonColor ? { submitColor: orderModal.buttonColor } : {}),
    };
  }, [checkout, orderModal]);

  const stickyEnabled = stickyBar?.enabled !== false;
  const stickyColor = stickyBar?.buttonColor || orderModal?.buttonColor || "#111827";
  const stickyLabel = stickyBar?.buttonLabel || "COMPRAR AHORA";
  const stickyAnim = stickyBar?.animation || "shine";

  return (
    <div className="min-h-screen w-full bg-white pb-20">
      <ShopifyCloneFrame
        html={html}
        images={images}
        accentColor={accentColor}
        fontStyle={fontStyle}
        fullWidth
        onBuyClick={handleBuyClick}
      />

      {/* Slim Sticky Bottom Footer CTA Bar on scroll */}
      {stickyEnabled && showSticky && !sheetOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-ink-200/90 bg-white/95 px-4 py-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur-md">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {thumb && (
                <img src={thumb} alt={productName} className="h-10 w-10 shrink-0 rounded-xl border border-ink-200 object-cover" />
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-extrabold text-ink-900 sm:text-sm">{productName}</p>
                <p className="text-xs font-bold text-emerald-700">{formatUSD(unitPrice)} · Pagas al recibir</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              style={{ backgroundColor: stickyColor }}
              className={`shrink-0 rounded-xl px-5 py-2.5 text-xs font-extrabold uppercase tracking-wide text-white shadow-md transition active:scale-[0.98] ${
                stickyAnim === "shine"
                  ? "ss-anim-shine"
                  : stickyAnim === "pulse"
                    ? "animate-pulse"
                    : stickyAnim === "bounce"
                      ? "animate-bounce"
                      : ""
              }`}
            >
              {stickyLabel}
            </button>
          </div>
        </div>
      )}

      {checkout && customizedFormConfig && buyNowLine && sheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/55 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={customizedFormConfig.title || "Completar pedido"}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-ink-200 sm:hidden" />
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              aria-label="Cerrar"
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-ink-100 text-ink-700 hover:bg-ink-200"
            >
              <X className="h-4 w-4" />
            </button>
            <CheckoutForm
              key={`${primaryVariant.id}-${selectedVariantNote}-${quantity}`}
              businessId={store.businessId}
              storeName={store.name}
              config={customizedFormConfig}
              delivery={checkout.delivery}
              lines={[buyNowLine]}
              source="buy_now"
              exchangeRate={0}
              onQuantityChange={(q) => setQuantity(Math.max(1, Math.min(Math.round(q), Math.max(1, primaryVariant.stock || 99))))}
              maxQuantity={Math.max(1, primaryVariant.stock || 99)}
              initialValues={
                customer
                  ? { name: customer.name, email: customer.email, ...(customer.phone ? { phone: customer.phone } : {}) }
                  : undefined
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
