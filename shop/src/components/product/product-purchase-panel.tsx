"use client";

import { useMemo, useState } from "react";
import {
  Check,
  Flame,
  Minus,
  PhoneCall,
  Plus,
  ShieldCheck,
  ShoppingCart,
  Star,
  Truck,
  X,
} from "lucide-react";
import { useCart } from "@/context/cart-context";
import { formatBs, formatQuantity, formatUSD } from "@/lib/format";
import type { StorefrontVariant } from "@/lib/storefront";
import type { PublicCheckout } from "@/lib/checkout-form";
import { CheckoutForm } from "@/components/checkout/checkout-form";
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
  checkout: PublicCheckout | null;
  customer?: { name: string; email: string; phone: string | null } | null;
};

const LOW_STOCK = 8;

export function ProductPurchasePanel({
  productId,
  name,
  category,
  image,
  isWeighable,
  variants,
  rating,
  store,
  checkout,
  customer,
}: ProductPurchasePanelProps) {
  const { addItem, getItemQuantity } = useCart();
  const firstAvailable = variants.find((v) => v.stock > 0) ?? variants[0];
  const [variantId, setVariantId] = useState(firstAvailable.id);
  const variant = variants.find((v) => v.id === variantId) ?? firstAvailable;
  const step = isWeighable ? 0.5 : 1;
  const minQuantity = isWeighable ? 0.5 : 1;
  const [quantity, setQuantity] = useState(minQuantity);
  const [justAdded, setJustAdded] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const inCart = getItemQuantity(variant.id);
  const available = Math.max(0, variant.stock - inCart);
  const soldOut = variant.stock <= 0;
  const unitPrice = variant.promoPrice ?? variant.price;
  const showBs = store.showBolivares && store.exchangeRate > 1;
  const savingsPerUnit = variant.promoPrice ? Math.max(0, variant.price - variant.promoPrice) : 0;
  const discountPct = variant.promoPrice && variant.price > 0 ? Math.round((1 - variant.promoPrice / variant.price) * 100) : 0;

  const showPackCards = !soldOut && !isWeighable && variant.stock >= 2;

  const availability = useMemo(() => {
    if (soldOut) return { label: "Agotado temporalmente", className: "bg-red-50 text-red-700 border-red-200", hot: false };
    if (variant.stock <= LOW_STOCK) {
      return {
        label: `¡Últimas ${formatQuantity(variant.stock, isWeighable)} disponibles!`,
        className: "bg-amber-50 text-amber-800 border-amber-200",
        hot: true,
      };
    }
    return { label: "En stock · Despacho inmediato", className: "bg-emerald-50 text-emerald-700 border-emerald-200", hot: false };
  }, [soldOut, variant.stock, isWeighable]);

  const changeQuantity = (next: number) => {
    const rounded = Math.round(next * 100) / 100;
    setQuantity(Math.max(minQuantity, Math.min(rounded, Math.max(minQuantity, variant.stock))));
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

  const openOrderFlow = () => {
    if (checkout?.form.mode === "embedded") {
      document.getElementById("comprar")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      setSheetOpen(true);
    }
  };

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

  const primaryLabel = checkout?.form.buttonLabel || "PEDIR AHORA · PAGAS AL RECIBIR";

  return (
    <div className="space-y-5">
      {/* Header: Category, Title, Store & Social Proof */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {category && (
            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-brand-700">
              {category}
            </span>
          )}
          <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${availability.className}`}>
            {availability.hot && <Flame className="h-3 w-3 text-amber-600" />}
            {availability.label}
          </span>
        </div>

        <h1 className="text-2xl font-black leading-tight tracking-tight text-ink-900 md:text-3xl">
          {name}
        </h1>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-ink-600">
          <span>
            Vendido por <strong className="text-ink-900">{store.name}</strong>
          </span>
          {rating.count > 0 && (
            <a href="#resenas" className="inline-flex items-center gap-1 hover:underline">
              <div className="flex">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} className={`h-3.5 w-3.5 ${n <= Math.round(rating.average) ? "fill-amber-400 text-amber-400" : "text-ink-300"}`} />
                ))}
              </div>
              <span className="font-bold text-ink-900">{rating.average.toFixed(1)}</span>
              <span className="text-ink-500">({rating.count})</span>
            </a>
          )}
        </div>
      </div>

      {/* Prominent Shopify-style Price & Savings Block */}
      <div className="rounded-2xl border border-[#f2dfd4] bg-gradient-to-r from-[#FFF7F2] to-[#FAF5EE] p-4">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <span className="text-3xl font-black tracking-tight text-ink-900 sm:text-4xl">
            {formatUSD(unitPrice)}
          </span>
          {isWeighable && <span className="text-sm font-medium text-ink-500">/ kg</span>}
          {variant.promoPrice && (
            <span className="text-lg font-semibold text-ink-400 line-through">
              {formatUSD(variant.price)}
            </span>
          )}
          {discountPct > 0 && (
            <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-extrabold text-white shadow-2xs">
              -{discountPct}% · AHORRAS {formatUSD(savingsPerUnit)}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs font-medium text-ink-600">
          IVA incluido{showBs ? ` · ${formatBs(unitPrice, store.exchangeRate)} a tasa BCV` : ""} · <span className="font-bold text-emerald-700">Pagas solo al recibir</span>
        </p>
      </div>

      {/* Variants Selector */}
      {variants.length > 1 && (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-ink-500">
            Elige tu opción: <span className="normal-case text-ink-900">{variant.name}</span>
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Presentación">
            {variants.map((v) => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={v.id === variant.id}
                onClick={() => selectVariant(v.id)}
                className={`rounded-xl border px-3.5 py-2.5 text-sm font-bold transition-all active:scale-95 ${
                  v.id === variant.id
                    ? "border-brand-500 bg-brand-50 text-brand-700 ring-2 ring-brand-500/20"
                    : v.stock <= 0
                      ? "border-ink-200 text-ink-400 line-through"
                      : "border-ink-200 bg-white text-ink-700 hover:border-ink-400"
                }`}
              >
                {v.name}
                <span className="ml-1.5 text-xs font-semibold text-ink-500 no-underline">
                  {formatUSD(v.promoPrice ?? v.price)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Shopify COD Pack Selector (1x / 2x / 3x) */}
      {showPackCards ? (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-ink-500">
            Selecciona tu cantidad
          </p>
          <div className="space-y-2">
            {[
              { qty: 1, title: "1 Unidad", sub: "Precio estándar", badge: null },
              ...(variant.stock >= 2 ? [{ qty: 2, title: "2 Unidades", sub: "Ideal para compartir o llevar repuesto", badge: "MÁS POPULAR" }] : []),
              ...(variant.stock >= 3 ? [{ qty: 3, title: "3 Unidades", sub: "Aprovecha un solo envío", badge: "PACK AHORRO" }] : []),
            ].map((pack) => {
              const active = quantity === pack.qty;
              const packTotal = unitPrice * pack.qty;
              return (
                <button
                  key={pack.qty}
                  type="button"
                  onClick={() => setQuantity(pack.qty)}
                  className={`relative flex w-full items-center justify-between gap-3 rounded-2xl border-2 p-3.5 text-left transition-all active:scale-[0.99] ${
                    active
                      ? "border-brand-500 bg-brand-50/70 shadow-xs"
                      : "border-ink-200 bg-white hover:border-ink-300"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                        active ? "border-brand-500 bg-brand-500" : "border-ink-300"
                      }`}
                    >
                      {active && <span className="h-2 w-2 rounded-full bg-white" />}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-ink-900">{pack.title}</span>
                        {pack.badge && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-black tracking-wide text-white ${
                              pack.qty === 2 ? "bg-brand-500" : "bg-emerald-600"
                            }`}
                          >
                            {pack.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-ink-500">{pack.sub}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-base font-black text-ink-900">{formatUSD(packTotal)}</p>
                    {showBs && (
                      <p className="text-[10px] font-medium text-ink-500">
                        {formatBs(packTotal, store.exchangeRate)}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Fine-tune quantity if buyer wants 4+ units */}
          <div className="flex items-center justify-between pt-1 text-xs text-ink-600">
            <span>¿Necesitas otra cantidad?</span>
            <div className="flex items-center rounded-full border border-ink-200 bg-white">
              <button type="button" onClick={() => changeQuantity(quantity - step)} disabled={quantity <= minQuantity} aria-label="Menos" className="px-2.5 py-1.5 text-ink-700 disabled:text-ink-300">
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-7 text-center text-xs font-extrabold text-ink-900">{quantity}</span>
              <button type="button" onClick={() => changeQuantity(quantity + step)} disabled={quantity + step > variant.stock} aria-label="Más" className="px-2.5 py-1.5 text-ink-700 disabled:text-ink-300">
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : !soldOut ? (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Cantidad{isWeighable ? " (kg)" : ""}</p>
          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-full border border-ink-300 bg-white">
              <button type="button" onClick={() => changeQuantity(quantity - step)} disabled={quantity <= minQuantity} aria-label="Menos" className="p-3 text-ink-700 disabled:text-ink-300">
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="number"
                inputMode="decimal"
                min={minQuantity}
                max={variant.stock}
                step={step}
                value={quantity}
                onChange={(e) => changeQuantity(Number(e.target.value) || minQuantity)}
                aria-label="Cantidad"
                className="w-14 bg-transparent text-center text-base font-bold text-ink-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              />
              <button type="button" onClick={() => changeQuantity(quantity + step)} disabled={quantity + step > variant.stock} aria-label="Más" className="p-3 text-ink-700 disabled:text-ink-300">
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <span className="text-sm text-ink-500">
              Total: <strong className="text-ink-900">{formatUSD(unitPrice * quantity)}</strong>
            </span>
          </div>
        </div>
      ) : null}

      {/* Primary COD CTA + Subtle Secondary Cart Button */}
      <div className="space-y-2.5">
        {checkout && !soldOut && (
          <div className="space-y-1.5">
            <UrgencyBadge text={checkout.form.urgencyText} />
            <BuyButton config={checkout.form} onClick={openOrderFlow}>
              {primaryLabel} · {formatUSD(unitPrice * quantity)}
            </BuyButton>
            <p className="text-center text-[11px] font-medium text-ink-500">
              {checkout.form.buttonSubtext || "Te llamamos o escribimos en minutos para confirmar · Sin tarjeta"}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={handleAdd}
          disabled={soldOut || available < minQuantity}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-ink-300 border-b-[3px] border-b-ink-400/80 bg-white px-5 py-3 text-sm font-bold text-ink-800 transition hover:bg-ink-50 active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {justAdded ? <Check className="h-4 w-4 text-emerald-600" /> : <ShoppingCart className="h-4 w-4" />}
          {soldOut
            ? "Agotado"
            : available < minQuantity
              ? "Ya tienes todo el stock en el carrito"
              : justAdded
                ? "Agregado al carrito"
                : "Agregar al carrito y seguir viendo"}
        </button>
        {inCart > 0 && (
          <p className="text-center text-xs text-ink-500">
            Ya tienes {formatQuantity(inCart, isWeighable)} en tu carrito.
          </p>
        )}
      </div>

      {/* 3-Pillar Micro-Trust Strip */}
      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-ink-200/80 bg-ink-50/70 p-3 text-center">
        <div className="space-y-1">
          <ShieldCheck className="mx-auto h-4 w-4 text-emerald-600" />
          <p className="text-[11px] font-bold leading-tight text-ink-800">Pagas al recibir</p>
        </div>
        <div className="space-y-1 border-x border-ink-200/80 px-1">
          <PhoneCall className="mx-auto h-4 w-4 text-brand-600" />
          <p className="text-[11px] font-bold leading-tight text-ink-800">Te llamamos</p>
        </div>
        <div className="space-y-1">
          <Truck className="mx-auto h-4 w-4 text-ink-700" />
          <p className="text-[11px] font-bold leading-tight text-ink-800">Envío rápido</p>
        </div>
      </div>

      {/* Embedded Checkout Form (if merchant chose embedded mode) */}
      {checkout && !soldOut && checkout.form.mode === "embedded" && (
        <div id="comprar" className="scroll-mt-24 border-t border-ink-200 pt-5">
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
        </div>
      )}

      {/* Native iOS/Android Bottom Sheet Modal (when modal mode is active) */}
      {checkout && !soldOut && sheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/55 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={checkout.form.title || "Completar pedido"}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:p-6"
          >
            {/* Mobile Drag Handle */}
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
          </div>
        </div>
      )}

      {/* Sticky Bottom Mobile CTA Bar (iPhone safe-area-inset-bottom aware) */}
      {checkout && !soldOut && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-ink-200/90 bg-white/95 px-4 pt-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur-md md:hidden">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold text-emerald-700">Pagas al recibir</p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg font-black text-ink-900">{formatUSD(unitPrice * quantity)}</span>
              {showBs && (
                <span className="truncate text-[10px] text-ink-500">
                  {formatBs(unitPrice * quantity, store.exchangeRate)}
                </span>
              )}
            </div>
          </div>
          <BuyButton compact config={checkout.form} onClick={openOrderFlow}>
            Pedir ahora
          </BuyButton>
        </div>
      )}
    </div>
  );
}
