import Link from "next/link";
import { ChevronLeft, ChevronRight, SearchX } from "lucide-react";
import { ProductCard } from "@/components/store/product-card";
import { PAGE_SIZE, type CatalogCard } from "@/lib/catalog";

type ProductGridProps = {
  products: CatalogCard[];
  page: number;
  /** Builds the URL of another page keeping the current filters. */
  basePath: string;
  params: Record<string, string | undefined>;
  showStore?: boolean;
  emptyMessage?: string;
};

export function ProductGrid({ products, page, basePath, params, showStore = true, emptyMessage }: ProductGridProps) {
  const totalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), totalPages);
  const visible = products.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const href = (p: number) => {
    const qs = new URLSearchParams(Object.entries({ ...params, page: p > 1 ? String(p) : undefined }).filter(([, v]) => v) as [string, string][]);
    return `${basePath}${qs.toString() ? `?${qs}` : ""}`;
  };

  if (products.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-ink-300 py-16 text-center">
        <SearchX className="h-10 w-10 text-ink-300" strokeWidth={1.4} />
        <p className="font-semibold text-ink-900">No encontramos productos</p>
        <p className="max-w-sm text-sm text-ink-500">{emptyMessage ?? "Prueba con otra búsqueda o quita algunos filtros."}</p>
        <Link href={basePath} className="text-sm font-semibold text-brand-600 hover:text-brand-700">Quitar filtros</Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {visible.map((product) => <ProductCard key={product.id} product={product} showStore={showStore} />)}
      </div>
      {totalPages > 1 && (
        <nav aria-label="Páginas" className="flex items-center justify-center gap-2">
          {current > 1 ? (
            <Link href={href(current - 1)} className="flex items-center gap-1 rounded-full border border-ink-300 px-4 py-2 text-sm font-semibold text-ink-800 hover:bg-ink-100"><ChevronLeft className="h-4 w-4" /> Anterior</Link>
          ) : <span />}
          <span className="px-3 text-sm text-ink-600">Página {current} de {totalPages}</span>
          {current < totalPages ? (
            <Link href={href(current + 1)} className="flex items-center gap-1 rounded-full border border-ink-300 px-4 py-2 text-sm font-semibold text-ink-800 hover:bg-ink-100">Siguiente <ChevronRight className="h-4 w-4" /></Link>
          ) : <span />}
        </nav>
      )}
    </div>
  );
}
