import Link from "next/link";
import { Clock, MapPin, MessageCircle, Phone, Store, Truck } from "lucide-react";
import { DAY_LABELS, isStoreOpenNow, type StorefrontStore } from "@/lib/storefront";
import { formatUSD, whatsappLink } from "@/lib/format";

const DAY_ORDER = ["lun", "mar", "mie", "jue", "vie", "sab", "dom"] as const;

/** Seller block: identity, contact, opening hours, delivery and real location on the map. */
export function StoreInfoCard({ store, productName }: { store: StorefrontStore; productName: string }) {
  const openNow = isStoreOpenNow(store.schedule);
  const hasCoords = store.latitude !== null && store.longitude !== null;
  const mapQuery = hasCoords ? `${store.latitude},${store.longitude}` : store.address;

  return (
    <section className="overflow-hidden rounded-3xl border border-ink-200 bg-surface shadow-sm">
      <div className="space-y-5 p-5 md:p-7">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-ink-200 bg-ink-50">
              {store.logo ? <img src={store.logo} alt="" className="h-full w-full object-cover" /> : <Store className="h-6 w-6 text-ink-400" />}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">Vendido por</p>
              <h2 className="text-lg font-bold text-ink-900">{store.name}</h2>
              {openNow !== null && (
                <span className={`mt-0.5 inline-flex items-center gap-1.5 text-xs font-semibold ${openNow ? "text-emerald-600" : "text-ink-500"}`}>
                  <span className={`h-2 w-2 rounded-full ${openNow ? "bg-emerald-500" : "bg-ink-400"}`} />
                  {openNow ? "Abierto ahora" : "Cerrado ahora"}
                </span>
              )}
            </div>
          </div>
          {store.slug && (
            <Link href={`/tienda/${store.slug}`} className="shrink-0 rounded-full border border-ink-300 px-4 py-2 text-sm font-semibold text-ink-800 hover:bg-ink-100">
              Ver tienda
            </Link>
          )}
        </div>

        {store.description && <p className="text-sm text-ink-600">{store.description}</p>}

        <div className="grid gap-4 text-sm md:grid-cols-2">
          <div className="space-y-3">
            {store.address && (
              <p className="flex gap-2 text-ink-700"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />{store.address}</p>
            )}
            {store.phone && (
              <p className="flex gap-2 text-ink-700"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />{store.phone}</p>
            )}
            {(store.pickupEnabled || store.deliveryEnabled) && (
              <div className="flex gap-2 text-ink-700">
                <Truck className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                <div>
                  {store.pickupEnabled && <p>Retiro en tienda gratis</p>}
                  {store.deliveryEnabled && (
                    <p>
                      Delivery {store.deliveryCost > 0 ? formatUSD(store.deliveryCost) : "gratis"}
                      {store.freeDeliveryFrom ? ` · gratis desde ${formatUSD(store.freeDeliveryFrom)}` : ""}
                    </p>
                  )}
                  {store.deliveryTime && <p className="text-ink-500">{store.deliveryTime}</p>}
                </div>
              </div>
            )}
          </div>

          {store.schedule && (
            <div className="flex gap-2 text-ink-700">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
              <dl className="grid flex-1 grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
                {DAY_ORDER.map((day) => {
                  const hours = store.schedule?.[day];
                  return (
                    <div key={day} className="contents">
                      <dt className="text-ink-500">{DAY_LABELS[day]}</dt>
                      <dd className={hours ? "text-ink-800" : "text-ink-400"}>{hours ? `${hours[0]} – ${hours[1]}` : "Cerrado"}</dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          )}
        </div>

        {store.whatsapp && (
          <a
            href={whatsappLink(store.whatsapp, `Hola, tengo una pregunta sobre "${productName}" que vi en Syncro Shop.`)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-[#25D366] px-5 py-2.5 text-sm font-semibold text-white hover:brightness-95"
          >
            <MessageCircle className="h-4 w-4" /> Escribir al vendedor por WhatsApp
          </a>
        )}

        {store.returnPolicy && (
          <p className="rounded-2xl bg-ink-50 p-3 text-xs text-ink-600">
            <span className="font-semibold text-ink-800">Cambios y devoluciones: </span>
            {store.returnPolicy}
          </p>
        )}
      </div>

      {mapQuery && (
        <iframe
          title={`Ubicación de ${store.name}`}
          src={`https://www.google.com/maps?hl=es&q=${encodeURIComponent(mapQuery)}&z=16&output=embed`}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          className="h-64 w-full border-0 border-t border-ink-200 md:h-80"
        />
      )}
    </section>
  );
}
