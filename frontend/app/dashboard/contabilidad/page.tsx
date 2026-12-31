"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { API_URL } from "@/lib/constants"
import { 
  Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription, CardAction 
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { 
  IconPlus, IconReceipt, IconReportAnalytics, IconArrowRight, IconLoader2, IconDotsVertical, IconFilter, IconCash, IconArrowUpRight, IconArrowDownLeft, IconDeviceDesktop, IconPackage, IconUserCog, IconDatabase, IconTrendingUp, IconTrendingDown, IconCheck, IconTicket, IconShoppingCart, IconStack2, IconWallet, IconBuildingStore, IconPrinter, IconCalendar, IconBuildingBank, IconFileSpreadsheet, IconScale
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { 
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { 
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue 
} from "@/components/ui/select";
import { 
  Tabs, TabsContent, TabsList, TabsTrigger 
} from "@/components/ui/tabs";
import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "./data-table";
import { Checkbox } from "@/components/ui/checkbox";
import { 
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger 
} from "@/components/ui/dropdown-menu";
import { ChartAreaInteractive } from "@/components/chart-area-interactive";
import { readLocalCache, saveLocalCache, enqueueOfflineAction } from "@/lib/db";

const API = API_URL;

const categoryExplanations: Record<string, string> = {
  OPERATIVO: "Gastos del día a día del negocio: papelería, mantenimiento, limpieza, suministros, etc.",
  SALARIO: "Sueldos pagados a tus empleados. No incluye tu propio retiro como dueño.",
  MARKETING: "Lo que gastaste en publicidad, redes sociales, volantes o promociones.",
  SERVICIOS: "Pagos de servicios: luz, agua, internet, teléfono, alquiler del local.",
  COMISION_BANCARIA: "Comisiones retenidas por el banco al liquidar lotes de punto de venta o transferencias.",
  OTROS: "Gastos varios que no encajan en las otras categorías pero que registraste manualmente.",
};

type AdvancedStats = {
  revenue: {
    totalSales: number;
    totalNetSales: number;
    totalTickets: number;
    ticketPromedio: number;
    upt: number;
  };
  profitability: {
    cogs: number;
    grossMargin: number;
    grossMarginPercentage: number;
    operatingExpenses: number;
    netProfit: number;
    netMarginPercentage: number;
  };
  inventory: {
    totalValue: number;
  };
  payments: Record<string, number>;
  trend: any[];
};

type AccountingEntry = {
  id: string;
  description: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  category: string;
  origin: "POS" | "INVENTARIO" | "MANUAL" | "SISTEMA";
  createdAt: string;
  branch?: { name: string };
};

const originConfig: Record<string, { label: string; icon: any; color: string }> = {
    POS: { label: "Punto de venta", icon: IconDeviceDesktop, color: "text-blue-600" },
    INVENTARIO: { label: "Inventario", icon: IconPackage, color: "text-amber-600" },
    MANUAL: { label: "Manual", icon: IconUserCog, color: "text-purple-600" },
    SISTEMA: { label: "Sistema", icon: IconDatabase, color: "text-emerald-600" },
};

export default function AccountingPage() {
  const [entries, setEntries] = useState<AccountingEntry[]>([]);
  const [stats, setStats] = useState<AdvancedStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form state for manual entries
  const [formData, setFormData] = useState({
      description: "",
      type: "EXPENSE",
      amount: "",
      category: "OPERATIVO",
      origin: "MANUAL"
  });

  // State for period filters
  const [selectedBranchId, setSelectedBranchId] = useState<string>("");
  const [period, setPeriod] = useState<"month" | "year" | "custom">("month");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [financialData, setFinancialData] = useState<any>(null);
  const [loadingFS, setLoadingFS] = useState<boolean>(false);

  const getDatesForPeriod = (p: string) => {
    const now = new Date();
    let start = "";
    let end = "";
    if (p === "month") {
      const y = now.getFullYear();
      const m = now.getMonth();
      start = `${y}-${String(m + 1).padStart(2, "0")}-01`;
      const lastDay = new Date(y, m + 1, 0).getDate();
      end = `${y}-${String(m + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    } else if (p === "year") {
      const y = now.getFullYear();
      start = `${y}-01-01`;
      end = `${y}-12-31`;
    }
    return { start, end };
  };

  const handlePeriodChange = (val: "month" | "year" | "custom") => {
    setPeriod(val);
    if (val !== "custom") {
      const { start, end } = getDatesForPeriod(val);
      setStartDate(start);
      setEndDate(end);
    }
  };

  // Mount effect to initialize states
  useEffect(() => {
    const initialBranchId = localStorage.getItem("currentBranchId") || "";
    setSelectedBranchId(initialBranchId);

    const { start, end } = getDatesForPeriod("month");
    setStartDate(start);
    setEndDate(end);
  }, []);

  // Update data and financial statements when filters change
  useEffect(() => {
    if (startDate && endDate) {
      fetchData();
      fetchFinancialStatements();
    }
  }, [selectedBranchId, startDate, endDate]);

  useEffect(() => {
    const onNubiChange = () => {
      if (startDate && endDate) {
        void fetchData();
        void fetchFinancialStatements();
      }
    };
    window.addEventListener("nubi:data-changed", onNubiChange);
    return () => window.removeEventListener("nubi:data-changed", onNubiChange);
  });

  const fetchFinancialStatements = async () => {
    if (!startDate || !endDate) return;
    const branchKey = selectedBranchId || "all";
    const fsCacheKey = `accounting-fs:${branchKey}:${startDate}:${endDate}`;
    const cachedFs = await readLocalCache(fsCacheKey);
    if (cachedFs) setFinancialData(cachedFs);
    if (!navigator.onLine) {
      setLoadingFS(false);
      return;
    }

    setLoadingFS(!cachedFs);
    try {
      const token = localStorage.getItem("token");
      const headers = { 'Authorization': `Bearer ${token}` };
      
      let url = `${API}/accounting/financial-statements?startDate=${startDate}&endDate=${endDate}`;
      if (selectedBranchId && selectedBranchId !== "all") {
        url += `&branchId=${selectedBranchId}`;
      }
      
      const res = await fetch(url, { headers });
      if (res.ok) {
        const data = await res.json();
        setFinancialData(data);
        await saveLocalCache(fsCacheKey, data);
      } else if (!cachedFs) {
        toast.error("Error al cargar estados financieros");
      }
    } catch (error) {
      if (!cachedFs) toast.error("Error de conexión al cargar estados financieros");
    } finally {
      setLoadingFS(false);
    }
  };

  const fetchData = async () => {
    const branchKey = selectedBranchId || "all";
    const entriesKey = `accounting-entries:${branchKey}`;
    const statsKey = `accounting-stats:${branchKey}:${startDate}:${endDate}`;
    const [cachedEntries, cachedStats] = await Promise.all([
      readLocalCache<any[]>(entriesKey),
      readLocalCache<any>(statsKey),
    ]);
    if (cachedEntries) setEntries(cachedEntries);
    if (cachedStats) setStats(cachedStats);
    if (cachedEntries || cachedStats) setLoading(false);
    if (!navigator.onLine) {
      setLoading(false);
      return;
    }

    setLoading(!cachedEntries && !cachedStats);
    try {
      const token = localStorage.getItem("token");
      const headers = { 'Authorization': `Bearer ${token}` };
      
      const bParam = selectedBranchId && selectedBranchId !== "all" ? `?branchId=${selectedBranchId}` : "";
      
      const dateParams = `startDate=${startDate}&endDate=${endDate}`;
      const statsUrl = `${API}/accounting/advanced-stats${bParam ? `${bParam}&${dateParams}` : `?${dateParams}`}`;
      const entriesUrl = `${API}/accounting${bParam}`;

      const [entriesRes, statsRes] = await Promise.all([
        fetch(entriesUrl, { headers }),
        fetch(statsUrl, { headers })
      ]);
      
      if (entriesRes.ok) {
        const data = await entriesRes.json();
        const mapped = data.map((item: any) => ({ ...item, origin: item.origin || "MANUAL" }));
        setEntries(mapped);
        await saveLocalCache(entriesKey, mapped);
      }
      
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStats(statsData);
        await saveLocalCache(statsKey, statsData);
      }
    } catch (error) {
      if (!cachedEntries && !cachedStats) toast.error("Error al cargar datos contables");
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!formData.description || !formData.amount) {
          toast.error("Por favor rellene todos los campos obligatorios");
          return;
      }

      const branchId = localStorage.getItem("currentBranchId") || "";
      const payload = {
          ...formData,
          amount: parseFloat(formData.amount),
          branchId
      };

      const saveOffline = async () => {
          const tempId = `offline-acc-${Date.now()}`;
          await enqueueOfflineAction("GENERIC_REQUEST", {
              path: "/accounting",
              method: "POST",
              body: payload,
          }, tempId);
          const localEntry: AccountingEntry = {
              id: tempId,
              description: payload.description,
              type: payload.type as "INCOME" | "EXPENSE",
              amount: payload.amount,
              category: payload.category,
              origin: (payload.origin || "MANUAL") as AccountingEntry["origin"],
              createdAt: new Date().toISOString(),
          };
          const branchKey = selectedBranchId || "all";
          const nextEntries = [localEntry, ...entries];
          setEntries(nextEntries);
          await saveLocalCache(`accounting-entries:${branchKey}`, nextEntries);
          toast.success("Movimiento guardado en modo offline · se sincronizará al volver el internet");
          setIsModalOpen(false);
          setFormData({ description: "", type: "EXPENSE", amount: "", category: "OPERATIVO" , origin: "MANUAL" });
      };

      setSubmitting(true);
      try {
          if (!navigator.onLine) {
              await saveOffline();
              return;
          }
          const token = localStorage.getItem("token");
          const res = await fetch(`${API}/accounting`, {
              method: 'POST',
              headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}` 
              },
              body: JSON.stringify(payload)
          });

          if (res.ok) {
              toast.success("Movimiento registrado correctamente");
              setIsModalOpen(false);
              setFormData({ description: "", type: "EXPENSE", amount: "", category: "OPERATIVO" , origin: "MANUAL" });
              fetchData(); 
          } else {
              toast.error("Error al registrar movimiento");
          }
      } catch (err) {
          if (!navigator.onLine || err instanceof TypeError) {
              await saveOffline();
              return;
          }
          toast.error("Error de conexión");
      } finally {
          setSubmitting(false);
      }
  };

  const columns: ColumnDef<AccountingEntry>[] = [
    {
      accessorKey: "createdAt",
      header: "Fecha / registro",
      cell: ({ row }) => {
        return (
          <div className="flex flex-col text-[11px] font-medium leading-tight text-muted/80">
            <span className="font-bold text-foreground/80">{new Date(row.getValue("createdAt")).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
            <span>{new Date(row.getValue("createdAt")).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        )
      }
    },
    {
      accessorKey: "description",
      header: "Descripción / concepto",
      cell: ({ row }) => {
          const origin = row.original.origin || "MANUAL";
          const config = originConfig[origin];
          const Icon = config?.icon || IconDatabase;
          return (
            <div className="flex items-center gap-3">
                <div className={`size-8 rounded-lg bg-muted/40 flex items-center justify-center ${config?.color || 'text-primary'}`}>
                    <Icon size={16} />
                </div>
                <div className="flex flex-col">
                  <span className="text-sm font-semibold tracking-tight">{row.getValue("description")}</span>
                  <span className="text-[10px] text-muted-foreground">{row.original.category} {row.original.branch ? `• ${row.original.branch.name}` : ""}</span>
                </div>
            </div>
          )
      }
    },
    {
      accessorKey: "type",
      header: "Tipo",
      cell: ({ row }) => {
        const type = row.getValue("type") as string;
        return (
            <Badge variant="outline" className={`text-[10px] font-black  px-1.5 h-6 gap-1.5 border-none ${type === 'INCOME' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-600'}`}>
                <div className={`size-1.5 rounded-full ${type === 'INCOME' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                {type === 'INCOME' ? 'Ingreso' : 'Egreso'}
            </Badge>
        )
      }
    },
    {
      accessorKey: "amount",
      header: () => <div className="w-full text-right">Monto</div>,
      cell: ({ row }) => {
        const amount = parseFloat(row.getValue("amount"));
        const type = row.original.type;
        return (
            <div className={`text-right font-black text-sm tabular-nums ${type === 'INCOME' ? 'text-emerald-600' : 'text-rose-600'}`}>
                {type === 'INCOME' ? '+' : '-'}${amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </div>
        )
      }
    },
    {
        id: "actions",
        cell: () => (
          <div className="flex justify-end">
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="data-[state=open]:bg-muted text-muted-foreground flex size-8 p-0" size="icon">
                    <IconDotsVertical size={16} />
                </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44 border-none shadow-2xl rounded-xl">
                <DropdownMenuItem className="text-xs gap-2"><IconReceipt size={14} /> Ver comprobante</DropdownMenuItem>
                <DropdownMenuItem className="text-xs gap-2"><IconReportAnalytics size={14} /> Auditoría</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
    },
  ];

  if (loading && !stats) {
    return (
      <div className="flex flex-col gap-6 py-4 md:gap-8 md:py-6 animate-pulse">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 px-6">
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </div>
        <div className="px-6">
          <Skeleton className="h-[400px] w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 py-4 md:gap-8 md:py-6 font-sans text-secondary-foreground">
      
      {/* Print Styles */}
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          body * {
            visibility: hidden;
          }
          .print-report, .print-report * {
            visibility: visible;
          }
          .print-report {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background: white !important;
            color: black !important;
            padding: 0;
            border: none !important;
            box-shadow: none !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}} />

      {/* Header with Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-4 lg:px-6 border-b pb-6 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <IconReportAnalytics className="text-primary" size={24} />
            Contabilidad y finanzas
          </h1>
          <p className="text-sm text-muted-foreground">
            Visualiza el balance general, estado de resultados y flujos de caja de tu negocio.
          </p>
        </div>
        
        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">

          {/* Period Selector */}
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold text-muted-foreground flex items-center gap-1">
              <IconCalendar size={12} /> Período
            </span>
            <Select value={period} onValueChange={(val: any) => handlePeriodChange(val)}>
              <SelectTrigger className="w-[150px] h-9 rounded-xl">
                <SelectValue placeholder="Seleccionar período" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="month">Este mes</SelectItem>
                <SelectItem value="year">Este año</SelectItem>
                <SelectItem value="custom">Personalizado</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Custom Date Inputs */}
          {period === "custom" && (
            <>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-muted-foreground">Desde</span>
                <Input 
                  type="date" 
                  value={startDate} 
                  onChange={(e) => setStartDate(e.target.value)} 
                  className="h-9 w-[140px] rounded-xl text-xs"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-muted-foreground">Hasta</span>
                <Input 
                  type="date" 
                  value={endDate} 
                  onChange={(e) => setEndDate(e.target.value)} 
                  className="h-9 w-[140px] rounded-xl text-xs"
                />
              </div>
            </>
          )}
        </div>
      </div>
      
      {/* 💰 MÉTRICAS CLAVE (Modo CEO) */}
      <div className="grid grid-cols-1 gap-4 px-4 lg:px-6 @xl/main:grid-cols-2 @5xl/main:grid-cols-4">
          
          {/* 1. VENTAS TOTALES */}
          <Card className="@container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
            <CardHeader>
              <CardDescription>Ventas brutas</CardDescription>
              <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl text-emerald-600">
                ${(stats?.revenue.totalSales || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </CardTitle>
              <CardAction>
                <Badge variant="outline" className="gap-1 border-emerald-500/20 text-emerald-600 bg-emerald-500/5">
                  <IconCash size={12} /> Ventas
                </Badge>
              </CardAction>
            </CardHeader>
            <CardFooter className="flex-col items-start gap-1.5 text-sm">
               <div className="line-clamp-1 flex gap-2 font-medium">
                 Total de {stats?.revenue.totalTickets || 0} transacciones
               </div>
               <div className="text-muted-foreground">
                 Registradas exitosamente
               </div>
            </CardFooter>
          </Card>

          {/* 2. MARGEN BRUTO */}
          <Card className="@container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
            <CardHeader>
              <CardDescription>Margen bruto (utilidad)</CardDescription>
              <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl text-blue-600">
                ${(stats?.profitability.grossMargin || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </CardTitle>
              <CardAction>
                <Badge variant="outline" className="gap-1 border-blue-500/20 text-blue-600 bg-blue-500/5">
                  <IconTrendingUp size={12} /> Rentabilidad
                </Badge>
              </CardAction>
            </CardHeader>
            <CardFooter className="flex-col items-start gap-1.5 text-sm">
               <div className="line-clamp-1 flex gap-2 font-medium text-blue-600">
                 {(stats?.profitability.grossMarginPercentage || 0).toFixed(1)}% de rendimiento
               </div>
               <div className="text-muted-foreground">
                 Beneficio por producto
               </div>
            </CardFooter>
          </Card>

          {/* 3. TICKET PROMEDIO / UPT */}
          <Card className="@container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
            <CardHeader>
              <CardDescription>Ticket promedio</CardDescription>
              <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl text-purple-600">
                ${(stats?.revenue.ticketPromedio || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </CardTitle>
              <CardAction>
                <Badge variant="outline" className="gap-1 border-purple-500/20 text-purple-600 bg-purple-500/5">
                  <IconTicket size={12} /> Eficacia
                </Badge>
              </CardAction>
            </CardHeader>
            <CardFooter className="flex-col items-start gap-1.5 text-sm">
               <div className="line-clamp-1 flex gap-2 font-medium">
                 {(stats?.revenue.upt || 0).toFixed(1)} productos por compra
               </div>
               <div className="text-muted-foreground">
                 Métrica upt actual
               </div>
            </CardFooter>
          </Card>

          {/* 4. INVENTARIO VALORIZADO */}
          <Card className="@container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
            <CardHeader>
              <CardDescription>Valor de inventario (costo)</CardDescription>
              <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl text-amber-600">
                ${(stats?.inventory.totalValue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </CardTitle>
              <CardAction>
                <Badge variant="outline" className="gap-1 border-amber-500/20 text-amber-600 bg-amber-500/5">
                  <IconStack2 size={12} /> Patrimonio
                </Badge>
              </CardAction>
            </CardHeader>
            <CardFooter className="flex-col items-start gap-1.5 text-sm">
               <div className="line-clamp-1 flex gap-2 font-medium">
                 Inversión en mercancía
               </div>
               <div className="text-muted-foreground">
                 Costo total acumulado
               </div>
            </CardFooter>
          </Card>
      </div>

      {/* 🚀 MARGEN NETO Y SALUD OPERATIVA */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 px-4 lg:px-6">
          
          {/* Main Chart: Sales Trend */}
          <div className="lg:col-span-2">
             <ChartAreaInteractive data={stats?.trend || []} />
          </div>

          {/* Margen Operativo & Cash Flow */}
          <div className="flex flex-col gap-6">
             <Card className="border-none shadow-sm bg-primary/5">
                <CardHeader className="pb-2 text-center">
                   <CardDescription className="text-[10px] font-black text-primary">Ganancia neta final (utilidad)</CardDescription>
                   <CardTitle className="text-4xl font-black text-primary">${(stats?.profitability.netProfit || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</CardTitle>
                </CardHeader>
                <CardContent className="pb-6">
                   <div className="space-y-3">
                      <div className="flex justify-between items-center text-xs">
                         <span className="text-muted-foreground font-medium">Margen bruto</span>
                         <span className="font-bold text-emerald-600">+${(stats?.profitability.grossMargin || 0).toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between items-center text-xs">
                         <span className="text-muted-foreground font-medium">Gastos operativos</span>
                         <span className="font-bold text-rose-600">-${(stats?.profitability.operatingExpenses || 0).toLocaleString()}</span>
                      </div>
                      {financialData?.cashFlow && (
                        <>
                          <div className="h-px bg-primary/10 w-full" />
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-muted-foreground font-medium">Flujo de efectivo neto</span>
                            <span className={`font-bold ${financialData.cashFlow.netCashFlow >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                              {financialData.cashFlow.netCashFlow >= 0 ? "+" : ""}${financialData.cashFlow.netCashFlow.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-muted-foreground font-medium">En cajas y bancos ahora</span>
                            <span className="font-bold text-foreground">
                              ${(financialData.balanceSheet?.assets?.current?.cashAndBanks || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        </>
                      )}
                      <div className="h-px bg-primary/10 w-full" />
                      <div className="flex justify-between items-center text-xs font-black">
                         <span>Salud del negocio</span>
                         <Badge className={(stats?.profitability.netProfit || 0) > 0 ? "bg-emerald-700" : "bg-rose-600"}>
                           {(stats?.profitability.netMarginPercentage || 0).toFixed(1)}% roi
                         </Badge>
                      </div>
                   </div>
                </CardContent>
             </Card>

             <Card className="border-none shadow-sm">
                <CardHeader className="pb-2">
                   <div className="flex items-center gap-2">
                     <IconWallet className="text-muted-foreground" size={18} />
                     <CardTitle className="text-sm">Métodos de cobro</CardTitle>
                   </div>
                </CardHeader>
                <CardContent>
                   <div className="space-y-2">
                      {Object.entries(stats?.payments || {}).map(([method, amount]: any) => (
                        <div key={method} className="flex justify-between items-center text-[11px]">
                           <span className="font-medium text-muted-foreground">{method}</span>
                           <span className="font-bold tabular-nums">${amount.toLocaleString()}</span>
                        </div>
                      ))}
                      {Object.keys(stats?.payments || {}).length === 0 && (
                        <p className="text-center text-[10px] text-muted-foreground italic">No hay pagos registrados</p>
                      )}
                   </div>
                </CardContent>
             </Card>
          </div>
      </div>

      {/* 🏆 TOP PRODUCTOS RENTABLES */}
      <div className="px-4 lg:px-6">
        <Card className="border-none shadow-sm overflow-hidden">
          <CardHeader className="bg-muted/10 pb-4">
            <div className="flex justify-between items-center">
              <div>
                <CardTitle className="text-lg font-bold">Top 5 productos más rentables</CardTitle>
                <CardDescription>Productos que dejan más utilidad neta al negocio</CardDescription>
              </div>
              <IconTrendingUp className="text-emerald-500" size={24} />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-muted/30 text-[10px] font-black text-muted-foreground border-b">
                  <tr>
                    <th className="px-6 py-3">Producto</th>
                    <th className="px-6 py-3 text-center">Unid. Vendidas</th>
                    <th className="px-6 py-3 text-right">Utilidad total</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(stats as any)?.topProducts?.map((p: any, i: number) => (
                    <tr key={i} className="hover:bg-muted/20 transition-colors">
                      <td className="px-6 py-4 font-semibold">{p.name}</td>
                      <td className="px-6 py-4 text-center font-medium opacity-70">{p.quantity}</td>
                      <td className="px-6 py-4 text-right font-black text-emerald-600">${p.profit.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                    </tr>
                  ))}
                  {(!stats || (stats as any).topProducts?.length === 0) && (
                    <tr>
                      <td colSpan={3} className="px-6 py-8 text-center text-muted-foreground italic">No hay datos de ventas disponibles</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs Layout with Table */}
      <Tabs defaultValue="estado-resultados" className="w-full flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 lg:px-6 no-print">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="estado-resultados">Estado de resultados</TabsTrigger>
            <TabsTrigger value="flujo-efectivo">Flujo de efectivo</TabsTrigger>
            <TabsTrigger value="balance-general">Balance general</TabsTrigger>
            <TabsTrigger value="movimientos">Libro diario</TabsTrigger>
          </TabsList>
          
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="gap-1.5 h-9 rounded-xl">
              <Link href="/dashboard/contabilidad/tesoreria">
                <IconBuildingBank size={15} /> Cajas y bancos
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild className="gap-1.5 h-9 rounded-xl">
              <Link href="/dashboard/contabilidad/cuentas">
                <IconScale size={15} /> CxP y CxC
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild className="gap-1.5 h-9 rounded-xl">
              <Link href="/dashboard/contabilidad/exportar">
                <IconFileSpreadsheet size={15} /> Centro fiscal
              </Link>
            </Button>
            <Button size="sm" asChild className="gap-1.5 h-9 shadow-sm font-medium rounded-xl">
              <Link href="/dashboard/contabilidad/movimientos">
                <IconPlus size={16} />
                <span>Registrar ingreso / gasto</span>
              </Link>
            </Button>
          </div>
        </div>

        <TabsContent value="movimientos" className="px-4 lg:px-6 space-y-4">
            <div className="flex flex-col gap-1 mb-2">
                <h2 className="text-xl font-bold tracking-tight">Transacciones maestras</h2>
                <p className="text-sm text-muted-foreground font-medium">Auditoría completa de asientos contables (ventas, compras de mercancía, gastos y mermas).</p>
            </div>
            <div className="overflow-hidden">
                <DataTable 
                    columns={columns} 
                    data={entries} 
                    filterColumn="description" 
                    filterPlaceholder="Buscar por concepto o ID..." 
                />
            </div>
        </TabsContent>

        <TabsContent value="flujo-efectivo" className="px-4 lg:px-6">
          <Card className="border-none shadow-sm rounded-2xl bg-card p-6 print-report">
            <div className="flex flex-col items-center text-center pb-6 border-b mb-6">
              <h2 className="text-xl font-bold">Flujo de efectivo real</h2>
              <p className="text-sm font-semibold text-primary mt-1">
                {financialData?.branchName || "Consolidado - todas las sucursales"}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Entradas y salidas reales de dinero en el período seleccionado (diferente a la utilidad contable).
              </p>
            </div>
            {loadingFS ? (
              <div className="py-16 flex justify-center"><IconLoader2 className="animate-spin text-primary" size={28} /></div>
            ) : !financialData?.cashFlow ? (
              <div className="py-16 text-center text-muted-foreground italic">No hay datos de flujo de efectivo.</div>
            ) : (
              <div className="space-y-6 max-w-3xl mx-auto text-sm">
                <div>
                  <h3 className="font-bold border-b pb-1 text-xs text-emerald-600">Entradas reales de dinero (+)</h3>
                  <div className="mt-3 space-y-2">
                    <div className="flex justify-between py-1.5 border-b border-muted/10">
                      <span>Cobros de ventas al contado (efectivo, punto, pago móvil, transf.)</span>
                      <span className="font-semibold text-emerald-600">+${(financialData.cashFlow.salesCashCollected || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-muted/10">
                      <span>Cobros de cuentas por cobrar (abonos de clientes a crédito)</span>
                      <span className="font-semibold text-emerald-600">+${(financialData.cashFlow.creditPaymentsCollected || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-muted/10">
                      <span>Otros ingresos no operativos (reintegros, alquileres, etc.)</span>
                      <span className="font-semibold text-emerald-600">+${(financialData.cashFlow.otherInflows || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-muted/10">
                      <span>Aportes de capital del dueño</span>
                      <span className="font-semibold text-emerald-600">+${(financialData.cashFlow.ownerContributions || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between py-2 font-bold text-emerald-600 bg-emerald-500/5 px-2 rounded-lg">
                      <span>Total dinero que entró</span>
                      <span>+${(financialData.cashFlow.totalCashInflows || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="font-bold border-b pb-1 text-xs text-rose-600">Salidas reales de dinero (-)</h3>
                  <div className="mt-3 space-y-2">
                    <div className="flex justify-between py-1.5 border-b border-muted/10">
                      <span>Pagos a proveedores (facturas de mercancía pagadas)</span>
                      <span className="font-semibold text-rose-600">-${(financialData.cashFlow.supplierPaymentsPaid || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-muted/10">
                      <span>Gastos operativos pagados (alquiler, nómina, servicios, insumos)</span>
                      <span className="font-semibold text-rose-600">-${(financialData.cashFlow.operatingExpensesPaid || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-muted/10">
                      <span>Devoluciones reembolsadas a clientes</span>
                      <span className="font-semibold text-rose-600">-${(financialData.cashFlow.refundsPaid || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-muted/10">
                      <span>Retiros del dueño (no es gasto del negocio, es retiro de patrimonio)</span>
                      <span className="font-semibold text-amber-600">-${(financialData.cashFlow.ownerWithdrawals || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between py-2 font-bold text-rose-600 bg-rose-500/5 px-2 rounded-lg">
                      <span>Total dinero que salió</span>
                      <span>-${(financialData.cashFlow.totalCashOutflows || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                </div>

                <div className="flex justify-between items-center p-4 border border-primary/20 bg-primary/5 rounded-2xl">
                  <div className="flex flex-col">
                    <span className="text-lg font-black text-primary">Flujo neto de caja del período</span>
                    <span className="text-xs text-muted-foreground">Diferencia real entre lo que entró y lo que salió de cajas y bancos.</span>
                  </div>
                  <span className={`text-2xl font-black tabular-nums ${financialData.cashFlow.netCashFlow >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                    {financialData.cashFlow.netCashFlow >= 0 ? "+" : ""}${(financialData.cashFlow.netCashFlow || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="estado-resultados" className="px-4 lg:px-6">
          <Card className="border-none shadow-sm rounded-2xl bg-card p-6 print-report">
            {/* Report Header */}
            <div className="flex flex-col items-center text-center pb-6 border-b mb-6">
              <h2 className="text-xl font-bold">Estado de resultados</h2>
              <p className="text-sm font-semibold text-primary mt-1">
                {financialData?.branchName || "Consolidado - todas las sucursales"}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Período: {financialData?.period ? `${new Date(financialData.period.from + 'T00:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })} al ${new Date(financialData.period.to + 'T00:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}` : ""}
              </p>
              <div className="no-print mt-4">
                <Button variant="outline" size="sm" onClick={() => window.print()} className="gap-2 rounded-xl">
                  <IconPrinter size={16} /> Exportar PDF / imprimir
                </Button>
              </div>
            </div>

            {/* Statement Body */}
            {loadingFS ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3">
                <IconLoader2 className="animate-spin text-primary" size={32} />
                <span className="text-sm text-muted-foreground font-medium">Generando estado financiero...</span>
              </div>
            ) : !financialData ? (
              <div className="py-20 text-center text-muted-foreground italic">No hay datos para el período seleccionado.</div>
            ) : (
              <div className="space-y-6 max-w-3xl mx-auto text-sm">
                
                {/* 1. INGRESOS */}
                <div>
                  <h3 className="font-bold border-b pb-1 text-xs text-muted-foreground">Ingresos</h3>
                  <div className="mt-3 space-y-2">
                    <div className="flex justify-between items-start py-1.5 border-b border-muted/10">
                      <div className="flex flex-col">
                        <span className="font-semibold text-foreground">Total de ventas</span>
                        <span className="text-[11px] text-muted-foreground">Dinero recibido de todos los clientes por las ventas realizadas en el período.</span>
                      </div>
                      <span className="font-semibold text-foreground">${(financialData.incomeStatement.grossRevenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    {(financialData.incomeStatement.returnsTotal || 0) > 0 && (
                      <div className="flex justify-between items-start py-1.5 text-rose-500 border-b border-muted/10">
                        <div className="flex flex-col">
                          <span>(-) Devoluciones en ventas</span>
                          <span className="text-[11px] text-rose-400/80">Mercancía devuelta por clientes descontada del ingreso bruto.</span>
                        </div>
                        <span className="font-semibold">-${(financialData.incomeStatement.returnsTotal || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                    {/* Only show tax deduction if there actually ARE taxes */}
                    {(financialData.incomeStatement.salesTax || 0) > 0 && (
                      <div className="flex justify-between items-start py-1.5 text-rose-500 border-b border-muted/10">
                        <div className="flex flex-col">
                          <span>(-) Impuestos cobrados (IVA / IGTF)</span>
                          <span className="text-[11px] text-rose-400/80">Impuestos que cobraste al cliente y que debes entregar al fisco — no son ingresos tuyos.</span>
                        </div>
                        <span className="font-semibold">-${(financialData.incomeStatement.salesTax || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center py-2 border-t font-bold text-base text-emerald-600 bg-emerald-500/5 px-2 rounded-lg">
                      <div className="flex flex-col">
                        <span>Ingresos netos</span>
                        <span className="text-[10px] text-emerald-600/70 font-medium">
                          {(financialData.incomeStatement.salesTax || 0) > 0
                            ? "Dinero real del negocio después de separar los impuestos cobrados."
                            : "Total de dinero que ingresó al negocio por ventas en este período."}
                        </span>
                      </div>
                      <span>${(financialData.incomeStatement.netRevenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                </div>

                {/* 2. COSTO DE VENTAS */}
                <div>
                  <h3 className="font-bold border-b pb-1 text-xs text-muted-foreground">Costo de lo vendido</h3>
                  <div className="mt-3 space-y-2">
                    <div className="flex justify-between items-start py-1.5 text-rose-500 border-b border-muted/10">
                      <div className="flex flex-col">
                        <span>(-) Costo de los productos vendidos</span>
                        <span className="text-[11px] text-rose-400/80">Lo que te costó comprar los productos que vendiste — precio de compra al proveedor.</span>
                      </div>
                      <span className="font-semibold">-${(financialData.incomeStatement.cogs || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="flex justify-between items-center py-2 border-t font-bold text-base text-blue-600 bg-blue-500/5 px-2 rounded-lg">
                      <div className="flex flex-col">
                        <span>Ganancia bruta</span>
                        <span className="text-[10px] text-blue-600/70 font-medium">Lo que te queda después de pagar lo que costaron los productos (ventas - costo de compra).</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold px-2 py-0.5 bg-blue-100 text-blue-800 rounded-full dark:bg-blue-900/30 dark:text-blue-300">
                          Margen: {financialData.incomeStatement.grossMarginPct.toFixed(1)}%
                        </span>
                        <span>${(financialData.incomeStatement.grossProfit || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. GASTOS OPERATIVOS */}
                <div>
                  <h3 className="font-bold border-b pb-1 text-xs text-muted-foreground">Gastos del negocio</h3>
                  <div className="mt-3 space-y-2">
                    {financialData.incomeStatement.operatingExpenses.byCategory.map((cat: any) => (
                      <div key={cat.category} className="flex justify-between items-start py-1.5 border-b border-muted/10">
                        <div className="flex flex-col">
                          <span className="capitalize font-semibold">{cat.category.toLowerCase()}</span>
                          <span className="text-[11px] text-muted-foreground">
                            {categoryExplanations[cat.category.toUpperCase()] || "Gastos varios registrados manualmente en esta categoría."}
                          </span>
                        </div>
                        <span className="text-rose-500 font-semibold">-${(cat.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    ))}
                    {financialData.incomeStatement.operatingExpenses.byCategory.length === 0 && (
                      <div className="text-center py-4 text-xs text-muted-foreground italic">✓ No se registraron gastos en el período seleccionado</div>
                    )}
                    <div className="flex justify-between items-center py-2 border-t font-bold text-rose-600 bg-rose-500/5 px-2 rounded-lg">
                      <div className="flex flex-col">
                        <span>Total gastos</span>
                        <span className="text-[10px] text-rose-600/70 font-medium">Suma de todos los gastos operativos reales (sin compras de inventario ni retiros de dueño).</span>
                      </div>
                      <span>-${(financialData.incomeStatement.operatingExpenses.total || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    {(financialData.incomeStatement.shrinkageLoss || 0) !== 0 && (
                      <div className="flex justify-between items-center py-2 border-t font-semibold text-amber-600 bg-amber-500/5 px-2 rounded-lg">
                        <div className="flex flex-col">
                          <span>Mermas / ajustes por conteo físico de inventario</span>
                          <span className="text-[10px] text-amber-600/80 font-normal">Diferencias detectadas en conteos físicos valoradas al costo.</span>
                        </div>
                        <span>{financialData.incomeStatement.shrinkageLoss > 0 ? "-" : "+"}${Math.abs(financialData.incomeStatement.shrinkageLoss || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                    {(financialData.incomeStatement.otherIncome || 0) > 0 && (
                      <div className="flex justify-between items-center py-2 border-t font-semibold text-emerald-600 bg-emerald-500/5 px-2 rounded-lg">
                        <div className="flex flex-col">
                          <span>(+) Otros ingresos operativos</span>
                          <span className="text-[10px] text-emerald-600/80 font-normal">Alquileres de espacio, patrocinios o reintegros.</span>
                        </div>
                        <span>+${(financialData.incomeStatement.otherIncome || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                    {(financialData.incomeStatement.exchangeGainLoss || 0) !== 0 && (
                      <div className={`flex justify-between items-center py-2 border-t font-semibold px-2 rounded-lg ${(financialData.incomeStatement.exchangeGainLoss || 0) >= 0 ? "text-emerald-600 bg-emerald-500/5" : "text-rose-600 bg-rose-500/5"}`}>
                        <div className="flex flex-col">
                          <span>Diferencial cambiario (moneda local vs USD BCV)</span>
                          <span className="text-[10px] opacity-80 font-normal">Impacto real en dólares por variación del BCV mientras el dinero estuvo en bancos/cajas en moneda local.</span>
                        </div>
                        <span>
                          {(financialData.incomeStatement.exchangeGainLoss || 0) >= 0 ? "+" : "-"}$
                          {Math.abs(financialData.incomeStatement.exchangeGainLoss || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. RESULTADO NETO */}
                <div className="pt-4">
                  <div className="flex justify-between items-center p-4 border border-primary/20 bg-primary/5 rounded-2xl shadow-sm">
                    <div className="flex flex-col gap-1">
                      <span className="text-lg font-black tracking-tight text-primary">
                        {(financialData.incomeStatement.netProfit || 0) >= 0 ? "✅ Ganancia neta" : "❌ Pérdida neta"}
                      </span>
                      <span className="text-xs text-muted-foreground font-medium">
                        Lo que realmente te quedó del negocio después de pagar productos y gastos. Es lo que puedes reinvertir o retirar.
                      </span>
                      <div className="flex items-center gap-3 mt-1 text-[11px] font-semibold">
                        <span className="text-emerald-600">Ventas: ${(financialData.incomeStatement.netRevenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        <span className="text-muted-foreground">−</span>
                        <span className="text-rose-500">Costo: ${(financialData.incomeStatement.cogs || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        <span className="text-muted-foreground">−</span>
                        <span className="text-rose-500">Gastos: ${(financialData.incomeStatement.operatingExpenses.total || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                      <span className="text-[10px] text-muted-foreground">Margen neto: {financialData.incomeStatement.netMarginPct.toFixed(1)}% de tus ventas</span>
                    </div>
                    <div className={`text-2xl font-black tabular-nums ${(financialData.incomeStatement.netProfit || 0) >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                      ${(financialData.incomeStatement.netProfit || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>

                {/* Metrics footnotes */}
                <div className="flex justify-between text-[11px] text-muted-foreground pt-4 border-t border-dashed">
                  <span>Transacciones procesadas: {financialData.incomeStatement.totalTickets}</span>
                  <span>Unidades vendidas: {financialData.incomeStatement.totalUnits}</span>
                </div>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="balance-general" className="px-4 lg:px-6">
          <Card className="border-none shadow-sm rounded-2xl bg-card p-6 print-report">
            {/* Report Header */}
            <div className="flex flex-col items-center text-center pb-6 border-b mb-6">
              <h2 className="text-xl font-bold">Balance general</h2>
              <p className="text-sm font-semibold text-primary mt-1">
                {financialData?.branchName || "Consolidado - todas las sucursales"}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Al: {financialData?.period ? `${new Date(financialData.period.to + 'T23:59:59').toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}` : ""}
              </p>
              
              {/* Balanced indicator */}
              {financialData && (
                <div className="mt-2.5">
                  {financialData.balanceSheet.isBalanced ? (
                    <Badge className="bg-emerald-500/10 text-emerald-600 border-none font-bold text-xs gap-1.5 px-3 py-1 rounded-full">
                      <IconCheck size={14} /> Ecuación contable balanceada
                    </Badge>
                  ) : (
                    <Badge className="bg-rose-500/10 text-rose-600 border-none font-bold text-xs gap-1.5 px-3 py-1 rounded-full animate-pulse">
                      ⚠️ Diferencia en Ecuación Contable: ${(Math.abs(financialData.balanceSheet.assets.totalAssets - financialData.balanceSheet.totalLiabilitiesAndEquity)).toFixed(2)}
                    </Badge>
                  )}
                </div>
              )}

              <div className="no-print mt-4">
                <Button variant="outline" size="sm" onClick={() => window.print()} className="gap-2 rounded-xl">
                  <IconPrinter size={16} /> Exportar PDF / imprimir
                </Button>
              </div>
            </div>

            {/* Statement Body */}
            {loadingFS ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3">
                <IconLoader2 className="animate-spin text-primary" size={32} />
                <span className="text-sm text-muted-foreground font-medium">Generando balance general...</span>
              </div>
            ) : !financialData ? (
              <div className="py-20 text-center text-muted-foreground italic">No hay datos para el período seleccionado.</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-sm">
                
                {/* ─── COLUMNA 1: ACTIVOS ─── */}
                <div className="space-y-6">
                  <div>
                    <h3 className="font-bold border-b pb-1 text-xs text-muted-foreground">Activos</h3>
                    
                    {/* Activos Corrientes */}
                    <div className="mt-4 space-y-3">
                      <h4 className="font-semibold text-xs text-primary/80">Activos corrientes</h4>
                      <div className="pl-3 space-y-2">
                        <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                          <div className="flex flex-col">
                            <span className="font-semibold text-foreground">Efectivo en cajas y bancos (Tesorería)</span>
                            <span className="text-[11px] text-muted-foreground">Suma real actual de gavetas, bancos, puntos por liquidar y billeteras digitales.</span>
                            {Array.isArray(financialData.balanceSheet.assets.current.cashAccounts) && financialData.balanceSheet.assets.current.cashAccounts.length > 0 && (
                              <div className="mt-1.5 space-y-0.5 pl-2 border-l-2 border-primary/20">
                                {financialData.balanceSheet.assets.current.cashAccounts.map((acc: any) => (
                                  <div key={acc.id} className="text-[10px] text-muted-foreground flex gap-2">
                                    <span>{acc.name}:</span>
                                    <span className="font-semibold text-foreground">
                                      ${Number(acc.balanceUsd || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                      {acc.currency !== "USD" ? ` (${Number(acc.balanceNative || 0).toLocaleString()} ${acc.currency})` : ""}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          <span className="font-medium text-foreground">${(financialData.balanceSheet.assets.current.cashAndBanks ?? financialData.balanceSheet.assets.current.cash ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                          <div className="flex flex-col">
                            <span className="font-semibold text-foreground">Cuentas por cobrar (créditos clientes)</span>
                            <span className="text-[11px] text-muted-foreground">Dinero pendiente que tus clientes le deben al negocio por compras a crédito.</span>
                          </div>
                          <span className="font-medium text-foreground">${(financialData.balanceSheet.assets.current.accountsReceivable || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                          <div className="flex flex-col">
                            <span className="font-semibold text-foreground">Préstamos por cobrar</span>
                            <span className="text-[11px] text-muted-foreground">Saldos pendientes de financiamientos o préstamos activos otorgados a clientes.</span>
                          </div>
                          <span className="font-medium text-foreground">${(financialData.balanceSheet.assets.current.loansReceivable || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                          <div className="flex flex-col">
                            <span className="font-semibold text-foreground">Inventario de productos (a costo)</span>
                            <span className="text-[11px] text-muted-foreground">El valor total de tus productos en stock calculados al costo de compra original.</span>
                          </div>
                          <span className="font-medium text-foreground">${(financialData.balanceSheet.assets.current.inventory || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                      <div className="flex justify-between items-center font-semibold bg-muted/20 p-2 rounded-lg text-xs mt-2 pl-3">
                        <div className="flex flex-col">
                          <span>Total activos corrientes</span>
                          <span className="text-[10px] text-muted-foreground font-medium">Bienes de valor y dinero físico convertibles a efectivo en un corto plazo.</span>
                        </div>
                        <span>${(financialData.balanceSheet.assets.current.totalCurrent || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    </div>

                    {/* Activos No Corrientes */}
                    <div className="mt-6 space-y-3">
                      <h4 className="font-semibold text-xs text-primary/80">Activos no corrientes</h4>
                      <div className="pl-3 space-y-2">
                        <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                          <div className="flex flex-col">
                            <span className="font-semibold text-foreground">Propiedades, planta y equipo</span>
                            <span className="text-[11px] text-muted-foreground">Bienes fijos tangibles del negocio (local, mobiliario, vehículos, computadoras).</span>
                          </div>
                          <span className="font-medium text-foreground">${(financialData.balanceSheet.assets.nonCurrent.totalNonCurrent || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                      <div className="flex justify-between items-center font-semibold bg-muted/20 p-2 rounded-lg text-xs mt-2 pl-3">
                        <div className="flex flex-col">
                          <span>Total activos no corrientes</span>
                          <span className="text-[10px] text-muted-foreground font-medium">Activos permanentes que usa la empresa a largo plazo y no son para venta directa.</span>
                        </div>
                        <span>${(financialData.balanceSheet.assets.nonCurrent.totalNonCurrent || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    </div>
                  </div>

                  {/* TOTAL ACTIVOS */}
                  <div className="flex justify-between items-center p-3 font-bold text-base bg-emerald-500/5 text-emerald-600 border border-emerald-500/10 rounded-xl">
                    <div className="flex flex-col">
                      <span>Total activos</span>
                      <span className="text-[10px] text-emerald-600/70 font-medium">El valor de todo lo que tu negocio posee (efectivo + créditos + inventario + equipos).</span>
                    </div>
                    <span>${(financialData.balanceSheet.assets.totalAssets || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>

                {/* ─── COLUMNA 2: PASIVOS Y PATRIMONIO ─── */}
                <div className="space-y-6 flex flex-col justify-between">
                  <div className="space-y-6">
                    {/* Pasivos */}
                    <div>
                      <h3 className="font-bold border-b pb-1 text-xs text-muted-foreground">Pasivos</h3>
                      
                      {/* Pasivos Corrientes */}
                      <div className="mt-4 space-y-3">
                        <h4 className="font-semibold text-xs text-primary/80">Pasivos corrientes</h4>
                        <div className="pl-3 space-y-2">
                          <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                            <div className="flex flex-col">
                              <span className="font-semibold text-foreground">Cuentas por pagar (proveedores)</span>
                              <span className="text-[11px] text-muted-foreground">Facturas de compras de mercancía que le debes a tus proveedores.</span>
                            </div>
                            <span className="font-medium text-foreground">${(financialData.balanceSheet.liabilities.current.accountsPayable || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          </div>
                          {(financialData.balanceSheet.liabilities.current.clientWallets || 0) > 0 && (
                            <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                              <div className="flex flex-col">
                                <span className="font-semibold text-foreground">Monederos / saldo a favor de clientes</span>
                                <span className="text-[11px] text-muted-foreground">Vueltos o anticipos guardados que los clientes aún no han consumido.</span>
                              </div>
                              <span className="font-medium text-foreground">${(financialData.balanceSheet.liabilities.current.clientWallets || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                            </div>
                          )}
                        </div>
                        <div className="flex justify-between items-center font-semibold bg-muted/20 p-2 rounded-lg text-xs mt-2 pl-3">
                          <div className="flex flex-col">
                            <span>Total pasivos corrientes</span>
                            <span className="text-[10px] text-muted-foreground font-medium">Deudas u obligaciones financieras que el negocio debe pagar en un corto plazo.</span>
                          </div>
                          <span>${(financialData.balanceSheet.liabilities.current.totalCurrent || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                    </div>

                    {/* Patrimonio */}
                    <div>
                      <h3 className="font-bold border-b pb-1 text-xs text-muted-foreground">Patrimonio</h3>
                      
                      <div className="mt-4 space-y-3">
                        <div className="pl-3 space-y-2">
                          <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                            <div className="flex flex-col">
                              <span className="font-semibold text-foreground">Utilidad neta del período</span>
                              <span className="text-[11px] text-muted-foreground">Ganancia o pérdida operativa obtenida en el rango consultado.</span>
                            </div>
                            <span className={`font-medium ${(financialData.balanceSheet.equity.periodNetProfit || 0) >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                              ${(financialData.balanceSheet.equity.periodNetProfit || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          {(financialData.balanceSheet.equity.ownerContributions || 0) > 0 && (
                            <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                              <span className="font-medium text-muted-foreground">Aportes del dueño</span>
                              <span className="font-medium text-emerald-600">+${(financialData.balanceSheet.equity.ownerContributions || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                            </div>
                          )}
                          {(financialData.balanceSheet.equity.ownerWithdrawals || 0) > 0 && (
                            <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                              <span className="font-medium text-muted-foreground">(-) Retiros del dueño</span>
                              <span className="font-medium text-amber-600">-${(financialData.balanceSheet.equity.ownerWithdrawals || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                            </div>
                          )}
                          <div className="flex justify-between items-start py-1 border-b border-muted/30 pb-2">
                            <div className="flex flex-col">
                              <span className="font-semibold text-foreground">Capital inicial / acumulado previo</span>
                              <span className="text-[11px] text-muted-foreground">Base patrimonial acumulada antes del período y ajustes históricos.</span>
                            </div>
                            <span className="font-medium text-foreground">${(financialData.balanceSheet.equity.retainedEarnings || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          </div>
                        </div>
                        <div className="flex justify-between items-center font-semibold bg-muted/20 p-2 rounded-lg text-xs mt-2 pl-3">
                          <div className="flex flex-col">
                            <span>Total patrimonio neto</span>
                            <span className="text-[10px] text-muted-foreground font-medium">El valor neto real del negocio que pertenece directamente a los socios o dueños.</span>
                          </div>
                          <span>${(financialData.balanceSheet.equity.totalEquity || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* TOTAL PASIVOS Y PATRIMONIO */}
                  <div className="flex justify-between items-center p-3 font-bold text-base bg-blue-500/5 text-blue-600 border border-blue-500/10 rounded-xl">
                    <div className="flex flex-col">
                      <span>Total pasivos y patrimonio</span>
                      <span className="text-[10px] text-blue-600/70 font-medium">Suma de las deudas del negocio y el patrimonio (debe igualar exactamente al total activos).</span>
                    </div>
                    <span>${(financialData.balanceSheet.totalLiabilitiesAndEquity || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>

              </div>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modal Manual Entry */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent className="sm:max-w-md font-sans p-0 overflow-hidden border shadow-2xl rounded-2xl">
              <DialogHeader className="p-6 bg-muted/20 border-b">
                  <DialogTitle className="text-xl font-bold font-black tracking-tight">Nuevo registro contable</DialogTitle>
                  <DialogDescription className="text-sm font-medium">Registra un movimiento manual fuera de ventas.</DialogDescription>
              </DialogHeader>
              <div className="p-6">
                <form onSubmit={handleSave} className="space-y-4">
                    <div className="space-y-1.5">
                        <Label htmlFor="desc" className="text-xs font-semibold opacity-50">Descripción / concepto</Label>
                        <Input id="desc" placeholder="Ej. Pago de alquiler abril" className="h-9 text-sm" value={formData.description} onChange={(e) => setFormData({...formData, description: e.target.value})} required />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <Label className="text-xs font-semibold opacity-50">Tipo</Label>
                            <Select value={formData.type} onValueChange={(val) => setFormData({...formData, type: val as any})}>
                                <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                                <SelectContent><SelectItem value="EXPENSE">Egreso (-)</SelectItem><SelectItem value="INCOME">Ingreso (+)</SelectItem></SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs font-semibold opacity-50">Monto (USD)</Label>
                            <Input type="number" step="0.01" className="h-9 text-sm font-bold" value={formData.amount} onChange={(e) => setFormData({...formData, amount: e.target.value})} required />
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <Label className="text-xs font-semibold opacity-50">Categoría</Label>
                        <Select value={formData.category} onValueChange={(val) => setFormData({...formData, category: val})}>
                            <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                            <SelectContent>
                               <SelectItem value="OPERATIVO">Gasto operativo</SelectItem>
                               <SelectItem value="SALARIO">Sueldos / salarios</SelectItem>
                               <SelectItem value="MARKETING">Marketing / publicidad</SelectItem>
                               <SelectItem value="SERVICIOS">Servicios (luz, agua, internet)</SelectItem>
                               <SelectItem value="OTROS">Otros</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </form>
              </div>
              <DialogFooter className="bg-muted/10 p-6 border-t gap-3">
                  <Button variant="ghost" size="sm" onClick={() => setIsModalOpen(false)}>Cancelar</Button>
                  <Button size="sm" onClick={handleSave} disabled={submitting} className="shadow-sm font-semibold">
                      {submitting ? <IconLoader2 className="animate-spin mr-2" size={16} /> : "Registrar movimiento"}
                  </Button>
              </DialogFooter>
          </DialogContent>
      </Dialog>
    </div>
  );
}
