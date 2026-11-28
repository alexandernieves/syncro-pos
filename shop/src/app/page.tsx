export const dynamic = "force-dynamic";
export const revalidate = 0;

import { AdsPromoGrid } from "@/components/ads-promo-grid";
import { HeroBanner } from "@/components/home/hero-banner";
import { StoresStrip } from "@/components/home/stores-strip";
import { StoreShelf } from "@/components/store/store-shelf";
import { ProductGrid } from "@/components/store/product-grid";
import { getHomeShowcaseData, hasActiveFilters, searchCatalog, type CatalogFilters } from "@/lib/catalog";

type HomePageProps = {
  searchParams: Promise<CatalogFilters & { page?: string }>;
};

export default async function HomePage({ searchParams }: HomePageProps) {
  const { page, ...filters } = await searchParams;

  // Searching or filtering: one result grid across every store.
  if (hasActiveFilters(filters)) {
    const results = await searchCatalog(filters);
    const title = filters.q
      ? `Resultados para “${filters.q}”`
      : filters.offers === "1"
        ? "Ofertas de hoy"
        : filters.category
          ? filters.category
          : "Resultados";
    return (
      <main className="mx-auto min-h-screen max-w-[1920px] px-4 pb-24 pt-6 sm:px-8 md:px-12 md:pb-14 lg:px-16 xl:px-24">
        <div className="mb-6">
          <h1 className="text-xl font-black tracking-tight text-ink-900 md:text-2xl">{title}</h1>
          <p className="text-sm text-ink-500">
            {results.length} {results.length === 1 ? "producto" : "productos"}
          </p>
        </div>
        <ProductGrid products={results} page={Number(page) || 1} basePath="/" params={filters} />
      </main>
    );
  }

  const { shelves, offers, stores, stats } = await getHomeShowcaseData();
  return (
    <main className="mx-auto min-h-screen max-w-[1920px] px-4 pb-24 pt-4 sm:px-8 md:px-12 md:pb-14 lg:px-16 xl:px-24">
      <HeroBanner
        storeCount={stats.storeCount}
        productCount={stats.productCount}
        offerCount={stats.offerCount}
      />

      <StoresStrip stores={stores} />

      {shelves.length === 0 ? (
        <section className="rounded-3xl border border-ink-200 bg-white py-20 text-center shadow-2xs">
          <p className="text-lg font-bold text-ink-900">Todavía no hay tiendas publicadas</p>
          <p className="mt-1 text-sm text-ink-600">
            Vuelve pronto para descubrir productos de comercios reales cerca de ti.
          </p>
        </section>
      ) : (
        <div className="space-y-12">
          {shelves.map((shelf, index) => (
            <div key={shelf.businessId} className="space-y-12">
              <StoreShelf shelf={shelf} priority={index === 0} />
              {index === 0 && <AdsPromoGrid offers={offers} offerCount={stats.offerCount} />}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
