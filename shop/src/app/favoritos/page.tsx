"use client";

import Link from "next/link";
import { Heart, ShoppingBag, Trash2 } from "lucide-react";
import { useFavorites } from "@/context/favorites-context";
import { ProductCard } from "@/components/store/product-card";

export default function FavoritosPage() {
  const { favorites, clearFavorites } = useFavorites();

  return (
    <main className="mx-auto min-h-screen max-w-[1920px] px-4 pb-28 pt-6 sm:px-8 md:px-12 md:pb-16 lg:px-16 xl:px-24">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-ink-900 md:text-3xl">
            Mis favoritos
          </h1>
          <p className="text-sm text-ink-500">
            {favorites.length === 0
              ? "Guarda productos que te gusten tocando el corazón en cualquier tarjeta."
              : `${favorites.length} ${favorites.length === 1 ? "producto guardado" : "productos guardados"} en este dispositivo`}
          </p>
        </div>

        {favorites.length > 0 && (
          <button
            type="button"
            onClick={clearFavorites}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700 shadow-2xs transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Vaciar lista
          </button>
        )}
      </div>

      {favorites.length === 0 ? (
        <div className="mx-auto my-12 flex max-w-md flex-col items-center rounded-3xl border border-ink-200 bg-white p-10 text-center shadow-sm">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
            <Heart className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-extrabold text-ink-900">Aún no tienes favoritos</h2>
          <p className="mt-1.5 text-sm text-ink-500">
            Explora los comercios de Syncro Shop y toca el corazón para guardar tus productos preferidos.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-brand-500 px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-600"
          >
            <ShoppingBag className="h-4 w-4" />
            Explorar tiendas
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {favorites.map((product) => (
            <ProductCard key={product.id} product={product} showStore />
          ))}
        </div>
      )}
    </main>
  );
}

