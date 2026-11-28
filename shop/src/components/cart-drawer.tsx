"use client";

import Link from "next/link";
import { useCart } from "@/context/cart-context";
import { X, Plus, Minus, Trash2, ArrowRight } from "lucide-react";
import { useEffect } from "react";
import { LottiePlayer } from "@/components/lottie-player";
import { emptyCartLottieAnimation } from "@/data/lottie-empty-cart";

export function CartDrawer() {
  const { items, totalCount, totalPrice, isOpen, closeCart, setQuantity, clearCart } = useCart();
  const itemList = Object.values(items);

  // Prevent page scroll when cart sidebar is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
    }
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [isOpen]);

  return (
    <div
      className={`fixed inset-0 z-50 overflow-hidden select-none transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        isOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      {/* Semi-transparent Backdrop Overlay */}
      <div
        onClick={closeCart}
        className={`fixed inset-0 bg-black/45 backdrop-blur-xs transition-opacity duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          isOpen ? "opacity-100" : "opacity-0"
        }`}
        aria-hidden="true"
      />

      {/* Slide-over Right Sidebar Drawer Panel with Smooth Spring Animation */}
      <div
        className={`fixed inset-y-0 right-0 flex max-w-full pl-10 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] transform ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="w-screen max-w-md bg-white shadow-2xl flex flex-col h-full">
          
          {/* Drawer Header - Clean & Modern */}
          <div className="flex items-center justify-between border-b border-ink-200 px-6 py-4.5 bg-[#faf9f6]">
            <div>
              <h2 className="text-lg font-extrabold text-ink-900 leading-none">
                Tu Carrito
              </h2>
              <span className="text-xs text-ink-600 font-medium mt-0.5 block">
                {totalCount} {totalCount === 1 ? "producto" : "productos"} seleccionados
              </span>
            </div>

            <button
              type="button"
              onClick={closeCart}
              className="flex h-8 w-8 items-center justify-center rounded-full text-ink-600 hover:bg-ink-100 transition active:scale-95 cursor-pointer"
              aria-label="Cerrar carrito"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Drawer Body - Items List */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {itemList.length === 0 ? (
              /* Animated Lottie Empty State Illustration */
              <div className="flex flex-col items-center justify-center h-full text-center space-y-4 py-8">
                <LottiePlayer
                  animationData={emptyCartLottieAnimation}
                  className="w-48 h-48 sm:w-52 sm:h-52"
                />

                <div className="space-y-1 max-w-xs">
                  <h3 className="text-lg font-extrabold text-ink-900">Aún no has agregado productos</h3>
                  <p className="text-xs text-ink-600 leading-relaxed">
                    Explora nuestro catálogo y presiona <span className="font-semibold text-ink-900">+ Agregar</span> para sumarlos a tu lista.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closeCart}
                  className="mt-2 rounded-2xl bg-brand-500 px-6 py-2.5 text-xs font-bold text-white hover:bg-brand-600 transition active:scale-95 shadow-md cursor-pointer"
                >
                  Ver productos
                </button>
              </div>
            ) : (
              itemList.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-2xl border border-ink-200 p-3 bg-white shadow-xs gap-3 hover:border-ink-300 transition"
                >
                  {/* Thumbnail Image */}
                  {item.image && (
                    <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-ink-100 bg-ink-50">
                      <img src={item.image} alt={item.title} className="h-full w-full object-contain bg-white" />
                    </div>
                  )}

                  {/* Title & Unit Price */}
                  <div className="flex-1 space-y-0.5 min-w-0">
                    <h3 className="text-xs font-bold text-ink-900 line-clamp-1">
                      {item.title}
                    </h3>
                    <p className="text-[11px] font-semibold text-brand-600">
                      ${item.price.toFixed(2)} USD c/u
                    </p>
                  </div>

                  {/* Quantity Modifier */}
                  <div className="flex items-center gap-1.5 rounded-xl border border-[#d8d4cb] bg-[#E9E6E0] p-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setQuantity(item.id, item.quantity - (item.isWeighable ? 0.5 : 1))}
                      className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-ink-900 shadow-xs hover:bg-red-50 hover:text-red-600 transition active:scale-90 cursor-pointer"
                      aria-label="Disminuir"
                    >
                      {item.quantity === 1 ? (
                        <Trash2 className="h-3 w-3 text-red-500" />
                      ) : (
                        <Minus className="h-3 w-3 stroke-[2.5]" />
                      )}
                    </button>

                    <span className="w-5 text-center text-xs font-extrabold text-ink-900">
                      {item.quantity}
                    </span>

                    <button
                      type="button"
                      onClick={() => setQuantity(item.id, item.quantity + (item.isWeighable ? 0.5 : 1))}
                      className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-500 text-white shadow-xs hover:bg-brand-600 transition active:scale-90 cursor-pointer"
                      aria-label="Aumentar"
                    >
                      <Plus className="h-3 w-3 stroke-[2.5]" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Drawer Footer */}
          {itemList.length > 0 && (
            <div className="border-t border-ink-200 p-6 bg-[#faf9f6] space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-ink-600">
                  <span>Subtotal</span>
                  <span className="font-bold text-ink-900">${totalPrice.toFixed(2)} USD</span>
                </div>
                <div className="flex items-center justify-between text-sm font-extrabold text-ink-900">
                  <span>Total estimado</span>
                  <span className="text-base font-black text-brand-500">${totalPrice.toFixed(2)} USD</span>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <Link
                  href="/cart"
                  onClick={closeCart}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-brand-500 py-3 text-xs sm:text-sm font-bold text-white shadow-md hover:bg-brand-600 transition active:scale-95"
                >
                  <span>Finalizar compra</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={clearCart}
                    className="text-[11px] font-semibold text-red-500 hover:underline cursor-pointer"
                  >
                    Vaciar carrito
                  </button>

                  <Link
                    href="/cart"
                    onClick={closeCart}
                    className="text-[11px] font-bold text-ink-800 hover:text-brand-600 underline underline-offset-2"
                  >
                    Ver página completa del carrito
                  </Link>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
