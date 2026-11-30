"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { ShopifyCloneFrame } from "./shopify-clone-frame";
import { CheckoutForm } from "@/components/checkout/checkout-form";
import type { LandingFontStyle } from "@/lib/landing-blocks";
import type { PublicCheckout } from "@/lib/checkout-form";
import type { StorefrontVariant } from "@/lib/storefront";

type ShopifyFullPageCloneProps = {
  html: string;
  images?: string[];
  accentColor?: string;
  fontStyle?: LandingFontStyle;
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
 * Renders the exact cloned Shopify <main> (gallery, stars, price, bullets, variants,
 * quantity bundles, ADD TO CART button, and all rich sections) without Syncro cards or BCV rate.
 * Clicking ADD TO CART / COMPRAR AHORA opens Syncro Shop's native COD checkout modal.
 */
export function ShopifyFullPageClone({
  html,
  images,
  accentColor,
  fontStyle,
  productId,
  productName,
  productImage,
  variants,
  store,
  checkout,
  customer,
}: ShopifyFullPageCloneProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [selectedVariantNote, setSelectedVariantNote] = useState("");

  const primaryVariant = variants[0];
  const unitPrice = primaryVariant ? (primaryVariant.promoPrice ?? primaryVariant.price) : 0;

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
        image: (images && images[0]) || productImage || undefined,
        isWeighable: false,
      }
    : null;

  return (
    <div className="min-h-screen w-full bg-white">
      <ShopifyCloneFrame
        html={html}
        images={images}
        accentColor={accentColor}
        fontStyle={fontStyle}
        fullWidth
        onBuyClick={handleBuyClick}
      />

      {checkout && buyNowLine && sheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/55 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Completar pedido"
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
              config={checkout.form}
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
