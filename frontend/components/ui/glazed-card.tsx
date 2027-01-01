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

const BOTTOM_TINT: Record<GlazedAccent, string> = {
  primary: "color-mix(in oklab, var(--primary) 18%, transparent)",
  neutral: "color-mix(in oklab, var(--primary) 12%, transparent)",
  good: "rgba(16, 185, 129, 0.15)",
  warn: "rgba(245, 158, 11, 0.15)",
  bad: "rgba(244, 63, 94, 0.15)",
};

const MID_TINT: Record<GlazedAccent, string> = {
  primary: "color-mix(in oklab, var(--primary) 6%, transparent)",
  neutral: "color-mix(in oklab, var(--primary) 4%, transparent)",
  good: "rgba(16, 185, 129, 0.05)",
  warn: "rgba(245, 158, 11, 0.05)",
  bad: "rgba(244, 63, 94, 0.05)",
};

/**
 * Builds the exact SVG path for a rounded card whose top-right corner
 * has a smooth S-curved pocket (convex -> concave -> convex) hugging the outer icon orb.
 */
function buildNotchedCardPath(w: number, h: number): string {
  const r = Math.min(22, w / 4, h / 4);
  const cut = 54;
  const rOut = 14;
  const rIn = 22;

  return [
    `M ${r} 0`,
    `L ${w - cut - rOut} 0`,
    `Q ${w - cut} 0 ${w - cut} ${rOut}`,
    `L ${w - cut} ${cut - rIn}`,
    `Q ${w - cut} ${cut} ${w - cut + rIn} ${cut}`,
    `L ${w - rOut} ${cut}`,
    `Q ${w} ${cut} ${w} ${cut + rOut}`,
    `L ${w} ${h - r}`,
    `Q ${w} ${h} ${w - r} ${h}`,
    `L ${r} ${h}`,
    `Q 0 ${h} 0 ${h - r}`,
    `L 0 ${r}`,
    `Q 0 0 ${r} 0`,
    "Z",
  ].join(" ");
}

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
 * a warm theme gradient tint at the base, and a smooth S-curved top-right cutout
 * cradling the floating glazed icon orb outside the card.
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
  const boxRef = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const uid = React.useId().replace(/:/g, "");
  const clipId = `nubi-card-clip-${uid}`;

  React.useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w > 0 && h > 0) {
        setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hasShape = Boolean(icon) && size.w > 100 && size.h > 80;
  const pathD = hasShape ? buildNotchedCardPath(size.w, size.h) : "";

  return (
    <div
      onClick={onClick}
      className={cn(
        "group/glazed relative @container/card select-none transition-transform duration-300 ease-out [transform:perspective(900px)_rotateX(1.2deg)] hover:[transform:perspective(900px)_rotateX(0deg)_translateY(-3px)]",
        onClick && "cursor-pointer",
        className,
      )}
    >
      {/* Floating glazed rounded-square icon tile aligned flush to top-right corner */}
      {icon && (
        <div
          aria-hidden
          style={{
            background: `linear-gradient(to top, ${MID_TINT[accent]} 0%, transparent 65%), var(--nubi-orb-bg)`,
            boxShadow: "var(--nubi-orb-shadow)",
          }}
          className={cn(
            "pointer-events-none absolute top-0 right-0 z-20 flex size-[44px] items-center justify-center rounded-[14px] backdrop-blur-xl transition-transform duration-300 ease-out group-hover/glazed:scale-105 group-hover/glazed:-translate-y-0.5",
            ICON_COLOR[accent],
          )}
        >
          <span className="pointer-events-none absolute top-1 left-2 h-1 w-5 rounded-full bg-white/80 dark:bg-white/25 blur-[0.8px]" />
          <span className="relative z-10 flex items-center justify-center">{icon}</span>
        </div>
      )}

      {/* Outer drop-shadow follows the exact clipped S-curve silhouette */}
      <div
        ref={boxRef}
        style={{ filter: "var(--nubi-card-drop)" }}
        className="relative h-full"
      >
        {hasShape && (
          <svg
            aria-hidden
            width={0}
            height={0}
            className="pointer-events-none absolute"
          >
            <defs>
              <clipPath id={clipId} clipPathUnits="userSpaceOnUse">
                <path d={pathD} />
              </clipPath>
            </defs>
          </svg>
        )}

        <div
          data-slot="card"
          style={{
            background: `linear-gradient(to top, ${BOTTOM_TINT[accent]} 0%, ${MID_TINT[accent]} 48%, transparent 88%), var(--nubi-card-bg)`,
            boxShadow: "var(--nubi-card-shadow)",
            ...(hasShape ? { clipPath: `url(#${clipId})`, WebkitClipPath: `url(#${clipId})` } : {}),
          }}
          className={cn(
            "relative flex h-full flex-col justify-between gap-5 overflow-hidden py-6 px-6",
            icon && "pr-14",
            !hasShape && "rounded-[22px]",
          )}
        >
          {/* Specular porcelain rim highlight across top-left edge */}
          <span className="pointer-events-none absolute left-6 top-1.5 h-1.5 w-24 rounded-full bg-white/80 dark:bg-white/15 blur-[1.5px]" />

          {/* Crisp inner glazed rim stroke tracing the curved notch */}
          {hasShape && (
            <svg
              aria-hidden
              viewBox={`0 0 ${size.w} ${size.h}`}
              className="pointer-events-none absolute inset-0 z-10 size-full"
            >
              <path
                d={pathD}
                fill="none"
                stroke="var(--nubi-fold-stroke)"
                strokeWidth="2"
              />
            </svg>
          )}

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
                <div
                  className={cn(
                    "line-clamp-1 font-semibold",
                    accent === "bad" || accent === "warn" ? VALUE_COLOR[accent] : "text-foreground",
                  )}
                >
                  {footerTitle}
                </div>
              )}
              {footerHint && <div className="text-muted-foreground">{footerHint}</div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
