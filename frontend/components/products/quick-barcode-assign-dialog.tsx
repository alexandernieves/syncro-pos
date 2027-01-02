"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  IconArrowBackUp,
  IconBarcode,
  IconCheck,
  IconChecks,
  IconClipboardCheck,
  IconEraser,
  IconLoader2,
  IconPackage,
  IconPackageImport,
  IconPlayerSkipForward,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { findBarcodeOwner, validateLinearBarcode } from "@/lib/barcodes";
import { applyLocalStockChanges, enqueueOfflineAction } from "@/lib/db";
import { playScanErrorSound, playUiSound } from "@/lib/ui-sounds";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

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

type PendingStockStep = {
  productId: string;
  variantId: string;
  productName: string;
  code: string;
};

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const hasAnyBarcode = (v?: QuickBarcodeVariant) =>
  Boolean(v?.barcode?.trim() || (Array.isArray(v?.secondaryBarcodes) && v.secondaryBarcodes.some((c) => c?.trim())));

function canManageAllBarcodes(): boolean {
  try {
    const raw = localStorage.getItem("user") || sessionStorage.getItem("user");
    const u = raw ? JSON.parse(raw) : null;
    const role = String(u?.role || "").toLowerCase();
    return ["ownerpos", "owner", "admin", "superadmin"].includes(role);
  } catch {
    return false;
  }
}

/**
 * Hands-free continuous barcode assignment & physical stock reconciliation dialog.
 * Displays one product at a time; scanning a barcode saves it immediately,
 * optionally prompts for real physical stock count, and advances to the next product.
 */
export function QuickBarcodeAssignDialog({
  open,
  onOpenChange,
  products,
  branchId,
  defaultAdjustStock = false,
  onSwitchToReceive,
  onAssigned,
  onUnassigned,
  onStockAdjusted,
  onClearedAll,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: QuickBarcodeProduct[];
  branchId?: string;
  defaultAdjustStock?: boolean;
  onSwitchToReceive?: () => void;
  onAssigned: (productId: string, variantId: string, code: string) => void;
  onUnassigned: (productId: string, variantId: string, code: string) => void;
  onStockAdjusted?: (productId: string, variantId: string, stock: number) => void;
  onClearedAll?: () => void;
}) {
  const [scopeFilter, setScopeFilter] = useState<"missing" | "all">("missing");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [adjustStock, setAdjustStock] = useState<boolean>(defaultAdjustStock);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [countedInSessionIds, setCountedInSessionIds] = useState<string[]>([]);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [scanInput, setScanInput] = useState("");
  const [stockInput, setStockInput] = useState("");
  const [pendingStockStep, setPendingStockStep] = useState<PendingStockStep | null>(null);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<SessionEntry[]>([]);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState("");
  const [clearingAll, setClearingAll] = useState(false);
  const [allowClear, setAllowClear] = useState(false);

  const scanRef = useRef<HTMLInputElement>(null);
  const stockRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const validProducts = useMemo(() => products.filter((p) => p.variants?.length > 0), [products]);

  const missingProducts = useMemo(
    () => validProducts.filter((p) => !hasAnyBarcode(p.variants[0])),
    [validProducts],
  );

  const barcodedCount = useMemo(
    () => validProducts.filter((p) => p.variants.some((v) => hasAnyBarcode(v))).length,
    [validProducts],
  );

  const scopedProducts = useMemo(() => {
    if (scopeFilter === "missing") return missingProducts;
    const countedSet = new Set(countedInSessionIds);
    return validProducts.filter((p) => !countedSet.has(p.id) || p.id === pinnedId);
  }, [scopeFilter, missingProducts, validProducts, countedInSessionIds, pinnedId]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of scopedProducts) {
      const name = p.category?.name?.trim() || "Sin categoría";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [scopedProducts]);

  const queue = useMemo(() => {
    const filtered = categoryFilter === "all"
      ? scopedProducts
      : scopedProducts.filter((p) => (p.category?.name?.trim() || "Sin categoría") === categoryFilter);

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
  }, [scopedProducts, categoryFilter, skippedIds, pinnedId]);

  const pendingProduct = useMemo(
    () => (pendingStockStep ? products.find((p) => p.id === pendingStockStep.productId) ?? null : null),
    [pendingStockStep, products],
  );

  const current = pendingProduct ?? queue[0] ?? null;
  const currentVariant = pendingStockStep
    ? current?.variants?.find((v) => v.id === pendingStockStep.variantId) ?? current?.variants?.[0] ?? null
    : current?.variants?.[0] ?? null;

  const currentHasCode = hasAnyBarcode(currentVariant ?? undefined);
  const showDirectStockForm = !!pendingStockStep || (adjustStock && currentHasCode);

  const pickerMatches = useMemo(() => {
    const q = norm(pickerQuery.trim());
    const base = scopeFilter === "missing" ? missingProducts : validProducts;
    if (!q) return base.slice(0, 25);
    const words = q.split(/\s+/).filter(Boolean);
    return base
      .filter((p) => {
        const v = p.variants[0];
        const hay = norm(`${p.name} ${p.category?.name ?? ""} ${v?.sku ?? ""} ${v?.barcode ?? ""} ${(v?.secondaryBarcodes ?? []).join(" ")}`);
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 25);
  }, [scopeFilter, missingProducts, validProducts, pickerQuery]);

  const activeBranchId =
    branchId || (typeof window !== "undefined" ? localStorage.getItem("currentBranchId") || "" : "");

  const focusMainField = () => {
    requestAnimationFrame(() => {
      if (pickerOpen || clearConfirmOpen) return;
      if (showDirectStockForm) {
        stockRef.current?.focus();
        stockRef.current?.select();
      } else {
        scanRef.current?.focus();
      }
    });
  };

  useEffect(() => {
    if (open) {
      setBanner(null);
      setScanInput("");
      setPendingStockStep(null);
      setCountedInSessionIds([]);
      setAdjustStock(defaultAdjustStock);
      setScopeFilter(missingProducts.length > 0 ? "missing" : "all");
      setAllowClear(canManageAllBarcodes());
      setTimeout(() => focusMainField(), 60);
    } else {
      setPickerOpen(false);
      setPickerQuery("");
      setPinnedId(null);
      setPendingStockStep(null);
      setClearConfirmOpen(false);
      setClearConfirmText("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultAdjustStock]);

  useEffect(() => {
    if (!pendingStockStep && currentVariant) {
      setStockInput(String(currentVariant.stock ?? 0));
    }
  }, [current?.id, currentVariant?.id, pendingStockStep]);

  useEffect(() => {
    if (open && !pickerOpen && !clearConfirmOpen) focusMainField();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, current?.id, pickerOpen, pendingStockStep, clearConfirmOpen, showDirectStockForm]);

  const submitBarcode = async (raw: string) => {
    const code = raw.trim();
    if (!code || !current || !currentVariant || saving || pendingStockStep) return;

    if (code.length > 64 || /\s/.test(code)) {
      playScanErrorSound();
      setBanner({ kind: "err", text: "Código no válido (sin espacios y máximo 64 caracteres)." });
      setScanInput("");
      focusMainField();
      return;
    }

    const linearCheck = validateLinearBarcode(code);
    if (!linearCheck.ok) {
      playScanErrorSound();
      setBanner({ kind: "err", text: linearCheck.reason });
      setScanInput("");
      focusMainField();
      return;
    }

    const owner = findBarcodeOwner(products, code, { excludeVariantId: currentVariant.id });
    if (owner) {
      playUiSound("tap-soft");
      setBanner({ kind: "err", text: `Ese código (${code}) ya pertenece a "${owner.product.name}".` });
      setScanInput("");
      focusMainField();
      return;
    }

    setSaving(true);
    const targetProduct = current;
    const targetVariant = currentVariant;

    const finishBarcode = (offline: boolean) => {
      playUiSound("slide-confirm");
      onAssigned(targetProduct.id, targetVariant.id, code);
      setHistory((prev) => [
        { productId: targetProduct.id, variantId: targetVariant.id, productName: targetProduct.name, code },
        ...prev.slice(0, 49),
      ]);
      setPinnedId((prev) => (prev === targetProduct.id ? null : prev));
      setSkippedIds((prev) => prev.filter((id) => id !== targetProduct.id));
      setScanInput("");

      if (adjustStock) {
        setStockInput(String(targetVariant.stock ?? 0));
        setPendingStockStep({
          productId: targetProduct.id,
          variantId: targetVariant.id,
          productName: targetProduct.name,
          code,
        });
        setBanner({
          kind: "ok",
          text: `Código vinculado (${code})${offline ? " offline" : ""}. Escribe el stock real y presiona Enter.`,
        });
      } else {
        setBanner({
          kind: "ok",
          text: `${targetProduct.name} → ${code}${offline ? " (guardado offline)" : ""}`,
        });
      }
    };

    try {
      if (!navigator.onLine) {
        await enqueueOfflineAction("LINK_BARCODE", { variantId: targetVariant.id, barcode: code });
        finishBarcode(true);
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
      finishBarcode(false);
    } catch {
      await enqueueOfflineAction("LINK_BARCODE", { variantId: targetVariant.id, barcode: code });
      finishBarcode(true);
    } finally {
      setSaving(false);
    }
  };

  const submitBarcodeRef = useRef<(raw: string) => Promise<void>>(async () => {});
  submitBarcodeRef.current = submitBarcode;

  useEffect(() => {
    if (!open || pickerOpen || clearConfirmOpen || Boolean(pendingStockStep)) return;
    const onRemoteScan = (e: Event) => {
      const ce = e as CustomEvent<{ code?: string }>;
      const code = String(ce.detail?.code || "").trim();
      if (!code) return;
      e.preventDefault();
      setScanInput("");
      void submitBarcodeRef.current(code);
    };
    window.addEventListener("syncro:barcode-scan", onRemoteScan);
    return () => window.removeEventListener("syncro:barcode-scan", onRemoteScan);
  }, [open, pickerOpen, clearConfirmOpen, pendingStockStep]);

  const submitStockAdjustment = async (skipStock = false) => {
    const targetProduct = pendingProduct ?? current;
    const targetVariant = currentVariant;
    if (!targetProduct || !targetVariant || saving) return;

    const codeLabel = pendingStockStep?.code || targetVariant.barcode || "";
    if (skipStock) {
      setCountedInSessionIds((prev) => (prev.includes(targetProduct.id) ? prev : [...prev, targetProduct.id]));
      setPinnedId((prev) => (prev === targetProduct.id ? null : prev));
      setBanner({
        kind: "ok",
        text: codeLabel ? `Código ${codeLabel} guardado para ${targetProduct.name}.` : `${targetProduct.name} confirmado.`,
      });
      setPendingStockStep(null);
      return;
    }

    const qty = parseFloat(stockInput.replace(",", "."));
    if (!Number.isFinite(qty) || qty < 0) {
      playUiSound("tap-soft");
      setBanner({ kind: "err", text: "Escribe una cantidad de stock válida (0 o mayor)." });
      stockRef.current?.focus();
      stockRef.current?.select();
      return;
    }
    if (!activeBranchId) {
      toast.warning("Selecciona una sucursal para guardar el ajuste de stock");
      setPendingStockStep(null);
      return;
    }

    const payload = { branchId: activeBranchId, items: [{ variantId: targetVariant.id, quantity: qty }] };

    const completeOffline = async () => {
      await enqueueOfflineAction("INVENTORY_RECONCILE", payload);
      await applyLocalStockChanges([{ variantId: targetVariant.id, mode: "set", quantity: qty }]);
      onStockAdjusted?.(targetProduct.id, targetVariant.id, qty);
      setCountedInSessionIds((prev) => (prev.includes(targetProduct.id) ? prev : [...prev, targetProduct.id]));
      setPinnedId((prev) => (prev === targetProduct.id ? null : prev));
      playUiSound("slide-confirm");
      setBanner({
        kind: "ok",
        text: `${targetProduct.name}${codeLabel ? ` → ${codeLabel}` : ""} · Stock: ${qty} (offline)`,
      });
      setPendingStockStep(null);
    };

    setSaving(true);
    try {
      if (!navigator.onLine) {
        await completeOffline();
        return;
      }
      const token = localStorage.getItem("token") || "";
      const res = await fetch(`${API_URL}/inventory/reconcile`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        playUiSound("tap-soft");
        setBanner({ kind: "err", text: data?.message || "No se pudo guardar el stock." });
        return;
      }
      await applyLocalStockChanges([{ variantId: targetVariant.id, mode: "set", quantity: qty }]);
      onStockAdjusted?.(targetProduct.id, targetVariant.id, qty);
      setCountedInSessionIds((prev) => (prev.includes(targetProduct.id) ? prev : [...prev, targetProduct.id]));
      setPinnedId((prev) => (prev === targetProduct.id ? null : prev));
      playUiSound("slide-confirm");
      setBanner({
        kind: "ok",
        text: `${targetProduct.name}${codeLabel ? ` → ${codeLabel}` : ""} · Stock real: ${qty}`,
      });
      setPendingStockStep(null);
    } catch {
      await completeOffline();
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = () => {
    if (!current || pendingStockStep) return;
    setPinnedId((prev) => (prev === current.id ? null : prev));
    setSkippedIds((prev) => [...prev.filter((id) => id !== current.id), current.id]);
    setBanner(null);
    setScanInput("");
    focusMainField();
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
      setCountedInSessionIds((prev) => prev.filter((id) => id !== last.productId));
      setPendingStockStep(null);
      setPinnedId(last.productId);
      setHistory((prev) => prev.slice(1));
      setBanner({ kind: "ok", text: `Deshecho: ${last.productName} volvió a la cola.` });
    } catch (e: any) {
      toast.error(e?.message || "No se pudo deshacer el último escaneo");
    } finally {
      setSaving(false);
      focusMainField();
    }
  };

  const handleClearAllBarcodes = async () => {
    if (!navigator.onLine) {
      toast.error("Necesitas conexión a internet para limpiar todos los códigos de barras");
      return;
    }
    setClearingAll(true);
    try {
      const token = localStorage.getItem("token") || "";
      const res = await fetch(`${API_URL}/products/barcodes/clear-all`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || "No se pudieron limpiar los códigos");

      onClearedAll?.();
      setHistory([]);
      setSkippedIds([]);
      setCountedInSessionIds([]);
      setPinnedId(null);
      setPendingStockStep(null);
      setScopeFilter("missing");
      setClearConfirmOpen(false);
      setClearConfirmText("");
      playUiSound("slide-confirm");
      setBanner({
        kind: "ok",
        text: `Todos los códigos eliminados (${data?.cleared ?? barcodedCount} variantes). ¡Listo para empezar desde cero!`,
      });
    } catch (e: any) {
      toast.error(e?.message || "No se pudieron limpiar los códigos");
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !saving && !clearingAll && onOpenChange(next)}>
        <DialogContent
          data-kbd="custom"
          className="flex max-h-[92dvh] w-[96vw] flex-col gap-4 overflow-hidden p-5 sm:max-w-3xl sm:p-6"
          onClick={(e) => {
            const target = e.target as HTMLElement;
            if (!target.closest("input, button, select, label, [role='combobox'], [role='switch'], [data-picker]")) {
              focusMainField();
            }
          }}
        >
          <DialogHeader className="shrink-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <DialogTitle className="flex items-center gap-2 text-xl font-bold">
                  <IconBarcode className="size-6 text-primary" />
                  {adjustStock ? "Guiado + código (código y ajuste de stock)" : "Pistoleo rápido sin teclado"}
                </DialogTitle>
                <DialogDescription className="mt-1">
                  {adjustStock
                    ? "Escanea el producto para asignarle su código, confirma el stock real y salta directo al siguiente."
                    : "Solo apunta y escanea: al leer el código se guarda solo y salta directo al siguiente producto."}
                </DialogDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="font-semibold tabular-nums">
                  Pendientes: {queue.length}
                </Badge>
                <Badge className="border border-primary/25 bg-primary/15 font-semibold text-primary tabular-nums">
                  Hoy: {history.length}
                </Badge>
              </div>
            </div>
          </DialogHeader>

          {onSwitchToReceive && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 shrink-0">
              <button
                type="button"
                onClick={onSwitchToReceive}
                className="flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-bold text-muted-foreground transition-all hover:text-foreground"
              >
                <IconPackageImport size={15} />
                Sumar entrada
              </button>
              <button
                type="button"
                className="flex items-center justify-center gap-1.5 rounded-lg bg-background py-2 px-3 text-xs font-bold text-primary shadow-xs"
              >
                <IconBarcode size={15} />
                Guiado + código
              </button>
            </div>
          )}

          {/* Controls row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  disabled={!!pendingStockStep}
                  onClick={() => {
                    setScopeFilter("missing");
                    focusMainField();
                  }}
                  className={cn(
                    "rounded-md px-2.5 py-1 transition-colors",
                    scopeFilter === "missing" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Sin código ({missingProducts.length})
                </button>
                <button
                  type="button"
                  disabled={!!pendingStockStep}
                  onClick={() => {
                    setScopeFilter("all");
                    focusMainField();
                  }}
                  className={cn(
                    "rounded-md px-2.5 py-1 transition-colors",
                    scopeFilter === "all" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Todos ({validProducts.length})
                </button>
              </div>

              <Select
                value={categoryFilter}
                onValueChange={(v) => {
                  setCategoryFilter(v);
                  focusMainField();
                }}
                disabled={!!pendingStockStep}
              >
                <SelectTrigger className="h-9 w-full sm:w-[200px] text-xs font-medium">
                  <SelectValue placeholder="Filtrar por categoría" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas ({scopedProducts.length})</SelectItem>
                  {categories.map(([cat, count]) => (
                    <SelectItem key={cat} value={cat}>{cat} ({count})</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border bg-muted/30 px-3 text-xs font-semibold">
                <Switch
                  checked={adjustStock}
                  onCheckedChange={(v) => {
                    setAdjustStock(v);
                    if (!v) setPendingStockStep(null);
                    focusMainField();
                  }}
                />
                <IconClipboardCheck size={14} className="text-primary" />
                <span>Ajustar stock</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {history.length > 0 && (
                <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 text-xs" onClick={handleUndo} disabled={saving}>
                  <IconArrowBackUp size={15} /> Deshacer último
                </Button>
              )}
              {scopedProducts.length > 1 && !pendingStockStep && (
                <Button
                  type="button"
                  variant={pickerOpen ? "secondary" : "outline"}
                  size="sm"
                  className="h-9 gap-1.5 text-xs"
                  onClick={() => {
                    setPickerOpen((v) => !v);
                    setTimeout(() => (pickerOpen ? focusMainField() : searchRef.current?.focus()), 40);
                  }}
                >
                  <IconSearch size={15} /> {pickerOpen ? "Cerrar" : "Elegir otro"}
                </Button>
              )}
              {allowClear && barcodedCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 gap-1.5 border-rose-500/25 text-xs text-rose-500 hover:bg-rose-500/10 hover:text-rose-500"
                  onClick={() => {
                    setClearConfirmText("");
                    setClearConfirmOpen(true);
                  }}
                  disabled={saving || clearingAll}
                >
                  <IconEraser size={15} /> Limpiar códigos ({barcodedCount})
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
                  placeholder="Escanea o escribe 2-3 letras del producto que tienes en la mano..."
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
                  <p className="p-3 text-center text-xs text-muted-foreground">Sin coincidencias</p>
                ) : (
                  pickerMatches.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPinnedId(p.id);
                        setCountedInSessionIds((prev) => prev.filter((id) => id !== p.id));
                        setSkippedIds((prev) => prev.filter((id) => id !== p.id));
                        setPickerOpen(false);
                        setPickerQuery("");
                        setTimeout(() => focusMainField(), 40);
                      }}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{p.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {p.category?.name || "General"} · SKU {p.variants[0]?.sku || "—"}
                          {p.variants[0]?.barcode ? ` · Cód. ${p.variants[0].barcode}` : ""}
                        </p>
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
                    {(pendingStockStep?.code || currentVariant.barcode) && (
                      <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 font-mono text-[11px]">
                        Código: {pendingStockStep?.code || currentVariant.barcode}
                      </Badge>
                    )}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold leading-snug text-foreground break-words">
                    {current.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                    <span>Precio: <strong className="text-foreground tabular-nums">${Number(currentVariant.price || 0).toFixed(2)}</strong></span>
                    <span>Stock actual: <strong className="text-foreground tabular-nums">{currentVariant.stock ?? current.totalStock ?? 0}</strong></span>
                  </div>
                </div>
              </div>

              {showDirectStockForm ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitStockAdjustment(false);
                  }}
                  className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5"
                >
                  <Label className="flex items-center gap-2 text-xs font-bold text-primary">
                    <IconClipboardCheck size={15} />
                    {pendingStockStep ? "Paso 2: Escribe el stock físico real y presiona Enter" : "Escribe el stock físico real contado y presiona Enter"}
                  </Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      ref={stockRef}
                      type="number"
                      step="any"
                      min="0"
                      value={stockInput}
                      disabled={saving}
                      onChange={(e) => setStockInput(e.target.value)}
                      placeholder="Cantidad contada"
                      className="h-11 w-40 text-lg font-bold tabular-nums"
                    />
                    <Button type="submit" className="h-11 gap-1.5" disabled={saving}>
                      {saving ? <IconLoader2 size={16} className="animate-spin" /> : <IconCheck size={16} />}
                      Guardar stock y seguir
                    </Button>
                    <Button type="button" variant="ghost" className="h-11 text-xs" onClick={() => void submitStockAdjustment(true)} disabled={saving}>
                      Dejar en {currentVariant.stock ?? 0} y seguir
                    </Button>
                  </div>
                </form>
              ) : (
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
                    <span>
                      {adjustStock
                        ? "Al escanear te pedirá la cantidad física (Enter) y saltará solo al siguiente."
                        : "El lector envía Enter automático al escanear; no necesitas tocar nada."}
                    </span>
                    <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" onClick={handleSkip} disabled={saving}>
                      <IconPlayerSkipForward size={15} /> Saltar este producto
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed bg-card/50 p-10 text-center">
              <div className="flex size-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500">
                <IconChecks size={30} />
              </div>
              <h3 className="text-lg font-bold">¡Todo listo en esta vista!</h3>
              <p className="max-w-sm text-sm text-muted-foreground">
                {scopeFilter === "missing"
                  ? categoryFilter === "all"
                    ? "Todos tus productos ya tienen un código de barras asignado."
                    : `Todos los productos de "${categoryFilter}" ya tienen código asignado.`
                  : "Ya revisaste el stock de todos los productos de esta lista."}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {categoryFilter !== "all" && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setCategoryFilter("all")}>
                    Ver todas las categorías
                  </Button>
                )}
                {scopeFilter === "missing" && validProducts.length > 0 && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setScopeFilter("all")}>
                    Contar stock de todos ({validProducts.length})
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={clearConfirmOpen} onOpenChange={(next) => !clearingAll && setClearConfirmOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Limpiar todos los códigos de barras?</AlertDialogTitle>
            <AlertDialogDescription>
              Esto borrará los códigos de barras principales y secundarios de <strong>{barcodedCount} producto(s)</strong> para que puedas reasignarlos desde cero.{" "}
              <strong>No borra productos, SKU, precios ni inventario.</strong>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="clear-barcodes-confirm" className="text-xs text-muted-foreground">
              Escribe <strong className="text-foreground">LIMPIAR</strong> para confirmar:
            </Label>
            <Input
              id="clear-barcodes-confirm"
              value={clearConfirmText}
              onChange={(e) => setClearConfirmText(e.target.value)}
              placeholder="LIMPIAR"
              autoFocus
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearingAll}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={clearingAll || clearConfirmText.trim().toUpperCase() !== "LIMPIAR"}
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void handleClearAllBarcodes();
              }}
            >
              {clearingAll ? <IconLoader2 size={16} className="animate-spin mr-1.5" /> : <IconEraser size={16} className="mr-1.5" />}
              Limpiar todos
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
