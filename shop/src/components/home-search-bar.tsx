"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useFormStatus } from "react-dom";
import { ChevronDown, MapPin, Package, Search, SlidersHorizontal, Store } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { LocationMap } from "@/components/location-map";
import {
  PUBLISHED_OPTIONS,
  SORT_OPTIONS,
  STOCK_OPTIONS,
  type PublishedOption,
  type SortOption,
  type StockOption,
} from "@/lib/search-filters";

type HomeSearchBarProps = {
  initialLocation?: string;
  initialQuery?: string;
  initialSort?: string;
  initialMinPrice?: string;
  initialMaxPrice?: string;
  initialStock?: string;
  initialPublished?: string;
  defaultActivePanel?: "where" | "filters" | "who" | null;
  /** Where the search goes: the current store page, or the home results. */
  action?: string;
};

function FilterSection({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-ink-200 py-3 last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="font-semibold text-ink-900">{title}</span>
        <ChevronDown
          className={`h-4 w-4 text-ink-500 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open ? <div className="mt-2">{children}</div> : null}
    </div>
  );
}

function RadioRow({
  label,
  checked,
  onSelect,
}: {
  label: string;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-left text-sm text-ink-700 hover:bg-ink-100 transition-colors"
    >
      <span className={checked ? "font-semibold text-ink-900" : ""}>{label}</span>
      <span
        className={`flex h-5 w-5 items-center justify-center rounded-full border-2 transition-colors ${
          checked ? "border-brand-500" : "border-ink-300"
        }`}
      >
        {checked ? <span className="h-2.5 w-2.5 rounded-full bg-brand-500" /> : null}
      </span>
    </button>
  );
}

function SearchSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      disabled={pending}
      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand-500 px-6 py-3.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-600 transition-all disabled:opacity-70 md:w-auto"
    >
      <Search className="h-4 w-4" />
      {pending ? "Buscando..." : "Buscar"}
    </button>
  );
}

const gooeyTransition = {
  duration: 0.28,
  ease: [0.16, 1, 0.3, 1],
} as const;

export function HomeSearchBar({
  initialLocation,
  initialQuery,
  initialSort,
  initialMinPrice,
  initialMaxPrice,
  initialStock,
  initialPublished,
  defaultActivePanel = null,
  action = "/",
}: HomeSearchBarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [activePanel, setActivePanel] = useState<"where" | "filters" | "who" | null>(defaultActivePanel);
  const [location, setLocation] = useState(initialLocation ?? "");
  const [query, setQuery] = useState(initialQuery ?? "");
  const mobileQueryRef = useRef<HTMLInputElement>(null);
  const desktopQueryRef = useRef<HTMLInputElement>(null);
  const [sort, setSort] = useState<SortOption>(
    SORT_OPTIONS.some((o) => o.value === initialSort) ? (initialSort as SortOption) : "suggested"
  );
  const [minPrice, setMinPrice] = useState(initialMinPrice ?? "");
  const [maxPrice, setMaxPrice] = useState(initialMaxPrice ?? "");
  const [stock, setStock] = useState<StockOption>(
    STOCK_OPTIONS.some((o) => o.value === initialStock) ? (initialStock as StockOption) : "all"
  );
  const [published, setPublished] = useState<PublishedOption>(
    PUBLISHED_OPTIONS.some((o) => o.value === initialPublished)
      ? (initialPublished as PublishedOption)
      : "all"
  );
  const [liveOpen, setLiveOpen] = useState(false);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveResults, setLiveResults] = useState<{
    products: { id: string; name: string; image: string | null; price: number; promoPrice: number | null; storeName: string; stock: number }[];
    stores: { businessId: string; name: string; slug: string | null; logo: string | null; city: string | null }[];
  }>({ products: [], stores: [] });

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setLiveResults({ products: [], stores: [] });
      setLiveLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLiveLoading(true);
      try {
        const res = await fetch(`/api/catalog/search?q=${encodeURIComponent(trimmed)}&limit=6`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json();
          setLiveResults({
            products: Array.isArray(data.products) ? data.products : [],
            stores: Array.isArray(data.stores) ? data.stores : [],
          });
        }
      } catch {
        // Ignore aborted requests
      } finally {
        setLiveLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    if (activePanel !== "who") return;
    const isDesktop = window.matchMedia("(min-width: 768px)").matches;
    (isDesktop ? desktopQueryRef : mobileQueryRef).current?.focus();
  }, [activePanel]);

  const filtersLabel = useMemo(() => {
    const parts: string[] = [];
    if (sort !== "suggested") parts.push(SORT_OPTIONS.find((o) => o.value === sort)!.short);
    if (minPrice || maxPrice) parts.push(`$${minPrice || "0"} - ${maxPrice ? `$${maxPrice}` : "más"}`);
    if (stock !== "all") parts.push(STOCK_OPTIONS.find((o) => o.value === stock)!.label);
    if (published !== "all") parts.push(PUBLISHED_OPTIONS.find((o) => o.value === published)!.label);
    return parts.length > 0 ? parts.join(" · ") : "Agregar filtros";
  }, [sort, minPrice, maxPrice, stock, published]);

  useEffect(() => {
    function onMouseDown(event: MouseEvent) {
      if (!containerRef.current) return;
      const target = event.target as Node;
      if (!containerRef.current.contains(target)) {
        setActivePanel(null);
        setLiveOpen(false);
      }
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  return (
    <div ref={containerRef} className="relative rounded-[32px] bg-surface p-2.5 shadow-sm md:border md:border-ink-200 md:p-3">
      {/* Backdrop overlay for mobile panel dismissal */}
      {activePanel ? (
        <button
          type="button"
          aria-label="Cerrar panel"
          className="fixed inset-0 z-10 bg-ink-900/10 backdrop-blur-[1px] md:hidden"
          onClick={() => setActivePanel(null)}
        />
      ) : null}

      <form action={action} className="rounded-2xl border border-ink-200/90 bg-white p-1.5 shadow-xs md:rounded-full md:border-ink-300 md:p-1.5">
        {/* Compact Mobile View (iOS & Android optimized) */}
        <div className="space-y-2 md:hidden">
          <div className="flex items-center gap-1.5 rounded-xl bg-ink-50/80 pl-3 pr-1 py-1 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-500/20">
            <Search className="h-4 w-4 shrink-0 text-ink-400" />
            <input
              ref={mobileQueryRef}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setLiveOpen(true);
              }}
              onFocus={() => {
                setActivePanel(null);
                setLiveOpen(true);
              }}
              placeholder="¿Qué estás buscando?"
              className="min-w-0 flex-1 bg-transparent py-1.5 text-base text-ink-900 placeholder:text-ink-500 outline-none"
            />
            <button
              type="submit"
              className="shrink-0 rounded-lg bg-brand-500 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition active:scale-95"
            >
              Buscar
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setActivePanel(activePanel === "where" ? null : "where")}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition ${
                activePanel === "where"
                  ? "border-brand-500 bg-brand-50 text-brand-700"
                  : "border-ink-200 bg-surface text-ink-700"
              }`}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-brand-500" />
              <span className="truncate">{location || "Ubicación"}</span>
            </button>

            <button
              type="button"
              onClick={() => setActivePanel(activePanel === "filters" ? null : "filters")}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition ${
                activePanel === "filters"
                  ? "border-brand-500 bg-brand-50 text-brand-700"
                  : "border-ink-200 bg-surface text-ink-700"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-brand-500" />
              <span className="truncate">{filtersLabel === "Agregar filtros" ? "Filtros" : filtersLabel}</span>
            </button>
          </div>
        </div>

        {/* Desktop Grid View */}
        <div className="hidden gap-1 md:grid md:grid-cols-[1fr_1fr_2.4fr_auto]">
          <button
            type="button"
            onClick={() => setActivePanel(activePanel === "where" ? null : "where")}
            className={`rounded-full px-5 py-2 text-left transition-all ${
              activePanel === "where"
                ? "bg-surface shadow-md ring-2 ring-brand-500/20 border-brand-500"
                : "hover:bg-ink-100/80 border-transparent"
            }`}
          >
            <span className="block text-xs font-bold text-ink-900 tracking-wide">Ubicación</span>
            <span className="block text-sm text-ink-600 truncate max-w-[200px]">
              {location || "Selecciona tu ubicación"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActivePanel(activePanel === "filters" ? null : "filters")}
            className={`rounded-full px-5 py-2 text-left transition-all ${
              activePanel === "filters"
                ? "bg-surface shadow-md ring-2 ring-brand-500/20 border-brand-500"
                : "hover:bg-ink-100/80 border-transparent"
            }`}
          >
            <span className="block text-xs font-bold text-ink-900 tracking-wide">Filtros</span>
            <span className="block text-sm text-ink-600 truncate">{filtersLabel}</span>
          </button>

          <label className="cursor-text rounded-full px-5 py-2 text-left transition-all hover:bg-ink-100/80 focus-within:bg-surface focus-within:shadow-md focus-within:ring-2 focus-within:ring-brand-500/20">
            <span className="block text-xs font-bold text-ink-900 tracking-wide">Buscar</span>
            <input
              ref={desktopQueryRef}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setLiveOpen(true);
              }}
              onFocus={() => {
                setActivePanel(null);
                setLiveOpen(true);
              }}
              placeholder="¿Qué estás buscando?"
              className="block w-full bg-transparent text-sm text-ink-900 placeholder:text-ink-600 outline-none"
            />
          </label>

          <SearchSubmitButton />
        </div>

        {/* Hidden Form Inputs */}
        <input type="hidden" name="location" value={location} />
        {query.trim() ? <input type="hidden" name="q" value={query.trim()} /> : null}
        {sort !== "suggested" ? <input type="hidden" name="sort" value={sort} /> : null}
        {minPrice ? <input type="hidden" name="minPrice" value={minPrice} /> : null}
        {maxPrice ? <input type="hidden" name="maxPrice" value={maxPrice} /> : null}
        {stock !== "all" ? <input type="hidden" name="stock" value={stock} /> : null}
        {published !== "all" ? <input type="hidden" name="published" value={published} /> : null}
      </form>

      {/* Dynamic Dropdown Panels with Smooth Gooey Animations */}
      <AnimatePresence>
        {/* Ubicación Dropdown Panel */}
        {activePanel === "where" && (
          <motion.div
            key="where-panel"
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={gooeyTransition}
            className="fixed inset-x-3 top-20 z-50 md:absolute md:inset-auto md:left-0 md:top-[calc(100%+8px)] md:w-[580px]"
          >
            <LocationMap
              selectedLocation={location}
              onSelectLocation={(locName) => {
                setLocation(locName);
              }}
            />
          </motion.div>
        )}

        {/* Filtros Dropdown Panel */}
        {activePanel === "filters" && (
          <motion.div
            key="filters-panel"
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={gooeyTransition}
            className="fixed inset-x-4 top-24 z-50 flex justify-center md:absolute md:inset-auto md:left-1/2 md:top-[calc(100%+10px)] md:w-[420px] md:-translate-x-1/2"
          >
            <div className="w-full max-w-md max-h-[calc(100dvh-7rem)] overflow-auto rounded-3xl border border-ink-200 bg-surface px-5 py-2 shadow-xl md:max-w-none md:max-h-[70vh]">
              <FilterSection title="Ordenar por">
                <div role="radiogroup">
                  {SORT_OPTIONS.map((option) => (
                    <RadioRow
                      key={option.value}
                      label={option.label}
                      checked={sort === option.value}
                      onSelect={() => setSort(option.value)}
                    />
                  ))}
                </div>
              </FilterSection>

              <FilterSection title="Precio">
                <div className="flex items-center gap-3 px-2 pb-1">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    placeholder="Mín."
                    value={minPrice}
                    onChange={(event) => setMinPrice(event.target.value)}
                    className="w-full rounded-xl border border-ink-300 bg-ink-100/60 px-3 py-2.5 text-sm text-ink-900 outline-none transition-all focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                  />
                  <span className="text-sm text-ink-500">a</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    placeholder="Máx."
                    value={maxPrice}
                    onChange={(event) => setMaxPrice(event.target.value)}
                    className="w-full rounded-xl border border-ink-300 bg-ink-100/60 px-3 py-2.5 text-sm text-ink-900 outline-none transition-all focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>
              </FilterSection>

              <FilterSection title="Estado" defaultOpen={stock !== "all"}>
                <div role="radiogroup">
                  {STOCK_OPTIONS.map((option) => (
                    <RadioRow
                      key={option.value}
                      label={option.label}
                      checked={stock === option.value}
                      onSelect={() => setStock(option.value)}
                    />
                  ))}
                </div>
              </FilterSection>

              <FilterSection title="Fecha de publicación">
                <div role="radiogroup">
                  {PUBLISHED_OPTIONS.map((option) => (
                    <RadioRow
                      key={option.value}
                      label={option.label}
                      checked={published === option.value}
                      onSelect={() => setPublished(option.value)}
                    />
                  ))}
                </div>
              </FilterSection>
            </div>
          </motion.div>
        )}

        {/* Live Instant Search Dropdown */}
        {liveOpen && !activePanel && query.trim().length >= 2 && (
          <motion.div
            key="live-search-panel"
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={gooeyTransition}
            className="absolute inset-x-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-3xl border border-ink-200 bg-white shadow-xl"
          >
            {liveLoading ? (
              <div className="px-5 py-4 text-xs font-medium text-ink-500">Buscando en tiendas activas...</div>
            ) : liveResults.products.length === 0 && liveResults.stores.length === 0 ? (
              <div className="px-5 py-4 text-xs text-ink-500">
                Sin coincidencias rápidas para “{query.trim()}”. Presiona <span className="font-bold text-ink-800">Buscar</span> para explorar todo.
              </div>
            ) : (
              <div className="max-h-[65vh] divide-y divide-ink-100 overflow-y-auto">
                {liveResults.stores.length > 0 && (
                  <div className="p-3">
                    <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-400">Tiendas</p>
                    <div className="grid gap-1 sm:grid-cols-2">
                      {liveResults.stores.map((s) => (
                        <Link
                          key={s.businessId}
                          href={s.slug ? `/tienda/${s.slug}` : "/stores"}
                          onClick={() => setLiveOpen(false)}
                          className="flex items-center gap-2.5 rounded-2xl px-2.5 py-2 transition hover:bg-brand-50/70"
                        >
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand-50 text-brand-600">
                            {s.logo ? <img src={s.logo} alt={s.name} className="h-full w-full object-cover" /> : <Store className="h-4 w-4" />}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-ink-900">{s.name}</p>
                            {s.city && <p className="truncate text-[11px] text-ink-500">{s.city}</p>}
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {liveResults.products.length > 0 && (
                  <div className="p-3">
                    <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-400">Productos</p>
                    <div className="space-y-1">
                      {liveResults.products.map((p) => {
                        const finalPrice = p.promoPrice ?? p.price;
                        return (
                          <Link
                            key={p.id}
                            href={`/producto/${p.id}`}
                            onClick={() => setLiveOpen(false)}
                            className="flex items-center gap-3 rounded-2xl px-2.5 py-2 transition hover:bg-ink-50"
                          >
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-ink-100">
                              {p.image ? (
                                <img src={p.image} alt={p.name} className="h-full w-full object-cover" />
                              ) : (
                                <Package className="h-4 w-4 text-ink-400" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-ink-900">{p.name}</p>
                              <p className="truncate text-xs text-ink-500">{p.storeName}</p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className={`text-sm font-black ${p.promoPrice ? "text-emerald-600" : "text-ink-900"}`}>
                                ${finalPrice.toFixed(2)}
                              </p>
                              {p.promoPrice && (
                                <p className="text-[11px] text-ink-400 line-through">${p.price.toFixed(2)}</p>
                              )}
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}

