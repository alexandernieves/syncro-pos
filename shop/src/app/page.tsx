export const dynamic = "force-dynamic";
export const revalidate = 0;

import { AdsPromoGrid } from "@/components/ads-promo-grid";
import { StoreShelf } from "@/components/store/store-shelf";
import { ProductGrid } from "@/components/store/product-grid";
import { getHomeShelves, hasActiveFilters, searchCatalog, type CatalogFilters } from "@/lib/catalog";
import { getPublicAds } from "@/lib/pos-api";

type HomePageProps = {
  searchParams: Promise<CatalogFilters & { page?: string }>;
};

export default async function HomePage({ searchParams }: HomePageProps) {
  const { page, ...filters } = await searchParams;

  // Searching or filtering: one result grid across every store.
  if (hasActiveFilters(filters)) {
    const results = await searchCatalog(filters);
    return (
      <main className="mx-auto min-h-screen max-w-[1920px] px-4 pb-14 pt-6 sm:px-8 md:px-12 lg:px-16 xl:px-24">
        <div className="mb-6">
          <h1 className="text-xl font-bold text-ink-900 md:text-2xl">
            {filters.q ? `Resultados para “${filters.q}”` : "Resultados"}
          </h1>
          <p className="text-sm text-ink-500">{results.length} {results.length === 1 ? "producto" : "productos"}</p>
        </div>
        <ProductGrid products={results} page={Number(page) || 1} basePath="/" params={filters} />
      </main>
    );
  }

  const [shelves, adsConfig] = await Promise.all([getHomeShelves(), getPublicAds()]);
  return (
    <main className="mx-auto min-h-screen max-w-[1920px] px-4 pb-14 pt-6 sm:px-8 md:px-12 lg:px-16 xl:px-24">
      {shelves.length === 0 ? (
        <section className="py-20 text-center">
          <p className="text-lg font-semibold text-ink-900">Todavía no hay tiendas publicadas</p>
          <p className="text-ink-600">Vuelve pronto para descubrir productos de comercios cerca de ti.</p>
        </section>
      ) : (
        <div className="space-y-12">
          {shelves.map((shelf, index) => (
            <div key={shelf.businessId} className="space-y-12">
              <StoreShelf shelf={shelf} priority={index === 0} />
              {/* Promotions after the first store */}
              {index === 0 && <AdsPromoGrid config={adsConfig} />}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
