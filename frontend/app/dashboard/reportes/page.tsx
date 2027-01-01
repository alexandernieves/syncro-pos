"use client";

import React, { useState, useEffect } from "react";
import { API_URL } from "@/lib/constants"
import { 
  Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription, CardAction 
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { 
  IconDownload, IconTrendingUp, IconShoppingCart, IconTarget, IconUsers, IconFilter, IconArrowRight, IconLayoutColumns, IconChevronsRight, IconReportAnalytics, IconCheck
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { ChartAreaInteractive } from "@/components/chart-area-interactive";
import { ChartBarSales } from "@/components/ChartBarSales";
import { ChartRadialCategories } from "@/components/ChartRadialCategories";
import { 
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger 
} from "@/components/ui/dropdown-menu";
import { db, readLocalCache, saveLocalCache } from "@/lib/db";

const API = API_URL;

export default function ReportsPage() {
  const [sales, setSales] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchSales();
  }, []);

  const fetchSales = async () => {
    const branchId = localStorage.getItem("currentBranchId") || "";
    const cacheKey = `reports-sales:${branchId || "all"}`;
    const mergePending = async (serverSales: any[]) => {
      const pending = await db.pendingSales
        .filter(s => s.status !== "syncing" && (!branchId || s.data?.branchId === branchId))
        .toArray();
      const existingIds = new Set(serverSales.map(s => s.clientSaleId || s.id));
      const pendingAsSales = pending
        .map(p => ({ row: p, payload: p.data || {} }))
        .filter(({ row, payload }) => !existingIds.has(payload.clientSaleId || `offline-${row.id}`))
        .map(({ row, payload }) => ({
          id: payload.clientSaleId || `offline-sale-${row.id}`,
          clientSaleId: payload.clientSaleId,
          total: Number(payload.total || 0),
          createdAt: new Date(row.createdAt).toISOString(),
          items: (payload.items || []).map((it: any) => ({
            quantity: Number(it.quantity || 1),
            description: it.description || it.name || "Producto offline",
          })),
        }));
      return [...pendingAsSales, ...serverSales];
    };

    const cached = await readLocalCache<any[]>(cacheKey);
    if (cached) {
      setSales(await mergePending(cached));
      setLoading(false);
    }
    if (!navigator.onLine) {
      if (!cached) setSales(await mergePending([]));
      setLoading(false);
      return;
    }

    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/sales${branchId ? `?branchId=${branchId}` : ""}`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        await saveLocalCache(cacheKey, data);
        setSales(await mergePending(data));
      }
    } catch (error) {
      if (!cached) toast.error("Error al cargar reportes");
    } finally {
      setLoading(false);
    }
  };

  const totalRevenue = sales.reduce((acc, s) => acc + s.total, 0);
  const totalOrders = sales.length;
  const avgTicket = totalOrders > 0 ? totalRevenue / totalOrders : 0;
  
  // Dynamic top products calculation
  const topProducts = React.useMemo(() => {
    const counts: any = {};
    sales.forEach(s => {
      s.items?.forEach((it: any) => {
        const name = it.variant?.product?.name || it.description || "Desconocido";
        counts[name] = (counts[name] || 0) + it.quantity;
      });
    });
    return Object.entries(counts)
      .sort((a: any, b: any) => (b[1] as number) - (a[1] as number))
      .slice(0, 5)
      .map(([name, value]) => ({ name, value }));
  }, [sales]);

  // Dynamic Chart Data Calculation (Real Postgres Data)
  const chartData = React.useMemo(() => {
    const daily: Record<string, { date: string, revenue: number, orders: number }> = {};
    
    sales.forEach(sale => {
      const day = new Date(sale.createdAt || sale.date).toISOString().split('T')[0];
      if (!daily[day]) {
        daily[day] = { date: day, revenue: 0, orders: 0 };
      }
      daily[day].revenue += sale.total;
      daily[day].orders += 1;
    });

    return Object.values(daily).sort((a, b) => a.date.localeCompare(b.date));
  }, [sales]);

  return (
    <div className="ui-page font-sans">
      
      {/* Header with Dashboard Style Actions */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="ui-page-title">Reportes de inteligencia</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Análisis de rendimiento, ventas y métricas clave en tiempo real.</p>
        </div>
        <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-2 h-9">
                <IconFilter size={16} /> Filtros avanzados
            </Button>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button size="sm" className="gap-2 h-9 shadow-md">
                        <IconDownload size={16} /> 
                        <span className="hidden lg:inline">Exportar datos</span>
                        <span className="lg:hidden">Exportar</span>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48 border-none shadow-2xl rounded-xl">
                    <DropdownMenuItem className="text-xs">Descargar PDF (reporte)</DropdownMenuItem>
                    <DropdownMenuItem className="text-xs">Excel / CSV (libro)</DropdownMenuItem>
                    <DropdownMenuItem className="text-xs font-semibold text-primary">Enviar a correo</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
      </div>

      {/* Main Interactive Chart */}
      <div>
        <ChartAreaInteractive data={chartData} />
      </div>

      {/* Optimized Metric Cards - Uniform 8pt rhythm & theme hierarchy */}
      <div className="ui-kpi-grid">
          <Card className="@container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
            <CardHeader>
              <CardDescription className="text-xs font-medium text-primary">Ventas totales</CardDescription>
              <CardTitle className="ui-kpi-value text-primary mt-1">
                ${totalRevenue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </CardTitle>
              <CardAction>
                <Badge variant="outline" className="gap-1 border-primary/25 text-primary bg-primary/10">
                  <IconTrendingUp size={12} />
                  Ingresos
                </Badge>
              </CardAction>
            </CardHeader>
            <CardFooter className="flex-col items-start gap-1 text-xs pb-5">
              <div className="line-clamp-1 flex gap-2 font-semibold text-foreground">
                Acumulado del período <IconTrendingUp className="size-3.5 text-primary" />
              </div>
              <div className="text-muted-foreground">
                Basado en ventas activas
              </div>
            </CardFooter>
          </Card>

          <Card className="@container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
            <CardHeader>
              <CardDescription className="text-xs font-medium">Órdenes realizadas</CardDescription>
              <CardTitle className="ui-kpi-value text-foreground mt-1">
                {totalOrders}
              </CardTitle>
              <CardAction>
                <Badge variant="outline" className="gap-1 text-muted-foreground">
                  <IconShoppingCart size={12} />
                  Tickets
                </Badge>
              </CardAction>
            </CardHeader>
            <CardFooter className="flex-col items-start gap-1 text-xs pb-5">
              <div className="line-clamp-1 flex gap-2 font-semibold text-foreground">
                Volumen de transacciones <IconCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="text-muted-foreground">
                Procesamiento completado
              </div>
            </CardFooter>
          </Card>

          <Card className="@container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
            <CardHeader>
              <CardDescription className="text-xs font-medium">Ticket promedio</CardDescription>
              <CardTitle className="ui-kpi-value text-foreground mt-1">
                ${avgTicket.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </CardTitle>
              <CardAction>
                <Badge variant="outline" className="gap-1 text-muted-foreground">
                  <IconTarget size={12} />
                  Promedio
                </Badge>
              </CardAction>
            </CardHeader>
            <CardFooter className="flex-col items-start gap-1 text-xs pb-5">
              <div className="line-clamp-1 flex gap-2 font-semibold text-foreground">
                Valor medio por compra
              </div>
              <div className="text-muted-foreground">
                Calculado sobre ventas válidas
              </div>
            </CardFooter>
          </Card>

          <Card className="@container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
            <CardHeader>
              <CardDescription className="text-xs font-medium">Clientes con compras</CardDescription>
              <CardTitle className="ui-kpi-value text-foreground mt-1">
                {Array.from(new Set(sales.map(s => s.clientId))).filter(Boolean).length || 0}
              </CardTitle>
              <CardAction>
                <Badge variant="outline" className="gap-1 text-muted-foreground">
                   <IconUsers size={12} />
                   Activos
                </Badge>
              </CardAction>
            </CardHeader>
            <CardFooter className="flex-col items-start gap-1 text-xs pb-5">
              <div className="line-clamp-1 flex gap-2 font-semibold text-foreground">
                Cartera identificada <IconCheck className="size-3.5 text-primary" />
              </div>
              <div className="text-muted-foreground">
                Basado en transacciones reales
              </div>
            </CardFooter>
          </Card>
      </div>

      {/* Secondary Dynamic Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ChartBarSales data={topProducts} />
          <ChartRadialCategories sales={sales} />
      </div>

      {/* Footer Info / Log mirroring dashboard look */}
      <div>
          <Card className="bg-muted/30 border-dashed border-2 shadow-none flex flex-col items-center justify-center p-8 gap-4 overflow-hidden group hover:bg-muted/50 transition-colors cursor-pointer">
              <div className="size-12 rounded-full bg-background flex items-center justify-center shadow-sm group-hover:scale-110 transition-transform">
                  <IconReportAnalytics className="text-primary" />
              </div>
              <div className="text-center">
                  <h3 className="font-bold text-lg">Reporte detallado de auditoría</h3>
                  <p className="text-sm text-muted-foreground max-w-sm mx-auto">Consulte el desglose ítem por ítem de cada transacción realizada en el periodo actual con filtros avanzados de sucursal.</p>
              </div>
              <Button size="sm" variant="outline" className="gap-2 bg-background font-semibold">
                  Acceder al auditor <IconChevronsRight size={16} />
              </Button>
          </Card>
      </div>

    </div>
  );
}
