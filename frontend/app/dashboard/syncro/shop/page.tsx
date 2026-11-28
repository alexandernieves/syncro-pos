"use client";

import React, { useEffect, useRef, useState } from "react";
import { API_URL } from "@/lib/constants";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconBuildingStore,
  IconColorSwatch,
  IconDeviceFloppy,
  IconExternalLink,
  IconEye,
  IconEyeOff,
  IconLoader2,
  IconPhoto,
  IconRefresh,
  IconSparkles,
  IconTypography,
  IconUpload,
} from "@tabler/icons-react";

type AdSlotId =
  | "hero-left"
  | "center-top"
  | "center-bottom-left"
  | "center-bottom-right"
  | "right-tall";

type AdFontFamily = "sans" | "serif" | "display" | "mono" | "rounded" | "italic";
type AdGradientDirection = "to-b" | "to-t" | "to-r" | "to-l" | "radial";
type AdTitleSize = "sm" | "md" | "lg" | "xl";

type ShopAdBanner = {
  id: AdSlotId;
  slotLabel: string;
  visible: boolean;
  eyebrow: string;
  title: string;
  ctaLabel: string;
  ctaStyle: "pill" | "link";
  href: string;
  badgeText: string;
  badgeColor: string;
  imageUrl: string;
  imageOpacity: number;
  bgColor: string;
  gradientEnabled: boolean;
  gradientDirection: AdGradientDirection;
  gradientColor: string;
  gradientStrength: number;
  fontFamily: AdFontFamily;
  titleSize: AdTitleSize;
  textColor: string;
  textAlign: "left" | "center" | "right";
  verticalAlign: "top" | "center" | "bottom";
};

type ShopAdsConfig = {
  enabled: boolean;
  cards: ShopAdBanner[];
  updatedAt?: string;
};

const FONT_OPTIONS: { id: AdFontFamily; label: string; sample: string; css: string; italic?: boolean }[] = [
  { id: "sans", label: "Moderna Sans", sample: "Aa", css: "ui-sans-serif, system-ui, -apple-system, sans-serif" },
  { id: "serif", label: "Editorial Serif", sample: "Aa", css: "'Playfair Display', Georgia, serif" },
  { id: "display", label: "Impacto Display", sample: "AA", css: "'Syne', ui-sans-serif, sans-serif" },
  { id: "rounded", label: "Amigable Rounded", sample: "Aa", css: "'Nunito', ui-rounded, sans-serif" },
  { id: "mono", label: "Técnica Mono", sample: "Aa", css: "'Space Mono', ui-monospace, monospace" },
  { id: "italic", label: "Elegante Cursiva", sample: "Aa", css: "'Playfair Display', Georgia, serif", italic: true },
];

const GRADIENT_DIRS: { id: AdGradientDirection; label: string }[] = [
  { id: "to-b", label: "Arriba ↓" },
  { id: "to-t", label: "Abajo ↑" },
  { id: "to-r", label: "Izq →" },
  { id: "to-l", label: "Der ←" },
  { id: "radial", label: "Viñeta" },
];

const TITLE_SIZES: { id: AdTitleSize; label: string; cls: string }[] = [
  { id: "sm", label: "S", cls: "text-sm sm:text-base" },
  { id: "md", label: "M", cls: "text-lg sm:text-xl" },
  { id: "lg", label: "L", cls: "text-xl sm:text-2xl" },
  { id: "xl", label: "XL", cls: "text-2xl sm:text-4xl" },
];

const COLOR_PRESETS = ["#0d2146", "#ffffff", "#111827", "#f26b3a", "#f6e9e1", "#000000", "#064e3b", "#fef3c7"];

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
  const map: Record<Exclude<AdGradientDirection, "radial">, string> = {
    "to-b": "to bottom",
    "to-t": "to top",
    "to-r": "to right",
    "to-l": "to left",
  };
  return `linear-gradient(${map[card.gradientDirection]}, ${c1} 0%, ${c2} 48%, rgba(0,0,0,0) 100%)`;
}

function fontStyleFor(font: AdFontFamily): React.CSSProperties {
  const f = FONT_OPTIONS.find((o) => o.id === font) ?? FONT_OPTIONS[0];
  return {
    fontFamily: f.css,
    fontStyle: f.italic ? "italic" : "normal",
  };
}

function previewImgSrc(url: string) {
  if (!url) return "";
  if (url.startsWith("/images/promo/")) return `https://shop.syncroagencia.com${url}`;
  return url;
}

function BannerPreviewCard({
  card,
  selected,
  onSelect,
  minHeightClass,
  compact = false,
}: {
  card: ShopAdBanner;
  selected: boolean;
  onSelect: () => void;
  minHeightClass: string;
  compact?: boolean;
}) {
  const sizeCls = TITLE_SIZES.find((s) => s.id === card.titleSize)?.cls ?? "text-xl";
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

  const gradientBg = buildGradient(card);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => e.key === "Enter" && onSelect()}
      style={{ backgroundColor: card.bgColor }}
      className={cn(
        "relative flex flex-col overflow-hidden rounded-3xl transition-all cursor-pointer select-none group",
        minHeightClass,
        selected
          ? "ring-4 ring-primary ring-offset-2 ring-offset-background shadow-lg"
          : "ring-1 ring-black/10 hover:ring-primary/50 shadow-sm",
        !card.visible && "opacity-45 grayscale",
      )}
    >
      {/* Background Image with configurable opacity */}
      {card.imageUrl && (
        <img
          src={previewImgSrc(card.imageUrl)}
          alt={card.title || card.slotLabel}
          style={{ opacity: card.imageOpacity / 100 }}
          className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-105 z-0"
        />
      )}

      {/* Optional Directional / Radial Gradient Overlay */}
      {gradientBg && (
        <div
          style={{ background: gradientBg }}
          className="absolute inset-0 z-[1] pointer-events-none"
        />
      )}

      {/* Slot Indicator Pill */}
      <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
        {!card.visible && <IconEyeOff className="h-3 w-3" />}
        <span>{selected ? "Editando" : card.slotLabel.split(" ")[0]}</span>
      </div>

      {/* Text Content */}
      <div
        style={{ color: card.textColor, ...fontStyleFor(card.fontFamily) }}
        className={cn(
          "relative z-10 flex flex-1 flex-col gap-2",
          compact ? "p-4 sm:p-5" : "p-6 sm:p-7",
          alignCls,
          vAlignCls,
        )}
      >
        {card.eyebrow && (
          <span className="text-xs sm:text-sm font-bold opacity-90">{card.eyebrow}</span>
        )}
        {card.title && (
          <h3 className={cn("font-extrabold leading-[1.12] tracking-tight max-w-sm", sizeCls)}>
            {card.title}
          </h3>
        )}
        {card.ctaLabel && (
          <div className="pt-1.5">
            {card.ctaStyle === "pill" ? (
              <span className="inline-flex items-center justify-center rounded-full bg-white border border-slate-900 px-5 py-2 text-xs sm:text-sm font-bold text-slate-900 shadow-sm">
                {card.ctaLabel}
              </span>
            ) : (
              <span
                style={{ color: card.textColor }}
                className="inline-block text-xs sm:text-sm font-bold underline underline-offset-4"
              >
                {card.ctaLabel}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Optional Circular Badge */}
      {card.badgeText && (
        <div className="relative z-10 px-6 pb-5 mt-auto">
          <div
            style={{ backgroundColor: card.badgeColor }}
            className="flex h-14 w-14 items-center justify-center rounded-full text-center text-white shadow-lg rotate-[-8deg]"
          >
            <span className="text-[10px] font-black leading-tight uppercase px-1">
              {card.badgeText}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SyncroShopAdsPage() {
  const [config, setConfig] = useState<ShopAdsConfig | null>(null);
  const [selectedId, setSelectedId] = useState<AdSlotId>("hero-left");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/syncro-admin/shop-ads`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      if (!res.ok) throw new Error();
      const data: ShopAdsConfig = await res.json();
      setConfig(data);
    } catch {
      toast.error("No se pudo cargar la configuración de anuncios de Syncro Shop");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const selected = config?.cards.find((c) => c.id === selectedId) ?? config?.cards[0] ?? null;

  const updateSelected = (patch: Partial<ShopAdBanner>) => {
    if (!config || !selected) return;
    setConfig({
      ...config,
      cards: config.cards.map((c) => (c.id === selected.id ? { ...c, ...patch } : c)),
    });
  };

  const handleUploadImage = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${API_URL}/uploads`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
        body: formData,
      });
      if (!res.ok) throw new Error();
      const json = await res.json();
      let url: string = json.url || "";
      if (url.startsWith("/uploads/")) {
        url = `${window.location.origin}/api${url}`;
      }
      updateSelected({ imageUrl: url });
      toast.success("Imagen subida correctamente");
    } catch {
      toast.error("No se pudo subir la imagen");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/syncro-admin/shop-ads`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify(config),
      });
      if (!res.ok) throw new Error();
      const saved: ShopAdsConfig = await res.json();
      setConfig(saved);
      toast.success("Anuncios publicados en vivo en Syncro Shop");
    } catch {
      toast.error("Error al guardar los anuncios");
    } finally {
      setSaving(false);
    }
  };

  if (loading || !config || !selected) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center gap-2 text-sm text-muted-foreground">
        <IconLoader2 className="h-5 w-5 animate-spin text-primary" />
        Cargando estudio de anuncios de Syncro Shop...
      </div>
    );
  }

  const byId = (id: AdSlotId) => config.cards.find((c) => c.id === id) ?? config.cards[0];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Nunito:wght@700;900&family=Playfair+Display:ital,wght@0,700;0,900;1,700;1,900&family=Space+Mono:wght@700&family=Syne:wght@700;800&display=swap');
      `}</style>

      {/* Top Header Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <IconBuildingStore className="h-5 w-5" />
            </span>
            Syncro Shop · Estudio de Anuncios (Ads)
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Haz clic en cualquier banner de la vista previa para editar su foto, tipografía, opacidad, degradado y enlace en vivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-xl border bg-card px-3 py-2 text-xs font-medium">
            <Switch
              checked={config.enabled}
              onCheckedChange={(v) => setConfig({ ...config, enabled: v })}
              aria-label="Mostrar bloque de anuncios"
            />
            <span>{config.enabled ? "Bloque visible" : "Bloque oculto"}</span>
          </div>

          <Button variant="outline" size="sm" asChild>
            <a href="https://shop.syncroagencia.com" target="_blank" rel="noreferrer">
              <IconExternalLink className="mr-1.5 h-4 w-4" />
              Ver tienda
            </a>
          </Button>

          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving ? <IconLoader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <IconDeviceFloppy className="mr-1.5 h-4 w-4" />}
            Guardar y publicar
          </Button>
        </div>
      </div>

      {/* LIVE INTERACTIVE BENTO PREVIEW */}
      <Card className="overflow-hidden border-primary/20">
        <CardHeader className="flex flex-row items-center justify-between border-b bg-muted/20 py-3">
          <div className="flex items-center gap-2">
            <IconSparkles className="h-4 w-4 text-primary" />
            <CardTitle className="text-sm font-semibold">Vista previa en vivo (haz clic en una tarjeta para editarla)</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground">
            Editando: <strong className="text-foreground">{selected.slotLabel}</strong>
          </span>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 bg-[#f8fafc]">
          <div className={cn("grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch", !config.enabled && "opacity-45")}>
            <div className="lg:col-span-5">
              <BannerPreviewCard
                card={byId("hero-left")}
                selected={selectedId === "hero-left"}
                onSelect={() => setSelectedId("hero-left")}
                minHeightClass="min-h-[380px] h-full"
              />
            </div>

            <div className="flex flex-col gap-4 lg:col-span-4 min-h-[380px]">
              <BannerPreviewCard
                card={byId("center-top")}
                selected={selectedId === "center-top"}
                onSelect={() => setSelectedId("center-top")}
                minHeightClass="min-h-[180px] flex-1"
                compact
              />
              <div className="grid grid-cols-2 gap-4 flex-1">
                <BannerPreviewCard
                  card={byId("center-bottom-left")}
                  selected={selectedId === "center-bottom-left"}
                  onSelect={() => setSelectedId("center-bottom-left")}
                  minHeightClass="min-h-[180px]"
                  compact
                />
                <BannerPreviewCard
                  card={byId("center-bottom-right")}
                  selected={selectedId === "center-bottom-right"}
                  onSelect={() => setSelectedId("center-bottom-right")}
                  minHeightClass="min-h-[180px]"
                  compact
                />
              </div>
            </div>

            <div className="lg:col-span-3">
              <BannerPreviewCard
                card={byId("right-tall")}
                selected={selectedId === "right-tall"}
                onSelect={() => setSelectedId("right-tall")}
                minHeightClass="min-h-[380px] h-full"
                compact
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* SLOT SELECTOR TABS */}
      <div className="flex flex-wrap gap-2">
        {config.cards.map((c, idx) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setSelectedId(c.id)}
            className={cn(
              "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
              selectedId === c.id
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
            )}
          >
            <span>#{idx + 1}</span>
            <span>{c.slotLabel}</span>
            {!c.visible && <IconEyeOff className="h-3.5 w-3.5 opacity-75" />}
          </button>
        ))}
      </div>

      {/* STUDIO EDITOR PANELS */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* PANEL 1: CONTENT & LINK */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">1. Contenido y enlace</CardTitle>
              <button
                type="button"
                onClick={() => updateSelected({ visible: !selected.visible })}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                {selected.visible ? <IconEye className="h-3.5 w-3.5 text-emerald-600" /> : <IconEyeOff className="h-3.5 w-3.5" />}
                {selected.visible ? "Visible" : "Oculto"}
              </button>
            </div>
            <CardDescription className="text-xs">Textos del anuncio y a dónde lleva al hacer clic.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Subtítulo superior (opcional)</Label>
              <Input
                value={selected.eyebrow}
                onChange={(e) => updateSelected({ eyebrow: e.target.value })}
                placeholder="Ej. Ahorra hasta 30% hoy"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Título principal</Label>
              <Input
                value={selected.title}
                onChange={(e) => updateSelected({ title: e.target.value })}
                placeholder="Ej. Envío gratis en tu primer pedido"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Texto del botón</Label>
                <Input
                  value={selected.ctaLabel}
                  onChange={(e) => updateSelected({ ctaLabel: e.target.value })}
                  placeholder="Comprar"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Estilo del botón</Label>
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  {(["pill", "link"] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => updateSelected({ ctaStyle: st })}
                      className={cn(
                        "rounded-lg border py-2 text-xs font-semibold transition",
                        selected.ctaStyle === st ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground",
                      )}
                    >
                      {st === "pill" ? "Pastilla" : "Enlace"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Enlace destino (URL o ruta interna)</Label>
              <Input
                value={selected.href}
                onChange={(e) => updateSelected({ href: e.target.value })}
                placeholder="/tienda/pahola-maza o /?q=perfume"
              />
            </div>

            <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
              <div className="space-y-1.5">
                <Label className="text-xs">Etiqueta circular / Badge (opcional)</Label>
                <Input
                  value={selected.badgeText}
                  onChange={(e) => updateSelected({ badgeText: e.target.value })}
                  placeholder="Ej. -25% OFF"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Color</Label>
                <input
                  type="color"
                  value={selected.badgeColor}
                  onChange={(e) => updateSelected({ badgeColor: e.target.value })}
                  className="h-9 w-12 cursor-pointer rounded-lg border bg-background p-1"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* PANEL 2: TYPOGRAPHY & TEXT STYLE */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <IconTypography className="h-4 w-4 text-primary" />
              2. Tipografía y estilo de texto
            </CardTitle>
            <CardDescription className="text-xs">Cambia la fuente, tamaño, color y posición del texto.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Tipografía</Label>
              <div className="grid grid-cols-2 gap-2">
                {FONT_OPTIONS.map((font) => (
                  <button
                    key={font.id}
                    type="button"
                    onClick={() => updateSelected({ fontFamily: font.id })}
                    className={cn(
                      "flex items-center justify-between rounded-xl border px-3 py-2 text-left transition",
                      selected.fontFamily === font.id
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card hover:border-primary/40",
                    )}
                  >
                    <span className="text-xs font-medium truncate">{font.label}</span>
                    <span
                      style={{ fontFamily: font.css, fontStyle: font.italic ? "italic" : "normal" }}
                      className="text-base font-extrabold shrink-0 ml-1"
                    >
                      {font.sample}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Tamaño del título</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {TITLE_SIZES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => updateSelected({ titleSize: s.id })}
                    className={cn(
                      "rounded-lg border py-1.5 text-xs font-bold transition",
                      selected.titleSize === s.id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Color del texto</Label>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => updateSelected({ textColor: c })}
                    style={{ backgroundColor: c }}
                    className={cn(
                      "h-6 w-6 rounded-full border shadow-xs transition",
                      selected.textColor.toLowerCase() === c.toLowerCase() ? "ring-2 ring-primary ring-offset-2" : "border-black/20",
                    )}
                    title={c}
                  />
                ))}
                <input
                  type="color"
                  value={selected.textColor}
                  onChange={(e) => updateSelected({ textColor: e.target.value })}
                  className="h-7 w-9 cursor-pointer rounded-md border p-0.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Alineación horizontal</Label>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { id: "left" as const, icon: IconAlignLeft },
                    { id: "center" as const, icon: IconAlignCenter },
                    { id: "right" as const, icon: IconAlignRight },
                  ].map(({ id, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => updateSelected({ textAlign: id })}
                      className={cn(
                        "flex items-center justify-center rounded-lg border py-1.5 transition",
                        selected.textAlign === id ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground",
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Posición vertical</Label>
                <div className="grid grid-cols-3 gap-1">
                  {([
                    { id: "top", label: "Arriba" },
                    { id: "center", label: "Centro" },
                    { id: "bottom", label: "Abajo" },
                  ] as const).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => updateSelected({ verticalAlign: v.id })}
                      className={cn(
                        "rounded-lg border py-1.5 text-[11px] font-semibold transition",
                        selected.verticalAlign === v.id ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground",
                      )}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* PANEL 3: IMAGE, OPACITY & GRADIENT */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <IconColorSwatch className="h-4 w-4 text-primary" />
              3. Imagen, opacidad y degradado
            </CardTitle>
            <CardDescription className="text-xs">Baja la opacidad de la foto o agrega un gradient para resaltar el texto.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="text-xs">Imagen de fondo</Label>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleUploadImage(e.target.files?.[0])}
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? <IconLoader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <IconUpload className="mr-1.5 h-4 w-4" />}
                  Subir foto
                </Button>
                <Input
                  value={selected.imageUrl}
                  onChange={(e) => updateSelected({ imageUrl: e.target.value })}
                  placeholder="https://... o /images/..."
                  className="text-xs"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border bg-muted/20 p-3">
              <div className="flex items-center justify-between text-xs">
                <Label className="flex items-center gap-1.5 font-semibold">
                  <IconPhoto className="h-3.5 w-3.5 text-primary" />
                  Opacidad de la imagen
                </Label>
                <span className="font-mono font-bold text-primary">{selected.imageOpacity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={selected.imageOpacity}
                onChange={(e) => updateSelected({ imageOpacity: Number(e.target.value) })}
                className="w-full accent-primary cursor-pointer"
              />
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-muted-foreground">Color de fondo (se ve al bajar opacidad)</span>
                <input
                  type="color"
                  value={selected.bgColor}
                  onChange={(e) => updateSelected({ bgColor: e.target.value })}
                  className="h-7 w-10 cursor-pointer rounded border p-0.5"
                />
              </div>
            </div>

            <div className="space-y-3 rounded-xl border bg-muted/20 p-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Degradado (Gradient sobre imagen)</Label>
                <Switch
                  checked={selected.gradientEnabled}
                  onCheckedChange={(v) => updateSelected({ gradientEnabled: v })}
                />
              </div>

              {selected.gradientEnabled && (
                <>
                  <div className="grid grid-cols-5 gap-1">
                    {GRADIENT_DIRS.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => updateSelected({ gradientDirection: d.id })}
                        className={cn(
                          "rounded-lg border py-1.5 text-[10px] font-semibold transition",
                          selected.gradientDirection === d.id
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-muted-foreground",
                        )}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Intensidad del degradado</span>
                      <span className="font-mono font-bold text-primary">{selected.gradientStrength}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={selected.gradientStrength}
                      onChange={(e) => updateSelected({ gradientStrength: Number(e.target.value) })}
                      className="w-full accent-primary cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">Color del degradado</span>
                    <div className="flex items-center gap-1.5">
                      {["#000000", "#0d2146", "#f26b3a", "#f6e9e1", "#ffffff"].map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => updateSelected({ gradientColor: c })}
                          style={{ backgroundColor: c }}
                          className={cn(
                            "h-5 w-5 rounded-full border",
                            selected.gradientColor.toLowerCase() === c.toLowerCase() ? "ring-2 ring-primary ring-offset-1" : "border-black/20",
                          )}
                        />
                      ))}
                      <input
                        type="color"
                        value={selected.gradientColor}
                        onChange={(e) => updateSelected({ gradientColor: e.target.value })}
                        className="h-6 w-8 cursor-pointer rounded border p-0.5"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full text-xs text-muted-foreground"
              onClick={load}
            >
              <IconRefresh className="mr-1.5 h-3.5 w-3.5" />
              Descartar cambios sin guardar
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

