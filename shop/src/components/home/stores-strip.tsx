import Link from "next/link";
import { ChevronRight, MapPin, Store, Truck } from "lucide-react";
import type { HomeStoreSummary } from "@/lib/catalog";

export function StoresStrip({ stores }: { stores: HomeStoreSummary[] }) {
  if (stores.length === 0) return null;

  return (
    <section className="mb-10 space-y-3.5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-ink-900 sm:text-xl">
            Tiendas verificadas
          </h2>
          <p className="text-xs text-ink-500">Comercios reales con inventario sincronizado</p>
        </div>
        <Link
          href="/stores"
          className="inline-flex items-center gap-1 rounded-full border border-ink-200 bg-white px-3.5 py-1.5 text-xs font-bold text-ink-800 shadow-2xs transition hover:border-brand-300 hover:text-brand-600"
        >
          Ver todas
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="hide-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 py-1 snap-x snap-mandatory">
        {stores.map((store) => {
          const href = store.slug ? `/tienda/${store.slug}` : "/stores";
          const initial = store.name.slice(0, 1).toUpperCase();
          return (
            <Link
              key={store.businessId}
              href={href}
              className="group flex min-w-[235px] max-w-[255px] shrink-0 snap-start items-center gap-3.5 rounded-2xl border border-ink-200/80 bg-white p-3.5 shadow-2xs transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md"
            >
              <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink-100 bg-brand-50 text-base font-black text-brand-600">
                {store.logo ? (
                  <img src={store.logo} alt={store.name} className="h-full w-full object-cover" />
                ) : (
                  initial || <Store className="h-5 w-5" />
                )}
                {store.isOpenNow !== null && (
                  <span
                    title={store.isOpenNow ? "Abierto ahora" : "Cerrado"}
                    className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white ${
                      store.isOpenNow ? "bg-emerald-500" : "bg-ink-300"
                    }`}
                  />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate text-sm font-bold text-ink-900 group-hover:text-brand-600 transition-colors">
                  {store.name}
                </p>
                <div className="flex items-center gap-1.5 text-[11px] text-ink-500">
                  {store.isOpenNow === true ? (
                    <span className="font-semibold text-emerald-600">Abierto</span>
                  ) : store.isOpenNow === false ? (
                    <span className="font-medium text-ink-400">Cerrado</span>
                  ) : null}
                  {store.isOpenNow !== null && <span>·</span>}
                  <span>{store.productCount} prod.</span>
                </div>
                <div className="flex items-center gap-2 pt-0.5 text-[11px] text-ink-500">
                  {store.deliveryEnabled && (
                    <span className="inline-flex items-center gap-0.5 font-medium text-brand-700">
                      <Truck className="h-3 w-3" />
                      Delivery
                    </span>
                  )}
                  {store.city && (
                    <span className="inline-flex items-center gap-0.5 truncate">
                      <MapPin className="h-3 w-3 shrink-0" />
                      <span className="truncate">{store.city}</span>
                    </span>
                  )}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

