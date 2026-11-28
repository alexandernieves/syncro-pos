"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Heart, Minus, Package, Plus, ShoppingBag, Store, X } from "lucide-react";
import type { CatalogCard } from "@/lib/catalog";
import { useCart } from "@/context/cart-context";
import { useFavorites } from "@/context/favorites-context";

type QuickViewModalProps = {
  product: CatalogCard | null;
  onClose: () => void;
};

export function QuickViewModal({ product, onClose }: QuickViewModalProps) {
  const { addItem } = useCart();
  const { isFavorite, toggleFavorite } = useFavorites();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    if (!product) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset modal state when product changes
    setQty(product.isWeighable ? 0.5 : 1);
    setAdded(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [product, onClose]);

  if (!product) return null;

  const step = product.isWeighable ? 0.5 : 1;
  const soldOut = product.stock <= 0;
  const price = product.promoPrice ?? product.price;
  const discountPct =
    product.promoPrice && product.price > 0
      ? Math.round((1 - product.promoPrice / product.price) * 100)
      : 0;
  const liked = isFavorite(product.id);

  const handleAddToCart = () => {
    if (soldOut) return;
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
        quantity: qty,
      },
      false,
    );
    setAdded(true);
    setTimeout(() => {
      setAdded(false);
      onClose();
    }, 650);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Vista rápida de ${product.name}`}
    >
      <div
        className="relative w-full max-w-2xl overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar vista rápida"
          className="absolute right-3.5 top-3.5 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-ink-700 shadow-sm ring-1 ring-ink-200 transition hover:bg-ink-100"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="grid grid-cols-1 sm:grid-cols-2">
          {/* Image side */}
          <div className="relative aspect-[4/3] w-full bg-[#faf6f1] sm:aspect-auto sm:min-h-[340px]">
            {product.image ? (
              <img src={product.image} alt={product.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Package className="h-14 w-14 text-ink-300" strokeWidth={1.2} />
              </div>
            )}
            {discountPct > 0 && (
              <span className="absolute left-3.5 top-3.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-extrabold text-white shadow-sm">
                -{discountPct}% OFF
              </span>
            )}
          </div>

          {/* Info side */}
          <div className="flex flex-col justify-between p-5 sm:p-6">
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-600">
                <Store className="h-3.5 w-3.5 shrink-0" />
                {product.storeSlug ? (
                  <Link href={`/tienda/${product.storeSlug}`} onClick={onClose} className="hover:underline">
                    {product.storeName}
                  </Link>
                ) : (
                  <span>{product.storeName}</span>
                )}
                {product.storeCity && <span className="text-ink-400">· {product.storeCity}</span>}
              </div>

              <h3 className="text-lg font-extrabold leading-snug text-ink-900">{product.name}</h3>

              <div className="flex items-baseline gap-2.5">
                <span className={`text-3xl font-black tracking-tight ${discountPct > 0 ? "text-emerald-600" : "text-ink-900"}`}>
                  ${price.toFixed(2)}
                </span>
                {product.promoPrice && (
                  <span className="text-sm font-semibold text-ink-400 line-through">
                    ${product.price.toFixed(2)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {soldOut ? (
                  <span className="rounded-full bg-rose-50 px-2.5 py-1 font-semibold text-rose-700">Agotado</span>
                ) : product.stock <= 5 ? (
                  <span className="rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">
                    ¡Quedan solo {product.stock} {product.isWeighable ? "kg" : "disponibles"}!
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
                    Disponible en stock real
                  </span>
                )}
                {product.variantCount > 1 && (
                  <span className="rounded-full bg-ink-100 px-2.5 py-1 font-medium text-ink-700">
                    {product.variantCount} variantes disponibles
                  </span>
                )}
              </div>
            </div>

            <div className="mt-6 space-y-3">
              {!soldOut && (
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center rounded-full border border-ink-200 bg-ink-50 p-1">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(step, Number((q - step).toFixed(2))))}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-ink-800 shadow-xs transition hover:bg-ink-100"
                      aria-label="Disminuir cantidad"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[3.2rem] text-center text-sm font-bold text-ink-900">
                      {qty} {product.isWeighable ? "kg" : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.min(product.stock, Number((q + step).toFixed(2))))}
                      disabled={qty + step > product.stock}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-ink-800 shadow-xs transition hover:bg-ink-100 disabled:opacity-40"
                      aria-label="Aumentar cantidad"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddToCart}
                    className={`flex flex-1 items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-white shadow-sm transition active:scale-[0.98] ${
                      added ? "bg-emerald-600" : "bg-brand-500 hover:bg-brand-600"
                    }`}
                  >
                    {added ? (
                      <>
                        <Check className="h-4 w-4" />
                        Agregado
                      </>
                    ) : (
                      <>
                        <ShoppingBag className="h-4 w-4" />
                        Agregar
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => toggleFavorite(product)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition ${
                    liked
                      ? "border-brand-200 bg-brand-50 text-brand-700"
                      : "border-ink-200 bg-white text-ink-700 hover:bg-ink-50"
                  }`}
                >
                  <Heart className={`h-3.5 w-3.5 ${liked ? "fill-brand-500 text-brand-500" : ""}`} />
                  {liked ? "En favoritos" : "Guardar"}
                </button>

                <Link
                  href={`/producto/${product.id}`}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-900 transition hover:text-brand-600"
                >
                  Ver ficha completa
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

