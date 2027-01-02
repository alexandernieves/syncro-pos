"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { IconArrowRight, IconBarcode, IconClipboardCheck, IconLoader2, IconMinus, IconPackageImport, IconPlus, IconTrash } from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { applyLocalStockChanges, enqueueOfflineAction } from "@/lib/db";
import { isBarcodeAttempt, validateLinearBarcode } from "@/lib/barcodes";
import { playScanErrorSound, playUiSound } from "@/lib/ui-sounds";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LinkBarcodeDialog } from "@/components/pos/link-barcode-dialog";
import { QuickBarcodeAssignDialog } from "@/components/products/quick-barcode-assign-dialog";

type Variant = {
  id: string;
  name: string;
  price: number;
  stock: number;
  minStock?: number;
  sku: string;
  barcode?: string;
  secondaryBarcodes?: string[];
};

type Product = {
  id: string;
  name: string;
  variants: Variant[];
  category?: { name: string };
};

type Line = {
  variantId: string;
  label: string;
  stock: number;
  quantity: string;
};

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const sameCode = (a?: string, b?: string) => {
  if (!a || !b) return false;
  const x = a.trim().replace(/^0+/, "");
  const y = b.trim().replace(/^0+/, "");
  if (x === y) return true;
  return x.length >= 12 && y.length >= 12 && (x.endsWith(y) || y.endsWith(x));
};
const looksLikeCode = (s: string) => /^[0-9A-Za-z-]{6,}$/.test(s) && /\d{4,}/.test(s);
const labelOf = (p: Product, v: Variant) =>
  p.name + (v.name && !["Principal", "Única", "Unica", "Default"].includes(v.name) ? ` · ${v.name}` : "");

/**
 * Direct POS Stock-In modal:
 * Lets the cashier receive incoming merchandise with a laser barcode scanner without leaving /pos.
 * Unrecognized barcodes open LinkBarcodeDialog (prioritizing low-stock / out-of-stock products)
 * so new supplier barcodes link to existing shared stock immediately.
 */
export function PosReceiveDialog({
  open,
  onOpenChange,
  products,
  branchId,
  onCompleted,
  onProductLinked,
  onProductUnassigned,
  onStockAdjusted,
  onClearedAll,
  onNewProductRequest,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  products: Product[];
  branchId: string;
  onCompleted: () => Promise<void> | void;
  onProductLinked: (productId: string, variantId: string, code: string) => void;
  onProductUnassigned?: (productId: string, variantId: string, code: string) => void;
  onStockAdjusted?: (productId: string, variantId: string, stock: number) => void;
  onClearedAll?: () => void;
  onNewProductRequest: (code: string) => void;
}) {
  const [mode, setMode] = useState<"receive" | "count">("receive");
  const [guidedOpen, setGuidedOpen] = useState(false);
  const [entry, setEntry] = useState("");
  const [active, setActive] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [saving, setSaving] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const missingBarcodeCount = useMemo(
    () =>
      products.filter(
        (p) =>
          p.variants?.length > 0 &&
          !p.variants[0].barcode?.trim() &&
          !(Array.isArray(p.variants[0].secondaryBarcodes) && p.variants[0].secondaryBarcodes.some((c) => c?.trim())),
      ).length,
    [products],
  );

  useEffect(() => {
    if (open) {
      setEntry("");
      setActive(0);
      window.setTimeout(() => inputRef.current?.focus(), 60);
    } else {
      setLinkCode(null);
      setGuidedOpen(false);
    }
  }, [open]);

  const variants = useMemo(
    () =>
      products.flatMap((p) =>
        (p.variants ?? []).map((v) => ({
          p,
          v,
          label: labelOf(p, v),
          hay: plain(`${p.name} ${v.name} ${v.sku} ${v.barcode ?? ""} ${(v.secondaryBarcodes ?? []).join(" ")} ${p.category?.name ?? ""}`),
        })),
      ),
    [products],
  );

  const byCode = (code: string) =>
    variants.find(
      ({ v }) => sameCode(v.barcode, code) || v.sku === code || v.secondaryBarcodes?.some((c) => sameCode(c, code)),
    );

  const results = useMemo(() => {
    const words = plain(entry).split(/\s+/).filter(Boolean);
    if (!words.length || looksLikeCode(entry.trim())) return [];
    return variants
      .filter((r) => words.every((w) => r.hay.includes(w)))
      .sort((a, b) => a.v.stock - b.v.stock)
      .slice(0, 7);
  }, [variants, entry]);

  useEffect(() => setActive(0), [entry]);

  const addLine = (p: Product, v: Variant, qty = 1) => {
    playUiSound("tap-soft");
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.variantId === v.id);
      if (idx >= 0) {
        const copy = [...prev];
        const [item] = copy.splice(idx, 1);
        return [{ ...item, quantity: String((parseFloat(item.quantity) || 0) + qty) }, ...copy];
      }
      return [{ variantId: v.id, label: labelOf(p, v), stock: Number(v.stock ?? 0), quantity: String(qty) }, ...prev];
    });
    setFlashId(v.id);
    window.setTimeout(() => setFlashId((cur) => (cur === v.id ? null : cur)), 850);
    setEntry("");
    inputRef.current?.focus();
  };

  const submitEntry = () => {
    const text = entry.trim();
    if (!text) return;
    const hit = byCode(text);
    if (hit) return addLine(hit.p, hit.v, 1);
    if (results[active]) return addLine(results[active].p, results[active].v, 1);
    if (isBarcodeAttempt(text)) {
      const check = validateLinearBarcode(text);
      if (!check.ok) {
        playScanErrorSound();
        toast.error(check.reason);
        setEntry("");
        return;
      }
      setLinkCode(check.code);
      setEntry("");
      return;
    }
    toast.error("No hay productos con ese nombre o código");
  };

  const totalUnits = useMemo(() => lines.reduce((sum, l) => sum + (parseFloat(l.quantity) || 0), 0), [lines]);

  const canConfirm = useMemo(() => {
    if (saving || lines.length === 0) return false;
    if (mode === "count") {
      return lines.some((l) => {
        const q = parseFloat(l.quantity);
        return Number.isFinite(q) && q >= 0;
      });
    }
    return totalUnits > 0;
  }, [saving, lines, mode, totalUnits]);

  const confirmEntry = async () => {
    const items = lines
      .map((l) => ({ variantId: l.variantId, quantity: parseFloat(l.quantity) }))
      .filter((i) => Number.isFinite(i.quantity) && (mode === "count" ? i.quantity >= 0 : i.quantity > 0));
    if (!items.length) {
      return toast.warning(
        mode === "count"
          ? "Agrega al menos un producto con cantidad válida (0 o mayor)"
          : "Agrega al menos un producto con cantidad mayor a 0",
      );
    }
    if (!branchId) return toast.warning("Selecciona una sucursal primero");

    const applyOffline = async () => {
      const actionKind = mode === "count" ? "INVENTORY_RECONCILE" : "INVENTORY_RESTOCK_BULK";
      await enqueueOfflineAction(actionKind, { branchId, items });
      await applyLocalStockChanges(
        items.map((i) => ({
          variantId: i.variantId,
          mode: mode === "count" ? "set" : "delta",
          quantity: i.quantity,
        })),
      );
      playUiSound("slide-confirm");
      toast.success(
        mode === "count"
          ? `Conteo físico guardado offline (${items.length} producto(s))`
          : `Ingreso guardado offline (${totalUnits} unidades)`,
        { description: "Stock actualizado localmente; se sincronizará al volver el internet." },
      );
      setLines([]);
      onOpenChange(false);
      await onCompleted();
    };

    setSaving(true);
    try {
      if (!navigator.onLine) {
        await applyOffline();
        return;
      }

      const token = localStorage.getItem("token") || "";
      const endpoint = mode === "count" ? "/inventory/reconcile" : "/inventory/restock-bulk";
      const res = await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ branchId, items }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.message || (mode === "count" ? "No se pudo aplicar el conteo" : "No se pudo registrar el ingreso"));
        return;
      }

      playUiSound("slide-confirm");
      if (mode === "count") {
        toast.success(`Conteo físico aplicado (${items.length} producto(s))`, {
          description: "Stock real actualizado y registrado como auditoría en el Kardex.",
        });
      } else {
        toast.success(`Ingreso registrado: ${data?.units ?? totalUnits} unidades`, {
          description: "Stock actualizado al instante en el punto de venta y kardex.",
        });
      }
      setLines([]);
      onOpenChange(false);
      await onCompleted();
    } catch {
      await applyOffline();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
        <DialogContent className="flex max-h-[88vh] flex-col gap-4 sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              {mode === "count" ? (
                <IconClipboardCheck size={20} className="text-primary" />
              ) : (
                <IconPackageImport size={20} className="text-primary" />
              )}
              {mode === "count" ? "Conteo físico e inventario desde POS" : "Ingreso rápido de mercancía"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {mode === "count"
                ? "Escanea cada producto para fijar su stock real (reemplaza el actual). Si un producto aún no tiene código, se vincula al instante sin crear duplicados."
                : "Pasa la pistola por cada producto para sumar al inventario. Si llega un código nuevo, podrás vincularlo a un producto existente."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
            <button
              type="button"
              onClick={() => {
                setMode("receive");
                window.setTimeout(() => inputRef.current?.focus(), 40);
              }}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-bold transition-all",
                mode === "receive" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <IconPackageImport size={15} />
              <span className="truncate">Sumar entrada</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("count");
                window.setTimeout(() => inputRef.current?.focus(), 40);
              }}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-bold transition-all",
                mode === "count" ? "bg-background text-primary shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <IconClipboardCheck size={15} />
              <span className="truncate">Conteo físico</span>
            </button>
            <button
              type="button"
              onClick={() => setGuidedOpen(true)}
              className="flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-bold text-primary transition-all hover:bg-background/80"
            >
              <IconBarcode size={15} />
              <span className="truncate">Guiado + código</span>
              {missingBarcodeCount > 0 && (
                <span className="rounded-full bg-primary/15 px-1.5 py-0.2 text-[10px] font-bold tabular-nums text-primary">
                  {missingBarcodeCount}
                </span>
              )}
            </button>
          </div>

          <div className="relative">
            <IconBarcode className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={inputRef}
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && results.length) {
                  e.preventDefault();
                  setActive((a) => Math.min(results.length - 1, a + 1));
                } else if (e.key === "ArrowUp" && results.length) {
                  e.preventDefault();
                  setActive((a) => Math.max(0, a - 1));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if ((e.metaKey || e.ctrlKey) && canConfirm) void confirmEntry();
                  else submitEntry();
                }
              }}
              placeholder={
                mode === "count"
                  ? "Escanea con la pistola o busca por nombre para contar stock real..."
                  : "Pasa la pistola o escribe el producto (Ej.: 7591234567890 o agua mineral)..."
              }
              className="h-11 pl-9 text-sm"
            />
            {results.length > 0 && (
              <div className="absolute inset-x-0 top-full z-30 mt-1.5 divide-y rounded-xl border bg-popover shadow-xl">
                {results.map((r, idx) => (
                  <button
                    key={r.v.id}
                    type="button"
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => addLine(r.p, r.v, 1)}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition-colors",
                      idx === active && "bg-primary/10 text-primary",
                    )}
                  >
                    <span className="truncate font-semibold">{r.label}</span>
                    <span className={cn("shrink-0 tabular-nums", r.v.stock <= (r.v.minStock ?? 5) ? "font-semibold text-amber-600" : "text-muted-foreground")}>
                      Stock: {r.v.stock}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="min-h-[160px] flex-1 overflow-y-auto rounded-xl border bg-muted/20">
            {lines.length === 0 ? (
              <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-1.5 p-6 text-center text-muted-foreground">
                <IconBarcode size={30} stroke={1.4} className="opacity-50" />
                <p className="text-xs font-medium">
                  {mode === "count" ? "Listo para conteo físico con pistola" : "Listo para escanear con la pistola"}
                </p>
                <p className="text-[11px] opacity-80">
                  {mode === "count"
                    ? "Cada pasada cuenta 1 unidad (o escribe el total contado). Si el producto no tenía código, lo vinculas al instante."
                    : "Cada pasada suma 1 unidad (o ajusta la cantidad de la caja abajo)."}
                </p>
                {mode === "count" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-2 gap-1.5 text-xs border-primary/30 text-primary"
                    onClick={() => setGuidedOpen(true)}
                  >
                    <IconBarcode size={14} />
                    Pistoleo guiado (código + stock){missingBarcodeCount > 0 ? ` (${missingBarcodeCount} sin código)` : ""}
                  </Button>
                )}
              </div>
            ) : (
              <ul className="divide-y">
                {lines.map((l) => {
                  const qty = parseFloat(l.quantity) || 0;
                  const diff = Math.round((qty - l.stock) * 100) / 100;
                  return (
                    <li
                      key={l.variantId}
                      className={cn(
                        "flex items-center gap-3 px-3.5 py-2.5 transition-colors",
                        flashId === l.variantId && "bg-primary/10",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold">{l.label}</p>
                        {mode === "count" ? (
                          <p className="text-[11px] text-muted-foreground">
                            Sistema: <strong className="tabular-nums">{l.stock}</strong> · Contado:{" "}
                            <strong className="text-foreground tabular-nums">{qty}</strong>{" "}
                            <span
                              className={cn(
                                "font-semibold tabular-nums",
                                diff > 0 ? "text-emerald-600" : diff < 0 ? "text-rose-600" : "text-muted-foreground",
                              )}
                            >
                              ({diff > 0 ? `+${diff}` : diff === 0 ? "Sin cambio" : diff})
                            </span>
                          </p>
                        ) : (
                          <p className="text-[11px] text-muted-foreground">
                            Hoy: <strong className="tabular-nums">{l.stock}</strong> · quedarán{" "}
                            <strong className="text-emerald-600 tabular-nums">{Math.round((l.stock + qty) * 100) / 100}</strong>
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="size-7"
                          onClick={() =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.variantId === l.variantId
                                  ? { ...x, quantity: String(Math.max(0, (parseFloat(x.quantity) || 0) - 1)) }
                                  : x,
                              ),
                            )
                          }
                        >
                          <IconMinus size={12} />
                        </Button>
                        <Input
                          value={l.quantity}
                          inputMode="decimal"
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.variantId === l.variantId ? { ...x, quantity: e.target.value.replace(",", ".") } : x,
                              ),
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              if ((e.metaKey || e.ctrlKey) && canConfirm) void confirmEntry();
                              else inputRef.current?.focus();
                            }
                          }}
                          className="h-7 w-16 text-center text-xs font-bold tabular-nums"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="size-7"
                          onClick={() =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.variantId === l.variantId
                                  ? { ...x, quantity: String((parseFloat(x.quantity) || 0) + 1) }
                                  : x,
                              ),
                            )
                          }
                        >
                          <IconPlus size={12} />
                        </Button>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        onClick={() => setLines((prev) => prev.filter((x) => x.variantId !== l.variantId))}
                      >
                        <IconTrash size={14} />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <DialogFooter className="items-center justify-between gap-2 sm:justify-between">
            <span className="text-xs text-muted-foreground">
              {lines.length} producto(s) · <strong className="text-foreground tabular-nums">{Math.round(totalUnits * 100) / 100}</strong>{" "}
              {mode === "count" ? "contadas" : "unidades"} · <span className="opacity-75">Ctrl+Enter</span>
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
                Cancelar
              </Button>
              <Button type="button" className="gap-1.5" disabled={!canConfirm} onClick={() => void confirmEntry()}>
                {saving ? <IconLoader2 size={15} className="animate-spin" /> : <IconArrowRight size={15} />}
                {mode === "count" ? "Aplicar conteo físico" : "Confirmar entrada"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LinkBarcodeDialog
        code={linkCode}
        products={products as any}
        prioritizeNoBarcode={mode === "count"}
        onClose={() => {
          setLinkCode(null);
          window.setTimeout(() => inputRef.current?.focus(), 60);
        }}
        onNewProduct={(code) => {
          setLinkCode(null);
          onOpenChange(false);
          onNewProductRequest(code);
        }}
        onLinked={(productId, variantId, code) => {
          setLinkCode(null);
          onProductLinked(productId, variantId, code);
          const prod = products.find((p) => p.id === productId);
          const variant = prod?.variants?.find((v) => v.id === variantId);
          if (prod && variant) addLine(prod, variant, 1);
        }}
      />

      <QuickBarcodeAssignDialog
        open={guidedOpen}
        onOpenChange={(next) => {
          setGuidedOpen(next);
          if (!next) window.setTimeout(() => inputRef.current?.focus(), 60);
        }}
        products={products as any}
        branchId={branchId}
        defaultAdjustStock
        onAssigned={onProductLinked}
        onUnassigned={(productId, variantId, code) => onProductUnassigned?.(productId, variantId, code)}
        onStockAdjusted={onStockAdjusted}
        onClearedAll={onClearedAll}
      />
    </>
  );
}
