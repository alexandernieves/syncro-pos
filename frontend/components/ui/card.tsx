import * as React from "react"

import { cn } from "@/lib/utils"

type CardTier = "default" | "hero" | "inset";

const CARD_TIER: Record<CardTier, string> = {
  default: "bg-card text-card-foreground border shadow-[var(--card-shadow)]",
  hero: "bg-[var(--surface-elevated)] text-card-foreground border border-primary/25 shadow-[var(--card-shadow-hero)]",
  inset: "bg-[var(--surface-inset)] text-card-foreground border border-border/60 shadow-none",
};

function Card({ className, tier = "default", ...props }: React.ComponentProps<"div"> & { tier?: CardTier }) {
  return (
    <div
      data-slot="card"
      data-tier={tier}
      className={cn(
        "flex flex-col gap-6 rounded-xl py-6 transition-[border-color,box-shadow] duration-200",
        CARD_TIER[tier],
        className
      )}
      {...props}
    />
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-6 has-[data-slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6",
        className
      )}
      {...props}
    />
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("leading-snug font-semibold tracking-[-0.01em]", className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-muted-foreground text-xs sm:text-sm leading-relaxed", className)}
      {...props}
    />
  )
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("px-6", className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center px-6 [.border-t]:pt-6", className)}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
