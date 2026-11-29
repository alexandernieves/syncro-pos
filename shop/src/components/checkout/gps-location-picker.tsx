"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, LocateFixed, MapPin, X } from "lucide-react";

type GpsLocationPickerProps = {
  coords: { lat: number; lng: number } | null;
  onChange: (coords: { lat: number; lng: number } | null, resolvedAddress?: { address?: string; city?: string }) => void;
};

/**
 * 1-tap optional GPS interactive map (Leaflet + OpenStreetMap) for mobile COD delivery.
 * Sends exact lat/lng to the Call Center so couriers get a direct Google Maps link.
 */
export function GpsLocationPicker({ coords, onChange }: GpsLocationPickerProps) {
  const [open, setOpen] = useState(Boolean(coords));
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const mapElRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);

  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=es`,
      );
      if (!res.ok) return {};
      const data = await res.json();
      const addr = data?.address ?? {};
      const road = [addr.road, addr.house_number, addr.neighbourhood || addr.suburb].filter(Boolean).join(", ");
      const city = addr.city || addr.town || addr.village || addr.state || "";
      const summary = [road, city].filter(Boolean).join(" · ") || data?.display_name?.split(",").slice(0, 2).join(",");
      if (summary) setLabel(summary);
      return { address: road || undefined, city: city || undefined };
    } catch {
      return {};
    }
  };

  const detectGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Tu navegador no permite detectar GPS. Puedes escribir tu dirección abajo.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setOpen(true);
        const resolved = await reverseGeocode(next.lat, next.lng);
        onChange(next, resolved);
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError("No pudimos leer tu GPS (permiso denegado). Puedes escribir tu dirección abajo sin problema.");
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  };

  useEffect(() => {
    if (!open || !coords || !mapElRef.current) return;
    let cancelled = false;

    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !mapElRef.current) return;

      if (!mapRef.current) {
        const map = L.map(mapElRef.current, {
          center: [coords.lat, coords.lng],
          zoom: 16,
          zoomControl: false,
          attributionControl: false,
        });
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);

        const icon = L.divIcon({
          className: "",
          html: `<div style="width:28px;height:28px;border-radius:9999px;background:#f26b3a;border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;border-radius:9999px;background:#fff;"></div></div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });

        const marker = L.marker([coords.lat, coords.lng], { draggable: true, icon }).addTo(map);
        marker.on("dragend", async () => {
          const p = marker.getLatLng();
          const resolved = await reverseGeocode(p.lat, p.lng);
          onChange({ lat: p.lat, lng: p.lng }, resolved);
        });
        map.on("click", async (e: any) => {
          marker.setLatLng(e.latlng);
          const resolved = await reverseGeocode(e.latlng.lat, e.latlng.lng);
          onChange({ lat: e.latlng.lat, lng: e.latlng.lng }, resolved);
        });

        mapRef.current = map;
        markerRef.current = marker;
      } else {
        mapRef.current.setView([coords.lat, coords.lng], 16, { animate: true });
        markerRef.current?.setLatLng([coords.lat, coords.lng]);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, coords?.lat, coords?.lng]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
    };
  }, []);

  return (
    <div className="space-y-2 rounded-2xl border border-brand-200/80 bg-brand-50/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold text-ink-900">
            <MapPin className="h-3.5 w-3.5 text-brand-600 shrink-0" />
            Ubicación exacta para el delivery (opcional)
          </p>
          <p className="text-[11px] text-ink-500">
            {coords ? (label || "Pin fijado · toca o arrastra el punto para ajustar") : "Agiliza la entrega tocando 1 vez para fijar tu pin GPS"}
          </p>
        </div>

        {coords && (
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setOpen(false);
              setLabel(null);
            }}
            aria-label="Quitar ubicación GPS"
            className="rounded-full p-1 text-ink-400 hover:bg-white hover:text-ink-700"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={detectGps}
        disabled={locating}
        className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition active:scale-[0.98] ${
          coords
            ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            : "border-brand-300 bg-white text-brand-700 shadow-2xs hover:bg-brand-50"
        }`}
      >
        {locating ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Detectando tu ubicación...
          </>
        ) : coords ? (
          <>
            <Check className="h-4 w-4 text-emerald-600" />
            Ubicación GPS capturada · Actualizar
          </>
        ) : (
          <>
            <LocateFixed className="h-4 w-4 text-brand-600" />
            Usar mi ubicación actual (GPS)
          </>
        )}
      </button>

      {error && <p className="text-[11px] text-amber-800">{error}</p>}

      {open && coords && (
        <div className="overflow-hidden rounded-xl border border-ink-200 bg-white">
          <div ref={mapElRef} className="h-40 w-full z-0" />
        </div>
      )}
    </div>
  );
}

