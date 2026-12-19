"use client";

import React, { useCallback, useEffect, useState } from "react";
import { API_URL } from "@/lib/constants";
import { useCurrency } from "@/context/CurrencyContext";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  IconRefresh,
  IconHistory,
  IconTrendingUp,
  IconTrendingDown,
  IconMinus,
  IconRobot,
  IconHandClick,
  IconCheck,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type RateHistoryRow = {
  id: string;
  rateUsd: number;
  rateEur: number;
  rateCop: number | null;
  bcvDate: string;
  source: string;
  trigger: string;
  detectedAt: string;
};

type RateHistoryResponse = {
  autoSyncIntervalMinutes: number;
  current: {
    rateUsd: number;
    rateEur: number;
    bcvDate: string | null;
    rateDashboardUsd: number;
    rateDashboardEur: number;
    bcvDateDashboard: string | null;
    rateCop: number;
    copDate: string | null;
  } | null;
  history: RateHistoryRow[];
};

const fmtRate = (n: number, decimals = 4) =>
  n.toLocaleString("es-VE", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const fmtDetectedAt = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("es-VE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export default function ExchangeRateHistoryPage() {
  const { syncBcvDashboard, exchangeRate, eurExchangeRate, bcvDate } = useCurrency();
  const [data, setData] = useState<RateHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const loadHistory = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const token = localStorage.getItem("token");
      if (!token) return;
      const res = await fetch(`${API_URL}/settings/bcv-history?limit=100&t=${Date.now()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setData(await res.json());
      } else if (!silent) {
        toast.error("No se pudo cargar el histórico de tasas");
      }
    } catch {
      if (!silent) toast.error("Error de conexión al cargar el histórico");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const ok = await syncBcvDashboard();
      if (ok) {
        toast.success("Tasa BCV sincronizada en Dashboard y Punto de venta");
        await loadHistory(true);
      } else {
        toast.error("No se pudo obtener la tasa oficial");
      }
    } catch {
      toast.error("Error de conexión con el servidor");
    } finally {
      setSyncing(false);
    }
  };

  const currentUsd = data?.current?.rateUsd || exchangeRate;
  const currentEur = data?.current?.rateEur || eurExchangeRate;
  const currentBcvDate = data?.current?.bcvDate || bcvDate || "No disponible";
  const rows = data?.history ?? [];

  return (
    <div className="flex flex-1 flex-col gap-6 p-4 md:p-6 max-w-6xl w-full mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <IconHistory size={24} className="text-primary" />
            Histórico de tasa BCV
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            El sistema consulta la página oficial del BCV cada {data?.autoSyncIntervalMinutes ?? 10} minutos. Cuando detecta un cambio, actualiza el Dashboard y el Punto de venta y lo registra aquí automáticamente.
          </p>
        </div>

        <Button
          onClick={handleManualSync}
          disabled={syncing}
          className="gap-2 shrink-0"
        >
          <IconRefresh size={16} className={cn(syncing && "animate-spin")} />
          {syncing ? "Consultando BCV..." : "Actualizar ahora"}
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Dólar BCV vigente (USD)</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {loading ? <Skeleton className="h-8 w-32" /> : `Bs ${fmtRate(currentUsd)}`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Fecha valor: <span className="font-semibold text-foreground">{currentBcvDate}</span>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Euro BCV vigente (EUR)</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {loading ? <Skeleton className="h-8 w-32" /> : `Bs ${fmtRate(currentEur)}`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Sincronizado en Dashboard y Punto de venta
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Detección automática</CardDescription>
            <CardTitle className="text-lg flex items-center gap-2">
              <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 gap-1">
                <IconCheck size={13} /> Activa · cada {data?.autoSyncIntervalMinutes ?? 10} min
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {rows.length > 0
                ? `${rows.length} cambio${rows.length === 1 ? "" : "s"} registrado${rows.length === 1 ? "" : "s"}`
                : "Sin cambios registrados todavía"}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Registro de cambios detectados</CardTitle>
          <CardDescription>
            Cada fila representa una nueva tasa o fecha valor publicada y aplicada al sistema.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <IconHistory size={32} className="text-muted-foreground/50 mb-2" />
              <p className="text-sm font-medium">Aún no hay registros en el histórico</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-md">
                El próximo ciclo automático o un clic en &ldquo;Actualizar ahora&rdquo; guardará el primer registro aquí.
              </p>
            </div>
          ) : (
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha valor BCV</TableHead>
                    <TableHead className="text-right">USD (Bs)</TableHead>
                    <TableHead className="text-right">Variación</TableHead>
                    <TableHead className="text-right">EUR (Bs)</TableHead>
                    <TableHead className="text-right">TRM (COP)</TableHead>
                    <TableHead>Origen / Modo</TableHead>
                    <TableHead className="text-right">Detectado el</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row, idx) => {
                    const prev = rows[idx + 1];
                    const diff = prev ? row.rateUsd - prev.rateUsd : 0;
                    const pct = prev && prev.rateUsd > 0 ? (diff / prev.rateUsd) * 100 : 0;
                    const isUp = diff > 0.0001;
                    const isDown = diff < -0.0001;

                    return (
                      <TableRow key={row.id}>
                        <TableCell className="font-medium">{row.bcvDate}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          Bs {fmtRate(row.rateUsd)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs">
                          {!prev ? (
                            <span className="text-muted-foreground">—</span>
                          ) : isUp ? (
                            <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-medium">
                              <IconTrendingUp size={13} /> +{fmtRate(diff, 2)} ({pct.toFixed(2)}%)
                            </span>
                          ) : isDown ? (
                            <span className="inline-flex items-center gap-0.5 text-red-600 dark:text-red-400 font-medium">
                              <IconTrendingDown size={13} /> {fmtRate(diff, 2)} ({pct.toFixed(2)}%)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                              <IconMinus size={13} /> Sin cambio
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.rateEur > 1 ? `Bs ${fmtRate(row.rateEur)}` : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">
                          {row.rateCop && row.rateCop > 0 ? `${fmtRate(row.rateCop, 2)}` : "—"}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Badge variant={row.source === "BCV" ? "default" : "secondary"} className="text-[10px]">
                              {row.source === "BCV" ? "BCV oficial" : "Respaldo API"}
                            </Badge>
                            <Badge variant="outline" className="text-[10px] gap-1">
                              {row.trigger === "MANUAL" ? (
                                <>
                                  <IconHandClick size={11} /> Manual
                                </>
                              ) : (
                                <>
                                  <IconRobot size={11} /> Automático
                                </>
                              )}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                          {fmtDetectedAt(row.detectedAt)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
