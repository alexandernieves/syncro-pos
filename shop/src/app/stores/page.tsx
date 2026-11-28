export const dynamic = "force-dynamic";
export const revalidate = 0;

import Link from "next/link";
import { ArrowRight, MapPin, Package, Store, Truck } from "lucide-react";
import { getHomeShowcaseData } from "@/lib/catalog";

export const metadata = {
  title: "Tiendas verificadas",
  description: "Explora todos los comercios activos en Syncro Shop con inventario real sincronizado desde Syncro POS.",
};

export default async function StoresDirectoryPage() {
  const { stores } = await getHomeShowcaseData();

  return (
    <main className="mx-auto min-h-screen max-w-[1920px] px-4 pb-28 pt-6 sm:px-8 md:px-12 md:pb-16 lg:px-16 xl:px-24">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-ink-900 md:text-3xl">
            Directorio de tiendas
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            {stores.length} {stores.length === 1 ? "comercio activo" : "comercios activos"} con inventario real en vivo
          </p>
        </div>
        <Link
          href="/?offers=1"
          className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-4 py-2 text-xs font-bold text-brand-700 transition hover:bg-brand-100"
        >
          Ver ofertas de hoy
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {stores.length === 0 ? (
        <div className="mx-auto my-12 max-w-md rounded-3xl border border-ink-200 bg-white p-10 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
            <Store className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-extrabold text-ink-900">Aún no hay tiendas publicadas</h2>
          <p className="mt-1.5 text-sm text-ink-500">
            Cuando un comercio active Syncro Shop desde su POS aparecerá aquí automáticamente.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {stores.map((store) => {
            const href = store.slug ? `/tienda/${store.slug}` : "/";
            const initial = store.name.slice(0, 1).toUpperCase();
            return (
              <Link
                key={store.businessId}
                href={href}
                className="group flex flex-col justify-between rounded-3xl border border-ink-200/80 bg-white p-5 shadow-2xs transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md"
              >
                <div className="flex items-start gap-3.5">
                  <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-ink-100 bg-brand-50 text-lg font-black text-brand-600">
                    {store.logo ? (
                      <img src={store.logo} alt={store.name} className="h-full w-full object-cover" />
                    ) : (
                      initial || <Store className="h-6 w-6" />
                    )}
                    {store.isOpenNow !== null && (
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white ${
                          store.isOpenNow ? "bg-emerald-500" : "bg-ink-300"
                        }`}
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-base font-extrabold text-ink-900 group-hover:text-brand-600 transition-colors">
                        {store.name}
                      </h2>
                    </div>
                    {store.city && (
                      <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-ink-500">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{store.city}</span>
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {store.isOpenNow === true && (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-700">
                          Abierto ahora
                        </span>
                      )}
                      {store.isOpenNow === false && (
                        <span className="rounded-full bg-ink-100 px-2.5 py-0.5 font-semibold text-ink-500">
                          Cerrado
                        </span>
                      )}
                      {store.deliveryEnabled && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-700">
                          <Truck className="h-3 w-3" />
                          Delivery
                        </span>
                      )}
                      {store.pickupEnabled && (
                        <span className="rounded-full bg-ink-100 px-2.5 py-0.5 font-medium text-ink-700">
                          Retiro
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-ink-100 pt-3 text-xs font-semibold text-ink-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Package className="h-3.5 w-3.5 text-brand-500" />
                    {store.productCount} {store.productCount === 1 ? "producto" : "productos"}
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-brand-600 group-hover:translate-x-0.5 transition-transform">
                    Entrar
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}

