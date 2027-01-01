"use client";

import React, { useState, useEffect, useMemo } from "react";
import { API_URL } from "@/lib/constants"
import { 
  Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription, CardAction 
} from "@/components/ui/card";
import { GlazedKpiCard } from "@/components/ui/glazed-card";
import { 
  IconTrendingUp, IconTrendingDown, IconCheck, IconRefresh, IconLoader, IconDatabase
} from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { UniversalTable } from "@/components/universal-table";
import { inventoryColumns } from "@/components/inventory-columns";

import { db, readLocalCache, saveLocalCache } from "@/lib/db";
import { useSync } from "@/hooks/useSync";
import { useCurrency } from "@/context/CurrencyContext";

const API = API_URL;

export default function AlmacenPage() {
  const { formatPrice } = useCurrency();
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isMainBranch, setIsMainBranch] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const { pullRemoteData } = useSync();

  const load = React.useCallback(async () => {
    setLoading(true);
    // 1. Cargar locales (Offline-First)
    const localProducts = await db.products.toArray();
    if (localProducts.length > 0) {
      setProducts(localProducts as any);
      setLoading(false);
    }

    // 2. Sincronizar con Postgres
    if (navigator.onLine) {
      await pullRemoteData();
      const updated = await db.products.toArray();
      setProducts(updated as any);
    }
    setLoading(false);
  }, [pullRemoteData]);

  useEffect(() => {
    load();
    
    // Check if current branch is main (cached for offline)
    const branchId = localStorage.getItem("currentBranchId");
    if (branchId) {
      void readLocalCache<boolean>(`branch-is-main:${branchId}`).then((v) => {
        if (typeof v === "boolean") setIsMainBranch(v);
      });
      if (navigator.onLine) {
        fetch(`${API}/branches/${branchId}`)
          .then(res => res.json())
          .then(data => {
            setIsMainBranch(Boolean(data.isMain));
            void saveLocalCache(`branch-is-main:${branchId}`, Boolean(data.isMain));
          })
          .catch(() => {});
      }
    }
  }, [load]);

  const handleSyncMaster = async () => {
    const branchId = localStorage.getItem("currentBranchId");
    if (!branchId) return;

    setSyncing(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/inventory/sync-master`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ branchId })
      });

      if (res.ok) {
        const data = await res.json();
        toast.success(`Sincronización completada. Se crearon ${data.createdCount} nuevos registros.`);
        load();
      } else {
        const error = await res.json();
        toast.error(error.message || "Error al sincronizar");
      }
    } catch (error) {
      toast.error("Error de conexión");
    } finally {
      setSyncing(false);
    }
  };

  const fetchProducts = load;

  const tableData = useMemo(() => {
    return products.flatMap(p => 
      (p.variants || []).map((v: any) => {
        const stock = v.stock || 0;
        const minStock = v.minStock || 5;
        let status = "En Stock";
        if (stock === 0) status = "Sin Stock";
        else if (stock <= minStock) status = "Stock Bajo";

        return {
          id: v.id || `${p.id}-${v.name}`,
          productId: p.id,
          header: `${p.name} - ${v.name}`,
          type: v.sku || "N/A",
          status: status,
          target: stock.toString(),
          limit: minStock.toString(),
          reviewer: p.category?.name || "General",
          image: p.image,
          shopPublished: Boolean(p.isPublishedOnSyncroShop),
          shopFeatured: Boolean(p.isFeaturedOnSyncroShop),
        };
      })
    );
  }, [products]);

  const stats = useMemo(() => {
    const totalItems = tableData.length;
    const lowStock = tableData.filter(d => d.status === "Stock Bajo").length;
    const outOfStock = tableData.filter(d => d.status === "Sin Stock").length;
    const totalValue = products.reduce((acc, p) => acc + (p.variants?.reduce((vacc: number, v: any) => vacc + (v.stock || 0) * (v.price || 0), 0) || 0), 0);
    
    return {
      total: totalItems,
      alerts: lowStock + outOfStock,
      value: totalValue
    };
  }, [tableData, products]);

  return (
    <div className="ui-page font-sans">
      
      {/* Metrics Header */}
      <div className="ui-kpi-grid-3">
          <GlazedKpiCard
            accent="primary"
            label="Valor del almacén"
            value={formatPrice(stats.value)}
            icon={<IconTrendingUp size={18} />}
            footerTitle="Valorizado a precio de venta"
            footerHint="Basado en stock disponible"
          />
          <GlazedKpiCard
            accent={stats.alerts > 0 ? "bad" : "neutral"}
            label="Alertas de stock"
            value={stats.alerts}
            icon={<IconTrendingDown size={18} />}
            footerTitle={stats.alerts > 0 ? "Variantes que requieren atención" : "Niveles de stock saludables"}
            footerHint="Reabastecimiento sugerido"
          />
          <GlazedKpiCard
            accent="good"
            label="Variantes activas"
            value={stats.total}
            icon={<IconCheck size={18} />}
            footerTitle="Catálogo operativo vigente"
            footerHint="Sincronización completada"
          />
      </div>

      <div className="ui-section">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <h2 className="ui-page-title">Gestión de inventario</h2>
                <p className="text-sm text-muted-foreground mt-0.5">Control de existencias, variantes y parámetros de reabastecimiento.</p>
              </div>
              
              {isMainBranch && (
                <Button 
                  onClick={handleSyncMaster} 
                  disabled={syncing}
                  variant="outline" 
                  className="gap-2 font-bold shadow-sm h-10 border-primary/20 hover:border-primary/50"
                >
                  {syncing ? <IconLoader className="animate-spin" size={18} /> : <IconDatabase size={18} />}
                  <span>{syncing ? "Sincronizando..." : "Sincronizar catálogo maestro"}</span>
                </Button>
              )}
          </div>

          <div className="w-full">
              {loading ? (
                  <div className="space-y-4">
                      <Skeleton className="h-10 w-full rounded-xl" />
                      <Skeleton className="h-[400px] w-full rounded-2xl" />
                  </div>
              ) : (
                  <UniversalTable 
                    data={tableData} 
                    columns={inventoryColumns}
                    tabs={{
                        outline: "Existencias",
                        pastPerformance: "Movimientos",
                        keyPersonnel: "Alertas",
                        focusDocuments: "Reportes"
                    }}
                />
              )}
          </div>
      </div>
    </div>
  );
}
