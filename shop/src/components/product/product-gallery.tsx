"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Package, X } from "lucide-react";

type ProductGalleryProps = {
  images: string[];
  alt: string;
};

/** Square gallery that never crops: photos keep their proportions on a neutral background. */
export function ProductGallery({ images, alt }: ProductGalleryProps) {
  const [active, setActive] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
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
        <div className="flex gap-2 overflow-x-auto md:w-20 md:flex-col md:overflow-visible">
          {images.map((url, index) => (
            <button
              key={url + index}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`Ver imagen ${index + 1}`}
              className={`aspect-square w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-white p-1 transition-all md:w-full ${
                index === active ? "border-brand-500" : "border-ink-200 opacity-70 hover:opacity-100"
              }`}
            >
              <img src={url} alt="" className="h-full w-full object-contain" />
            </button>
          ))}
        </div>
      )}

      <div className="group relative aspect-square w-full flex-1 overflow-hidden rounded-3xl border border-ink-200 bg-white">
        <button type="button" onClick={() => setZoomOpen(true)} className="h-full w-full cursor-zoom-in p-4 md:p-8" aria-label="Ampliar imagen">
          <img src={images[active]} alt={`${alt}, imagen ${active + 1} de ${count}`} className="h-full w-full object-contain" />
        </button>
        <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-white/90 p-2 text-ink-600 opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
          <Maximize2 className="h-4 w-4" />
        </span>
        {count > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Imagen anterior" className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-ink-200 bg-white/95 p-2 text-ink-700 shadow-sm hover:bg-white">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Imagen siguiente" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-ink-200 bg-white/95 p-2 text-ink-700 shadow-sm hover:bg-white">
              <ChevronRight className="h-5 w-5" />
            </button>
            <span className="absolute bottom-3 right-3 rounded-full bg-ink-900/70 px-2.5 py-1 text-xs font-medium text-white">
              {active + 1} / {count}
            </span>
          </>
        )}
      </div>

      {zoomOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-ink-900/90 p-4" onClick={() => setZoomOpen(false)} role="dialog" aria-modal="true" aria-label="Imagen ampliada">
          <button type="button" onClick={() => setZoomOpen(false)} aria-label="Cerrar" className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20">
            <X className="h-6 w-6" />
          </button>
          <img src={images[active]} alt={alt} className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
          {count > 1 && (
            <>
              <button type="button" onClick={(e) => { e.stopPropagation(); go(-1); }} aria-label="Imagen anterior" className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20">
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button type="button" onClick={(e) => { e.stopPropagation(); go(1); }} aria-label="Imagen siguiente" className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20">
                <ChevronRight className="h-6 w-6" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
