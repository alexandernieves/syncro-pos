"use client";

import React, { useState, useEffect } from "react";
import { API_URL } from "@/lib/constants"
import { db, saveLocalCache, readLocalCache } from "@/lib/db";
import { useRouter } from "next/navigation";
import { ChartAreaInteractive } from "@/components/chart-area-interactive";
import {
  RevenueSparkArtifact,
  OrdersTrackArtifact,
  ClientsNodesArtifact,
  WarehouseBlocksArtifact,
} from "@/components/dashboard/kpi-metric-artifact";
import { 
  Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription, CardAction 
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { 
  IconTrendingUp, IconUsers, IconShoppingCart, IconPackage, IconCheck, IconExternalLink, 
  IconCash, IconCreditCard, IconTarget, IconBrandWhatsapp, IconTrendingDown, IconCalendar,
  IconChevronLeft, IconChevronRight, IconChevronsLeft, IconChevronsRight, IconSearch, IconReceipt,
  IconLoader2
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { useCurrency } from "@/context/CurrencyContext";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { 
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter 
} from "@/components/ui/dialog";

const API = API_URL;

const RecentSalesTable = ({ sales }: { sales: any[] }) => {
  const { formatPrice } = useCurrency();
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSale, setSelectedSale] = useState<any>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [clientHistory, setClientHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Global search state
  const [globalSales, setGlobalSales] = useState<any[] | null>(null);
  const [loadingGlobal, setLoadingGlobal] = useState(false);

  // Fetch all sales when user initiates search to search globally
  useEffect(() => {
    const query = searchTerm.trim();
    if (!query || globalSales !== null) return;

    const fetchAllSales = async () => {
      setLoadingGlobal(true);
      try {
        const token = localStorage.getItem("token");
        const branchId = localStorage.getItem("currentBranchId") || "";
        const res = await fetch(`${API}/sales?branchId=${branchId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          const mappedSales = data.map((s: any) => ({
            id: s.id,
            client: s.client?.name || "Consumidor Final",
            clientId: s.clientId,
            clientDocument: s.client?.documentId || null,
            total: s.total,
            subtotal: s.subtotal,
            taxAmount: s.taxAmount,
            igtfAmount: s.igtfAmount,
            discountAmt: s.discountAmt,
            status: s.status || "COMPLETED",
            branch: s.branch?.name || "N/A",
            date: s.createdAt,
            seller: s.user?.name || "Desconocido",
            payments: (s.payments || []).map((p: any) => ({
              method: p.method,
              amount: p.amount
            })),
            items: (s.items || []).map((item: any) => ({
              id: item.id,
              name: item.variant?.product?.name || item.description || "Producto Desconocido",
              variantName: item.variant?.name || "",
              quantity: item.quantity,
              price: item.price,
              subtotal: item.subtotal
            }))
          }));
          setGlobalSales(mappedSales);
        }
      } catch (err) {
        console.error("Error loading global sales for search", err);
        toast.error("Error al buscar en el historial global");
      } finally {
        setLoadingGlobal(false);
      }
    };

    fetchAllSales();
  }, [searchTerm, globalSales]);

  // Fetch client history when selectedSale changes
  useEffect(() => {
    if (!selectedSale || !selectedSale.clientId) {
      setClientHistory([]);
      return;
    }

    const fetchClientHistory = async () => {
      setLoadingHistory(true);
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${API}/clients/${selectedSale.clientId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const clientData = await res.json();
          const salesHistory = (clientData.sales || []).map((s: any) => ({
            id: s.id,
            client: clientData.name || "Consumidor Final",
            clientId: s.clientId || clientData.id,
            clientDocument: clientData.documentId || null,
            total: s.total,
            subtotal: s.subtotal,
            taxAmount: s.taxAmount,
            igtfAmount: s.igtfAmount,
            discountAmt: s.discountAmt,
            status: s.status || "COMPLETED",
            branch: s.branch?.name || "N/A",
            date: s.createdAt,
            seller: s.user?.name || "Desconocido",
            payments: s.payments.map((p: any) => ({
              method: p.method,
              amount: p.amount
            })),
            items: s.items.map((item: any) => ({
              id: item.id,
              name: item.variant?.product?.name || item.description || "Producto Desconocido",
              variantName: item.variant?.name || "",
              quantity: item.quantity,
              price: item.price,
              subtotal: item.subtotal
            }))
          }));
          setClientHistory(salesHistory);
        }
      } catch (err) {
        console.error("Error loading client history", err);
      } finally {
        setLoadingHistory(false);
      }
    };

    fetchClientHistory();
  }, [selectedSale?.clientId]);

  // Filter sales based on search query (global if query is active)
  const filteredSales = React.useMemo(() => {
    const query = searchTerm.toLowerCase().trim();
    if (!query) return sales;
    const sourceSales = globalSales || sales;
    return sourceSales.filter((sale) => {
      return (
        sale.id?.toLowerCase().includes(query) ||
        sale.client?.toLowerCase().includes(query) ||
        (sale.clientDocument && sale.clientDocument.toLowerCase().includes(query))
      );
    });
  }, [sales, globalSales, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredSales.length / pageSize));

  useEffect(() => {
    setCurrentPage(1);
  }, [filteredSales.length]);

  const paginatedSales = filteredSales.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const getPaymentMethodBadge = (payments: any[]) => {
    if (!payments || payments.length === 0) {
      return (
        <Badge variant="outline" className="text-[9px] border-zinc-700/30 text-zinc-400 font-semibold">
          Sin pago
        </Badge>
      );
    }

    return (
      <div className="flex flex-wrap gap-1">
        {payments.map((p, idx) => {
          let label = p.method;
          let colorClass = "border-[#79716b]/20 text-[#79716b]";

          switch (p.method) {
            case "CASH":
              label = "Efectivo";
              colorClass = "border-emerald-500/20 bg-emerald-500/5 text-emerald-400";
              break;
            case "CARD":
              label = "Tarjeta / Punto";
              colorClass = "border-blue-500/20 bg-blue-500/5 text-blue-400";
              break;
            case "TRANSFER":
              label = "Transferencia";
              colorClass = "border-purple-500/20 bg-purple-500/5 text-purple-400";
              break;
            case "WALLET":
              label = "Billetera";
              colorClass = "border-cyan-500/20 bg-cyan-500/5 text-cyan-400";
              break;
            case "CREDIT":
              label = "Fiado";
              colorClass = "border-rose-500/20 bg-rose-500/5 text-rose-400";
              break;
            case "PAGO_MOVIL":
              label = "Pago Móvil";
              colorClass = "border-amber-500/20 bg-amber-500/5 text-amber-400";
              break;
            case "BINANCE":
              label = "Binance";
              colorClass = "border-yellow-500/20 bg-yellow-500/5 text-yellow-400";
              break;
            case "ZINLI":
              label = "Zinli";
              colorClass = "border-teal-500/20 bg-teal-500/5 text-teal-400";
              break;
            case "PAYPAL":
              label = "Paypal";
              colorClass = "border-blue-600/20 bg-blue-600/5 text-blue-300";
              break;
          }

          return (
            <Badge key={idx} variant="outline" className={cn("text-[9px] gap-1 px-1.5 h-5 font-semibold", colorClass)}>
              {label}
            </Badge>
          );
        })}
      </div>
    );
  };

  const handleRowClick = (sale: any) => {
    setSelectedSale(sale);
    setIsModalOpen(true);
  };

  return (
    <div className="space-y-3">
      {/* Search Input for Advanced Filtering */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-1">
        <h3 className="text-xs font-semibold text-muted-foreground">
          {searchTerm.trim() ? "Búsqueda en historial global" : "Historial de ventas del día"}
        </h3>
        <div className="relative w-full sm:w-72">
          {loadingGlobal ? (
            <IconLoader2 className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 animate-spin" size={15} />
          ) : (
            <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={15} />
          )}
          <Input 
            placeholder="Buscar por cliente, cédula u orden..." 
            className="pl-9 rounded-xl h-9 bg-card text-xs focus-visible:ring-primary/40 placeholder:text-muted-foreground transition-all"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>
      <div className="rounded-xl border border-[#79716b]/10 bg-card overflow-x-auto">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow className="hover:bg-transparent border-[#79716b]/10 font-semibold tracking-tight text-[10px] text-[#79716b]">
              <TableHead className="w-[100px] h-10 px-4">Orden</TableHead>
              <TableHead className="h-10 px-4">Cliente</TableHead>
              <TableHead className="h-10 px-4">Cajero</TableHead>
              <TableHead className="h-10 px-4">Método</TableHead>
              <TableHead className="h-10 px-4 text-right">Total</TableHead>
              <TableHead className="h-10 px-4">Estado</TableHead>
              <TableHead className="h-10 px-4 text-right">Fecha</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginatedSales.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-xs text-muted-foreground italic">No hay ventas registradas que coincidan con la búsqueda</TableCell>
              </TableRow>
            ) : (
              paginatedSales.map((sale) => (
                <TableRow 
                  key={sale.id} 
                  onClick={() => handleRowClick(sale)}
                  className="hover:bg-muted/30 border-[#79716b]/5 transition-colors group cursor-pointer"
                >
                  <TableCell className="px-4 py-3 font-mono text-xs text-primary">{sale.id?.substring(0, 8) || 'N/A'}</TableCell>
                  <TableCell className="px-4 py-3 text-sm font-semibold text-foreground tracking-tight">
                    <div>
                      <span>{sale.client || 'Consumidor final'}</span>
                      {sale.clientDocument && (
                        <span className="block text-xs font-normal font-mono text-muted-foreground mt-0.5">{sale.clientDocument}</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-3 text-xs text-muted-foreground font-medium">
                    {sale.seller || 'Desconocido'}
                  </TableCell>
                  <TableCell className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    {getPaymentMethodBadge(sale.payments)}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right font-bold tabular-nums text-foreground text-sm">
                    {formatPrice(sale.total)}
                  </TableCell>
                  <TableCell className="px-4 py-3">
                     <div className="flex items-center gap-1.5">
                        <div className={cn(
                          "size-1.5 rounded-full",
                          sale.status === 'CANCELLED' ? "bg-rose-500" : "bg-emerald-500"
                        )} />
                        <span className={cn(
                          "text-xs font-semibold",
                          sale.status === 'CANCELLED' ? "text-rose-500" : "text-emerald-600 dark:text-emerald-400"
                        )}>{sale.status === 'CANCELLED' ? 'Anulada' : 'Completada'}</span>
                     </div>
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right text-xs font-medium text-muted-foreground">
                    {format(new Date(sale.date), "dd MMM., hh:mm a", { locale: es })}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Detail Modal Dialog */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="rounded-2xl p-6 max-w-lg">
          <DialogHeader className="border-b border-border pb-4">
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
                <IconReceipt size={20} />
              </div>
              <div>
                <DialogTitle className="text-lg font-semibold text-foreground">Detalle de la orden</DialogTitle>
                <DialogDescription className="text-muted-foreground text-xs font-mono mt-0.5">
                  ID: {selectedSale?.id}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {/* Client & Date Info */}
          <div className="grid grid-cols-2 gap-4 py-4 border-b border-border text-sm">
            <div className="space-y-1">
              <span className="text-muted-foreground text-xs font-semibold">Cliente</span>
              <div className="font-semibold text-foreground">{selectedSale?.client || "Consumidor final"}</div>
              {selectedSale?.clientDocument && (
                <div className="text-muted-foreground font-mono text-xs">{selectedSale.clientDocument}</div>
              )}
              {selectedSale?.seller && (
                <div className="text-xs text-muted-foreground mt-2">
                  <span className="font-medium text-muted-foreground text-xs block">Cajero / vendedor</span>
                  <span className="font-semibold text-foreground">{selectedSale.seller}</span>
                </div>
              )}
            </div>
            <div className="space-y-1 text-right">
              <span className="text-muted-foreground text-xs font-medium">Fecha y hora</span>
              <div className="font-semibold text-foreground">
                {selectedSale && format(new Date(selectedSale.date), "dd 'de' MMMM 'de' yyyy, hh:mm a", { locale: es })}
              </div>
              <div className="text-muted-foreground text-xs">Sucursal: {selectedSale?.branch || "N/A"}</div>
            </div>
          </div>

          {/* Products List */}
          <div className="py-4 space-y-3">
            <span className="text-muted-foreground text-xs font-semibold">Productos comprados</span>
            <div className="rounded-xl border border-border overflow-hidden max-h-48 overflow-y-auto">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow className="hover:bg-transparent border-border">
                    <TableHead className="h-9 text-xs font-semibold text-muted-foreground">Producto</TableHead>
                    <TableHead className="h-9 text-center text-xs font-semibold text-muted-foreground w-[65px]">Cant.</TableHead>
                    <TableHead className="h-9 text-right text-xs font-semibold text-muted-foreground w-[90px]">P. Unit</TableHead>
                    <TableHead className="h-9 text-right text-xs font-semibold text-muted-foreground w-[95px]">Subtotal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!selectedSale?.items || selectedSale.items.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="h-16 text-center text-xs text-muted-foreground italic">
                        No hay productos registrados en esta venta
                      </TableCell>
                    </TableRow>
                  ) : (
                    selectedSale.items.map((item: any, idx: number) => (
                      <TableRow key={idx} className="hover:bg-muted/20 border-border/60">
                        <TableCell className="py-2 text-xs font-semibold text-foreground">
                          {item.name}
                          {item.variantName && (
                            <span className="block text-[11px] font-normal text-muted-foreground">
                              Variante: {item.variantName}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="py-2 text-center text-xs text-muted-foreground font-mono tabular-nums">
                          {item.quantity}
                        </TableCell>
                        <TableCell className="py-2 text-right text-xs text-muted-foreground font-mono tabular-nums">
                          {formatPrice(item.price)}
                        </TableCell>
                        <TableCell className="py-2 text-right text-xs font-bold text-foreground font-mono tabular-nums">
                          {formatPrice(item.subtotal)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Payment & Totals */}
          <div className="grid grid-cols-2 gap-4 pt-4 border-t border-border">
            <div className="space-y-2">
              <span className="text-muted-foreground text-xs font-semibold block">Método de pago</span>
              <div className="space-y-1">
                {selectedSale?.payments && selectedSale.payments.length > 0 ? (
                  selectedSale.payments.map((p: any, idx: number) => (
                    <div key={idx} className="flex items-center justify-between text-xs p-2 rounded-lg bg-muted/40 border border-border/60">
                      <span className="text-muted-foreground font-medium">
                        {p.method === "CASH" ? "Efectivo" :
                         p.method === "CARD" ? "Tarjeta / punto" :
                         p.method === "TRANSFER" ? "Transferencia" :
                         p.method === "WALLET" ? "Billetera" :
                         p.method === "CREDIT" ? "Fiado" :
                         p.method === "PAGO_MOVIL" ? "Pago móvil" :
                         p.method === "BINANCE" ? "Binance" :
                         p.method === "ZINLI" ? "Zinli" :
                         p.method === "PAYPAL" ? "PayPal" : p.method}
                      </span>
                      <span className="font-bold text-foreground font-mono tabular-nums">{formatPrice(p.amount)}</span>
                    </div>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground italic">No especificado</span>
                )}
              </div>
            </div>

            <div className="space-y-1.5 text-right text-xs">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal:</span>
                <span className="font-mono text-foreground tabular-nums">{formatPrice(selectedSale?.subtotal || 0)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>IVA:</span>
                <span className="font-mono text-foreground tabular-nums">{formatPrice(selectedSale?.taxAmount || 0)}</span>
              </div>
              {selectedSale?.discountAmt > 0 && (
                <div className="flex justify-between text-rose-500">
                  <span>Descuento:</span>
                  <span className="font-mono tabular-nums">-{formatPrice(selectedSale.discountAmt)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-border pt-2 text-sm font-bold">
                <span className="text-foreground">TOTAL:</span>
                <span className="text-primary font-mono text-lg tabular-nums">{formatPrice(selectedSale?.total || 0)}</span>
              </div>
            </div>
          </div>

          {/* Other Purchases Section */}
          {selectedSale?.clientId && (
            <div className="py-4 border-t border-border space-y-2.5">
              <span className="text-muted-foreground text-xs font-semibold block">
                Historial de compras del cliente ({clientHistory.length})
              </span>
              {loadingHistory ? (
                <div className="text-xs text-muted-foreground animate-pulse">Cargando historial...</div>
              ) : clientHistory.length <= 1 ? (
                <div className="text-xs text-muted-foreground italic">No se registran otras compras para este cliente.</div>
              ) : (
                <div className="flex flex-col gap-2 max-h-44 overflow-y-auto pr-1">
                  {clientHistory.map((histSale) => {
                    const isCurrent = histSale.id === selectedSale.id;
                    const dateFormatted = format(new Date(histSale.date), "dd 'de' MMMM 'de' yyyy, hh:mm a", { locale: es });
                    return (
                      <button
                        key={histSale.id}
                        onClick={() => setSelectedSale(histSale)}
                        className={cn(
                          "w-full text-left px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-all tracking-tight cursor-pointer flex items-center justify-between",
                          isCurrent
                            ? "bg-primary/10 border-primary/40 text-primary"
                            : "bg-card border-border hover:border-primary/40 text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <span className="truncate font-semibold">{dateFormatted}</span>
                        <span className="font-bold text-right min-w-[75px] tabular-nums">{formatPrice(histSale.total)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Reusable Platform Pagination Footer */}
      {filteredSales.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs text-muted-foreground bg-card border border-border rounded-xl shadow-[var(--card-shadow)] font-sans">
          <span className="font-medium">{filteredSales.length} venta{filteredSales.length !== 1 ? 's' : ''} en total</span>
          <div className="flex items-center gap-4 sm:gap-6">
            {/* Rows per page selector */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Filas por página</span>
              <Select
                value={`${pageSize}`}
                onValueChange={(value) => {
                  setPageSize(Number(value));
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger size="sm" className="w-16 h-8 bg-card border-border text-foreground font-medium text-xs rounded-lg" id="rows-per-page">
                  <SelectValue placeholder={pageSize} />
                </SelectTrigger>
                <SelectContent side="top" className="bg-popover border-border text-popover-foreground">
                  {[5, 10, 20, 50].map((size) => (
                    <SelectItem key={size} value={`${size}`} className="text-xs">
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {/* Page info */}
            <span className="font-semibold text-foreground text-xs">Página {currentPage} de {totalPages}</span>
            {/* Nav buttons */}
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                className="size-8 p-0 rounded-lg"
                onClick={() => setCurrentPage(1)}
                disabled={currentPage === 1}
                title="Primera página"
              >
                <IconChevronsLeft size={15} />
              </Button>
              <Button
                variant="outline"
                className="size-8 p-0 rounded-lg"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                title="Anterior"
              >
                <IconChevronLeft size={15} />
              </Button>
              <Button
                variant="outline"
                className="size-8 p-0 rounded-lg"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                title="Siguiente"
              >
                <IconChevronRight size={15} />
              </Button>
              <Button
                variant="outline"
                className="size-8 p-0 rounded-lg"
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage === totalPages}
                title="Última página"
              >
                <IconChevronsRight size={15} />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default function Page() {
  const router = useRouter();
  const { formatPrice, currency, exchangeRate } = useCurrency();
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [salesDates, setSalesDates] = useState<string[]>([]);

  const salesDatesMap = React.useMemo(() => {
    return new Set(salesDates);
  }, [salesDates]);

  const isSalesDate = React.useCallback((date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const formatted = `${year}-${month}-${day}`;
    return salesDatesMap.has(formatted);
  }, [salesDatesMap]);

  useEffect(() => {
    const userStr = localStorage.getItem("user");
    if (userStr) {
      const user = JSON.parse(userStr);
      if (user.role === "syncropos") {
        router.replace("/dashboard/syncro/owners");
        return;
      }
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [selectedDate]);

  useEffect(() => {
    const onNubiChange = () => {
      void fetchStats();
    };
    window.addEventListener("nubi:data-changed", onNubiChange);
    return () => window.removeEventListener("nubi:data-changed", onNubiChange);
  });

  const fetchStats = async () => {
    const branchId = localStorage.getItem("currentBranchId") || "";
    const cacheKey = `dashboard-stats:${branchId || "all"}`;
    let hasCached = false;

    try {
      const [cached, pendingSales] = await Promise.all([
        readLocalCache<{ stats: any; salesDates: string[] }>(cacheKey),
        db.pendingSales.toArray(),
      ]);
      if (cached?.stats) {
        const extraTotal = pendingSales.reduce((acc, s) => {
          const itemsTotal = (s.data?.items || []).reduce((sum: number, it: any) => sum + Number(it.subtotal || 0), 0);
          return acc + (Number(s.data?.total || itemsTotal || 0));
        }, 0);
        setStats({
          ...cached.stats,
          revenue: Number(cached.stats.revenue || 0) + extraTotal,
          salesCount: Number(cached.stats.salesCount || 0) + pendingSales.length,
        });
        setSalesDates(cached.salesDates || []);
        setLoading(false);
        hasCached = true;
      }
    } catch {}

    if (!navigator.onLine) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const token = localStorage.getItem("token");
      const dateStr = selectedDate.toISOString();
      const [resStats, resDates] = await Promise.all([
        fetch(`${API}/dashboard/stats?date=${dateStr}${branchId ? `&branchId=${branchId}` : ""}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        }),
        fetch(`${API}/dashboard/sales-dates${branchId ? `?branchId=${branchId}` : ""}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        })
      ]);

      const nextStats = resStats.ok ? await resStats.json() : null;
      const nextDates = resDates.ok ? await resDates.json() : null;
      if (nextStats) setStats(nextStats);
      if (nextDates) setSalesDates(nextDates);
      if (nextStats || nextDates) {
        void saveLocalCache(cacheKey, {
          stats: nextStats ?? stats,
          salesDates: nextDates ?? salesDates,
        });
      }
    } catch {
      if (!hasCached) toast.error("Error al cargar estadísticas");
    } finally {
      window.clearTimeout(timer);
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="ui-page">
        <div className="ui-kpi-grid">
          {[1,2,3,4].map(i => <Skeleton key={i} className="h-40 rounded-xl" />)}
        </div>
        <Skeleton className="h-[400px] rounded-xl" />
      </div>
    );
  }

  return (
    <div className="ui-page font-sans">
      
      {/* Hero + Operational Dashboard Metrics (uniform hierarchy & 8pt rhythm across all themes) */}
      <div className="ui-kpi-grid">
        <Card className="group @container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
          <CardHeader>
            <CardDescription className="text-xs font-medium">Ingresos totales</CardDescription>
            <CardTitle className="ui-kpi-value text-primary mt-1">
              {formatPrice(stats?.revenue || 0)}
              {currency === "USD" && (
                <div className="text-xs text-muted-foreground font-medium mt-1.5">
                  Bs {((stats?.revenue || 0) * exchangeRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
                </div>
              )}
            </CardTitle>
            <CardAction>
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
                <IconCash size={18} />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-0">
            <RevenueSparkArtifact
              chartData={stats?.chartData}
              revenue={stats?.revenue || 0}
              goal={stats?.settings?.showSalesGoal ? Number(stats?.settings?.salesGoal || 0) : undefined}
              formatPrice={formatPrice}
            />
          </CardContent>
          <CardFooter className="flex-col items-start gap-1 text-xs">
            <div className="line-clamp-1 flex gap-2 font-semibold text-foreground">
              Actividad del negocio
            </div>
            <div className="text-muted-foreground">
              Ingresos brutos acumulados
            </div>
          </CardFooter>
        </Card>

        <Card className="group @container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
          <CardHeader>
            <CardDescription className="text-xs font-medium">Ventas (órdenes)</CardDescription>
            <CardTitle className="ui-kpi-value text-foreground mt-1">
              {stats?.salesCount}
            </CardTitle>
            <CardAction>
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <IconShoppingCart size={18} />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-0">
            <OrdersTrackArtifact
              chartData={stats?.chartData}
              salesCount={stats?.salesCount || 0}
            />
          </CardContent>
          <CardFooter className="flex-col items-start gap-1 text-xs">
            <div className="line-clamp-1 flex gap-2 font-semibold text-foreground">
              Procesamiento de órdenes
            </div>
            <div className="text-muted-foreground">
              Transacciones completadas
            </div>
          </CardFooter>
        </Card>

        <Card className="group @container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
          <CardHeader>
            <CardDescription className="text-xs font-medium">Total clientes</CardDescription>
            <CardTitle className="ui-kpi-value text-foreground mt-1">
              {stats?.clientsCount}
            </CardTitle>
            <CardAction>
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <IconUsers size={18} />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-0">
            <ClientsNodesArtifact clientsCount={stats?.clientsCount || 0} />
          </CardContent>
          <CardFooter className="flex-col items-start gap-1 text-xs">
            <div className="line-clamp-1 flex gap-2 font-semibold text-foreground">
              Base de datos de clientes
            </div>
            <div className="text-muted-foreground">
              Directorio actualizado
            </div>
          </CardFooter>
        </Card>

        <Card className="group @container/card bg-gradient-to-t from-primary/5 to-card shadow-xs">
          <CardHeader>
            <CardDescription className="text-xs font-medium">Productos en almacén</CardDescription>
            <CardTitle className="ui-kpi-value text-foreground mt-1">
              {stats?.productsCount}
            </CardTitle>
            <CardAction>
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <IconPackage size={18} />
              </span>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-0">
            <WarehouseBlocksArtifact productsCount={stats?.productsCount || 0} />
          </CardContent>
          <CardFooter className="flex-col items-start gap-1 text-xs">
            <div className="line-clamp-1 flex gap-2 font-semibold text-foreground">
              Monitoreo de stock activo
            </div>
            <div className="text-muted-foreground">
              Variantes registradas
            </div>
          </CardFooter>
        </Card>
      </div>

      {/* Syncro Growth Partner Section */}
      {(stats?.settings?.showSalesGoal || stats?.settings?.showNetMargin) && (
        <div>
          <div className="flex items-center gap-2 mb-4">
            <IconTarget size={18} className="text-primary" />
            <h2 className="ui-section-title">Métricas clave de tu negocio</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Sales Goal */}
            {stats?.settings?.showSalesGoal && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold flex items-center justify-between">
                    Meta de ventas del mes
                    <span className="text-xs font-mono text-primary bg-primary/10 px-2.5 py-0.5 rounded-full font-bold tabular-nums">
                      {Math.min(Math.round(((stats?.monthRevenue ?? stats?.revenue ?? 0) / (stats?.settings?.salesGoal || 10000)) * 100), 100)}%
                    </span>
                  </CardTitle>
                  <CardDescription className="text-xs">Progreso hacia el objetivo de {formatPrice(stats?.settings?.salesGoal || 10000)}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Progress value={Math.min(((stats?.monthRevenue ?? stats?.revenue ?? 0) / (stats?.settings?.salesGoal || 10000)) * 100, 100)} className="h-2 bg-primary/10" indicatorColor="bg-primary" />
                  <div className="flex justify-between text-xs font-medium tabular-nums">
                    <span className="text-muted-foreground">{formatPrice(stats?.monthRevenue ?? stats?.revenue ?? 0)}</span>
                    <span className="text-primary font-bold">{formatPrice(stats?.settings?.salesGoal || 10000)}</span>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Net Margin & Real Profit */}
            {stats?.settings?.showNetMargin && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold flex items-center justify-between">
                    Margen y ganancia real (neto)
                    <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full font-bold tabular-nums">
                      {stats?.netMarginPercentage !== undefined ? `${stats.netMarginPercentage.toFixed(1)}%` : "0.0%"}
                    </span>
                  </CardTitle>
                  <CardDescription className="text-xs">Deduciendo costo de mercancía y egresos del negocio</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground font-medium">Valor neto estimado</span>
                    <span className="ui-kpi-value text-foreground">
                      {formatPrice(stats?.netProfit || 0)}
                    </span>
                    {currency === "USD" && (
                      <div className="text-xs text-muted-foreground font-medium mt-0.5">
                        Bs {((stats?.netProfit || 0) * exchangeRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
                      </div>
                    )}
                  </div>
                  {/* Subtle bar to visualize net margin ratio */}
                  <div className="h-1.5 w-full bg-emerald-500/10 rounded-full overflow-hidden">
                    <div 
                      className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${Math.min(Math.max((stats?.netMarginPercentage || 0), 0), 100)}%` }}
                    />
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}

      <div>
        <ChartAreaInteractive data={stats?.chartData} />
      </div>
      
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Ventas del día
            </h2>
          </div>

          {/* Reusable Style Popover Calendar Date Picker */}
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className="w-[260px] justify-start text-left font-medium h-10 bg-card text-foreground text-xs rounded-xl hover:bg-accent transition-colors gap-2.5 group"
              >
                <IconCalendar size={15} className="text-primary" />
                <span className="flex-1 capitalize">
                  {selectedDate ? (
                    format(selectedDate, "eeee, dd 'de' MMMM", { locale: es })
                  ) : (
                    "Seleccionar día"
                  )}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent 
              className="w-auto p-0 border border-border bg-popover rounded-2xl overflow-hidden shadow-[0_18px_40px_-20px_rgba(26,24,21,0.25)] animate-in fade-in-50 zoom-in-95 duration-200" 
              align="end"
              sideOffset={8}
            >
              <Calendar
                mode="single"
                locale={es}
                selected={selectedDate}
                onSelect={(date) => date && setSelectedDate(date)}
                initialFocus
                className="bg-transparent font-sans p-4"
                modifiers={{
                  hasSales: isSalesDate
                }}
                modifiersClassNames={{
                  hasSales: "relative after:absolute after:bottom-[3px] after:left-1/2 after:-translate-x-1/2 after:size-1.5 after:rounded-full after:bg-emerald-500 after:shadow-[0_0_8px_rgba(16,185,129,0.8)] after:transition-all after:duration-200 aria-selected:after:bg-white aria-selected:after:shadow-[0_0_8px_rgba(255,255,255,0.8)] hover:after:scale-110"
                }}
              />
            </PopoverContent>
          </Popover>
        </div>
        <RecentSalesTable sales={stats?.recentSales || []} />
      </div>
    </div>
  );
}
