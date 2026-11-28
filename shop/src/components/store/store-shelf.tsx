"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ProductCard } from "@/components/store/product-card";
import type { StoreShelf as StoreShelfData } from "@/lib/catalog";

const CARD_WIDTH =
  "w-[calc((100%-16px)/2)] sm:w-[calc((100%-32px)/3)] md:w-[calc((100%-48px)/4)] lg:w-[calc((100%-64px)/5)] xl:w-[calc((100%-80px)/6)] 2xl:w-[calc((100%-96px)/7)]";

/** A vendor's featured products on the home page, with "Mostrar todo" to its store (R10). */
export function StoreShelf({ shelf, priority = false }: { shelf: StoreShelfData; priority?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const storeHref = shelf.storeSlug ? `/tienda/${shelf.storeSlug}` : "/";

  const checkScroll = () => {
    if (!containerRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = containerRef.current;
    setCanScrollLeft(scrollLeft > 10);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 10);
  };

  useEffect(() => {
    checkScroll();
    window.addEventListener("resize", checkScroll);
    return () => window.removeEventListener("resize", checkScroll);
  }, [shelf.products]);

  const handleScroll = (direction: "left" | "right") => {
    const firstCard = containerRef.current?.firstElementChild as HTMLElement | null;
    if (!containerRef.current || !firstCard) return;
    // Exact step: card width + 16px gap; 2 cards at a time on medium+ screens
    const cardStep = firstCard.getBoundingClientRect().width + 16;
    const count = window.innerWidth < 640 ? 1 : 2;
    containerRef.current.scrollBy({ left: (direction === "left" ? -1 : 1) * cardStep * count, behavior: "smooth" });
  };

  if (shelf.products.length === 0) return null;

  return (
    <section className="space-y-4">
      {/* Header Row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          {shelf.logo && (
            <Link
              href={storeHref}
              className="h-8 w-8 shrink-0 overflow-hidden rounded-xl border border-ink-200 bg-white shadow-2xs"
            >
              <img src={shelf.logo} alt={shelf.storeName} className="h-full w-full object-cover" />
            </Link>
          )}
          <h2 className="text-xl font-bold tracking-tight text-ink-900 md:text-2xl">{shelf.storeName}</h2>
          <Link
            href={storeHref}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-[#f7f7f7] border border-ink-200 hover:bg-ink-200 transition text-ink-800"
            aria-label={`Ver todos los productos de ${shelf.storeName}`}
          >
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Scroll Navigation Arrows with Footer Color Background (#f7f7f7) */}
        <div className="flex items-center gap-2">
          {(["left", "right"] as const).map((direction) => {
            const enabled = direction === "left" ? canScrollLeft : canScrollRight;
            const Icon = direction === "left" ? ChevronLeft : ChevronRight;
            return (
              <button
                key={direction}
                type="button"
                onClick={() => handleScroll(direction)}
                disabled={!enabled}
                className={`flex h-8 w-8 items-center justify-center rounded-full border border-ink-200 bg-[#f7f7f7] shadow-sm transition ${
                  enabled ? "hover:bg-ink-200 hover:border-ink-300 opacity-100 cursor-pointer text-ink-900" : "opacity-40 cursor-not-allowed text-ink-400"
                }`}
                aria-label={direction === "left" ? "Desplazar a la izquierda" : "Desplazar a la derecha"}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Horizontal Scroll Slider with Snap Alignment */}
      <div ref={containerRef} onScroll={checkScroll} className="hide-scrollbar flex gap-4 overflow-x-auto scroll-smooth snap-x snap-mandatory py-1.5 -mx-1 px-1">
        {shelf.products.map((product, index) => (
          <div key={product.id} className={`${CARD_WIDTH} shrink-0 snap-start`}>
            <ProductCard product={product} showStore={false} priority={priority && index < 7} />
          </div>
        ))}

        {/* "Mostrar todo" End Card (same aspect-[4/5] as the product images) */}
        <Link href={storeHref} className={`group block ${CARD_WIDTH} shrink-0 snap-start space-y-2`}>
          <div className="flex aspect-[4/5] w-full flex-col items-center justify-center rounded-2xl border border-ink-200 bg-[#f7f7f7] p-4 sm:p-6 shadow-sm hover:shadow-md hover:border-ink-300 transition text-center space-y-3">
            <div className="flex -space-x-3 overflow-hidden p-1">
              {shelf.products.slice(0, 3).map((product) => (
                <div key={product.id} className="relative h-9 w-9 sm:h-11 sm:w-11 rounded-xl overflow-hidden border-2 border-white shadow-md transform odd:rotate-[-8deg] even:rotate-[8deg] bg-white">
                  {product.image && <img src={product.image} alt="" className="h-full w-full object-cover" />}
                </div>
              ))}
            </div>
            <span className="text-xs sm:text-sm font-semibold text-ink-900 group-hover:underline">Mostrar todo</span>
            <span className="text-[11px] text-ink-500">{shelf.totalProducts} productos</span>
          </div>
        </Link>
      </div>
    </section>
  );
}
