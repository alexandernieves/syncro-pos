"use client";

import React, { useMemo, useState } from "react";
import { cn } from "@/lib/utils";

type ChartPoint = {
  date?: string;
  revenue?: number;
  orders?: number;
};

const shortDay = (iso?: string) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("es-VE", { day: "numeric", month: "short" });
  } catch {
    return "";
  }
};

/** 1. Ingresos totales: columnas reactivas al histórico de ingresos con hover por día */
export function RevenueSparkArtifact({
  chartData = [],
  revenue = 0,
  goal,
  formatPrice,
}: {
  chartData?: ChartPoint[];
  revenue?: number;
  goal?: number;
  formatPrice: (n: number) => string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const bars = useMemo(() => {
    const slice = (chartData || []).slice(-12);
    if (slice.length === 0) {
      return Array.from({ length: 10 }, (_, i) => ({
        date: "",
        value: i === 9 && revenue > 0 ? revenue : 0,
      }));
    }
    return slice.map((d) => ({
      date: d.date || "",
      value: Math.max(0, Number(d.revenue || 0)),
    }));
  }, [chartData, revenue]);

  const maxVal = Math.max(...bars.map((b) => b.value), 1);
  const activeBar = hoverIdx !== null ? bars[hoverIdx] : null;
  const goalPct = goal && goal > 0 ? Math.min(100, Math.round((revenue / goal) * 100)) : null;

  return (
    <div className="space-y-1.5 select-none">
      <div className="flex h-10 items-end gap-1 rounded-lg bg-muted/35 px-2 py-1.5 border border-border/50">
        {bars.map((b, i) => {
          const isLast = i === bars.length - 1;
          const isHovered = hoverIdx === i;
          const pct = b.value <= 0 ? 12 : Math.max(18, Math.round((b.value / maxVal) * 100));
          return (
            <button
              key={`${b.date}-${i}`}
              type="button"
              tabIndex={-1}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              aria-label={b.date ? `${shortDay(b.date)}: ${formatPrice(b.value)}` : undefined}
              className="group/bar flex h-full flex-1 items-end focus:outline-none"
            >
              <span
                style={{ height: `${pct}%` }}
                className={cn(
                  "w-full rounded-[3px] transition-all duration-200",
                  isHovered
                    ? "bg-primary scale-y-105"
                    : isLast && b.value > 0
                      ? "bg-primary/85 group-hover:bg-primary"
                      : b.value > 0
                        ? "bg-primary/35 group-hover:bg-primary/55"
                        : "bg-border/70",
                )}
              />
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums h-4">
        <span className="truncate">
          {activeBar
            ? `${activeBar.date ? `${shortDay(activeBar.date)} · ` : ""}${formatPrice(activeBar.value)}`
            : revenue > 0
              ? `Últimos ${bars.length} días`
              : "Sin ingresos en el rango"}
        </span>
        {goalPct !== null && (
          <span className="font-semibold text-primary shrink-0">{goalPct}% meta</span>
        )}
      </div>
    </div>
  );
}

/** 2. Ventas (órdenes): riel de ritmo diario con marcador móvil proporcional al flujo */
export function OrdersTrackArtifact({
  chartData = [],
  salesCount = 0,
}: {
  chartData?: ChartPoint[];
  salesCount?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const days = useMemo(() => {
    const slice = (chartData || []).slice(-10);
    if (slice.length === 0) {
      return Array.from({ length: 8 }, (_, i) => ({
        date: "",
        orders: i === 7 && salesCount > 0 ? salesCount : 0,
      }));
    }
    return slice.map((d) => ({
      date: d.date || "",
      orders: Math.max(0, Number(d.orders || 0)),
    }));
  }, [chartData, salesCount]);

  const maxOrders = Math.max(...days.map((d) => d.orders), 1);
  const latestOrders = days[days.length - 1]?.orders ?? 0;
  const activeDay = hoverIdx !== null ? days[hoverIdx] : null;
  const trackRatio = salesCount <= 0 ? 0 : Math.min(100, Math.max(10, Math.round((Math.max(latestOrders, 1) / maxOrders) * 100)));

  return (
    <div className="space-y-1.5 select-none">
      <div className="flex h-10 flex-col justify-between rounded-lg bg-muted/35 px-2.5 py-1.5 border border-border/50">
        {/* Daily pulse dots */}
        <div className="flex items-center justify-between gap-1">
          {days.map((d, i) => {
            const intensity = d.orders / maxOrders;
            const hovered = hoverIdx === i;
            return (
              <button
                key={`${d.date}-${i}`}
                type="button"
                tabIndex={-1}
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                className="flex flex-1 items-center justify-center py-0.5 focus:outline-none"
              >
                <span
                  className={cn(
                    "rounded-full transition-all duration-200",
                    hovered
                      ? "size-2.5 bg-foreground scale-110"
                      : d.orders === 0
                        ? "size-1.5 bg-border"
                        : intensity > 0.65
                          ? "size-2 bg-foreground/85 group-hover:scale-110"
                          : "size-1.5 bg-foreground/45",
                  )}
                />
              </button>
            );
          })}
        </div>
        {/* Progress rail responding to current order flow */}
        <div className="relative h-1.5 w-full rounded-full bg-border/60 overflow-hidden">
          <div
            style={{ width: `${trackRatio}%` }}
            className="h-full rounded-full bg-foreground/75 transition-all duration-500 group-hover:bg-primary"
          />
        </div>
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums h-4">
        <span className="truncate">
          {activeDay
            ? `${activeDay.date ? `${shortDay(activeDay.date)} · ` : ""}${activeDay.orders} ${activeDay.orders === 1 ? "orden" : "órdenes"}`
            : `${salesCount} ${salesCount === 1 ? "orden acumulada" : "órdenes acumuladas"}`}
        </span>
      </div>
    </div>
  );
}

/** 3. Total clientes: constelación viva que enciende nodos según la cantidad real de clientes */
export function ClientsNodesArtifact({ clientsCount = 0 }: { clientsCount?: number }) {
  const [hoveredNode, setHoveredNode] = useState<number | null>(null);
  const maxNodes = 8;
  const activeCount = Math.min(Math.max(0, clientsCount), maxNodes);
  const overflow = Math.max(0, clientsCount - maxNodes);

  return (
    <div className="space-y-1.5 select-none">
      <div className="flex h-10 items-center justify-between gap-1.5 rounded-lg bg-muted/35 px-2.5 border border-border/50">
        <div className="flex items-center -space-x-1">
          {Array.from({ length: maxNodes }, (_, i) => {
            const active = i < activeCount;
            const hovered = hoveredNode === i;
            return (
              <span
                key={i}
                onMouseEnter={() => setHoveredNode(i)}
                onMouseLeave={() => setHoveredNode(null)}
                style={{ transitionDelay: `${i * 20}ms` }}
                className={cn(
                  "inline-flex size-5 items-center justify-center rounded-full border text-xs transition-all duration-200",
                  active
                    ? "border-card bg-foreground/85 text-background group-hover:-translate-y-0.5 group-hover:bg-primary group-hover:text-primary-foreground"
                    : "border-dashed border-border/80 bg-transparent text-transparent",
                  hovered && active && "-translate-y-1 scale-110 z-10 bg-primary text-primary-foreground",
                )}
              >
                <span className={cn("size-1.5 rounded-full", active ? "bg-current" : "bg-transparent")} />
              </span>
            );
          })}
        </div>
        <span className="text-xs font-semibold tabular-nums text-muted-foreground shrink-0">
          {overflow > 0 ? `+${overflow}` : `${activeCount}/${maxNodes}`}
        </span>
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums h-4">
        <span className="truncate">
          {hoveredNode !== null && hoveredNode < activeCount
            ? `Cliente #${hoveredNode + 1} activo en cartera`
            : clientsCount === 0
              ? "Sin clientes registrados"
              : `${clientsCount} ${clientsCount === 1 ? "cliente vinculado" : "clientes vinculados"}`}
        </span>
      </div>
    </div>
  );
}

/** 4. Productos en almacén: bloques 3D isométricos que se encienden y elevan según stock/variantes */
export function WarehouseBlocksArtifact({ productsCount = 0 }: { productsCount?: number }) {
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);
  const totalSlots = 8;
  const activeSlots = Math.min(Math.max(0, productsCount), totalSlots);
  const overflow = Math.max(0, productsCount - totalSlots);

  return (
    <div className="space-y-1.5 select-none">
      <div className="flex h-10 items-center justify-between gap-2 rounded-lg bg-muted/35 px-2.5 border border-border/50">
        <div className="flex items-center gap-1.5 flex-1">
          {Array.from({ length: totalSlots }, (_, i) => {
            const filled = i < activeSlots;
            const hovered = hoveredSlot === i;
            return (
              <div
                key={i}
                onMouseEnter={() => setHoveredSlot(i)}
                onMouseLeave={() => setHoveredSlot(null)}
                style={{ transitionDelay: `${i * 22}ms` }}
                className={cn(
                  "flex-1 h-5 flex items-center justify-center transition-transform duration-200",
                  filled && "group-hover:-translate-y-0.5",
                  hovered && "-translate-y-1 scale-110",
                )}
              >
                {/* Lightweight crisp isometric cube SVG responding to active variant count */}
                <svg viewBox="0 0 20 20" className="size-4 overflow-visible">
                  <polygon
                    points="10,2 18,6 10,10 2,6"
                    className={cn(
                      "transition-colors duration-200",
                      filled
                        ? hovered
                          ? "fill-primary stroke-primary"
                          : "fill-foreground/75 stroke-foreground/85 group-hover:fill-primary/80 group-hover:stroke-primary"
                        : "fill-transparent stroke-border",
                    )}
                    strokeWidth="1.2"
                    strokeDasharray={filled ? undefined : "2 1.5"}
                  />
                  <polygon
                    points="2,6 10,10 10,18 2,14"
                    className={cn(
                      "transition-colors duration-200",
                      filled
                        ? hovered
                          ? "fill-primary/75 stroke-primary"
                          : "fill-foreground/55 stroke-foreground/75 group-hover:fill-primary/60 group-hover:stroke-primary"
                        : "fill-transparent stroke-border/70",
                    )}
                    strokeWidth="1.2"
                    strokeDasharray={filled ? undefined : "2 1.5"}
                  />
                  <polygon
                    points="18,6 18,14 10,18 10,10"
                    className={cn(
                      "transition-colors duration-200",
                      filled
                        ? hovered
                          ? "fill-primary/55 stroke-primary"
                          : "fill-foreground/35 stroke-foreground/65 group-hover:fill-primary/40 group-hover:stroke-primary"
                        : "fill-transparent stroke-border/50",
                    )}
                    strokeWidth="1.2"
                    strokeDasharray={filled ? undefined : "2 1.5"}
                  />
                </svg>
              </div>
            );
          })}
        </div>
        {overflow > 0 && (
          <span className="text-xs font-semibold tabular-nums text-muted-foreground shrink-0">
            +{overflow}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums h-4">
        <span className="truncate">
          {hoveredSlot !== null && hoveredSlot < activeSlots
            ? `Ítem #${hoveredSlot + 1} en catálogo`
            : productsCount === 0
              ? "Catálogo sin variantes"
              : `${productsCount} ${productsCount === 1 ? "variante activa" : "variantes activas"}`}
        </span>
      </div>
    </div>
  );
}
