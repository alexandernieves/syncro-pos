"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { Heart, MapPin, Search, ShoppingBag, SlidersHorizontal } from "lucide-react";
import { AuthButtons } from "@/components/auth-buttons";
import { CartButton } from "@/components/cart-button";
import { HomeSearchBar } from "@/components/home-search-bar";
import { CategoryBar } from "@/components/category-bar";
import { useFavorites } from "@/context/favorites-context";

type HeaderClientProps = {
  user: {
    id: string;
    name?: string | null;
  } | null;
  initialLocation?: string;
  activeCategory?: string;
  hasAnyFilter?: boolean;
  /** Real product categories for the category bar. */
  categories?: string[];
};

export function HeaderClient({
  user,
  initialLocation,
  activeCategory,
  hasAnyFilter,
  categories = [],
}: HeaderClientProps) {
  const urlParams = useSearchParams();
  const pathname = usePathname();
  const { count: favCount } = useFavorites();

  // Inside a store the header searches that store; anywhere else, all of Syncro Shop.
  const searchAction = pathname?.startsWith("/tienda/") ? pathname : "/";
  const locationParam = urlParams.get("location") ?? initialLocation ?? "";
  const categoryParam = urlParams.get("category") ?? activeCategory ?? "";
  const queryParam = urlParams.get("q") ?? "";
  const sortParam = urlParams.get("sort") ?? "";
  const minPriceParam = urlParams.get("minPrice") ?? "";
  const maxPriceParam = urlParams.get("maxPrice") ?? "";
  const stockParam = urlParams.get("stock") ?? "";
  const publishedParam = urlParams.get("published") ?? "";
  const offersParam = urlParams.get("offers") ?? "";

  const [isScrolled, setIsScrolled] = useState(false);
  const [isHeaderExpanded, setIsHeaderExpanded] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  // Scroll listener with hysteresis buffer
  useEffect(() => {
    let ticking = false;
    function handleScroll() {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const scrollY = window.scrollY;
          if (scrollY > 120) {
            setIsScrolled(true);
          } else if (scrollY < 20) {
            setIsScrolled(false);
            setIsHeaderExpanded(false);
          }
          ticking = false;
        });
        ticking = true;
      }
    }

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Collapse expanded header when clicking outside of header
  useEffect(() => {
    function handleClickOutside(event: MouseEvent | TouchEvent) {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setIsHeaderExpanded(false);
      }
    }
    if (isHeaderExpanded) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("touchstart", handleClickOutside);
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
        document.removeEventListener("touchstart", handleClickOutside);
      };
    }
  }, [isHeaderExpanded]);

  // Keyboard shortcut (Escape)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setIsHeaderExpanded(false);
    }
    if (isHeaderExpanded) {
      document.addEventListener("keydown", handleKeyDown);
      return () => document.removeEventListener("keydown", handleKeyDown);
    }
  }, [isHeaderExpanded]);

  const locationText = locationParam || "Cualquier zona";
  const activeFilterCount = [sortParam, minPriceParam || maxPriceParam, stockParam, publishedParam, offersParam]
    .filter(Boolean).length;
  const filterText = activeFilterCount > 0
    ? `${activeFilterCount} filtro${activeFilterCount > 1 ? "s" : ""}`
    : "Filtros";
  const searchText = queryParam || "¿Qué buscas?";

  const showFullSearchBar = !isScrolled || isHeaderExpanded;

  const easeTransition = {
    duration: 0.3,
    ease: [0.16, 1, 0.3, 1],
  } as const;

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 w-full bg-gradient-to-b from-[#FFF2EB] via-[#FAF5EE]/95 to-transparent pb-4 pt-3 backdrop-blur-md border-b-0 transition-all duration-300"
    >
      <div className="mx-auto max-w-[1920px] px-4 sm:px-8 md:px-12 lg:px-16 xl:px-24">
        {/* ROW 1: Logo | Center Compact Search Pill | Actions */}
        <div className="flex items-center justify-between gap-3 py-1">
          <Link href="/" className="flex items-center gap-2.5 shrink-0 hover:opacity-90 transition-opacity">
            <Image
              src="/images/syncshop.png"
              alt="Syncro Shop Logo"
              width={36}
              height={36}
              className="h-9 w-9 object-contain rounded-lg"
              priority
              unoptimized
            />
            <span className="font-black text-xl tracking-tight text-ink-900 hidden sm:inline">
              Syncro <span className="text-brand-600">Shop</span>
            </span>
          </Link>

          {/* Center Compact Search Pill (Visible ONLY when scrolled AND header is not expanded) */}
          <div className="flex-1 flex justify-center">
            {isScrolled && !isHeaderExpanded ? (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: -10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.95 }}
                transition={easeTransition}
                onClick={() => setIsHeaderExpanded(true)}
                className="flex items-center rounded-full border border-ink-200 bg-surface/95 backdrop-blur-md p-1.5 cursor-pointer text-xs font-semibold text-ink-800 shadow-sm hover:border-brand-300 transition-all"
              >
                <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 border-r border-ink-200">
                  <MapPin className="h-3.5 w-3.5 text-brand-500 shrink-0" />
                  <span className="truncate max-w-[110px]">{locationText}</span>
                </div>

                <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 border-r border-ink-200">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-brand-500 shrink-0" />
                  <span className="truncate max-w-[100px]">{filterText}</span>
                </div>

                <div className="flex items-center gap-1.5 px-3 py-1.5">
                  <ShoppingBag className="h-3.5 w-3.5 text-brand-500 shrink-0" />
                  <span className="text-ink-600 font-medium truncate max-w-[120px]">{searchText}</span>
                </div>

                <span
                  aria-label="Abrir buscador completo"
                  className="ml-1 flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-white shadow-xs shrink-0"
                >
                  <Search className="h-3.5 w-3.5" />
                </span>
              </motion.button>
            ) : null}
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              href="/favoritos"
              aria-label="Mis favoritos"
              className="relative hidden md:inline-flex h-10 w-10 items-center justify-center rounded-full border border-ink-200 bg-white/90 text-ink-700 shadow-2xs transition hover:border-brand-300 hover:text-brand-600"
            >
              <Heart className={`h-4 w-4 ${favCount > 0 ? "fill-brand-500 text-brand-500" : ""}`} />
              {favCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-extrabold text-white">
                  {favCount > 9 ? "9+" : favCount}
                </span>
              )}
            </Link>
            <AuthButtons user={user} />
            <CartButton />
          </div>
        </div>

        {/* ROW 2: Full Search Bar */}
        <div
          className={`grid transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            showFullSearchBar
              ? "grid-rows-[1fr] opacity-100 pointer-events-auto mt-3"
              : "grid-rows-[0fr] opacity-0 pointer-events-none mt-0"
          }`}
        >
          <div className={showFullSearchBar ? "overflow-visible" : "overflow-hidden"}>
            <div className="mx-auto max-w-[57.5rem] w-full pb-1">
              <HomeSearchBar
                initialLocation={locationParam}
                initialQuery={queryParam}
                action={searchAction}
                initialSort={sortParam}
                initialMinPrice={minPriceParam}
                initialMaxPrice={maxPriceParam}
                initialStock={stockParam}
                initialPublished={publishedParam}
              />
            </div>
          </div>
        </div>

        {/* ROW 3: Category Pills Navigation */}
        <div className={isScrolled && !isHeaderExpanded ? "mt-2" : "mt-4"}>
          <CategoryBar
            categories={categories}
            activeCategory={categoryParam}
            query={queryParam}
            location={locationParam}
            hasAnyFilter={hasAnyFilter ?? Boolean(categoryParam || queryParam || locationParam || sortParam || minPriceParam || maxPriceParam || stockParam || publishedParam || offersParam)}
            compact={isScrolled && !isHeaderExpanded}
          />
        </div>
      </div>
    </header>
  );
}
