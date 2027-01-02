"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  IconBarcode,
  IconBox,
  IconCheck,
  IconLoader2,
  IconPhotoSearch,
  IconSearch,
  IconTrash,
  IconWifiOff,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { db, enqueueOfflineAction } from "@/lib/db";
import { playUiSound } from "@/lib/ui-sounds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type QuickEditVariant = {
  id: string;
  name: string;
  price: number;
  cost?: number | null;
  stock: number;
  minStock?: number;
  sku: string;
  barcode?: string;
  secondaryBarcodes?: string[];
  promoPrice?: number | null;
  bulkPrice?: number | null;
  showOnSyncroShop?: boolean;
};

export type QuickEditProduct = {
  id: string;
  name: string;
  totalStock: number;
  image?: string;
  images?: Array<{ url: string; position?: number }>;
  variants: QuickEditVariant[];
  isPublishedOnSyncroShop?: boolean;
  isFeaturedOnSyncroShop?: boolean;
  isWeighable?: boolean;
  category?: { name: string };
};

type SearchImageItem = {
  image: string;
  thumbnail: string;
  title?: string;
  width?: number;
  height?: number;
};

type Props = {
  product: QuickEditProduct | null;
  anchor: { x: number; y: number } | null;
  exchangeRate: number;
  onClose: () => void;
  onSaved: (updated: QuickEditProduct) => void;
};

export function PosProductQuickEdit({
  product,
  anchor,
  exchangeRate,
  onClose,
  onSaved,
}: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [visible, setVisible] = useState(false);

  const [variantId, setVariantId] = useState<string>("");
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [cost, setCost] = useState("");
  const [price, setPrice] = useState("");
  const [imageUrl, setImageUrl] = useState("");

  // Inline internet image search inside the same dropdown
  const [imageSearchOpen, setImageSearchOpen] = useState(false);
  const [imageQuery, setImageQuery] = useState("");
  const [searchingImages, setSearchingImages] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchImageItem[]>([]);
  const [uploadingImageUrl, setUploadingImageUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Hydrate fields whenever a new product opens
  useEffect(() => {
    if (!product) return;
    const firstVar = product.variants?.[0];
    setVariantId(firstVar?.id || "");
    setName(product.name || "");
    setSku(firstVar?.sku || "");
    setBarcode(firstVar?.barcode || "");
    setCost(firstVar?.cost !== undefined && firstVar?.cost !== null ? String(firstVar.cost) : "");
    setPrice(firstVar?.price !== undefined && firstVar?.price !== null ? String(firstVar.price) : "");
    setImageUrl(product.image || product.images?.[0]?.url || "");
    setImageSearchOpen(false);
    setImageQuery(product.name || "");
    setSearchResults([]);
    setUploadingImageUrl(null);
  }, [product]);

  // Allow the wireless phone scanner to fill the barcode input directly during quick edit
  useEffect(() => {
    if (!product || !anchor) return;
    const onRemoteScan = (e: Event) => {
      const ce = e as CustomEvent<{ code?: string }>;
      const scanned = String(ce.detail?.code || "").trim();
      if (!scanned) return;
      e.preventDefault();
      setBarcode(scanned);
      playUiSound("tick");
      toast.success(`Código capturado: ${scanned}`);
    };
    window.addEventListener("syncro:barcode-scan", onRemoteScan);
    return () => window.removeEventListener("syncro:barcode-scan", onRemoteScan);
  }, [product, anchor]);

  // Update variant-specific fields when switching variant on multi-variant products
  const selectedVariant = useMemo(() => {
    if (!product) return undefined;
    return product.variants?.find((v) => v.id === variantId) || product.variants?.[0];
  }, [product, variantId]);

  const handleVariantChange = (nextVarId: string) => {
    setVariantId(nextVarId);
    const v = product?.variants?.find((item) => item.id === nextVarId);
    if (!v) return;
    setSku(v.sku || "");
    setBarcode(v.barcode || "");
    setCost(v.cost !== undefined && v.cost !== null ? String(v.cost) : "");
    setPrice(v.price !== undefined && v.price !== null ? String(v.price) : "");
  };

  // Clamp dropdown coordinates synchronously before first paint, then fade opacity smoothly in place
  const prevProductIdRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!product || !anchor) {
      prevProductIdRef.current = null;
      setPos(null);
      setVisible(false);
      return;
    }
    const el = cardRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = el?.offsetWidth || 400;
    const height = el?.offsetHeight || 440;
    const pad = 12;
    const left = Math.max(pad, Math.min(anchor.x + 6, vw - width - pad));
    const top = Math.max(pad, Math.min(anchor.y + 6, vh - height - pad));
    setPos({ left, top });

    if (prevProductIdRef.current !== product.id) {
      prevProductIdRef.current = product.id;
      setVisible(false);
      const raf = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(raf);
    }
    setVisible(true);
  }, [product, anchor, imageSearchOpen, searchResults.length]);

  // Close on Escape
  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [product, onClose]);

  if (!product || !anchor) return null;

  const numPrice = Number(price);
  const numCost = Number(cost);
  const validPrice = price !== "" && !isNaN(numPrice) && numPrice >= 0;
  const validCost = cost === "" || (!isNaN(numCost) && numCost >= 0);
  const marginPct =
    validPrice && numPrice > 0 && cost !== "" && !isNaN(numCost) && numCost >= 0
      ? (((numPrice - numCost) / numPrice) * 100).toFixed(0)
      : null;

  const handleSearchImages = async (qOverride?: string) => {
    const q = (qOverride ?? imageQuery).trim();
    if (!q) return;
    if (!navigator.onLine) {
      toast.error("Conéctate a internet para buscar imágenes en la web");
      return;
    }
    setSearchingImages(true);
    setSearchResults([]);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}/products/search-images?q=${encodeURIComponent(q)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Error al buscar imágenes");
      const data = await res.json();
      setSearchResults(Array.isArray(data) ? data : []);
      if (!Array.isArray(data) || data.length === 0) {
        toast.info("No se encontraron imágenes para esa búsqueda");
      }
    } catch {
      toast.error("No se pudo buscar imágenes en internet");
    } finally {
      setSearchingImages(false);
    }
  };

  const handlePickWebImage = async (rawUrl: string) => {
    if (!navigator.onLine) {
      toast.error("Se requiere conexión para importar la imagen");
      return;
    }
    setUploadingImageUrl(rawUrl);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}/products/upload-by-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ imageUrl: rawUrl }),
      });
      if (!res.ok) throw new Error("No se pudo importar");
      const data = await res.json();
      if (data?.url) {
        setImageUrl(data.url);
        setImageSearchOpen(false);
        playUiSound("tick");
        toast.success("Imagen seleccionada — guarda para aplicar");
      }
    } catch {
      toast.error("No se pudo descargar esta imagen, prueba con otra");
    } finally {
      setUploadingImageUrl(null);
    }
  };

  const handleSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("El nombre del producto es obligatorio");
      return;
    }
    if (!validPrice) {
      toast.error("Ingresa un precio válido");
      return;
    }
    if (!validCost) {
      toast.error("Ingresa un costo válido");
      return;
    }
    if (!selectedVariant) {
      toast.error("El producto no tiene una variante editable");
      return;
    }

    setSaving(true);
    const trimmedSku = sku.trim() || selectedVariant.sku;
    const trimmedBarcode = barcode.trim();
    const nextCost = cost.trim() === "" ? null : Number(numCost.toFixed(4));
    const nextPrice = Number(numPrice.toFixed(2));
    const nextImage = imageUrl.trim();

    const updatedVariants = product.variants.map((v) =>
      v.id === selectedVariant.id
        ? {
            ...v,
            sku: trimmedSku,
            barcode: trimmedBarcode,
            cost: nextCost,
            price: nextPrice,
          }
        : v,
    );

    const existingGallery = (product.images || []).map((im) => im.url).filter(Boolean);
    const prevPrimary = product.image || existingGallery[0] || "";
    const imageChanged = nextImage !== prevPrimary;
    const nextGallery = nextImage
      ? [nextImage, ...existingGallery.filter((u) => u !== nextImage && u !== prevPrimary)]
      : existingGallery.filter((u) => u !== prevPrimary);

    const payload: Record<string, any> = {
      name: trimmedName,
      variants: updatedVariants.map((v) => ({
        id: v.id,
        name: v.name,
        sku: v.sku,
        barcode: v.barcode || "",
        secondaryBarcodes: v.secondaryBarcodes || [],
        price: Number(v.price),
        cost: v.cost !== undefined && v.cost !== null ? Number(v.cost) : null,
        promoPrice: v.promoPrice ?? null,
        bulkPrice: v.bulkPrice ?? null,
        showOnSyncroShop: v.showOnSyncroShop !== false,
      })),
    };

    if (imageChanged) {
      payload.image = nextImage || null;
      payload.images = nextGallery;
    }

    const updatedLocal: QuickEditProduct = {
      ...product,
      name: trimmedName,
      image: nextImage || undefined,
      images: nextGallery.map((url, position) => ({ url, position })),
      variants: updatedVariants,
    };

    const persistLocalAndQueue = async (queueSync: boolean) => {
      if (queueSync && !String(product.id).startsWith("offline-prod-")) {
        await enqueueOfflineAction("GENERIC_REQUEST", {
          path: `/products/${product.id}`,
          method: "PUT",
          body: payload,
        });
      }
      try {
        await db.products.update(product.id, {
          name: trimmedName,
          image: nextImage || undefined,
          variants: updatedVariants as any,
          lastUpdated: Date.now(),
        });
      } catch {
        /* ignore if not yet indexed locally */
      }
      onSaved(updatedLocal);
      onClose();
    };

    try {
      if (!navigator.onLine || String(product.id).startsWith("offline-prod-")) {
        await persistLocalAndQueue(true);
        playUiSound("tick");
        toast.success("Cambios guardados offline · se sincronizarán al volver el internet");
        return;
      }

      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}/products/${product.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const msg = Array.isArray(err.message) ? err.message[0] : err.message;
        toast.error(msg || "No se pudo actualizar el producto");
        return;
      }

      await persistLocalAndQueue(false);
      playUiSound("tick");
      toast.success("Producto actualizado");
    } catch {
      await persistLocalAndQueue(true);
      playUiSound("tick");
      toast.success("Guardado localmente · se sincronizará al recuperar conexión");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        data-slot="popover-content"
        data-quick-edit-open="true"
        style={{
          left: pos?.left ?? anchor.x + 6,
          top: pos?.top ?? anchor.y + 6,
          opacity: visible && pos ? 1 : 0,
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !imageSearchOpen && !saving) {
            const tag = (e.target as HTMLElement)?.tagName;
            if (tag === "INPUT") {
              e.preventDefault();
              void handleSave();
            }
          }
        }}
        className="fixed z-50 w-[min(400px,calc(100vw-24px))] ui-glass-floating text-popover-foreground rounded-2xl border p-4 transition-opacity duration-150 ease-out"
      >
        {/* Header: thumbnail + quick actions + close */}
        <div className="flex items-center gap-3 pb-3 border-b border-border/70">
          <div className="relative size-12 rounded-xl overflow-hidden border border-border/70 bg-muted/40 shrink-0 flex items-center justify-center">
            {imageUrl ? (
              <img src={imageUrl} alt={name || product.name} className="size-full object-cover" />
            ) : (
              <IconBox size={22} className="text-muted-foreground/50" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground truncate">Edición rápida</p>
            <div className="flex flex-wrap items-center gap-1.5 mt-1">
              <Button
                type="button"
                size="sm"
                variant={imageSearchOpen ? "default" : "outline"}
                className="h-7 px-2.5 text-xs gap-1.5 rounded-lg"
                onClick={() => {
                  const next = !imageSearchOpen;
                  setImageSearchOpen(next);
                  if (next && searchResults.length === 0) {
                    const q = (name || product.name || "").trim();
                    setImageQuery(q);
                    if (q && navigator.onLine) void handleSearchImages(q);
                  }
                }}
              >
                <IconPhotoSearch size={14} />
                {imageSearchOpen ? "Cerrar buscador" : "Buscar foto web"}
              </Button>
              {imageUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive rounded-lg"
                  onClick={() => setImageUrl("")}
                  title="Quitar imagen"
                >
                  <IconTrash size={13} />
                </Button>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-8 w-8 rounded-lg shrink-0 text-muted-foreground hover:text-foreground"
            aria-label="Cerrar"
          >
            <IconX size={16} />
          </Button>
        </div>

        {/* Inline web image search panel */}
        {imageSearchOpen && (
          <div className="mt-3 p-3 rounded-xl border border-border/70 bg-muted/25 space-y-2.5">
            {!navigator.onLine ? (
              <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 py-2">
                <IconWifiOff size={15} className="shrink-0" />
                <span>Conéctate a internet para buscar imágenes de producto.</span>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <IconSearch
                      size={14}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      value={imageQuery}
                      onChange={(e) => setImageQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleSearchImages();
                        }
                      }}
                      placeholder="Buscar foto (ej. bombillo led 9w)..."
                      className="pl-8 h-8 text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleSearchImages()}
                    disabled={searchingImages}
                    className="h-8 px-3 text-xs"
                  >
                    {searchingImages ? <IconLoader2 size={14} className="animate-spin" /> : "Buscar"}
                  </Button>
                </div>

                {searchingImages ? (
                  <div className="grid grid-cols-4 gap-2">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <div key={i} className="aspect-square rounded-lg bg-muted/60 animate-pulse" />
                    ))}
                  </div>
                ) : searchResults.length > 0 ? (
                  <div className="grid grid-cols-4 gap-2 max-h-40 overflow-y-auto pr-0.5">
                    {searchResults.map((item, idx) => {
                      const picking = uploadingImageUrl === item.image;
                      return (
                        <button
                          key={`${item.image}-${idx}`}
                          type="button"
                          disabled={Boolean(uploadingImageUrl)}
                          onClick={() => void handlePickWebImage(item.image)}
                          title={item.title || "Seleccionar imagen"}
                          className={cn(
                            "group relative aspect-square rounded-lg overflow-hidden border border-border/70 bg-background hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition",
                            picking && "ring-2 ring-primary",
                          )}
                        >
                          <img
                            src={item.thumbnail || item.image}
                            alt={item.title || ""}
                            className="size-full object-cover"
                            loading="lazy"
                          />
                          {picking && (
                            <div className="absolute inset-0 bg-black/55 flex items-center justify-center text-white">
                              <IconLoader2 size={16} className="animate-spin" />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </>
            )}
          </div>
        )}

        {/* Quick edit fields */}
        <div className="mt-3 space-y-3">
          {product.variants.length > 1 && (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Variante</Label>
              <Select value={selectedVariant?.id || ""} onValueChange={handleVariantChange}>
                <SelectTrigger className="w-full h-9 text-sm">
                  <SelectValue placeholder="Selecciona variante" />
                </SelectTrigger>
                <SelectContent>
                  {product.variants.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.name} — ${Number(v.price || 0).toFixed(2)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="quick-edit-name" className="text-xs text-muted-foreground">
              Nombre del producto
            </Label>
            <Input
              id="quick-edit-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Bombillo LED 9W"
              className="h-9 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="quick-edit-sku" className="text-xs text-muted-foreground">
                SKU interno
              </Label>
              <Input
                id="quick-edit-sku"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="SKU"
                className="h-9 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label
                htmlFor="quick-edit-barcode"
                className="text-xs text-muted-foreground flex items-center gap-1"
              >
                <IconBarcode size={13} /> Código de barras
              </Label>
              <Input
                id="quick-edit-barcode"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Escanea o escribe..."
                className="h-9 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="quick-edit-cost" className="text-xs text-muted-foreground">
                Costo ($)
              </Label>
              <Input
                id="quick-edit-cost"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                placeholder="0.00"
                className="h-9 text-sm font-semibold tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="quick-edit-price" className="text-xs text-muted-foreground">
                Precio venta ($)
              </Label>
              <Input
                id="quick-edit-price"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="h-9 text-sm font-bold tabular-nums text-primary"
              />
            </div>
          </div>

          {/* Live Bs equivalent & margin preview */}
          <div className="flex items-center justify-between text-xs text-muted-foreground pt-0.5 tabular-nums">
            <span>
              {validPrice && exchangeRate > 0
                ? `Bs ${(numPrice * exchangeRate).toLocaleString("es-VE", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}`
                : "Sin equivalente"}
            </span>
            {marginPct !== null && (
              <span
                className={cn(
                  "font-semibold",
                  Number(marginPct) >= 20
                    ? "text-emerald-600 dark:text-emerald-400"
                    : Number(marginPct) > 0
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-rose-600 dark:text-rose-400",
                )}
              >
                Margen: {marginPct}%
              </span>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-4 pt-3 border-t border-border/70 flex items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" size="sm" onClick={() => void handleSave()} disabled={saving} className="gap-1.5">
            {saving ? <IconLoader2 size={14} className="animate-spin" /> : <IconCheck size={14} />}
            Guardar
          </Button>
        </div>
      </div>
    </div>
  );
}
