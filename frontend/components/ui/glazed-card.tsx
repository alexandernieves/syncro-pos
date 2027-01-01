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
  const uid = React.useId().replace(/:/g, "");

  return (
    <div
      onClick={onClick}
      className={cn(
        "group/glazed relative @container/card select-none transition-transform duration-300 ease-out [transform:perspective(900px)_rotateX(1.2deg)] hover:[transform:perspective(900px)_rotateX(0deg)_translateY(-3px)]",
        onClick && "cursor-pointer",
        className,
      )}
    >
      {/* Floating glazed icon orb sitting OUTSIDE the folded top-right corner */}
      {icon && (
        <div
          aria-hidden
          style={{
            background: "var(--nubi-orb-bg)",
            boxShadow: "var(--nubi-orb-shadow)",
          }}
          className={cn(
            "pointer-events-none absolute -top-2 -right-2 z-20 flex size-9 items-center justify-center rounded-full backdrop-blur-xl transition-transform duration-300 ease-out group-hover/glazed:scale-105 group-hover/glazed:-translate-y-0.5",
            ICON_COLOR[accent],
          )}
        >
          {/* Tiny specular dot matching Nubi's glazed orb look */}
          <span className="pointer-events-none absolute top-1 left-1.5 h-1 w-3 rounded-full bg-white/80 dark:bg-white/25 blur-[0.8px]" />
          <span className="relative z-10 flex items-center justify-center">{icon}</span>
        </div>
      )}

      {/* Outer filter wrapper so drop-shadow follows the cut diagonal corner cleanly */}
      <div style={{ filter: "var(--nubi-card-drop)" }} className="relative h-full">
        <div
          data-slot="card"
          style={{
            background: "var(--nubi-card-bg)",
            boxShadow: "var(--nubi-card-shadow)",
            maskImage: "linear-gradient(225deg, transparent 36px, #000 36.6px)",
            WebkitMaskImage: "linear-gradient(225deg, transparent 36px, #000 36.6px)",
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

        {/* Folded corner flap sitting right at the diagonal crease (52x52px matching 36.6 * sqrt(2)) */}
        <svg
          aria-hidden
          viewBox="0 0 52 52"
          className="pointer-events-none absolute top-0 right-0 z-10 size-[52px] overflow-visible"
        >
          <defs>
            <linearGradient id={`fold-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--nubi-fold-top)" />
              <stop offset="100%" stopColor="var(--nubi-fold-bottom)" />
            </linearGradient>
            <filter id={`fold-shadow-${uid}`} x="-30%" y="-20%" width="160%" height="160%">
              <feDropShadow dx="-2" dy="3" stdDeviation="2.5" floodColor="#0F172A" floodOpacity="0.16" />
            </filter>
          </defs>
          {/* Folded triangular flap with soft bottom-left tip */}
          <path
            d="M 0 0 L 0 43 Q 0 52 9 52 L 52 52 Z"
            fill={`url(#fold-${uid})`}
            stroke="var(--nubi-fold-stroke)"
            strokeWidth="1"
            filter={`url(#fold-shadow-${uid})`}
          />
        </svg>
      </div>
    </div>
  );
}
