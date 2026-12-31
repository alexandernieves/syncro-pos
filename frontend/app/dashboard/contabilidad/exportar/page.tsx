"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  IconArrowLeft,
  IconCheck,
  IconDownload,
  IconFileSpreadsheet,
  IconHistory,
  IconLoader2,
  IconLock,
  IconLockOpen,
  IconPrinter,
  IconRefresh,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { enqueueOfflineAction, readLocalCache, saveLocalCache } from "@/lib/db";
import { useCurrency } from "@/context/CurrencyContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const MONTH_NAMES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

function csvEscape(val: unknown): string {
  const s = String(val ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]) {
  const bom = "\uFEFF";
  const lines = [headers.map(csvEscape).join(","), ...rows.map((r) => r.map(csvEscape).join(","))];
  const blob = new Blob([bom + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function FiscalCenterPage() {
  const { exchangeRate, eurExchangeRate, bcvDate } = useCurrency();
  const [periods, setPeriods] = useState<any[]>([]);
  const [exportData, setExportData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const now = new Date();
  const [startDate, setStartDate] = useState(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`,
  );
  const [endDate, setEndDate] = useState(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
      new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(),
    ).padStart(2, "0")}`,
  );

  // Close / Reopen Modal
  const [modalPeriod, setModalPeriod] = useState<{ action: "close" | "reopen"; item: any } | null>(null);
  const [modalText, setModalText] = useState("");
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const periodsKey = "fiscal-periods";
    const exportKey = `fiscal-export:${startDate}:${endDate}`;

    const [cachedPeriods, cachedExport] = await Promise.all([
      readLocalCache<any[]>(periodsKey),
      readLocalCache<any>(exportKey),
    ]);
    if (cachedPeriods) setPeriods(cachedPeriods);
    if (cachedExport) setExportData(cachedExport);

    if (!navigator.onLine) {
      setLoading(false);
      return;
    }

    try {
      const token = localStorage.getItem("token");
      const headers = { Authorization: `Bearer ${token}` };
      const [pRes, eRes] = await Promise.all([
        fetch(`${API_URL}/accounting/periods`, { headers }),
        fetch(
          `${API_URL}/accounting/export?startDate=${encodeURIComponent(`${startDate}T00:00:00.000Z`)}&endDate=${encodeURIComponent(`${endDate}T23:59:59.999Z`)}`,
          { headers },
        ),
      ]);
      if (pRes.ok) {
        const pJson = await pRes.json();
        setPeriods(pJson);
        await saveLocalCache(periodsKey, pJson);
      }
      if (eRes.ok) {
        const eJson = await eRes.json();
        setExportData(eJson);
        await saveLocalCache(exportKey, eJson);
      }
    } catch {
      if (!cachedPeriods && !silent) toast.error("No se pudieron cargar los datos fiscales");
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleConfirmPeriodAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalPeriod) return;
    if (modalPeriod.action === "reopen" && !modalText.trim()) {
      return toast.error("Escribe el motivo por el que reabres este mes");
    }
    setSaving(true);
    const { action, item } = modalPeriod;
    const path = action === "close" ? "/accounting/periods/close" : "/accounting/periods/reopen";
    const body =
      action === "close"
        ? { year: item.year, month: item.month, notes: modalText.trim() || undefined }
        : { year: item.year, month: item.month, reason: modalText.trim() };

    try {
      if (!navigator.onLine) {
        await enqueueOfflineAction("GENERIC_REQUEST", { path, method: "POST", body });
        toast.success("Acción guardada offline · se aplicará al volver el internet");
        setModalPeriod(null);
        return;
      }
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Error al actualizar período");
      toast.success(action === "close" ? `Mes ${item.periodKey} cerrado para auditoría` : `Mes ${item.periodKey} reabierto`);
      setModalPeriod(null);
      setModalText("");
      await loadAll(true);
    } catch (err: any) {
      toast.error(err.message || "No se pudo completar");
    } finally {
      setSaving(false);
    }
  };

  const handleExportSalesCsv = () => {
    const rows = exportData?.libroVentas || [];
    if (!rows.length) return toast.info("No hay ventas en ese rango");
    downloadCsv(
      `libro-ventas-${startDate}-al-${endDate}.csv`,
      [
        "Fecha",
        "Ticket",
        "Sucursal",
        "Cliente",
        "Cédula / RIF",
        "Base Neta (USD)",
        "IVA (USD)",
        "IGTF (USD)",
        "Total (USD)",
        "Tasa BCV Día",
        "Base (Bs)",
        "IVA (Bs)",
        "IGTF (Bs)",
        "Total (Bs)",
        "Métodos",
        "Referencias",
      ],
      rows.map((r: any) => [
        new Date(r.date).toLocaleString("es-VE"),
        r.ticket,
        r.branch,
        r.clientName,
        r.clientDocument,
        r.subtotalUsd.toFixed(2),
        r.taxUsd.toFixed(2),
        r.igtfUsd.toFixed(2),
        r.totalUsd.toFixed(2),
        r.bcvRate.toFixed(2),
        r.subtotalBs.toFixed(2),
        r.taxBs.toFixed(2),
        r.igtfBs.toFixed(2),
        r.totalBs.toFixed(2),
        r.methods,
        r.references,
      ]),
    );
    toast.success("Libro de Ventas descargado");
  };

  const handleExportPurchasesCsv = () => {
    const rows = exportData?.libroComprasGastos || [];
    if (!rows.length) return toast.info("No hay compras ni gastos en ese rango");
    downloadCsv(
      `libro-compras-gastos-${startDate}-al-${endDate}.csv`,
      [
        "Fecha",
        "Tipo",
        "Nº Documento / Factura",
        "Nº Control",
        "Proveedor / Responsable",
        "RIF",
        "Categoría",
        "Descripción",
        "Monto (USD)",
        "Moneda",
        "Monto Moneda",
        "Enlace Comprobante",
      ],
      rows.map((r: any) => [
        new Date(r.date).toLocaleString("es-VE"),
        r.kind,
        r.documentNumber,
        r.controlNumber,
        r.thirdParty,
        r.thirdPartyTaxId,
        r.category,
        r.description,
        Number(r.amountUsd || 0).toFixed(2),
        r.currency,
        Number(r.amountCurrency || 0).toFixed(2),
        r.receiptUrl || "",
      ]),
    );
    toast.success("Libro de Compras y Gastos descargado");
  };

  const handleExportShiftsCsv = () => {
    const rows = exportData?.resumenTurnos || [];
    if (!rows.length) return toast.info("No hay turnos cerrados en ese rango");
    downloadCsv(
      `cierres-turno-${startDate}-al-${endDate}.csv`,
      ["Cajero", "Sucursal", "Apertura", "Cierre", "Base Inicial (USD)", "Esperado (USD)", "Contado (USD)", "Diferencia (USD)"],
      rows.map((r: any) => [
        r.cashier,
        r.branch,
        new Date(r.openedAt).toLocaleString("es-VE"),
        r.closedAt ? new Date(r.closedAt).toLocaleString("es-VE") : "",
        r.openingUsd.toFixed(2),
        r.expectedUsd.toFixed(2),
        r.countedUsd.toFixed(2),
        r.differenceUsd.toFixed(2),
      ]),
    );
    toast.success("Resumen de cierres descargado");
  };

  const salesCount = exportData?.libroVentas?.length || 0;
  const purchasesCount = exportData?.libroComprasGastos?.length || 0;
  const shiftsCount = exportData?.resumenTurnos?.length || 0;

  return (
    <div className="flex flex-1 flex-col gap-6 p-4 md:p-6 max-w-7xl w-full mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild className="rounded-xl">
            <Link href="/dashboard/contabilidad">
              <IconArrowLeft size={18} />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <IconFileSpreadsheet size={24} className="text-primary" />
              Centro fiscal, cierres y tasas
            </h1>
            <p className="text-sm text-muted-foreground">
              Cierra meses contables para auditoría y entrega a tu contador los libros listos en 1 clic.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild className="gap-1.5 rounded-xl">
            <Link href="/dashboard/contabilidad/tasas">
              <IconHistory size={16} /> Histórico tasa BCV
            </Link>
          </Button>
          <Button variant="outline" size="sm" onClick={() => loadAll()} className="gap-1.5 rounded-xl">
            <IconRefresh size={15} /> Actualizar
          </Button>
        </div>
      </div>

      {/* Live BCV Rates Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 no-print">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Dólar BCV vigente</CardDescription>
            <CardTitle className="text-2xl font-black tabular-nums">
              Bs {Number(exchangeRate || 1).toLocaleString("es-VE", { minimumFractionDigits: 2 })}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Fecha valor: {bcvDate || "Sincronizado"}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Euro BCV vigente</CardDescription>
            <CardTitle className="text-2xl font-black tabular-nums">
              Bs {Number(eurExchangeRate || 1).toLocaleString("es-VE", { minimumFractionDigits: 2 })}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Se guarda automáticamente en cada venta
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Paquete listo del rango</CardDescription>
            <CardTitle className="text-lg font-bold">
              {salesCount} ventas · {purchasesCount} compras/gastos
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {shiftsCount} cierres de caja en el rango
          </CardContent>
        </Card>
      </div>

      {/* Export Package Card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Exportar paquete para el contador (Excel / CSV y PDF)</CardTitle>
          <CardDescription>
            Selecciona el rango de fechas que pide tu contador o revisor fiscal y descarga sus libros con tasa BCV histórica y soportes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-end gap-3 no-print">
            <div className="space-y-1">
              <Label className="text-xs">Desde</Label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-[160px]" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Hasta</Label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-[160px]" />
            </div>
            <Button variant="outline" size="sm" onClick={() => loadAll()} className="h-9 rounded-xl">
              Aplicar fechas
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
            <Button variant="outline" className="h-auto py-3 px-4 justify-start gap-3 rounded-xl" onClick={handleExportSalesCsv} disabled={loading}>
              <IconDownload size={18} className="text-emerald-600 shrink-0" />
              <div className="text-left">
                <p className="font-semibold text-xs">Libro de Ventas (CSV)</p>
                <p className="text-[11px] text-muted-foreground">{salesCount} ventas con IVA, IGTF y BCV</p>
              </div>
            </Button>

            <Button variant="outline" className="h-auto py-3 px-4 justify-start gap-3 rounded-xl" onClick={handleExportPurchasesCsv} disabled={loading}>
              <IconDownload size={18} className="text-blue-600 shrink-0" />
              <div className="text-left">
                <p className="font-semibold text-xs">Compras y Gastos (CSV)</p>
                <p className="text-[11px] text-muted-foreground">{purchasesCount} registros con factura y fotos</p>
              </div>
            </Button>

            <Button variant="outline" className="h-auto py-3 px-4 justify-start gap-3 rounded-xl" onClick={handleExportShiftsCsv} disabled={loading}>
              <IconDownload size={18} className="text-purple-600 shrink-0" />
              <div className="text-left">
                <p className="font-semibold text-xs">Turnos y Arqueos (CSV)</p>
                <p className="text-[11px] text-muted-foreground">{shiftsCount} cierres de caja detallados</p>
              </div>
            </Button>

            <Button variant="default" className="h-auto py-3 px-4 justify-start gap-3 rounded-xl" onClick={() => window.print()}>
              <IconPrinter size={18} className="shrink-0" />
              <div className="text-left">
                <p className="font-semibold text-xs">Resumen Fiscal PDF</p>
                <p className="text-[11px] opacity-80">Imprimir o guardar como PDF</p>
              </div>
            </Button>
          </div>

          {exportData?.statements && (
            <div className="rounded-xl border p-4 bg-muted/20 text-xs grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <p className="text-muted-foreground">Ventas netas del rango</p>
                <p className="text-base font-bold text-emerald-600">${Number(exportData.statements.incomeStatement.netRevenue || 0).toFixed(2)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">IVA + IGTF cobrado</p>
                <p className="text-base font-bold">${Number(exportData.statements.incomeStatement.salesTax || 0).toFixed(2)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Gastos operativos</p>
                <p className="text-base font-bold text-rose-600">${Number(exportData.statements.incomeStatement.operatingExpenses.total || 0).toFixed(2)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Utilidad neta operativa</p>
                <p className="text-base font-bold text-primary">${Number(exportData.statements.incomeStatement.netProfit || 0).toFixed(2)}</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Monthly Close Periods */}
      <Card className="no-print">
        <CardHeader>
          <CardTitle className="text-base">Cierres mensuales de período (Bloqueo contable)</CardTitle>
          <CardDescription>
            Cuando el contador revise un mes y declares impuestos, ciérralo aquí para impedir modificaciones o anulaciones retroactivas en ese mes.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading && periods.length === 0 ? (
            <div className="py-12 flex justify-center"><IconLoader2 className="animate-spin text-primary" size={26} /></div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {periods.map((p) => {
                const isClosed = p.status === "CLOSED";
                return (
                  <div
                    key={p.periodKey}
                    className={`rounded-xl border p-4 flex items-center justify-between gap-3 ${isClosed ? "bg-muted/30 border-emerald-500/30" : ""}`}
                  >
                    <div>
                      <p className="font-bold text-sm">
                        {MONTH_NAMES[p.month - 1]} {p.year}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1">
                        {isClosed ? (
                          <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-600 text-[10px] gap-1">
                            <IconLock size={11} /> Cerrado · {p.periodKey}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] gap-1">
                            <IconCheck size={11} /> Abierto · {p.periodKey}
                          </Badge>
                        )}
                      </div>
                      {isClosed && p.closedByName && (
                        <p className="text-[11px] text-muted-foreground mt-1">
                          Por {p.closedByName}
                        </p>
                      )}
                    </div>

                    {isClosed ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 gap-1 text-xs"
                        onClick={() => {
                          setModalPeriod({ action: "reopen", item: p });
                          setModalText("");
                        }}
                      >
                        <IconLockOpen size={14} /> Reabrir
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1 text-xs rounded-lg"
                        onClick={() => {
                          setModalPeriod({ action: "close", item: p });
                          setModalText("");
                        }}
                      >
                        <IconLock size={14} /> Cerrar mes
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Close / Reopen Confirm Dialog */}
      <Dialog open={!!modalPeriod} onOpenChange={(o) => !o && setModalPeriod(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>
              {modalPeriod?.action === "close"
                ? `Cerrar período ${modalPeriod.item.periodKey}`
                : `Reabrir período ${modalPeriod?.item.periodKey}`}
            </DialogTitle>
            <DialogDescription>
              {modalPeriod?.action === "close"
                ? "Congela ingresos, egresos, transferencias y pagos de este mes y guarda una foto contable definitiva."
                : "Solo reabre un mes si el contador necesita corregir algo. Quedará registrado el motivo."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmPeriodAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label>{modalPeriod?.action === "close" ? "Nota de cierre (opcional)" : "Motivo de reapertura (obligatorio)"}</Label>
              <Input
                placeholder={modalPeriod?.action === "close" ? "Ej. Declaración IVA enviada" : "Ej. Ajuste factura proveedor"}
                value={modalText}
                onChange={(e) => setModalText(e.target.value)}
                required={modalPeriod?.action === "reopen"}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setModalPeriod(null)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <IconLoader2 className="animate-spin mr-1.5" size={16} /> : null}
                Confirmar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
