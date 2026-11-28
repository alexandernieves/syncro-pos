"use client";

import Link from "next/link";
import { SafeImage } from "@/components/safe-image";

export function AdsPromoGrid() {
  return (
    <section className="my-10 w-full select-none">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        {/* --- CARD 1: LEFT HERO (100% Full Cover Furniture Photo) --- */}
        <div className="relative overflow-hidden rounded-3xl bg-[#f6e9e1] min-h-[460px] flex flex-col justify-between shadow-sm transition hover:shadow-md lg:col-span-5 group">
          <SafeImage
            src="/images/promo/promo-furniture.png"
            alt="Envío y ensamble de muebles gratis"
            width={800}
            height={600}
            className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-105 z-0"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#f6e9e1]/85 via-[#f6e9e1]/40 to-transparent z-[1] pointer-events-none" />
          <div className="relative z-10 p-6 sm:p-8 space-y-3">
            <span className="text-xs sm:text-sm font-bold text-ink-900">
              Ahorra hasta $250 en 3 artículos
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-[#0d2146] leading-[1.12] tracking-tight max-w-xs sm:max-w-sm">
              Envío y ensamble de muebles gratis*
            </h2>
            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-full bg-white border border-ink-900 px-6 py-2.5 text-xs sm:text-sm font-bold text-ink-900 shadow-sm hover:bg-ink-100 transition active:scale-95"
              >
                Comprar
              </Link>
            </div>
          </div>
          <div className="relative z-10 p-6 sm:p-8 mt-auto">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#ff5e50] text-center text-white shadow-lg rotate-[-8deg]">
              <span className="text-[10px] font-black leading-tight uppercase px-1">
                The Baby Event
              </span>
            </div>
          </div>
        </div>

        {/* --- CENTER COLUMN --- */}
        <div className="flex flex-col gap-4 justify-between lg:col-span-4 min-h-[460px]">
          <div className="relative overflow-hidden rounded-3xl bg-[#f5e8dd] min-h-[220px] flex flex-col justify-between p-6 shadow-sm transition hover:shadow-md flex-1 group">
            <SafeImage
              src="/images/promo/promo-fall-coffee.png"
              alt="Consigue todo para el otoño"
              width={600}
              height={300}
              className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-105 z-0"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#f5e8dd]/90 via-[#f5e8dd]/60 to-transparent z-[1] pointer-events-none" />
            <div className="relative z-10 space-y-1 max-w-xs">
              <span className="text-xs sm:text-sm font-bold text-ink-900">
                Decoración, comida y más
              </span>
              <h3 className="text-lg sm:text-xl font-extrabold text-[#0d2146] leading-snug">
                Consigue todo para el otoño, rápido
              </h3>
              <Link href="/" className="inline-block text-xs sm:text-sm font-bold text-ink-900 underline underline-offset-4 pt-1 hover:text-brand-600 transition">
                Comprar
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 flex-1">
            <div className="relative overflow-hidden rounded-3xl bg-[#FF5500] min-h-[220px] flex flex-col justify-between p-5 text-white shadow-sm transition hover:shadow-md group">
              <SafeImage
                src="/images/promo/promo-halloween-basket.png"
                alt="Canasta de miedo"
                width={400}
                height={300}
                className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-105 z-0"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-[#FF5500]/90 via-[#FF5500]/60 to-transparent z-[1] pointer-events-none" />
              <div className="relative z-10 space-y-1">
                <h4 className="text-sm sm:text-base font-extrabold leading-snug text-white drop-shadow-sm">
                  Arma una canasta de miedo
                </h4>
                <Link href="/" className="inline-block text-xs font-bold underline underline-offset-4 text-white hover:opacity-80 transition drop-shadow-sm">
                  Comprar
                </Link>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-3xl bg-[#ece3d9] min-h-[220px] flex flex-col justify-between p-5 shadow-sm transition hover:shadow-md group">
              <SafeImage
                src="/images/promo/promo-pumpkins-basket.png"
                alt="Esenciales para tus invitados"
                width={400}
                height={300}
                className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-105 z-0"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-[#ece3d9]/95 via-[#ece3d9]/65 to-transparent z-[1] pointer-events-none" />
              <div className="relative z-10 space-y-1">
                <h4 className="text-xs sm:text-sm font-extrabold text-[#0d2146] leading-snug">
                  Esenciales para tus invitados de temporada
                </h4>
                <Link href="/" className="inline-block text-xs font-bold underline underline-offset-4 text-ink-900 hover:text-brand-600 transition">
                  Comprar
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* --- CARD 5: RIGHT TALL CARD --- */}
        <div className="relative overflow-hidden rounded-3xl bg-[#f5f1ec] min-h-[460px] flex flex-col justify-between p-6 shadow-sm transition hover:shadow-md lg:col-span-3 group">
          <SafeImage
            src="/images/promo/promo-pumpkin-treats-tall.png"
            alt="Sabor a calabaza está de regreso"
            width={500}
            height={700}
            className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-105 z-0"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#f5f1ec]/90 via-[#f5f1ec]/55 to-transparent z-[1] pointer-events-none" />
          <div className="relative z-10 space-y-1.5">
            <span className="text-xs sm:text-sm font-bold text-ink-900">
              Clásicos de otoño y nuevos favoritos
            </span>
            <h3 className="text-lg sm:text-xl font-extrabold text-[#0d2146] leading-snug">
              ¡Todo lo que tiene sabor a calabaza está de regreso!
            </h3>
            <Link href="/" className="inline-block text-xs sm:text-sm font-bold text-ink-900 underline underline-offset-4 pt-1 hover:text-brand-600 transition">
              Comprar
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
