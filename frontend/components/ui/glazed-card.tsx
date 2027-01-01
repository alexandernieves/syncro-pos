"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export type GlazedAccent = "primary" | "neutral" | "good" | "warn" | "bad";

const VALUE_COLOR: Record<GlazedAccent, string> = {
  primary: "text-primary",
  neutral: "text-foreground",
  good: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  bad: "text-rose-600 dark:text-rose-400",
};

const ICON_COLOR: Record<GlazedAccent, string> = {
  primary: "text-primary",
  neutral: "text-foreground/80",
  good: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  bad: "text-rose-600 dark:text-rose-400",
};

const TINT_BY_ACCENT: Record<GlazedAccent, string> = {
  primary: "color-mix(in oklab, var(--primary) 6.5%, transparent)",
  neutral: "color-mix(in oklab, var(--primary) 5.5%, transparent)",
  good: "rgba(16, 185, 129, 0.065)",
  warn: "rgba(245, 158, 11, 0.065)",
  bad: "rgba(244, 63, 94, 0.065)",
};

export interface GlazedKpiCardProps {
  label: React.ReactNode;
  value: React.ReactNode;
  subvalue?: React.ReactNode;
  footerTitle?: React.ReactNode;
  footerHint?: React.ReactNode;
  icon?: React.ReactNode;
  accent?: GlazedAccent;
  onClick?: () => void;
  className?: string;
}

/**
 * KPI card styled with Nubi's glazed porcelain volume & perspective,
 * featuring a folded top-right corner and the card icon floating just outside that corner.
 */
export function GlazedKpiCard({
  label,
  value,
  subvalue,
  footerTitle,
  footerHint,
  icon,
  accent = "neutral",
  onClick,
  className,
}: GlazedKpiCardProps) {
  return (
    <div
      onClick={onClick}
      className={cn(
        "group/glazed relative @container/card select-none transition-transform duration-300 ease-out [transform:perspective(900px)_rotateX(1.2deg)] hover:[transform:perspective(900px)_rotateX(0deg)_translateY(-3px)]",
        onClick && "cursor-pointer",
        className,
      )}
    >
      {/* Floating glazed icon orb sitting OUTSIDE the curved top-right scoop */}
      {icon && (
        <div
          aria-hidden
          style={{
            background: "var(--nubi-orb-bg)",
            boxShadow: "var(--nubi-orb-shadow)",
          }}
          className={cn(
            "pointer-events-none absolute -top-1 -right-1 z-20 flex size-10 items-center justify-center rounded-full backdrop-blur-xl transition-transform duration-300 ease-out group-hover/glazed:scale-105 group-hover/glazed:-translate-y-0.5",
            ICON_COLOR[accent],
          )}
        >
          {/* Tiny specular dot matching Nubi's glazed orb look */}
          <span className="pointer-events-none absolute top-1 left-2 h-1 w-3.5 rounded-full bg-white/80 dark:bg-white/25 blur-[0.8px]" />
          <span className="relative z-10 flex items-center justify-center">{icon}</span>
        </div>
      )}

      {/* Outer filter wrapper so drop-shadow follows the curved top-right scoop cleanly */}
      <div style={{ filter: "var(--nubi-card-drop)" }} className="relative h-full">
        <div
          data-slot="card"
          style={{
            background: `linear-gradient(to top, ${TINT_BY_ACCENT[accent]} 0%, transparent 62%), var(--nubi-card-bg)`,
            boxShadow: "var(--nubi-card-shadow)",
            maskImage: "radial-gradient(circle 27px at calc(100% - 16px) 16px, transparent 26.5px, #000 27.3px)",
            WebkitMaskImage: "radial-gradient(circle 27px at calc(100% - 16px) 16px, transparent 26.5px, #000 27.3px)",
          }}
          className="relative flex h-full flex-col justify-between gap-5 overflow-hidden rounded-[22px] py-6 px-6 pr-12"
        >
          {/* Specular porcelain rim highlight across top edge */}
          <span className="pointer-events-none absolute left-6 top-1.5 h-1.5 w-24 rounded-full bg-white/85 dark:bg-white/15 blur-[1.5px]" />

          {/* Header */}
          <div className="relative z-10 flex flex-col gap-1.5">
            <div className="text-xs font-medium text-muted-foreground leading-relaxed">
              {label}
            </div>
            <div
              className={cn(
                "ui-kpi-value tracking-[-0.025em] tabular-nums mt-0.5",
                VALUE_COLOR[accent],
              )}
            >
              {value}
            </div>
            {subvalue && (
              <div className="text-xs font-medium text-muted-foreground mt-1 tabular-nums">
                {subvalue}
              </div>
            )}
          </div>

          {/* Footer */}
          {(footerTitle || footerHint) && (
            <div className="relative z-10 flex flex-col items-start gap-1 text-xs">
              {footerTitle && (
                <div className={cn("line-clamp-1 font-semibold", accent === "bad" || accent === "warn" ? VALUE_COLOR[accent] : "text-foreground")}>
                  {footerTitle}
                </div>
              )}
              {footerHint && (
                <div className="text-muted-foreground">{footerHint}</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
