"use client";

import { useEffect, useRef, useState } from "react";
import { Search, MapPin, Navigation, SlidersHorizontal, Loader2 } from "lucide-react";

type LocationMapProps = {
  selectedLocation: string;
  onSelectLocation: (locationName: string, radiusKm: number, lat: number, lng: number) => void;
};

type SuggestionItem = {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
};

export function LocationMap({ selectedLocation, onSelectLocation }: LocationMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const circleRef = useRef<any>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  const [searchQuery, setSearchQuery] = useState(selectedLocation || "");
  const [radiusKm, setRadiusKm] = useState(50);
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: 40.7128, // Default New York
    lng: -74.006,
  });
  const [isSearching, setIsSearching] = useState(false);
  const [currentAddress, setCurrentAddress] = useState(selectedLocation || "Nueva York, EE. UU.");
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Close suggestions when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Autocomplete address search (Debounced 350ms)
  useEffect(() => {
    if (!searchQuery.trim() || searchQuery.length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&limit=5&addressdetails=1`
        );
        const data = await response.json();
        if (data && Array.isArray(data)) {
          setSuggestions(data);
          setShowSuggestions(true);
        }
      } catch (err) {
        console.error("Autocomplete failed:", err);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Initialize Leaflet map dynamically matching photo style (Lush Topo Terrain)
  useEffect(() => {
    if (!mapContainerRef.current) return;
    let isCancelled = false;

    import("leaflet").then((L) => {
      if (isCancelled || !mapContainerRef.current) return;

      const container = mapContainerRef.current;

      // Clean up any pre-existing Leaflet map or container reference
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      if ((container as any)._leaflet_id) {
        (container as any)._leaflet_id = null;
      }

      // Fix default marker icon issues in Webpack/Next.js
      delete (L.Icon.Default.prototype as any)._getIconUrl;
      L.Icon.Default.mergeOptions({
        iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
        iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
        shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
      });

      // Create Leaflet map
      const map = L.map(container, {
        center: [coords.lat, coords.lng],
        zoom: 9,
        zoomControl: false,
      });

      // Add zoom control to top right
      L.control.zoom({ position: "topright" }).addTo(map);

      // Add Esri World Topo Map Tile Layer (Matches the green terrain & clear town labels in photo 2)
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", {
        attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
        maxZoom: 18,
      }).addTo(map);

      // Custom Pink/Red Pin Icon (Matching photo 2)
      const pinkIcon = L.divIcon({
        className: "custom-leaflet-pin",
        html: `
          <div style="
            background: #F43F5E;
            width: 26px;
            height: 26px;
            border-radius: 50%;
            border: 3px solid white;
            box-shadow: 0 4px 14px rgba(244,63,94,0.45);
            display: flex;
            align-items: center;
            justify-content: center;
          ">
            <div style="background: white; width: 7px; height: 7px; border-radius: 50%;"></div>
          </div>
        `,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });

      // Create Marker Pin
      const marker = L.marker([coords.lat, coords.lng], {
        icon: pinkIcon,
        draggable: true,
      }).addTo(map);

      // Create Radius Circle (Matching photo 2 blue/slate translucent circle)
      const circle = L.circle([coords.lat, coords.lng], {
        radius: radiusKm * 1000,
        color: "#3B82F6",
        fillColor: "#3B82F6",
        fillOpacity: 0.14,
        weight: 1.5,
      }).addTo(map);

      mapInstanceRef.current = map;
      markerRef.current = marker;
      circleRef.current = circle;

      // Handle map click to update pin & radius
      map.on("click", (e: any) => {
        const { lat, lng } = e.latlng;
        updateLocationCoords(lat, lng, "Ubicación seleccionada");
      });

      // Handle marker drag end
      marker.on("dragend", () => {
        const position = marker.getLatLng();
        updateLocationCoords(position.lat, position.lng, "Punto en el mapa");
      });

      // Fit bounds to circle
      map.fitBounds(circle.getBounds(), { padding: [24, 24] });
    });

    return () => {
      isCancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      if (mapContainerRef.current) {
        (mapContainerRef.current as any)._leaflet_id = null;
      }
    };
  }, []);

  // Update Circle & Marker position whenever coords or radiusKm changes
  useEffect(() => {
    if (!mapInstanceRef.current || !circleRef.current || !markerRef.current) return;

    import("leaflet").then(() => {
      if (!mapInstanceRef.current || !circleRef.current || !markerRef.current) return;
      markerRef.current.setLatLng([coords.lat, coords.lng]);
      circleRef.current.setLatLng([coords.lat, coords.lng]);
      circleRef.current.setRadius(radiusKm * 1000);

      // Dynamically fit map bounds around circle
      const bounds = circleRef.current.getBounds();
      mapInstanceRef.current.fitBounds(bounds, { padding: [24, 24], animate: true });
    });
  }, [coords, radiusKm]);

  const updateLocationCoords = (lat: number, lng: number, labelName: string) => {
    setCoords({ lat, lng });
    setCurrentAddress(labelName);
    onSelectLocation(`${labelName} (${radiusKm} km)`, radiusKm, lat, lng);
  };

  const handleSelectSuggestion = (suggestion: SuggestionItem) => {
    const lat = parseFloat(suggestion.lat);
    const lng = parseFloat(suggestion.lon);
    const displayName = suggestion.display_name.split(",").slice(0, 2).join(",");
    setSearchQuery(displayName);
    updateLocationCoords(lat, lng, displayName);
    setShowSuggestions(false);
  };

  // Search address manually via button
  const handleSearchAddress = async (query: string) => {
    if (!query.trim()) return;
    setIsSearching(true);
    setShowSuggestions(false);
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`
      );
      const data = await response.json();
      if (data && data.length > 0) {
        const firstResult = data[0];
        const lat = parseFloat(firstResult.lat);
        const lng = parseFloat(firstResult.lon);
        const displayName = firstResult.display_name.split(",").slice(0, 2).join(",") || query;
        updateLocationCoords(lat, lng, displayName);
      }
    } catch (err) {
      console.error("Geocoding failed:", err);
    } finally {
      setIsSearching(false);
    }
  };

  // Geolocate user's current location with HTML5 + IP Fallback
  const handleUseCurrentLocation = async () => {
    setIsSearching(true);
    setShowSuggestions(false);

    const tryIpGeolocation = async () => {
      try {
        const res = await fetch("https://ipapi.co/json/");
        const data = await res.json();
        if (data && data.latitude && data.longitude) {
          const cityName = data.city ? `${data.city}, ${data.country_name || ""}`.trim() : "Mi ubicación actual";
          setSearchQuery(cityName);
          updateLocationCoords(data.latitude, data.longitude, cityName);
          return true;
        }
      } catch (e) {
        // Fallback silently
      }
      return false;
    };

    if (navigator.geolocation && window.isSecureContext) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          let placeName = "Mi ubicación actual";
          try {
            const res = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`
            );
            const data = await res.json();
            if (data && data.address) {
              placeName =
                data.address.city ||
                data.address.town ||
                data.address.village ||
                data.address.suburb ||
                data.address.county ||
                data.display_name?.split(",")[0] ||
                "Mi ubicación actual";
            }
          } catch (e) {
            // Reverse geocoding error fallback
          }
          setSearchQuery(placeName);
          updateLocationCoords(lat, lng, placeName);
          setIsSearching(false);
        },
        async () => {
          const success = await tryIpGeolocation();
          if (!success) {
            updateLocationCoords(coords.lat, coords.lng, currentAddress);
          }
          setIsSearching(false);
        },
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
      );
    } else {
      // Non-secure HTTP origin or browser without geolocation API
      const success = await tryIpGeolocation();
      if (!success) {
        updateLocationCoords(coords.lat, coords.lng, currentAddress);
      }
      setIsSearching(false);
    }
  };

  const handleRadiusChange = (newRadius: number) => {
    setRadiusKm(newRadius);
    onSelectLocation(`${currentAddress} (${newRadius} km)`, newRadius, coords.lat, coords.lng);
  };

  return (
    <div className="w-full space-y-4 p-5 rounded-[32px] border border-ink-200 bg-surface shadow-2xl backdrop-blur-xl">
      {/* Address Search Bar Input with Autocomplete Suggestions Dropdown */}
      <div ref={searchContainerRef} className="relative z-20 flex items-center">
        <MapPin className="absolute left-4 h-4 w-4 text-brand-500 shrink-0 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onFocus={() => {
            if (suggestions.length > 0) setShowSuggestions(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSearchAddress(searchQuery);
            }
          }}
          placeholder="Buscar dirección, ciudad o país..."
          className="w-full rounded-2xl border border-ink-200 bg-ink-50/70 py-3 pl-11 pr-28 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand-500/20 transition-all"
        />

        <div className="absolute right-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={isSearching}
            title="Usar mi ubicación actual"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink-100 text-ink-700 hover:bg-brand-50 hover:text-brand-600 transition-colors disabled:opacity-50"
          >
            {isSearching ? <Loader2 className="h-4 w-4 animate-spin text-brand-500" /> : <Navigation className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => handleSearchAddress(searchQuery)}
            disabled={isSearching}
            className="rounded-xl bg-brand-500 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-600 transition-colors disabled:opacity-50"
          >
            {isSearching ? "..." : "Buscar"}
          </button>
        </div>

        {/* Real-time Address References Dropdown List */}
        {showSuggestions && suggestions.length > 0 && (
          <div className="absolute top-[calc(100%+6px)] left-0 right-0 z-50 overflow-hidden rounded-2xl border border-ink-200 bg-surface shadow-xl py-1.5">
            {suggestions.map((item) => (
              <button
                key={item.place_id}
                type="button"
                onClick={() => handleSelectSuggestion(item)}
                className="flex items-start gap-2.5 w-full px-4 py-2.5 text-left text-xs text-ink-700 hover:bg-ink-100 hover:text-ink-900 transition-colors border-b border-ink-100 last:border-0"
              >
                <MapPin className="h-4 w-4 text-brand-500 shrink-0 mt-0.5" />
                <span className="line-clamp-2 leading-tight">{item.display_name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Leaflet Topo Map Container (Matching Photo 2) */}
      <div className="relative overflow-hidden rounded-2xl border border-ink-200 shadow-inner">
        <div ref={mapContainerRef} className="h-[290px] w-full z-0" />
      </div>

      {/* Radius Range Slider Bar (1 km to 500 km) */}
      <div className="space-y-2.5 rounded-2xl border border-ink-200 bg-ink-50/50 p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 font-bold text-ink-900">
            <SlidersHorizontal className="h-4 w-4 text-brand-500" />
            Radio de búsqueda
          </span>
          <span className="rounded-full bg-brand-500 px-3 py-1 font-bold text-xs text-white shadow-xs">
            {radiusKm} km
          </span>
        </div>

        {/* Range Slider Bar */}
        <input
          type="range"
          min={1}
          max={500}
          step={1}
          value={radiusKm}
          onChange={(e) => handleRadiusChange(Number(e.target.value))}
          className="w-full h-2 rounded-lg appearance-none cursor-pointer bg-ink-200 accent-brand-500"
        />

        {/* Radius Quick Preset Buttons */}
        <div className="flex justify-between gap-1 pt-1 text-[11px] font-medium text-ink-600">
          {[10, 50, 100, 250, 500].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => handleRadiusChange(preset)}
              className={`rounded-lg px-2.5 py-1 transition-all ${
                radiusKm === preset
                  ? "bg-brand-100 font-bold text-brand-700 shadow-2xs"
                  : "hover:bg-ink-200"
              }`}
            >
              {preset} km
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

