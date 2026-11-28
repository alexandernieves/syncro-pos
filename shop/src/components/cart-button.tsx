"use client";

import Link from "next/link";
import { useCart } from "@/context/cart-context";

export function CartButton() {
  const { totalCount, totalPrice, openCart } = useCart();

  return (
    <button
      type="button"
      onClick={openCart}
      aria-label="Carrito de compras"
      className="relative flex flex-col items-center justify-center rounded-2xl px-3 py-1.5 text-ink-900 hover:bg-ink-100/70 transition active:scale-95 cursor-pointer group"
    >
      {/* Stylish Modern SVG Shopping Cart Icon */}
      <div className="relative flex items-center justify-center">
        <svg
          viewBox="0 0 24 24"
          className="h-6 w-6 text-brand-500 fill-none stroke-current stroke-[2.2] stroke-linecap-round stroke-linejoin-round transition-transform group-hover:scale-105"
        >
          <path d="M1 1h4l2.6 12.8a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.5L23 6H6" />
          <circle cx="10" cy="20.5" r="1.5" className="fill-brand-500 stroke-none" />
          <circle cx="18" cy="20.5" r="1.5" className="fill-brand-500 stroke-none" />
        </svg>
        
        {totalCount > 0 && (
          <span className="absolute -top-1.5 -right-3 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-brand-500 text-[10px] font-extrabold text-white border-2 border-white shadow-sm">
            {totalCount}
          </span>
        )}
      </div>

      {/* Dynamic Total Price Text Below Icon */}
      <span className="text-xs sm:text-sm font-extrabold tracking-tight text-ink-900 leading-none mt-1">
        ${totalPrice.toFixed(2)}
      </span>
    </button>
  );
}
