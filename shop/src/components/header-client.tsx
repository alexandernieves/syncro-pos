"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, Search, MapPin, Calendar, Users, ShieldCheck } from "lucide-react";
import { AuthButtons } from "@/components/auth-buttons";
import { CartButton } from "@/components/cart-button";
import { HomeSearchBar } from "@/components/home-search-bar";
import { CategoryBar } from "@/components/category-bar";

type HeaderClientProps = {
  user: {
    id: string;
    name?: string | null;
  } | null;
  initialLocation?: string;
  initialGuests?: string;
  initialAdults?: string;
  initialChildren?: string;
  initialInfants?: string;
  initialCheckIn?: string;
  initialCheckOut?: string;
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

  const locationText = locationParam || "Cualquier lugar";
  const activeFilterCount = [sortParam, minPriceParam || maxPriceParam, stockParam, publishedParam]
    .filter(Boolean).length;
  const dateText = activeFilterCount > 0
    ? `${activeFilterCount} filtro${activeFilterCount > 1 ? "s" : ""}`
    : "Filtros";
  const guestsText = queryParam || "¿Qué buscas?";

  const isProductPage = pathname?.startsWith("/producto/") ?? false;

  // Show full search bar in Row 2 if unscrolled OR if user clicked search pill to expand header
  const showFullSearchBar = !isScrolled || isHeaderExpanded;

  // Easing transition
  const easeTransition = {
    duration: 0.3,
    ease: [0.16, 1, 0.3, 1],
  } as const;

  return (
    <header
      ref={headerRef}
      className={`sticky top-0 z-40 w-full bg-gradient-to-b from-[#FFF2EB] via-[#FAF5EE]/95 to-transparent backdrop-blur-md border-b-0 transition-all duration-300 ${
        isProductPage ? "pb-2 pt-2 md:pb-4 md:pt-3" : "pb-4 pt-3"
      }`}
    >
      {/* Mobile-only ultra-compact distraction-free header on Product Pages (iOS/Android COD) */}
      {isProductPage && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 md:hidden">
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-xl border border-ink-200 bg-white/95 px-2.5 py-1.5 text-xs font-bold text-ink-800 shadow-2xs active:scale-95"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver
            </Link>
            <Link href="/" className="flex items-center gap-1.5">
              <Image
                src="/images/syncshop.png"
                alt="Syncro Shop"
                width={26}
                height={26}
                className="h-6 w-6 rounded-md object-contain"
                unoptimized
              />
            </Link>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700 border border-emerald-200/70">
            <ShieldCheck className="h-3.5 w-3.5" />
            Pagas al recibir
          </span>
          <CartButton />
        </div>
      )}

      <div className={`mx-auto max-w-[1920px] px-4 sm:px-8 md:px-12 lg:px-16 xl:px-24 ${isProductPage ? "hidden md:block" : ""}`}>
        {/* ROW 1: Logo | Center Compact Search Pill (When Scrolled & Not Expanded) | Actions */}
        <div className="flex items-center justify-between gap-2.5 sm:gap-4 py-1">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 shrink-0 hover:opacity-90 transition-opacity">
            <Image
              src="/images/syncshop.png"
              alt="Syncro Shop Logo"
              width={36}
              height={36}
              className="h-8 w-8 sm:h-9 sm:w-9 object-contain rounded-lg"
              priority
              unoptimized
            />
            <span className="font-bold text-base sm:text-xl tracking-tight text-ink-900">Syncro Shop</span>
          </Link>

          {/* Center Compact Search Pill (Visible ONLY when scrolled AND header is not expanded) */}
          <div className="flex-1 flex justify-center">
            {isScrolled && !isHeaderExpanded ? (
              <motion.div
                initial={{ opacity: 0, y: -10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.95 }}
                transition={easeTransition}
                onClick={() => setIsHeaderExpanded(true)}
                className="flex items-center rounded-full border border-ink-200 bg-surface/95 backdrop-blur-md p-1.5 cursor-pointer text-xs font-semibold text-ink-800 shadow-sm hover:border-ink-300 transition-all"
              >
                <div className="flex items-center gap-1.5 px-3.5 py-1.5 border-r border-ink-200">
                  <MapPin className="h-3.5 w-3.5 text-brand-500 shrink-0" />
                  <span className="truncate max-w-[120px]">{locationText}</span>
                </div>

                <div className="flex items-center gap-1.5 px-3.5 py-1.5 border-r border-ink-200">
                  <Calendar className="h-3.5 w-3.5 text-brand-500 shrink-0" />
                  <span className="truncate max-w-[120px]">{dateText}</span>
                </div>

                <div className="flex items-center gap-1.5 px-3.5 py-1.5">
                  <Users className="h-3.5 w-3.5 text-brand-500 shrink-0" />
                  <span className="text-ink-500 font-normal truncate max-w-[90px]">{guestsText}</span>
                </div>

                <div
                  aria-label="Abrir buscador completo"
                  className="ml-1 flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-white shadow-xs shrink-0"
                >
                  <Search className="h-3.5 w-3.5" />
                </div>
              </motion.div>
            ) : null}
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-3 shrink-0">
            <AuthButtons user={user} />
            <CartButton />
          </div>
        </div>

        {/* ROW 2: Full Search Bar (Expands directly inside header with smooth CSS Grid height transition) */}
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
            hasAnyFilter={hasAnyFilter ?? Boolean(categoryParam || queryParam || locationParam || sortParam || minPriceParam || maxPriceParam || stockParam || publishedParam)}
            compact={isScrolled && !isHeaderExpanded}
          />
        </div>
      </div>
    </header>
  );
}
