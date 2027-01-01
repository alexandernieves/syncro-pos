"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  IconArrowBackUp,
  IconBarcode,
  IconCheck,
  IconChecks,
  IconLoader2,
  IconPackage,
  IconPlayerSkipForward,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { findBarcodeOwner } from "@/lib/barcodes";
import { enqueueOfflineAction } from "@/lib/db";
import { playUiSound } from "@/lib/ui-sounds";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type QuickBarcodeVariant = {
  id: string;
  name?: string;
  price?: number;
  stock?: number;
  sku?: string | null;
  barcode?: string | null;
  secondaryBarcodes?: string[] | null;
};

export type QuickBarcodeProduct = {
  id: string;
  name: string;
  image?: string | null;
  totalStock?: number;
  category?: { id?: string; name: string } | null;
  variants: QuickBarcodeVariant[];
};

type SessionEntry = {
  productId: string;
  variantId: string;
  productName: string;
  code: string;
};

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const hasAnyBarcode = (v?: QuickBarcodeVariant) =>
  Boolean(v?.barcode?.trim() || (Array.isArray(v?.secondaryBarcodes) && v.secondaryBarcodes.some((c) => c?.trim())));

/**
 * Hands-free continuous barcode assignment dialog for catalogs with 1,000+ products.
 * Displays one un-barcoded product at a time; scanning a barcode saves it immediately,
 * plays confirmation feedback, and advances straight to the next product with zero clicks.
 */
export function QuickBarcodeAssignDialog({
  open,
  onOpenChange,
  products,
  onAssigned,
  onUnassigned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: QuickBarcodeProduct[];
  onAssigned: (productId: string, variantId: string, code: string) => void;
  onUnassigned: (productId: string, variantId: string, code: string) => void;
}) {
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [scanInput, setScanInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<SessionEntry[]>([]);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const scanRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const missingProducts = useMemo(
    () => products.filter((p) => p.variants?.length > 0 && !hasAnyBarcode(p.variants[0])),
    [products],
  );

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of missingProducts) {
      const name = p.category?.name?.trim() || "Sin categoría";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [missingProducts]);

  const queue = useMemo(() => {
    const filtered = categoryFilter === "all"
      ? missingProducts
      : missingProducts.filter((p) => (p.category?.name?.trim() || "Sin categoría") === categoryFilter);

    const skippedOrder = new Map(skippedIds.map((id, idx) => [id, idx]));
    return [...filtered].sort((a, b) => {
      if (a.id === pinnedId) return -1;
      if (b.id === pinnedId) return 1;
      const sa = skippedOrder.get(a.id);
      const sb = skippedOrder.get(b.id);
      if (sa === undefined && sb === undefined) return a.name.localeCompare(b.name);
      if (sa === undefined) return -1;
      if (sb === undefined) return 1;
      return sa - sb;
    });
  }, [missingProducts, categoryFilter, skippedIds, pinnedId]);

  const current = queue[0] ?? null;
  const currentVariant = current?.variants?.[0] ?? null;

  const pickerMatches = useMemo(() => {
    const q = norm(pickerQuery.trim());
    const base = missingProducts;
    if (!q) return base.slice(0, 25);
    const words = q.split(/\s+/).filter(Boolean);
    return base
      .filter((p) => {
        const hay = norm(`${p.name} ${p.category?.name ?? ""} ${p.variants[0]?.sku ?? ""}`);
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 25);
  }, [missingProducts, pickerQuery]);

  // Keep scanner focused automatically while dialog is open (unless user opened manual product search)
  const focusScanner = () => {
    requestAnimationFrame(() => {
      if (!pickerOpen) scanRef.current?.focus();
    });
  };

  useEffect(() => {
    if (open) {
      setBanner(null);
      setScanInput("");
      setTimeout(() => scanRef.current?.focus(), 60);
    } else {
      setPickerOpen(false);
      setPickerQuery("");
      setPinnedId(null);
    }
  }, [open]);

  useEffect(() => {
    if (open && !pickerOpen) focusScanner();
  }, [open, current?.id, pickerOpen]);

  const submitBarcode = async (raw: string) => {
    const code = raw.trim();
    if (!code || !current || !currentVariant || saving) return;

    if (code.length > 64 || /\s/.test(code)) {
      playUiSound("tap-soft");
      setBanner({ kind: "err", text: "Código no válido (sin espacios y máximo 64 caracteres)." });
      setScanInput("");
      focusScanner();
      return;
    }

    const owner = findBarcodeOwner(products, code, { excludeVariantId: currentVariant.id });
    if (owner) {
      playUiSound("tap-soft");
      setBanner({ kind: "err", text: `Ese código (${code}) ya pertenece a "${owner.product.name}".` });
      setScanInput("");
      focusScanner();
      return;
    }

    setSaving(true);
    const targetProduct = current;
    const targetVariant = currentVariant;

    const finishSuccess = (offline: boolean) => {
      playUiSound("slide-confirm");
      onAssigned(targetProduct.id, targetVariant.id, code);
      setHistory((prev) => [{ productId: targetProduct.id, variantId: targetVariant.id, productName: targetProduct.name, code }, ...prev.slice(0, 49)]);
      setPinnedId((prev) => (prev === targetProduct.id ? null : prev));
      setSkippedIds((prev) => prev.filter((id) => id !== targetProduct.id));
      setBanner({
        kind: "ok",
        text: `${targetProduct.name} → ${code}${offline ? " (guardado offline)" : ""}`,
      });
      setScanInput("");
    };

    try {
      if (!navigator.onLine) {
        await enqueueOfflineAction("LINK_BARCODE", { variantId: targetVariant.id, barcode: code });
        finishSuccess(true);
        return;
      }
      const token = localStorage.getItem("token") || "";
      const res = await fetch(`${API_URL}/products/variants/${targetVariant.id}/barcodes`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ barcode: code }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        playUiSound("tap-soft");
        setBanner({ kind: "err", text: data?.message || "No se pudo guardar el código." });
        setScanInput("");
        return;
      }
      finishSuccess(false);
    } catch {
      await enqueueOfflineAction("LINK_BARCODE", { variantId: targetVariant.id, barcode: code });
      finishSuccess(true);
    } finally {
      setSaving(false);
      focusScanner();
    }
  };

  const handleSkip = () => {
    if (!current) return;
    setPinnedId((prev) => (prev === current.id ? null : prev));
    setSkippedIds((prev) => [...prev.filter((id) => id !== current.id), current.id]);
    setBanner(null);
    setScanInput("");
    focusScanner();
  };

  const handleUndo = async () => {
    const last = history[0];
    if (!last || saving) return;
    setSaving(true);
    try {
      if (!navigator.onLine) {
        await enqueueOfflineAction("GENERIC_REQUEST", {
          url: `/products/variants/${last.variantId}/barcodes/remove`,
          method: "POST",
          body: { barcode: last.code },
        });
      } else {
        const token = localStorage.getItem("token") || "";
        const res = await fetch(`${API_URL}/products/variants/${last.variantId}/barcodes/remove`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ barcode: last.code }),
        });
        if (!res.ok) throw new Error("No se pudo deshacer");
      }
      onUnassigned(last.productId, last.variantId, last.code);
      setPinnedId(last.productId);
      setHistory((prev) => prev.slice(1));
      setBanner({ kind: "ok", text: `Deshecho: ${last.productName} volvió a la cola.` });
    } catch (e: any) {
      toast.error(e?.message || "No se pudo deshacer el último escaneo");
    } finally {
      setSaving(false);
      focusScanner();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-kbd="custom"
        className="flex max-h-[92dvh] w-[96vw] flex-col gap-4 overflow-hidden p-5 sm:max-w-3xl sm:p-6"
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (!target.closest("input, button, select, [role='combobox'], [data-picker]")) {
            focusScanner();
          }
        }}
      >
        <DialogHeader className="shrink-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <DialogTitle className="flex items-center gap-2 text-xl font-bold">
                <IconBarcode className="size-6 text-primary" />
                Pistoleo rápido sin teclado
              </DialogTitle>
              <DialogDescription className="mt-1">
                Solo apunta y escanea: al leer el código se guarda solo y salta directo al siguiente producto.
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="font-semibold tabular-nums">
                Pendientes: {queue.length}
              </Badge>
              <Badge className="bg-primary/15 text-primary border border-primary/25 font-semibold tabular-nums">
                Asignados hoy: {history.length}
              </Badge>
            </div>
          </div>
        </DialogHeader>

        {/* Filter bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <Select value={categoryFilter} onValueChange={(v) => { setCategoryFilter(v); focusScanner(); }}>
            <SelectTrigger className="h-9 w-full sm:w-[250px] text-xs font-medium">
              <SelectValue placeholder="Filtrar por categoría" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas las categorías ({missingProducts.length})</SelectItem>
              {categories.map(([cat, count]) => (
                <SelectItem key={cat} value={cat}>{cat} ({count})</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-2">
            {history.length > 0 && (
              <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 text-xs" onClick={handleUndo} disabled={saving}>
                <IconArrowBackUp size={15} /> Deshacer último
              </Button>
            )}
            {missingProducts.length > 1 && (
              <Button
                type="button"
                variant={pickerOpen ? "secondary" : "outline"}
                size="sm"
                className="h-9 gap-1.5 text-xs"
                onClick={() => {
                  setPickerOpen((v) => !v);
                  setTimeout(() => (pickerOpen ? scanRef.current?.focus() : searchRef.current?.focus()), 40);
                }}
              >
                <IconSearch size={15} /> {pickerOpen ? "Cerrar buscador" : "Elegir otro en mano"}
              </Button>
            )}
          </div>
        </div>

        {/* Optional quick-pick drawer when user brings a different item to counter */}
        {pickerOpen && (
          <div data-picker className="rounded-xl border bg-muted/30 p-3 space-y-2 shrink-0">
            <div className="relative">
              <IconSearch size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Escribe 2-3 letras del producto que tienes en la mano..."
                className="pl-9 pr-8 h-9 text-sm"
              />
              {pickerQuery && (
                <button
                  type="button"
                  onClick={() => setPickerQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <IconX size={14} />
                </button>
              )}
            </div>
            <div className="max-h-44 overflow-y-auto divide-y rounded-lg border bg-card">
              {pickerMatches.length === 0 ? (
                <p className="p-3 text-center text-xs text-muted-foreground">Sin coincidencias pendientes de código</p>
              ) : (
                pickerMatches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setPinnedId(p.id);
                      setSkippedIds((prev) => prev.filter((id) => id !== p.id));
                      setPickerOpen(false);
                      setPickerQuery("");
                      setTimeout(() => scanRef.current?.focus(), 40);
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{p.name}</p>
                      <p className="text-[11px] text-muted-foreground">{p.category?.name || "General"} · SKU {p.variants[0]?.sku || "—"}</p>
                    </div>
                    <span className="shrink-0 font-bold text-primary tabular-nums">${Number(p.variants[0]?.price || 0).toFixed(2)}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* Confirmation / error feedback banner */}
        {banner && (
          <div
            className={cn(
              "flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold shrink-0",
              banner.kind === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                : "border-rose-500/30 bg-rose-500/10 text-rose-500",
            )}
          >
            {banner.kind === "ok" ? <IconCheck size={16} className="shrink-0" /> : <IconX size={16} className="shrink-0" />}
            <span className="truncate">{banner.text}</span>
          </div>
        )}

        {/* Active product target card */}
        {current && currentVariant ? (
          <div className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm">
            <div className="flex items-start gap-4">
              <div className="flex size-20 sm:size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted/40">
                {current.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={current.image} alt={current.name} className="size-full object-cover" />
                ) : (
                  <IconPackage size={34} className="text-muted-foreground" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[11px]">{current.category?.name || "Sin categoría"}</Badge>
                  {currentVariant.sku && (
                    <span className="text-xs text-muted-foreground font-mono">SKU: {currentVariant.sku}</span>
                  )}
                </div>
                <h3 className="text-xl sm:text-2xl font-bold leading-snug text-foreground break-words">
                  {current.name}
                </h3>
                <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                  <span>Precio: <strong className="text-foreground tabular-nums">${Number(currentVariant.price || 0).toFixed(2)}</strong></span>
                  <span>Stock: <strong className="text-foreground tabular-nums">{current.totalStock ?? currentVariant.stock ?? 0}</strong></span>
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitBarcode(scanInput);
              }}
              className="space-y-2.5"
            >
              <div className="relative">
                <IconBarcode size={20} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-primary" />
                <Input
                  ref={scanRef}
                  autoFocus
                  value={scanInput}
                  disabled={saving}
                  onChange={(e) => setScanInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === " " && !scanInput) {
                      e.preventDefault();
                      handleSkip();
                    }
                  }}
                  placeholder="Listo para pistolear — apunta y dispara el lector..."
                  className="h-12 pl-11 pr-24 text-base font-mono font-semibold border-primary/50 focus-visible:ring-primary"
                />
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                  {saving ? (
                    <IconLoader2 size={18} className="animate-spin text-primary mr-2" />
                  ) : scanInput.trim() ? (
                    <Button type="submit" size="sm" className="h-8 text-xs">Guardar</Button>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>El lector envía Enter automático al escanear; no necesitas tocar nada.</span>
                <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" onClick={handleSkip} disabled={saving}>
                  <IconPlayerSkipForward size={15} /> Saltar este producto
                </Button>
              </div>
            </form>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed bg-card/50 p-10 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500">
              <IconChecks size={30} />
            </div>
            <h3 className="text-lg font-bold">¡Todo listo en esta vista!</h3>
            <p className="max-w-sm text-sm text-muted-foreground">
              {categoryFilter === "all"
                ? "Todos tus productos ya tienen un código de barras asignado."
                : `Todos los productos de "${categoryFilter}" ya tienen código asignado.`}
            </p>
            {categoryFilter !== "all" && (
              <Button type="button" variant="outline" size="sm" onClick={() => setCategoryFilter("all")}>
                Ver todas las categorías ({missingProducts.length})
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
