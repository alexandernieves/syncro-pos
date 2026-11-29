"use client";

import { Loader2, ShoppingBag, ShoppingCart, Zap } from "lucide-react";
import type { CheckoutFormConfig } from "@/lib/checkout-form";

const BRAND = "#E4572E";
const ICONS = { zap: Zap, cart: ShoppingCart, bag: ShoppingBag, none: null } as const;

type BuyButtonProps = {
  config: Pick<CheckoutFormConfig, "buttonColor" | "buttonAnimation" | "buttonStyle" | "buttonSize" | "buttonIcon">;
  children: React.ReactNode;
  type?: "button" | "submit";
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  /** Smaller variant for the mobile sticky bar. */
  compact?: boolean;
  className?: string;
};

/** 3D tactile COD Buy button with darker bottom border and animated diagonal gleam. */
export function BuyButton({ config, children, type = "button", onClick, disabled, loading, compact, className = "" }: BuyButtonProps) {
  const color = config.buttonColor || BRAND;
  const Icon = ICONS[config.buttonIcon] ?? null;
  const background = config.buttonStyle === "gradient"
    ? `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 60%, #f59e0b))`
    : color;
  const size = compact
    ? "px-4 py-2.5 text-sm"
    : config.buttonSize === "lg"
      ? "w-full px-6 py-4 text-base sm:text-lg"
      : "w-full px-6 py-3.5 text-sm sm:text-base";

  const extraAnim =
    disabled || loading || config.buttonAnimation === "none" || config.buttonAnimation === "shine"
      ? ""
      : `ss-anim-${config.buttonAnimation}`;
  const shineClass = disabled || loading ? "" : "ss-anim-shine";

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      style={{
        background,
        ["--ss-btn" as string]: color,
        borderBottomColor: `color-mix(in srgb, ${color} 55%, #000000)`,
      }}
      className={`${shineClass} ${extraAnim} inline-flex items-center justify-center gap-2 rounded-xl border-b-[4px] font-extrabold uppercase tracking-wide text-white shadow-md transition-all hover:brightness-105 active:translate-y-[2px] active:border-b-[2px] disabled:cursor-not-allowed disabled:opacity-60 ${size} ${className}`}
    >
      {loading ? <Loader2 className="h-5 w-5 animate-spin relative z-10" /> : Icon ? <Icon className={`${compact ? "h-4 w-4" : "h-5 w-5"} relative z-10`} /> : null}
      <span className="relative z-10">{children}</span>
    </button>
  );
}

/** Urgency line shown above the buy button. */
export function UrgencyBadge({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p className="flex items-center justify-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-center text-xs sm:text-sm font-bold text-amber-800">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-500 opacity-75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
      </span>
      {text}
    </p>
  );
}
