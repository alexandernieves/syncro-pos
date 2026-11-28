import Link from "next/link";
import { ArrowRight, CheckCircle2, Flame, ShieldCheck, Store, Truck } from "lucide-react";

type HeroBannerProps = {
  storeCount: number;
  productCount: number;
  offerCount: number;
};

export function HeroBanner({ storeCount, productCount, offerCount }: HeroBannerProps) {
  return (
    <section className="relative mb-8 overflow-hidden rounded-3xl border border-[#f2dfd4] bg-gradient-to-br from-[#FFF6F0] via-[#FAF5EE] to-[#FFF0E6] p-6 sm:p-8 lg:p-10">
      {/* Subtle warm radial glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-brand-500/10 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-20 left-1/3 h-56 w-56 rounded-full bg-amber-400/10 blur-3xl"
      />

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl space-y-3.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/90 px-3.5 py-1 text-xs font-bold text-brand-700 shadow-2xs">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>
              {storeCount > 0
                ? `${storeCount} ${storeCount === 1 ? "comercio activo" : "comercios activos"} · ${productCount} productos en stock real`
                : "Marketplace local conectado en tiempo real"}
            </span>
          </div>

          <h1 className="text-2xl font-black tracking-tight text-ink-900 sm:text-4xl lg:leading-[1.1]">
            Compra directo en los comercios de tu ciudad,{" "}
            <span className="text-brand-600">sin intermediarios.</span>
          </h1>

          <p className="max-w-xl text-sm leading-relaxed text-ink-600 sm:text-base">
            Inventario sincronizado al instante con Syncro POS. Pide en segundos, elige delivery o retiro en tienda y paga al recibir.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {offerCount > 0 ? (
              <Link
                href="/?offers=1"
                className="inline-flex items-center gap-2 rounded-full bg-brand-500 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-600 active:scale-[0.98]"
              >
                <Flame className="h-4 w-4" />
                Ver {offerCount} {offerCount === 1 ? "oferta hoy" : "ofertas de hoy"}
              </Link>
            ) : (
              <Link
                href="/?sort=newest"
                className="inline-flex items-center gap-2 rounded-full bg-brand-500 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-600 active:scale-[0.98]"
              >
                Explorar novedades
                <ArrowRight className="h-4 w-4" />
              </Link>
            )}
            <Link
              href="/stores"
              className="inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white px-5 py-2.5 text-sm font-bold text-ink-800 shadow-2xs transition hover:border-ink-300 hover:bg-ink-50"
            >
              <Store className="h-4 w-4 text-brand-500" />
              Ver tiendas
            </Link>
          </div>
        </div>

        {/* Right Trust Pillars */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:w-[340px] lg:grid-cols-1">
          {[
            { icon: CheckCircle2, title: "Stock en tiempo real", desc: "Directo del inventario del local" },
            { icon: ShieldCheck, title: "Paga al recibir", desc: "Sin comisiones ocultas ni sorpresas" },
            { icon: Truck, title: "Delivery o retiro", desc: "Recibe rápido o pasa a buscarlo" },
          ].map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="flex items-center gap-3 rounded-2xl border border-[#efe2d8] bg-white/85 px-4 py-3 shadow-2xs backdrop-blur-xs"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-ink-900">{title}</p>
                <p className="truncate text-[11px] text-ink-500">{desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

