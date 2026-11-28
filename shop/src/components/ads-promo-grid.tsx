"use client";

import React from "react";
import Link from "next/link";
import type { ShopAdBanner, ShopAdsConfig } from "@/lib/pos-api";

const FALLBACK_CONFIG: ShopAdsConfig = {
  enabled: true,
  cards: [
    {
      id: "hero-left",
      slotLabel: "Banner Principal",
      visible: true,
      eyebrow: "Ahorra hasta $250 en 3 artículos",
      title: "Envío y ensamble de muebles gratis*",
      ctaLabel: "Comprar",
      ctaStyle: "pill",
      href: "/",
      badgeText: "The Baby Event",
      badgeColor: "#ff5e50",
      imageUrl: "/images/promo/promo-furniture.png",
      imageOpacity: 100,
      bgColor: "#f6e9e1",
      gradientEnabled: true,
      gradientDirection: "to-b",
      gradientColor: "#f6e9e1",
      gradientStrength: 85,
      fontFamily: "sans",
      titleSize: "xl",
      textColor: "#0d2146",
      textAlign: "left",
      verticalAlign: "top",
    },
    {
      id: "center-top",
      slotLabel: "Centro Superior",
      visible: true,
      eyebrow: "Decoración, comida y más",
      title: "Consigue todo para el otoño, rápido",
      ctaLabel: "Comprar",
      ctaStyle: "link",
      href: "/",
      badgeText: "",
      badgeColor: "#f26b3a",
      imageUrl: "/images/promo/promo-fall-coffee.png",
      imageOpacity: 100,
      bgColor: "#f5e8dd",
      gradientEnabled: true,
      gradientDirection: "to-r",
      gradientColor: "#f5e8dd",
      gradientStrength: 90,
      fontFamily: "sans",
      titleSize: "md",
      textColor: "#0d2146",
      textAlign: "left",
      verticalAlign: "top",
    },
    {
      id: "center-bottom-left",
      slotLabel: "Centro Abajo Izq",
      visible: true,
      eyebrow: "",
      title: "Arma una canasta de miedo",
      ctaLabel: "Comprar",
      ctaStyle: "link",
      href: "/",
      badgeText: "",
      badgeColor: "#f26b3a",
      imageUrl: "/images/promo/promo-halloween-basket.png",
      imageOpacity: 100,
      bgColor: "#FF5500",
      gradientEnabled: true,
      gradientDirection: "to-b",
      gradientColor: "#FF5500",
      gradientStrength: 88,
      fontFamily: "sans",
      titleSize: "sm",
      textColor: "#ffffff",
      textAlign: "left",
      verticalAlign: "top",
    },
    {
      id: "center-bottom-right",
      slotLabel: "Centro Abajo Der",
      visible: true,
      eyebrow: "",
      title: "Esenciales para tus invitados de temporada",
      ctaLabel: "Comprar",
      ctaStyle: "link",
      href: "/",
      badgeText: "",
      badgeColor: "#f26b3a",
      imageUrl: "/images/promo/promo-pumpkins-basket.png",
      imageOpacity: 100,
      bgColor: "#ece3d9",
      gradientEnabled: true,
      gradientDirection: "to-b",
      gradientColor: "#ece3d9",
      gradientStrength: 92,
      fontFamily: "sans",
      titleSize: "sm",
      textColor: "#0d2146",
      textAlign: "left",
      verticalAlign: "top",
    },
    {
      id: "right-tall",
      slotLabel: "Derecha Vertical",
      visible: true,
      eyebrow: "Clásicos de otoño y nuevos favoritos",
      title: "¡Todo lo que tiene sabor a calabaza está de regreso!",
      ctaLabel: "Comprar",
      ctaStyle: "link",
      href: "/",
      badgeText: "",
      badgeColor: "#f26b3a",
      imageUrl: "/images/promo/promo-pumpkin-treats-tall.png",
      imageOpacity: 100,
      bgColor: "#f5f1ec",
      gradientEnabled: true,
      gradientDirection: "to-b",
      gradientColor: "#f5f1ec",
      gradientStrength: 90,
      fontFamily: "sans",
      titleSize: "md",
      textColor: "#0d2146",
      textAlign: "left",
      verticalAlign: "top",
    },
  ],
};

function hexToRgba(hex: string, alpha: number) {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0").slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(2)})`;
}

function buildGradient(card: ShopAdBanner): string | undefined {
  if (!card.gradientEnabled || card.gradientStrength <= 0) return undefined;
  const a1 = card.gradientStrength / 100;
  const a2 = a1 * 0.55;
  const c1 = hexToRgba(card.gradientColor, a1);
  const c2 = hexToRgba(card.gradientColor, a2);
  if (card.gradientDirection === "radial") {
    return `radial-gradient(circle at center, ${c1} 0%, ${c2} 55%, rgba(0,0,0,0) 100%)`;
  }
  const map = { "to-b": "to bottom", "to-t": "to top", "to-r": "to right", "to-l": "to left" } as const;
  return `linear-gradient(${map[card.gradientDirection]}, ${c1} 0%, ${c2} 48%, rgba(0,0,0,0) 100%)`;
}

function fontStyleFor(font: ShopAdBanner["fontFamily"]): React.CSSProperties {
  switch (font) {
    case "serif":
      return { fontFamily: "'Playfair Display', Georgia, serif" };
    case "italic":
      return { fontFamily: "'Playfair Display', Georgia, serif", fontStyle: "italic" };
    case "display":
      return { fontFamily: "'Syne', ui-sans-serif, sans-serif" };
    case "rounded":
      return { fontFamily: "'Nunito', ui-rounded, sans-serif" };
    case "mono":
      return { fontFamily: "'Space Mono', ui-monospace, monospace" };
    default:
      return { fontFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif" };
  }
}

const TITLE_SIZE_MAP: Record<ShopAdBanner["titleSize"], string> = {
  sm: "text-sm sm:text-base",
  md: "text-lg sm:text-xl",
  lg: "text-xl sm:text-2xl",
  xl: "text-2xl sm:text-4xl",
};

function AdSlotCard({ card, minHeight, compact = false }: { card: ShopAdBanner; minHeight: string; compact?: boolean }) {
  if (!card.visible) return null;

  const gradientBg = buildGradient(card);
  const alignCls =
    card.textAlign === "center"
      ? "items-center text-center"
      : card.textAlign === "right"
        ? "items-end text-right"
        : "items-start text-left";
  const vAlignCls =
    card.verticalAlign === "center"
      ? "justify-center"
      : card.verticalAlign === "bottom"
        ? "justify-end"
        : "justify-start";
  const isExternal = /^https?:\/\//i.test(card.href);

  const ctaElement = card.ctaLabel ? (
    card.ctaStyle === "pill" ? (
      <span className="inline-flex items-center justify-center rounded-full bg-white border border-ink-900 px-6 py-2.5 text-xs sm:text-sm font-bold text-ink-900 shadow-sm hover:bg-ink-100 transition active:scale-95">
        {card.ctaLabel}
      </span>
    ) : (
      <span
        style={{ color: card.textColor }}
        className="inline-block text-xs sm:text-sm font-bold underline underline-offset-4 hover:opacity-80 transition"
      >
        {card.ctaLabel}
      </span>
    )
  ) : null;

  const inner = (
    <div
      style={{ backgroundColor: card.bgColor }}
      className={`relative overflow-hidden rounded-3xl ${minHeight} flex flex-col shadow-sm transition hover:shadow-md group h-full`}
    >
      {card.imageUrl && (
        <img
          src={card.imageUrl}
          alt={card.title || card.slotLabel}
          style={{ opacity: card.imageOpacity / 100 }}
          className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-105 z-0"
        />
      )}

      {gradientBg && (
        <div style={{ background: gradientBg }} className="absolute inset-0 z-[1] pointer-events-none" />
      )}

      <div
        style={{ color: card.textColor, ...fontStyleFor(card.fontFamily) }}
        className={`relative z-10 flex flex-1 flex-col gap-2 ${compact ? "p-5 sm:p-6" : "p-6 sm:p-8"} ${alignCls} ${vAlignCls}`}
      >
        {card.eyebrow && <span className="text-xs sm:text-sm font-bold opacity-90">{card.eyebrow}</span>}
        {card.title && (
          <h3 className={`font-extrabold leading-[1.12] tracking-tight max-w-sm ${TITLE_SIZE_MAP[card.titleSize]}`}>
            {card.title}
          </h3>
        )}
        {ctaElement && <div className="pt-1.5">{ctaElement}</div>}
      </div>

      {card.badgeText && (
        <div className="relative z-10 px-6 pb-6 sm:px-8 sm:pb-8 mt-auto">
          <div
            style={{ backgroundColor: card.badgeColor }}
            className="flex h-14 w-14 items-center justify-center rounded-full text-center text-white shadow-lg rotate-[-8deg]"
          >
            <span className="text-[10px] font-black leading-tight uppercase px-1">{card.badgeText}</span>
          </div>
        </div>
      )}
    </div>
  );

  if (isExternal) {
    return (
      <a href={card.href} target="_blank" rel="noreferrer" className="block h-full">
        {inner}
      </a>
    );
  }
  return (
    <Link href={card.href || "/"} className="block h-full">
      {inner}
    </Link>
  );
}

export function AdsPromoGrid({ config }: { config?: ShopAdsConfig | null }) {
  const active = config ?? FALLBACK_CONFIG;
  if (!active.enabled) return null;

  const byId = (id: ShopAdBanner["id"]) =>
    active.cards.find((c) => c.id === id) ?? FALLBACK_CONFIG.cards.find((c) => c.id === id)!;

  return (
    <section className="my-10 w-full select-none">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Nunito:wght@700;900&family=Playfair+Display:ital,wght@0,700;0,900;1,700;1,900&family=Space+Mono:wght@700&family=Syne:wght@700;800&display=swap');
      `}</style>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        <div className="lg:col-span-5">
          <AdSlotCard card={byId("hero-left")} minHeight="min-h-[460px]" />
        </div>

        <div className="flex flex-col gap-4 justify-between lg:col-span-4 min-h-[460px]">
          <div className="flex-1">
            <AdSlotCard card={byId("center-top")} minHeight="min-h-[220px]" compact />
          </div>
          <div className="grid grid-cols-2 gap-4 flex-1">
            <AdSlotCard card={byId("center-bottom-left")} minHeight="min-h-[220px]" compact />
            <AdSlotCard card={byId("center-bottom-right")} minHeight="min-h-[220px]" compact />
          </div>
        </div>

        <div className="lg:col-span-3">
          <AdSlotCard card={byId("right-tall")} minHeight="min-h-[460px]" compact />
        </div>
      </div>
    </section>
  );
}
