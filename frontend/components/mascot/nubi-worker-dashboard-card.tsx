"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  IconBrandWhatsapp,
  IconCheck,
  IconClock,
  IconCopy,
  IconLoader2,
  IconSparkles,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { useMascotSettings } from "@/lib/mascot";
import { SyncroAvatar } from "@/components/syncro-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export type WorkerDraft = {
  clientId: string;
  clientName: string;
  phone: string;
  debtUsd: number;
  message: string;
  createdAt: string;
};

export type WorkerActivityItem = {
  id: string;
  action: string;
  label: string;
  createdAt: string;
};

export type NubiWorkerTelemetry = {
  monthTotalTasks?: number;
  workReport?: {
    monthTotalTasks: number;
    todayTasks: number;
    sales: number;
    expensesAndIncome: number;
    inventoryAndProducts: number;
    clientsAndCredits: number;
    bcvAndOps: number;
    supportBridges: number;
    estimatedMinutesSaved: number;
  };
  recentActivity?: WorkerActivityItem[];
  worker?: {
    lastRunAt: string | null;
    lastSummary?: string | null;
    reconciledTotal: number;
    crmSentTotal: number;
    bcvSyncedTotal: number;
    checksTotal?: number;
    pendingDrafts: WorkerDraft[];
  } | null;
};

export function buildWaLink(phone: string, message: string): string {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = `58${digits.slice(1)}`;
  } else if (digits.length === 10 && (digits.startsWith("4") || digits.startsWith("2"))) {
    digits = `58${digits}`;
  }
  const encoded = encodeURIComponent(message);
  if (typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://web.whatsapp.com/send?phone=${digits}&text=${encoded}`;
}

export function openWaDirectChat(phone: string, message: string) {
  const win = window.open(buildWaLink(phone, message), "syncro-whatsapp-web");
  if (win) {
    try { win.opener = null; } catch { /* cross-origin */ }
    win.focus?.();
  }
}

function formatShortTime(iso?: string | null) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function NubiWorkerDashboardCard() {
  const settings = useMascotSettings();
  const [data, setData] = useState<NubiWorkerTelemetry | null>(null);
  const [running, setRunning] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch("/ai-agent/raas-usage");
      if (res.ok) setData(await res.json());
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void load();
    const onUpdated = () => void load();
    window.addEventListener("nubi-worker:updated", onUpdated);
    const id = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 60_000);
    return () => {
      window.removeEventListener("nubi-worker:updated", onUpdated);
      window.clearInterval(id);
    };
  }, [load]);

  if (settings?.armEnabled === false || !data) return null;

  const name = settings?.name || "Nubi";
  const wr = data.workReport;
  const worker = data.worker;
  const activity = data.recentActivity || [];
  const drafts = worker?.pendingDrafts || [];

  const handleRunNow = async () => {
    if (running) return;
    setRunning(true);
    try {
      const res = await apiFetch("/ai-agent/worker/run-now", { method: "POST" });
      if (!res.ok) {
        toast.error("No se pudo ejecutar la rutina de Nubi");
        return;
      }
      const resData = await res.json();
      await load();
      window.dispatchEvent(new Event("nubi-worker:updated"));
      toast.success(resData?.summary || "Rutina autónoma completada");
    } catch {
      toast.error("Error de conexión al ejecutar rutina");
    } finally {
      setRunning(false);
    }
  };

  const handleResolveDraft = async (clientId: string, outcome: "sent" | "dismissed") => {
    setResolvingId(clientId);
    try {
      const res = await apiFetch("/ai-agent/worker/resolve-draft", {
        method: "POST",
        body: JSON.stringify({ clientId, outcome }),
      });
      if (res.ok) {
        await load();
        window.dispatchEvent(new Event("nubi-worker:updated"));
        toast.success(outcome === "sent" ? "Cobro registrado en el reporte de Nubi" : "Borrador descartado");
      }
    } catch {
      toast.error("No se pudo actualizar el borrador");
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <Card className="border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.04] via-card to-card shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-background/80 ring-1 ring-emerald-500/25">
              <SyncroAvatar size={34} orbState={running ? "working" : null} title={name} />
              <span className="absolute -bottom-0.5 -right-0.5 flex size-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
              </span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-sm font-semibold">{name} · Empleado Digital Autónomo</CardTitle>
                <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                  Trabajando cada 15 min
                </Badge>
              </div>
              <CardDescription className="text-xs">
                {worker?.lastSummary
                  ? worker.lastSummary
                  : "Concilia contabilidad, vigila tasa BCV, stock y prepara cobros por WhatsApp sin interrumpir la caja."}
              </CardDescription>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {worker?.lastRunAt && (
              <span className="hidden items-center gap-1 text-[11px] text-muted-foreground sm:inline-flex">
                <IconClock size={12} />
                {formatShortTime(worker.lastRunAt)}
              </span>
            )}
            <Button type="button" size="sm" variant="outline" disabled={running} onClick={() => void handleRunNow()}>
              {running ? <IconLoader2 size={14} className="animate-spin" /> : <IconSparkles size={14} className="text-emerald-600" />}
              {running ? "Trabajando..." : "Ejecutar rutina ahora"}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border bg-background/60 px-3 py-2">
            <p className="text-[11px] text-muted-foreground">Tareas hoy / mes</p>
            <p className="text-lg font-bold tabular-nums text-emerald-600">
              {wr?.todayTasks ?? 0}{" "}
              <span className="text-xs font-normal text-muted-foreground">/ {wr?.monthTotalTasks ?? 0}</span>
            </p>
          </div>
          <div className="rounded-xl border bg-background/60 px-3 py-2">
            <p className="text-[11px] text-muted-foreground">Cobros WhatsApp</p>
            <p className="text-lg font-bold tabular-nums">
              {worker?.crmSentTotal ?? 0}{" "}
              {drafts.length > 0 && (
                <span className="text-xs font-medium text-amber-600">+{drafts.length} listos</span>
              )}
            </p>
          </div>
          <div className="rounded-xl border bg-background/60 px-3 py-2">
            <p className="text-[11px] text-muted-foreground">Conciliación y BCV</p>
            <p className="text-lg font-bold tabular-nums">
              {(worker?.reconciledTotal ?? 0) + (worker?.checksTotal ?? 0) + (worker?.bcvSyncedTotal ?? 0)}
            </p>
          </div>
          <div className="rounded-xl border bg-background/60 px-3 py-2">
            <p className="text-[11px] text-muted-foreground">Tiempo ahorrado (mes)</p>
            <p className="text-lg font-bold tabular-nums text-primary">~{wr?.estimatedMinutesSaved ?? 0} min</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="rounded-xl border bg-background/50 p-3">
            <p className="mb-2 text-xs font-semibold text-foreground">Últimas acciones de {name}</p>
            {activity.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Aún sin acciones registradas hoy. Pulsa &ldquo;Ejecutar rutina ahora&rdquo; para ver su primera revisión.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {activity.slice(0, 4).map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-2 text-xs">
                    <span className="line-clamp-1 text-foreground/90">{item.label}</span>
                    <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
                      {formatShortTime(item.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border bg-background/50 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">Cobranza WhatsApp lista para enviar</p>
              {drafts.length > 0 && (
                <span className="text-[11px] font-medium text-amber-600">{drafts.length} pendiente(s)</span>
              )}
            </div>
            {drafts.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Al día: no hay deudas vencidas en cola (o ya se enviaron automáticamente).
              </p>
            ) : (
              <div className="max-h-36 space-y-2 overflow-y-auto pr-1">
                {drafts.slice(0, 4).map((d) => (
                  <div key={d.clientId} className="flex items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {d.clientName}{" "}
                        <span className="font-semibold tabular-nums text-amber-600">${Number(d.debtUsd || 0).toFixed(2)}</span>
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">{d.phone}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[11px] text-emerald-700 hover:text-emerald-800 dark:text-emerald-400"
                        onClick={() => openWaDirectChat(d.phone, d.message)}
                      >
                        <IconBrandWhatsapp size={13} />
                        Enviar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0"
                        title="Copiar mensaje"
                        onClick={() => {
                          void navigator.clipboard?.writeText(d.message);
                          toast.success("Mensaje copiado");
                        }}
                      >
                        <IconCopy size={13} />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-emerald-600"
                        title="Marcar enviado"
                        disabled={resolvingId === d.clientId}
                        onClick={() => void handleResolveDraft(d.clientId, "sent")}
                      >
                        <IconCheck size={14} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
