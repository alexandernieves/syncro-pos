"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Package, ShieldCheck, X } from "lucide-react";

type ProductGalleryProps = {
  images: string[];
  alt: string;
};

/** Touch-swipeable gallery optimized for iOS & Android with zero dead whitespace. */
export function ProductGallery({ images, alt }: ProductGalleryProps) {
  const [active, setActive] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const count = images.length;
  const go = (delta: number) => setActive((i) => (i + delta + count) % count);

  useEffect(() => {
    if (!zoomOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomOpen(false);
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomOpen]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current == null || count <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const dx = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
  };

  if (count === 0) {
    return (
      <div className="flex aspect-square w-full items-center justify-center rounded-3xl border border-ink-200 bg-ink-50 text-ink-300">
        <Package className="h-16 w-16" strokeWidth={1.2} />
      </div>
    );
  }

  return (
    <div className="flex flex-col-reverse gap-3 md:flex-row">
      {count > 1 && (
        <div className="hidden gap-2 overflow-x-auto md:flex md:w-20 md:flex-col md:overflow-visible">
          {images.map((url, index) => (
            <button
              key={url + index}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`Ver imagen ${index + 1}`}
              className={`aspect-square w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-white transition-all md:w-full ${
                index === active ? "border-brand-500 ring-2 ring-brand-500/20" : "border-ink-200 opacity-75 hover:opacity-100"
              }`}
            >
              <img src={url} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}

      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="group relative aspect-square w-full flex-1 overflow-hidden rounded-3xl border border-ink-200/80 bg-[#FAF7F2] shadow-xs"
      >
        <button
          type="button"
          onClick={() => setZoomOpen(true)}
          className="flex h-full w-full cursor-zoom-in items-center justify-center"
          aria-label="Ampliar imagen"
        >
          <img
            src={images[active]}
            alt={`${alt}, imagen ${active + 1} de ${count}`}
            className="h-full w-full object-contain"
          />
        </button>

        {/* COD Trust Pill on Photo */}
        <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/92 px-3 py-1 text-[11px] font-extrabold text-ink-900 shadow-sm backdrop-blur-xs">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          Pagas al recibir
        </span>

        <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-white/90 p-2 text-ink-600 opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
          <Maximize2 className="h-4 w-4" />
        </span>

        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Imagen anterior"
              className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-ink-200 bg-white/95 p-2 text-ink-700 shadow-sm hover:bg-white"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Imagen siguiente"
              className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-ink-200 bg-white/95 p-2 text-ink-700 shadow-sm hover:bg-white"
            >
              <ChevronRight className="h-5 w-5" />
            </button>

            {/* Instagram-style mobile dots */}
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-ink-900/45 px-2.5 py-1.5 backdrop-blur-xs">
              {images.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setActive(i)}
                  aria-label={`Ir a foto ${i + 1}`}
                  className={`h-1.5 rounded-full transition-all ${
                    i === active ? "w-5 bg-white" : "w-1.5 bg-white/55"
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {zoomOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-ink-900/95 p-4"
          onClick={() => setZoomOpen(false)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          role="dialog"
          aria-modal="true"
          aria-label="Imagen ampliada"
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="Cerrar"
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2.5 text-white hover:bg-white/25"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={images[active]}
            alt={alt}
            className="max-h-full max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          {count > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); go(-1); }}
                aria-label="Imagen anterior"
                className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-3 text-white hover:bg-white/25"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); go(1); }}
                aria-label="Imagen siguiente"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-3 text-white hover:bg-white/25"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
