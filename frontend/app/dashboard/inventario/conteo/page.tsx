"use client";

import React, { useState, useEffect, useCallback } from "react";
import { API_URL } from "@/lib/constants"
import { 
  Card, CardContent, CardHeader, CardTitle, CardDescription 
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { 
  IconBarcode,
  IconClipboardCheck, 
  IconReload, 
  IconDeviceFloppy, 
  IconSearch, 
  IconFilter, 
  IconChecklist, 
  IconAlertTriangle,
  IconQrcode,
  IconLoader
} from "@tabler/icons-react";
import { UniversalTable } from "@/components/universal-table";
import { conteoColumns } from "@/components/conteo-columns";
import { QuickBarcodeAssignDialog } from "@/components/products/quick-barcode-assign-dialog";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { movementsColumns } from "@/components/movements-columns";
import { db, readLocalCache, saveLocalCache, enqueueOfflineAction, applyLocalStockChanges } from "@/lib/db";

const API = API_URL;

export default function ConteoPage() {
  const [products, setProducts] = useState<any[]>([]);
  const [auditData, setAuditData] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [categories, setCategories] = useState<any[]>([]);
  const [guidedScanOpen, setGuidedScanOpen] = useState(false);

  const buildAuditRows = (data: any[]) =>
    data.flatMap((p: any) =>
      (p.variants || []).map((v: any) => ({
        id: v.id,
        header: p.name + (v.name !== 'Default' ? ` - ${v.name}` : ''),
        type: v.sku || "N/A",
        status: v.stock === 0 ? "Agotado" : v.stock <= (v.minStock || 5) ? "Stock Bajo" : "En Stock",
        target: v.stock,
        limit: v.stock,
        reviewer: "0",
        categoryId: p.categoryId
      }))
    );

  const fetchProducts = useCallback(async () => {
    const branchId = localStorage.getItem("currentBranchId") || "";
    let hasLocal = false;

    try {
      const [localProducts, cachedCats, cachedMovs] = await Promise.all([
        db.products.toArray(),
        readLocalCache<any[]>("select-categories"),
        readLocalCache<any[]>(`inv-movements:${branchId}`),
      ]);
      if (localProducts.length > 0) {
        setProducts(localProducts as any);
        setAuditData(buildAuditRows(localProducts));
        setLoading(false);
        hasLocal = true;
      }
      if (cachedCats) setCategories(cachedCats);
      if (cachedMovs) setMovements(cachedMovs);
    } catch {}

    if (!navigator.onLine) {
      setLoading(false);
      return;
    }

    if (!hasLocal) setLoading(true);
    try {
      const token = localStorage.getItem("token");
      const headers = { Authorization: `Bearer ${token}` };
      const [prodRes, catRes, movRes] = await Promise.all([
        fetch(`${API}/products${branchId ? `?branchId=${branchId}` : ""}`, { headers }),
        fetch(`${API}/categories`, { headers }),
        fetch(`${API}/inventory/movements${branchId ? `?branchId=${branchId}` : ""}`, { headers })
      ]);

      if (prodRes.ok) {
        const data = await prodRes.json();
        setProducts(data);
        setAuditData(buildAuditRows(data));
      }

      if (catRes.ok) {
        const cats = await catRes.json();
        setCategories(cats);
        void saveLocalCache("select-categories", cats);
      }

      if (movRes.ok) {
        const movs = await movRes.json();
        setMovements(movs);
        void saveLocalCache(`inv-movements:${branchId}`, movs);
      }
    } catch (error) {
      if (!hasLocal) toast.error("Error al cargar datos");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const updateCount = (id: string, value: number) => {
    setAuditData(prev => prev.map(item => {
      if (item.id === id) {
        const diff = value - item.target;
        return {
          ...item,
          limit: value,
          reviewer: diff > 0 ? `+${diff}` : `${diff}`
        };
      }
      return item;
    }));
  };

  const handleFinishAudit = async () => {
    const branchId = localStorage.getItem("currentBranchId");
    if (!branchId) return;

    // Only send items that have a difference
    const adjustments = auditData
      .filter(item => parseInt(item.reviewer) !== 0)
      .map(item => ({
        variantId: item.id,
        quantity: item.limit
      }));

    if (adjustments.length === 0) {
      toast.info("No se detectaron diferencias para ajustar.");
      return;
    }

    const saveAuditOffline = async () => {
      await enqueueOfflineAction("INVENTORY_RECONCILE", { branchId, items: adjustments });
      await applyLocalStockChanges(
        adjustments.map((a) => ({ variantId: a.variantId, mode: "set" as const, quantity: a.quantity })),
      );
      toast.success("Auditoría guardada en modo offline", {
        description: "Stock actualizado localmente; se sincronizará al volver el internet.",
      });
      await fetchProducts();
    };

    setIsSubmitting(true);
    try {
      if (!navigator.onLine) {
        await saveAuditOffline();
        return;
      }
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/inventory/reconcile`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          branchId,
          items: adjustments
        })
      });

      if (res.ok) {
        toast.success("Auditoría finalizada con éxito. Inventario actualizado.");
        fetchProducts();
      } else {
        toast.error("Error al finalizar la auditoría");
      }
    } catch (error) {
      await saveAuditOffline();
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredData = auditData.filter(item => {
    const matchesSearch = item.header.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         item.type.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = selectedCategory === "all" || item.categoryId === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const differencesData = auditData.filter(item => parseInt(item.reviewer) !== 0);

  const totalDifferences = auditData.reduce((acc, item) => acc + Math.abs(parseInt(item.reviewer) || 0), 0);
  const itemsAudited = auditData.filter(item => parseInt(item.reviewer) !== 0).length;

  const stockStats = {
    enStock: auditData.filter(i => i.status === "En Stock").length,
    bajo: auditData.filter(i => i.status === "Stock Bajo").length,
    agotado: auditData.filter(i => i.status === "Agotado").length,
  };

  return (
    <div className="flex flex-col gap-6 py-4 md:gap-8 md:py-6 font-sans">
      
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 px-4 lg:px-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <IconClipboardCheck size={24} className="text-primary" /> Conteo de inventario
          </h1>
          <p className="text-sm text-muted-foreground font-medium">Auditoría física de existencias para conciliación de stocks.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" className="gap-2 h-9 shadow-sm border-primary/30 text-primary" onClick={() => setGuidedScanOpen(true)} disabled={loading}>
                <IconBarcode size={16} />
                <span>Pistoleo guiado (código + stock)</span>
            </Button>
            <Button variant="outline" size="sm" className="gap-2 h-9 shadow-sm" onClick={fetchProducts} disabled={loading}>
                <IconReload size={16} /> 
                <span className="hidden lg:inline">Recargar listado</span>
            </Button>
            <Button 
              size="sm" 
              className="gap-2 h-9 shadow-md font-bold" 
              onClick={handleFinishAudit} 
              disabled={isSubmitting || loading}
            >
                {isSubmitting ? <IconLoader className="animate-spin" size={16} /> : <IconDeviceFloppy size={16} />}
                <span>{isSubmitting ? "Procesando..." : "Finalizar auditoría"}</span>
            </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 px-4 lg:px-6">
          <div className="lg:col-span-3 space-y-4">
            <div className="flex items-center justify-between mb-2 gap-4">
                <div className="relative w-full max-w-[400px]">
                    <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input 
                        placeholder="Escanear código o buscar variante..." 
                        className="h-9 pl-9 bg-muted/30 border-none shadow-none text-xs focus-visible:ring-1 focus-visible:ring-primary/20"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                
                <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                  <SelectTrigger className="w-[200px] h-9 text-xs border-none bg-muted/30 shadow-none">
                    <div className="flex items-center gap-2">
                      <IconFilter size={14} className="text-muted-foreground" />
                      <SelectValue placeholder="Categoría" />
                    </div>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas las categorías</SelectItem>
                    {categories.map(cat => (
                      <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
            </div>

            <div className="w-full">
              {loading ? (
                  <div className="space-y-4">
                      <Skeleton className="h-10 w-full rounded-xl" />
                      <Skeleton className="h-[400px] w-full rounded-2xl" />
                  </div>
              ) : (
                  <UniversalTable 
                    data={filteredData} 
                    columns={conteoColumns}
                    updateData={updateCount}
                    hideAddButton={true}
                    tabs={{
                        outline: "Conteo",
                        pastPerformance: "Historial",
                        keyPersonnel: "Diferencias",
                        focusDocuments: "Reportes"
                    }}
                    customTabsContent={{
                      pastPerformance: (
                        <div className="mt-4">
                          <UniversalTable 
                            data={movements.map(m => ({ ...m, id: m.id }))} 
                            columns={movementsColumns}
                            hideAddButton={true}
                            hideHeader={true}
                          />
                        </div>
                      ),
                      keyPersonnel: (
                        <div className="mt-4">
                          <UniversalTable 
                            data={differencesData} 
                            columns={conteoColumns}
                            updateData={updateCount}
                            hideAddButton={true}
                            hideHeader={true}
                          />
                        </div>
                      ),
                      focusDocuments: (
                        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
                           <Card className="shadow-none border-dashed bg-emerald-500/5">
                              <CardContent className="pt-6 text-center space-y-2">
                                <div className="text-3xl font-bold text-emerald-600">{stockStats.enStock}</div>
                                <div className="text-xs font-medium text-emerald-600/70">Productos en stock</div>
                              </CardContent>
                           </Card>
                           <Card className="shadow-none border-dashed bg-amber-500/5">
                              <CardContent className="pt-6 text-center space-y-2">
                                <div className="text-3xl font-bold text-amber-600">{stockStats.bajo}</div>
                                <div className="text-xs font-medium text-amber-600/70">Stock Bajo</div>
                              </CardContent>
                           </Card>
                           <Card className="shadow-none border-dashed bg-rose-500/5">
                              <CardContent className="pt-6 text-center space-y-2">
                                <div className="text-3xl font-bold text-rose-600">{stockStats.agotado}</div>
                                <div className="text-xs font-medium text-rose-600/70">Productos agotados</div>
                              </CardContent>
                           </Card>
                        </div>
                      )
                    }}
                />
              )}
            </div>
          </div>

          <div className="space-y-6">
              <Card className="shadow-none border-dashed bg-muted/20">
                  <CardHeader>
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <IconChecklist size={16} /> Resumen de auditoría
                      </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                      <div className="flex justify-between items-center text-xs font-medium">
                          <span className="text-muted-foreground">Ítems auditados:</span>
                          <span className="font-bold">{itemsAudited} / {auditData.length}</span>
                      </div>
                      <div className="flex justify-between items-center text-xs font-medium">
                          <span className="text-muted-foreground">Diferencias totales:</span>
                          <span className={`font-bold ${totalDifferences > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {totalDifferences} unidades
                          </span>
                      </div>
                      <div className="h-px bg-muted" />
                      <div className="flex items-start gap-2 text-[10px] text-muted-foreground leading-relaxed italic">
                          <IconAlertTriangle size={14} className="shrink-0 mt-0.5" />
                          <span>Los ajustes manuales se reflejarán automáticamente en el Kardex al finalizar.</span>
                      </div>
                  </CardContent>
              </Card>

              <Button variant="outline" className="w-full h-11 border-dashed hover:border-primary/50 hover:bg-primary/5 transition-all text-sm font-bold gap-2" onClick={() => setGuidedScanOpen(true)} disabled={loading}>
                  <IconQrcode size={18} /> Pistoleo guiado (código + stock)
              </Button>
          </div>
      </div>

      <QuickBarcodeAssignDialog
        open={guidedScanOpen}
        onOpenChange={setGuidedScanOpen}
        products={products}
        branchId={typeof window !== "undefined" ? localStorage.getItem("currentBranchId") || "" : ""}
        defaultAdjustStock
        onAssigned={(productId, variantId, code) => {
          setProducts((prev) =>
            prev.map((p) =>
              p.id !== productId
                ? p
                : {
                    ...p,
                    variants: (p.variants || []).map((v: any) =>
                      v.id !== variantId
                        ? v
                        : !v.barcode?.trim()
                          ? { ...v, barcode: code }
                          : { ...v, secondaryBarcodes: [...(v.secondaryBarcodes || []), code] },
                    ),
                  },
            ),
          );
        }}
        onUnassigned={(productId, variantId, code) => {
          setProducts((prev) =>
            prev.map((p) =>
              p.id !== productId
                ? p
                : {
                    ...p,
                    variants: (p.variants || []).map((v: any) => {
                      if (v.id !== variantId) return v;
                      const remSec = (v.secondaryBarcodes || []).filter((c: string) => c !== code);
                      const rmPrimary = v.barcode === code;
                      return {
                        ...v,
                        barcode: rmPrimary ? (remSec[0] || "") : v.barcode,
                        secondaryBarcodes: rmPrimary ? remSec.slice(1) : remSec,
                      };
                    }),
                  },
            ),
          );
        }}
        onStockAdjusted={(productId, variantId, stock) => {
          setProducts((prev) =>
            prev.map((p) =>
              p.id !== productId
                ? p
                : {
                    ...p,
                    variants: (p.variants || []).map((v: any) => (v.id !== variantId ? v : { ...v, stock })),
                  },
            ),
          );
          setAuditData((prev) =>
            prev.map((row) =>
              row.id !== variantId
                ? row
                : {
                    ...row,
                    target: stock,
                    limit: stock,
                    status: stock === 0 ? "Agotado" : stock <= 5 ? "Stock Bajo" : "En Stock",
                  },
            ),
          );
        }}
        onClearedAll={() => {
          const cleared = (p: any) => ({
            ...p,
            variants: (p.variants || []).map((v: any) => ({ ...v, barcode: "", secondaryBarcodes: [] })),
          });
          setProducts((prev) => prev.map(cleared));
          void db.products.toArray().then((rows) => db.products.bulkPut(rows.map(cleared))).catch(() => {});
        }}
      />
    </div>
  );
}
