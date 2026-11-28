"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Heart, Home, ShoppingBag, Store } from "lucide-react";
import { useCart } from "@/context/cart-context";
import { useFavorites } from "@/context/favorites-context";

export function MobileTabBar() {
  const pathname = usePathname();
  const { totalCount, openCart } = useCart();
  const { count: favCount } = useFavorites();

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname?.startsWith(href) ?? false;
  };

  return (
    <nav
      aria-label="Navegación móvil"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-ink-200/90 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1">
        <Link
          href="/"
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
            isActive("/") ? "text-brand-600" : "text-ink-500 hover:text-ink-900"
          }`}
        >
          <Home className={`h-5 w-5 ${isActive("/") ? "stroke-[2.4]" : "stroke-[1.9]"}`} />
          <span>Inicio</span>
        </Link>

        <Link
          href="/stores"
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
            isActive("/stores") || isActive("/tienda") ? "text-brand-600" : "text-ink-500 hover:text-ink-900"
          }`}
        >
          <Store className={`h-5 w-5 ${isActive("/stores") || isActive("/tienda") ? "stroke-[2.4]" : "stroke-[1.9]"}`} />
          <span>Tiendas</span>
        </Link>

        <Link
          href="/favoritos"
          className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
            isActive("/favoritos") ? "text-brand-600" : "text-ink-500 hover:text-ink-900"
          }`}
        >
          <div className="relative">
            <Heart className={`h-5 w-5 ${isActive("/favoritos") ? "fill-brand-500 text-brand-600 stroke-[2.2]" : "stroke-[1.9]"}`} />
            {favCount > 0 && (
              <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-extrabold text-white">
                {favCount > 9 ? "9+" : favCount}
              </span>
            )}
          </div>
          <span>Favoritos</span>
        </Link>

        <button
          type="button"
          onClick={openCart}
          className="relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-ink-500 transition hover:text-ink-900"
        >
          <div className="relative">
            <ShoppingBag className="h-5 w-5 stroke-[1.9]" />
            {totalCount > 0 && (
              <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-extrabold text-white">
                {totalCount > 9 ? "9+" : totalCount}
              </span>
            )}
          </div>
          <span>Carrito</span>
        </button>

        <Link
          href="/mis-pedidos"
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
            isActive("/mis-pedidos") || isActive("/pedido") ? "text-brand-600" : "text-ink-500 hover:text-ink-900"
          }`}
        >
          <ClipboardList className={`h-5 w-5 ${isActive("/mis-pedidos") ? "stroke-[2.4]" : "stroke-[1.9]"}`} />
          <span>Pedidos</span>
        </Link>
      </div>
    </nav>
  );
}

