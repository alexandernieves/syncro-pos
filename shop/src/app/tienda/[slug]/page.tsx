export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, MapPin, MessageCircle, Search, Store, Truck } from "lucide-react";
import { applyFilters, getStorePage, type CatalogFilters } from "@/lib/catalog";
import { isStoreOpenNow } from "@/lib/storefront";
import { formatUSD, whatsappLink } from "@/lib/format";
import { ProductGrid } from "@/components/store/product-grid";
import { StoreInfoCard } from "@/components/product/store-info-card";

type StorePageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<CatalogFilters & { page?: string }>;
};

const SORTS: [string, string][] = [
  ["", "Destacados"],
  ["newest", "Más recientes"],
  ["price_asc", "Precio: más bajo"],
  ["price_desc", "Precio: más alto"],
];

export async function generateMetadata({ params }: StorePageProps): Promise<Metadata> {
  const { slug } = await params;
  const store = await getStorePage(slug);
  if (!store) return { title: "Tienda no disponible | Syncro Shop" };
  return {
    title: `${store.name} | Syncro Shop`,
    description: store.description?.slice(0, 160) || `Compra en ${store.name} con pago al recibir.`,
    openGraph: { images: [store.banner || store.logo || ""].filter(Boolean) },
  };
}

export default async function StorePage({ params, searchParams }: StorePageProps) {
  const { slug } = await params;
  const { page, ...filters } = await searchParams;
  const store = await getStorePage(slug);
  if (!store) notFound();

  const products = applyFilters(store.products, filters);
  const openNow = isStoreOpenNow(store.schedule);
  const basePath = `/tienda/${store.slug}`;
  const linkWith = (changes: Partial<CatalogFilters>) => {
    const next = { ...filters, ...changes };
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]);
    return `${basePath}${qs.toString() ? `?${qs}` : ""}`;
  };

  return (
    <main className="mx-auto min-h-screen max-w-[1920px] px-4 pb-16 pt-4 sm:px-8 md:px-12 lg:px-16 xl:px-24">
      {/* Header */}
      <section className="overflow-hidden rounded-3xl border border-ink-200 bg-surface shadow-sm">
        <div className="h-32 bg-gradient-to-r from-brand-500 via-brand-400 to-amber-300 md:h-48">
          {store.banner && <img src={store.banner} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="flex flex-col gap-5 px-5 pb-6 md:flex-row md:items-end md:justify-between md:px-8">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:gap-5">
            <div className="-mt-10 flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-surface bg-white shadow-md md:-mt-12 md:h-24 md:w-24">
              {store.logo ? <img src={store.logo} alt="" className="h-full w-full object-cover" /> : <Store className="h-8 w-8 text-ink-400" />}
            </div>
            <div className="space-y-1.5">
              <h1 className="text-2xl font-bold text-ink-900 md:text-3xl">{store.name}</h1>
              {store.description && <p className="max-w-2xl text-sm text-ink-600">{store.description}</p>}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-600">
                {openNow !== null && (
                  <span className={`inline-flex items-center gap-1.5 font-semibold ${openNow ? "text-emerald-600" : "text-ink-500"}`}>
                    <Clock className="h-3.5 w-3.5" /> {openNow ? "Abierto ahora" : "Cerrado ahora"}
                  </span>
                )}
                {store.address && <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-brand-500" />{store.address}</span>}
                {store.deliveryEnabled && (
                  <span className="inline-flex items-center gap-1.5">
                    <Truck className="h-3.5 w-3.5 text-brand-500" />
                    Delivery {store.deliveryCostMode === "TO_AGREE" ? "a convenir" : store.deliveryCost > 0 ? formatUSD(store.deliveryCost) : "gratis"}
                    {store.freeDeliveryFrom ? ` · gratis desde ${formatUSD(store.freeDeliveryFrom)}` : ""}
                  </span>
                )}
                {store.pickupEnabled && <span>Retiro en tienda</span>}
                {store.minOrderAmount > 0 && <span>Pedido mínimo {formatUSD(store.minOrderAmount)}</span>}
              </div>
            </div>
          </div>
          {store.whatsapp && (
            <a href={whatsappLink(store.whatsapp, `Hola ${store.name}, te escribo desde Syncro Shop.`)} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 py-2.5 text-sm font-semibold text-white hover:brightness-95">
              <MessageCircle className="h-4 w-4" /> WhatsApp
            </a>
          )}
        </div>
      </section>

      {/* Toolbar */}
      <div className="mt-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <form action={basePath} className="relative w-full lg:max-w-md">
          {Object.entries(filters).filter(([k, v]) => v && k !== "q").map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input
            name="q"
            defaultValue={filters.q ?? ""}
            placeholder={`Buscar en ${store.name}`}
            className="w-full rounded-full border border-ink-300 bg-surface py-2.5 pl-11 pr-4 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
          />
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-ink-500">Ordenar:</span>
          {SORTS.map(([value, label]) => (
            <Link key={value} href={linkWith({ sort: value || undefined })} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${(filters.sort ?? "") === value ? "border-ink-900 bg-ink-900 text-white" : "border-ink-300 text-ink-700 hover:border-ink-500"}`}>
              {label}
            </Link>
          ))}
        </div>
      </div>

      {store.categories.length > 1 && (
        <div className="hide-scrollbar mt-4 flex gap-2 overflow-x-auto pb-1">
          <Link href={linkWith({ category: undefined })} className={`shrink-0 rounded-full border px-4 py-2 text-sm font-medium ${!filters.category ? "border-brand-500 bg-brand-50 text-brand-700" : "border-ink-200 text-ink-700 hover:border-ink-400"}`}>
            Todo
          </Link>
          {store.categories.map((category) => (
            <Link key={category} href={linkWith({ category })} className={`shrink-0 rounded-full border px-4 py-2 text-sm font-medium ${filters.category?.toLowerCase() === category.toLowerCase() ? "border-brand-500 bg-brand-50 text-brand-700" : "border-ink-200 text-ink-700 hover:border-ink-400"}`}>
              {category}
            </Link>
          ))}
        </div>
      )}

      <p className="mb-4 mt-6 text-sm text-ink-500">
        {products.length} {products.length === 1 ? "producto" : "productos"}
        {filters.q ? ` para “${filters.q}”` : ""}
      </p>
      <ProductGrid products={products} page={Number(page) || 1} basePath={basePath} params={filters} showStore={false} emptyMessage={`${store.name} no tiene productos con esos filtros.`} />

      <div className="mt-16">
        <StoreInfoCard
          productName={store.name}
          store={{
            businessId: store.businessId,
            name: store.name,
            slug: null, // already on the store page: hide "Ver tienda"
            logo: store.logo,
            description: null,
            address: store.address,
            latitude: store.latitude,
            longitude: store.longitude,
            whatsapp: store.whatsapp,
            phone: store.phone,
            schedule: store.schedule,
            pickupEnabled: store.pickupEnabled,
            deliveryEnabled: store.deliveryEnabled,
            deliveryCost: store.deliveryCost,
            freeDeliveryFrom: store.freeDeliveryFrom,
            deliveryTime: store.deliveryTime,
            returnPolicy: store.returnPolicy,
            showBolivares: false,
            exchangeRate: 0,
          }}
        />
      </div>
    </main>
  );
}
