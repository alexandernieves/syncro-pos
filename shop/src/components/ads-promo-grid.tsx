"use client";

import Link from "next/link";
import { ArrowRight, CheckCircle2, Flame, Sparkles, Store, Zap } from "lucide-react";
import type { CatalogCard } from "@/lib/catalog";

type AdsPromoGridProps = {
  offers?: CatalogCard[];
  offerCount?: number;
};

/**
 * Dynamic Syncro Shop editorial bento grid powered by real catalog offers & Syncro POS onboarding.
 */
export function AdsPromoGrid({ offers = [], offerCount = 0 }: AdsPromoGridProps) {
  const heroOffer = offers[0] ?? null;
  const secondOffer = offers[1] ?? null;
  const heroDiscount =
    heroOffer?.promoPrice && heroOffer.price > 0
      ? Math.round((1 - heroOffer.promoPrice / heroOffer.price) * 100)
      : 0;

  return (
    <section className="my-10 w-full select-none">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        {/* CARD 1: Real Featured Offer or New Arrivals Spotlight */}
        <div className="group relative flex min-h-[340px] flex-col justify-between overflow-hidden rounded-3xl border border-[#f2dfd4] bg-gradient-to-br from-[#FFF4EC] via-[#FAF3EA] to-[#FFE7D6] p-6 sm:p-8 shadow-sm transition hover:shadow-md lg:col-span-5">
          {heroOffer ? (
            <>
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-extrabold text-white shadow-xs">
                  <Flame className="h-3.5 w-3.5" />
                  -{heroDiscount}% HOY
                </span>
                <span className="text-xs font-semibold text-ink-600 truncate max-w-[180px]">
                  {heroOffer.storeName}
                </span>
              </div>

              <div className="relative z-10 my-5 grid grid-cols-[1fr_132px] items-center gap-4 sm:grid-cols-[1fr_160px]">
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-brand-700">
                    Oferta destacada
                  </p>
                  <h2 className="line-clamp-2 text-2xl font-black leading-tight tracking-tight text-ink-900 sm:text-3xl">
                    {heroOffer.name}
                  </h2>
                  <div className="flex items-baseline gap-2 pt-1">
                    <span className="text-3xl font-black text-emerald-700">
                      ${heroOffer.promoPrice!.toFixed(2)}
                    </span>
                    <span className="text-sm font-semibold text-ink-400 line-through">
                      ${heroOffer.price.toFixed(2)}
                    </span>
                  </div>
                </div>

                {heroOffer.image && (
                  <div className="aspect-square overflow-hidden rounded-2xl border border-white/80 bg-white shadow-md">
                    <img
                      src={heroOffer.image}
                      alt={heroOffer.name}
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  </div>
                )}
              </div>

              <div className="relative z-10 flex flex-wrap items-center gap-3">
                <Link
                  href={`/producto/${heroOffer.id}`}
                  className="inline-flex items-center gap-2 rounded-full bg-brand-500 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-brand-600 sm:text-sm"
                >
                  Aprovechar oferta
                  <ArrowRight className="h-4 w-4" />
                </Link>
                {offerCount > 1 && (
                  <Link
                    href="/?offers=1"
                    className="text-xs font-bold text-ink-800 underline underline-offset-4 hover:text-brand-600 sm:text-sm"
                  >
                    Ver las {offerCount} ofertas
                  </Link>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="relative z-10 space-y-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-500/15 px-3 py-1 text-xs font-bold text-brand-700">
                  <Sparkles className="h-3.5 w-3.5" />
                  Catálogo actualizado al minuto
                </span>
                <h2 className="max-w-sm text-2xl font-black leading-tight tracking-tight text-ink-900 sm:text-3xl">
                  Descubre lo recién llegado a tus tiendas locales
                </h2>
                <p className="max-w-sm text-sm text-ink-600">
                  Cada producto refleja el inventario real de cada sucursal. Sin fotos falsas ni precios desactualizados.
                </p>
              </div>
              <div className="relative z-10 pt-4">
                <Link
                  href="/?sort=newest"
                  className="inline-flex items-center gap-2 rounded-full bg-brand-500 px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-600"
                >
                  Ver novedades
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </>
          )}
        </div>

        {/* CENTER COLUMN: 2 Real Action Cards */}
        <div className="flex flex-col gap-4 lg:col-span-4">
          <Link
            href="/?stock=available"
            className="group flex flex-1 flex-col justify-between rounded-3xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 via-white to-emerald-50/40 p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Disponibilidad inmediata
              </span>
              <ArrowRight className="h-4 w-4 text-emerald-700 transition-transform group-hover:translate-x-1" />
            </div>
            <div className="mt-4 space-y-1">
              <h3 className="text-lg font-extrabold text-ink-900">
                Listos para entrega hoy
              </h3>
              <p className="text-xs leading-relaxed text-ink-600">
                Filtra solo productos con existencias confirmadas en este momento.
              </p>
            </div>
          </Link>

          <div className="grid flex-1 grid-cols-2 gap-4">
            <Link
              href={secondOffer ? `/producto/${secondOffer.id}` : "/?sort=price_asc"}
              className="group flex flex-col justify-between rounded-3xl border border-amber-200/80 bg-gradient-to-br from-amber-50 via-[#FFFBF5] to-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <Zap className="h-5 w-5 text-amber-600" />
              <div className="mt-3 space-y-1">
                <h4 className="line-clamp-2 text-sm font-extrabold text-ink-900">
                  {secondOffer ? secondOffer.name : "Mejores precios"}
                </h4>
                <p className="text-xs font-bold text-brand-600">
                  {secondOffer?.promoPrice
                    ? `Ahora $${secondOffer.promoPrice.toFixed(2)}`
                    : "Ordenar menor a mayor →"}
                </p>
              </div>
            </Link>

            <Link
              href="/favoritos"
              className="group flex flex-col justify-between rounded-3xl border border-[#f2dfd4] bg-gradient-to-br from-[#FFF4ED] via-white to-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <Sparkles className="h-5 w-5 text-brand-500" />
              <div className="mt-3 space-y-1">
                <h4 className="text-sm font-extrabold text-ink-900">
                  Tus favoritos
                </h4>
                <p className="text-xs text-ink-600">
                  Guarda productos sin crear cuenta y vuelve cuando quieras.
                </p>
              </div>
            </Link>
          </div>
        </div>

        {/* CARD 5: Real Syncro POS Merchant Onboarding Card */}
        <div className="flex flex-col justify-between rounded-3xl border border-brand-200/90 bg-gradient-to-b from-brand-500 to-brand-600 p-6 text-white shadow-sm lg:col-span-3">
          <div className="space-y-3">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-xs">
              <Store className="h-5 w-5 text-white" />
            </div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand-100">
              Para comercios
            </p>
            <h3 className="text-xl font-black leading-snug">
              ¿Tienes un negocio? Vende en Syncro Shop
            </h3>
            <p className="text-xs leading-relaxed text-white/90">
              Activa tu tienda desde Syncro POS. Publica tus productos en 1 clic, controla tu stock automático y recibe pedidos directo en caja.
            </p>
          </div>

          <div className="mt-6 space-y-2">
            <Link
              href="/stores"
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 text-xs font-extrabold text-brand-700 shadow-sm transition hover:bg-brand-50"
            >
              Ver tiendas activas
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
