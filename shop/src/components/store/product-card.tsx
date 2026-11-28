"use client";

import { useState } from "react";
import Link from "next/link";
import { Eye, Minus, Package, Plus, Trash2 } from "lucide-react";
import { useCart } from "@/context/cart-context";
import { useFavorites } from "@/context/favorites-context";
import { QuickViewModal } from "@/components/store/quick-view-modal";
import type { CatalogCard } from "@/lib/catalog";

/**
 * Product card used in home shelves, store pages and search results.
 * Includes live Favorites toggle, % OFF discount badge, Quick View modal,
 * and animated 1-click "Agregar" pill.
 */
export function ProductCard({ product, showStore = true, priority = false }: { product: CatalogCard; showStore?: boolean; priority?: boolean }) {
  const { addItem, setQuantity, getItemQuantity } = useCart();
  const { isFavorite, toggleFavorite } = useFavorites();
  const [quickOpen, setQuickOpen] = useState(false);

  const qty = getItemQuantity(product.variantId);
  const isExpanded = qty > 0;
  const step = product.isWeighable ? 0.5 : 1;
  const soldOut = product.stock <= 0;
  const price = product.promoPrice ?? product.price;
  const [integerPart, decimalPart] = price.toFixed(2).split(".");
  const isOffer = product.promoPrice !== null;
  const discountPct =
    product.promoPrice && product.price > 0
      ? Math.round((1 - product.promoPrice / product.price) * 100)
      : 0;
  const liked = isFavorite(product.id);

  const handleAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (soldOut || qty + step > product.stock) return;
    addItem(
      {
        id: product.variantId,
        productId: product.id,
        variantId: product.variantId,
        title: product.name,
        price,
        image: product.image ?? undefined,
        businessId: product.businessId,
        storeName: product.storeName,
        maxQuantity: product.stock,
        isWeighable: product.isWeighable,
        quantity: step,
      },
      false,
    );
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setQuantity(product.variantId, qty - step);
  };

  const subtitle = [
    showStore ? product.storeName : product.category,
    product.ratingCount > 0 ? `★ ${product.rating.toFixed(1)}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <>
      <Link href={`/producto/${product.id}`} className="group block space-y-2">
        {/* Balanced Portrait Image Container */}
        <div className="relative aspect-[4/5] w-full overflow-hidden rounded-2xl bg-ink-100">
          {product.image ? (
            <img
              src={product.image}
              alt={product.name}
              loading={priority ? "eager" : "lazy"}
              className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 ${soldOut ? "opacity-60" : ""}`}
            />
          ) : (
            <Package className="m-auto h-full w-10 text-ink-300" strokeWidth={1.2} />
          )}

          {/* Discount Badge */}
          {discountPct > 0 && !soldOut && (
            <span className="absolute left-2.5 top-2.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white shadow-sm">
              -{discountPct}%
            </span>
          )}

          {/* Working Favorites Heart Icon */}
          <button
            type="button"
            aria-label={liked ? "Quitar de favoritos" : "Guardar en favoritos"}
            aria-pressed={liked}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleFavorite(product);
            }}
            className="absolute right-2.5 top-2.5 p-1 transition hover:scale-110 active:scale-90 drop-shadow-md cursor-pointer"
          >
            <svg
              viewBox="0 0 32 32"
              className={`h-6 w-6 sm:h-7 sm:w-7 stroke-white stroke-[2px] overflow-visible transition-colors ${
                liked ? "fill-[#F26B3A]" : "fill-black/25"
              }`}
            >
              <path d="M16 28c7-4.733 14-10 14-17 0-4.418-3.582-8-8-8-2.5 0-4.847 1.15-6 3-1.153-1.85-3.5-3-6-3-4.418 0-8 3.582-8 8 0 7 7 12.267 14 17z" />
            </svg>
          </button>

          {/* Subtle Quick-View Pill on Hover (Desktop) */}
          <button
            type="button"
            aria-label={`Vista rápida de ${product.name}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setQuickOpen(true);
            }}
            className="absolute bottom-2.5 right-2.5 hidden items-center gap-1 rounded-full bg-white/92 px-2.5 py-1 text-[11px] font-bold text-ink-900 opacity-0 shadow-sm backdrop-blur-xs transition-all duration-200 hover:bg-white group-hover:opacity-100 sm:inline-flex"
          >
            <Eye className="h-3.5 w-3.5 text-brand-600" />
            <span>Ver</span>
          </button>

          {soldOut && (
            <span className="absolute bottom-3 left-3 rounded-full bg-ink-900/80 px-2.5 py-1 text-[11px] font-semibold text-white">Agotado</span>
          )}
        </div>

        {/* Content Details with Silky Smooth Animated Expandable Button & Prominent Price */}
        <div className="space-y-1.5 px-0.5 pt-0.5">
          <div className="flex h-9 items-center justify-start gap-2.5">
            {!soldOut && (
              <div className={`h-full transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${isExpanded ? "w-full" : "w-auto"}`}>
                <div
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                  className={`relative flex h-full items-center justify-between rounded-2xl overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] select-none ${
                    isExpanded
                      ? "w-full border border-[#d8d4cb] bg-white shadow-sm px-1"
                      : "w-[98px] border border-[#d8d4cb] bg-[#E9E6E0] hover:bg-[#dfdbd3] cursor-pointer"
                  }`}
                >
                  {/* Compact State: + Agregar */}
                  <button
                    type="button"
                    onClick={handleAdd}
                    className={`absolute inset-0 flex items-center justify-center gap-1.5 px-3 py-1 text-xs font-semibold text-ink-900 transition-all duration-300 ${
                      isExpanded ? "opacity-0 pointer-events-none scale-90" : "opacity-100 pointer-events-auto scale-100"
                    }`}
                  >
                    <Plus className="h-3 w-3 stroke-[2.5] shrink-0" />
                    <span className="whitespace-nowrap">Agregar</span>
                  </button>

                  {/* Expanded State: Trash - Quantity - Plus */}
                  <div className={`flex h-full w-full items-center justify-between transition-all duration-300 ${
                    isExpanded ? "opacity-100 pointer-events-auto scale-100" : "opacity-0 pointer-events-none scale-90"
                  }`}>
                    <button
                      type="button"
                      onClick={handleRemove}
                      className="relative flex h-7 w-7 items-center justify-center rounded-full bg-[#f2f2f2] hover:bg-brand-50 text-brand-600 transition-all duration-300 active:scale-90 cursor-pointer shrink-0 overflow-hidden"
                      aria-label={qty > step ? "Disminuir" : "Eliminar"}
                    >
                      <Trash2 className={`absolute h-3.5 w-3.5 transition-all duration-300 ${qty <= step ? "opacity-100 scale-100 rotate-0" : "opacity-0 scale-75 -rotate-45"}`} />
                      <Minus className={`absolute h-3.5 w-3.5 stroke-[2.5] transition-all duration-300 ${qty > step ? "opacity-100 scale-100 rotate-0" : "opacity-0 scale-75 rotate-45"}`} />
                    </button>

                    <span className="text-xs font-semibold text-ink-900 px-2 whitespace-nowrap">
                      {qty} {product.isWeighable ? "kg" : "un"}
                    </span>

                    <button
                      type="button"
                      onClick={handleAdd}
                      disabled={qty + step > product.stock}
                      className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-brand-600 text-brand-600 hover:bg-brand-50 transition active:scale-90 cursor-pointer shrink-0 disabled:opacity-40"
                      aria-label="Aumentar"
                    >
                      <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Prominent Ecommerce Price display with offer green highlight */}
            {!isExpanded && (
              <div className="flex items-baseline gap-1.5 shrink-0">
                <div className={`flex items-baseline font-black transition-opacity duration-300 ${isOffer ? "text-emerald-600" : "text-ink-900"}`}>
                  <span className="text-sm font-black leading-none">$</span>
                  <span className="text-xl sm:text-2xl font-black leading-none tracking-tight">{integerPart}</span>
                  <span className="text-xs font-extrabold align-top leading-none -translate-y-1.5 ml-[1px]">{decimalPart}</span>
                </div>
                {isOffer && (
                  <span className="hidden text-[11px] font-semibold text-ink-400 line-through sm:inline">
                    ${product.price.toFixed(2)}
                  </span>
                )}
              </div>
            )}
          </div>

          <h3 className="line-clamp-1 text-sm font-semibold text-ink-900">{product.name}</h3>
          {subtitle && <p className="line-clamp-1 text-xs text-ink-600">{subtitle}</p>}
        </div>
      </Link>

      <QuickViewModal product={quickOpen ? product : null} onClose={() => setQuickOpen(false)} />
    </>
  );
}
