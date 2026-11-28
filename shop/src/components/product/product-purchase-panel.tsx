"use client";

import { useMemo, useState } from "react";
import { Check, Minus, Plus, ShoppingCart, Star } from "lucide-react";
import { useCart } from "@/context/cart-context";
import { formatBs, formatQuantity, formatUSD } from "@/lib/format";
import type { StorefrontVariant } from "@/lib/storefront";
import type { PublicCheckout } from "@/lib/checkout-form";
import { CheckoutForm } from "@/components/checkout/checkout-form";
import { Modal } from "@/components/ui/modal";
import { BuyButton, UrgencyBadge } from "@/components/checkout/buy-button";

type ProductPurchasePanelProps = {
  productId: string;
  name: string;
  category: string | null;
  image: string | null;
  isWeighable: boolean;
  variants: StorefrontVariant[];
  rating: { average: number; count: number };
  store: { businessId: string; name: string; showBolivares: boolean; exchangeRate: number };
  /** Merchant purchase form; null hides "buy now" (store unavailable). */
  checkout: PublicCheckout | null;
  /** Signed-in customer, to prefill the purchase form. */
  customer?: { name: string; email: string; phone: string | null } | null;
};

const LOW_STOCK = 5;

export function ProductPurchasePanel({ productId, name, category, image, isWeighable, variants, rating, store, checkout, customer }: ProductPurchasePanelProps) {
  const { addItem, getItemQuantity } = useCart();
  const firstAvailable = variants.find((v) => v.stock > 0) ?? variants[0];
  const [variantId, setVariantId] = useState(firstAvailable.id);
  const variant = variants.find((v) => v.id === variantId) ?? firstAvailable;
  const step = isWeighable ? 0.5 : 1;
  const minQuantity = isWeighable ? 0.5 : 1;
  const [quantity, setQuantity] = useState(minQuantity);
  const [justAdded, setJustAdded] = useState(false);
  const [buyNowOpen, setBuyNowOpen] = useState(false);

  const inCart = getItemQuantity(variant.id);
  const available = Math.max(0, variant.stock - inCart);
  const soldOut = variant.stock <= 0;
  const unitPrice = variant.promoPrice ?? variant.price;
  // A rate of 1 is the unset default, not a real BCV rate.
  const showBs = store.showBolivares && store.exchangeRate > 1;

  const availability = useMemo(() => {
    if (soldOut) return { label: "Agotado", className: "bg-red-50 text-red-700 border-red-200" };
    if (variant.stock <= LOW_STOCK) return { label: `¡Quedan pocas unidades! (${formatQuantity(variant.stock, isWeighable)})`, className: "bg-amber-50 text-amber-700 border-amber-200" };
    return { label: "Disponible", className: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  }, [soldOut, variant.stock, isWeighable]);

  const changeQuantity = (next: number) => {
    const rounded = Math.round(next * 100) / 100;
    setQuantity(Math.max(minQuantity, Math.min(rounded, Math.max(minQuantity, available))));
  };

  const selectVariant = (id: string) => {
    setVariantId(id);
    setQuantity(minQuantity);
  };

  const handleAdd = () => {
    if (soldOut || quantity > available) return;
    addItem({
      id: variant.id,
      productId,
      variantId: variant.id,
      variantName: variants.length > 1 ? variant.name : undefined,
      title: name,
      price: unitPrice,
      image: image ?? undefined,
      businessId: store.businessId,
      storeName: store.name,
      maxQuantity: variant.stock,
      isWeighable,
      quantity,
    });
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1800);
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        {category && <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">{category}</p>}
        <h1 className="text-2xl font-bold leading-tight text-ink-900 md:text-3xl">{name}</h1>
        <p className="text-sm text-ink-600">
          Vendido por <span className="font-semibold text-ink-800">{store.name}</span>
        </p>
        {rating.count > 0 && (
          <a href="#resenas" className="flex w-fit items-center gap-1.5 text-sm hover:underline">
            <div className="flex">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} className={`h-4 w-4 ${n <= Math.round(rating.average) ? "fill-amber-400 text-amber-400" : "text-ink-300"}`} />
              ))}
            </div>
            <span className="font-semibold text-ink-800">{rating.average.toFixed(1)}</span>
            <span className="text-ink-500">({rating.count} {rating.count === 1 ? "reseña" : "reseñas"})</span>
          </a>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-baseline gap-3">
          <span className="text-3xl font-bold text-ink-900">{formatUSD(unitPrice)}</span>
          {isWeighable && <span className="text-sm text-ink-500">por kg</span>}
          {variant.promoPrice && <span className="text-lg text-ink-400 line-through">{formatUSD(variant.price)}</span>}
          {variant.promoPrice && (
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-700">
              -{Math.round((1 - variant.promoPrice / variant.price) * 100)}%
            </span>
          )}
        </div>
        <p className="text-sm text-ink-500">
          IVA incluido{showBs ? ` · ${formatBs(unitPrice, store.exchangeRate)} a tasa BCV` : ""}
        </p>
      </div>

      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${availability.className}`}>
        {availability.label}
      </span>

      {variants.length > 1 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink-800">
            Presentación: <span className="font-normal text-ink-600">{variant.name}</span>
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Presentación">
            {variants.map((v) => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={v.id === variant.id}
                onClick={() => selectVariant(v.id)}
                className={`rounded-xl border px-4 py-2 text-sm font-medium transition-all ${
                  v.id === variant.id
                    ? "border-brand-500 bg-brand-50 text-brand-700 ring-2 ring-brand-500/20"
                    : v.stock <= 0
                      ? "border-ink-200 text-ink-400 line-through"
                      : "border-ink-300 text-ink-700 hover:border-ink-500"
                }`}
              >
                {v.name}
                <span className="ml-2 text-xs text-ink-500 no-underline">{formatUSD(v.promoPrice ?? v.price)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {!soldOut && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink-800">Cantidad{isWeighable ? " (kg)" : ""}</p>
          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-full border border-ink-300">
              <button type="button" onClick={() => changeQuantity(quantity - step)} disabled={quantity <= minQuantity} aria-label="Menos" className="p-3 text-ink-700 disabled:text-ink-300">
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="number"
                inputMode="decimal"
                min={minQuantity}
                max={available}
                step={step}
                value={quantity}
                onChange={(e) => changeQuantity(Number(e.target.value) || minQuantity)}
                aria-label="Cantidad"
                className="w-14 bg-transparent text-center text-base font-semibold text-ink-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              />
              <button type="button" onClick={() => changeQuantity(quantity + step)} disabled={quantity + step > available} aria-label="Más" className="p-3 text-ink-700 disabled:text-ink-300">
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <span className="text-sm text-ink-500">
              Total: <span className="font-semibold text-ink-800">{formatUSD(unitPrice * quantity)}</span>
            </span>
          </div>
          {inCart > 0 && <p className="text-xs text-ink-500">Ya tienes {formatQuantity(inCart, isWeighable)} en el carrito.</p>}
        </div>
      )}

      <div className="space-y-3">
        <button
          type="button"
          onClick={handleAdd}
          disabled={soldOut || available < minQuantity}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand-500 px-6 py-3.5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-brand-600 disabled:cursor-not-allowed disabled:bg-ink-300"
        >
          {justAdded ? <Check className="h-5 w-5" /> : <ShoppingCart className="h-5 w-5" />}
          {soldOut ? "Agotado" : available < minQuantity ? "Ya tienes todo el stock en el carrito" : justAdded ? "Agregado al carrito" : "Agregar al carrito"}
        </button>
        {checkout && !soldOut && checkout.form.mode === "modal" && (
          <div className="space-y-2">
            <UrgencyBadge text={checkout.form.urgencyText} />
            <BuyButton config={checkout.form} onClick={() => setBuyNowOpen(true)}>{checkout.form.buttonLabel}</BuyButton>
            {checkout.form.buttonSubtext && <p className="text-center text-xs text-ink-500">{checkout.form.buttonSubtext}</p>}
          </div>
        )}
      </div>

      {checkout && !soldOut && (() => {
        const buyNowLine = {
          productId,
          variantId: variant.id,
          name,
          variantName: variants.length > 1 ? variant.name : undefined,
          image: image ?? undefined,
          price: unitPrice,
          quantity,
          isWeighable,
        };
        const form = (
          <CheckoutForm
            key={variant.id}
            businessId={store.businessId}
            storeName={store.name}
            config={checkout.form}
            delivery={checkout.delivery}
            lines={[buyNowLine]}
            source="buy_now"
            exchangeRate={showBs ? store.exchangeRate : 0}
            onQuantityChange={(q) => setQuantity(Math.max(minQuantity, Math.min(Math.round(q * 100) / 100, variant.stock)))}
            maxQuantity={variant.stock}
            initialValues={customer ? { name: customer.name, email: customer.email, ...(customer.phone ? { phone: customer.phone } : {}) } : undefined}
          />
        );
        return checkout.form.mode === "embedded" ? (
          <div id="comprar" className="scroll-mt-28 border-t border-ink-200 pt-6">{form}</div>
        ) : (
          <Modal open={buyNowOpen} onClose={() => setBuyNowOpen(false)} label={checkout.form.title}>{form}</Modal>
        );
      })()}

      {checkout && !soldOut && checkout.form.stickyMobileButton && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-ink-200 bg-surface/95 px-4 py-3 backdrop-blur md:hidden">
          <div className="min-w-0 flex-1">
            <p className="line-clamp-1 text-xs text-ink-500">{name}</p>
            <p className="text-lg font-bold text-ink-900">{formatUSD(unitPrice)}</p>
          </div>
          <BuyButton
            compact
            config={checkout.form}
            onClick={() => (checkout.form.mode === "modal" ? setBuyNowOpen(true) : document.getElementById("comprar")?.scrollIntoView({ behavior: "smooth" }))}
          >
            {checkout.form.buttonLabel}
          </BuyButton>
        </div>
      )}
    </div>
  );
}
