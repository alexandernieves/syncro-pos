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

/** Buy button styled and animated as the merchant configured it in the POS. */
export function BuyButton({ config, children, type = "button", onClick, disabled, loading, compact, className = "" }: BuyButtonProps) {
  const color = config.buttonColor || BRAND;
  const Icon = ICONS[config.buttonIcon] ?? null;
  const background = config.buttonStyle === "gradient"
    ? `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 55%, #f59e0b))`
    : color;
  const size = compact ? "px-5 py-3 text-sm" : config.buttonSize === "lg" ? "w-full px-6 py-4 text-lg" : "w-full px-6 py-3.5 text-base";
  const animation = disabled || loading || config.buttonAnimation === "none" ? "" : `ss-anim-${config.buttonAnimation}`;

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      style={{ background, ["--ss-btn" as string]: color }}
      className={`${animation} inline-flex items-center justify-center gap-2 rounded-full font-bold text-white shadow-lg transition-[filter,transform] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${size} ${className}`}
    >
      {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : Icon ? <Icon className={compact ? "h-4 w-4" : "h-5 w-5"} /> : null}
      <span className="relative">{children}</span>
    </button>
  );
}

/** Urgency line shown above the buy button. */
export function UrgencyBadge({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p className="flex items-center justify-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-center text-sm font-semibold text-amber-800">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-500 opacity-75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
      </span>
      {text}
    </p>
  );
}
