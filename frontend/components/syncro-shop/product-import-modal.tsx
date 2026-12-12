"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { API_URL } from "@/lib/constants";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  DEFAULT_FUNNEL_HEADER,
  DEFAULT_ORDER_MODAL,
  DEFAULT_STICKY_BAR,
  ShopifyVisualBuilder,
  type FunnelHeaderConfig,
  type OrderModalConfig,
  type StickyBarConfig,
} from "./shopify-visual-builder";
import { buildShopifyStarterHtml } from "@/lib/shopify-starter-template";
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowUp,
  IconBuildingStore,
  IconCheck,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconEye,
  IconFlame,
  IconLink,
  IconLoader2,
  IconPalette,
  IconPhoneCall,
  IconPhoto,
  IconRocket,
  IconShieldCheck,
  IconSparkles,
  IconStarFilled,
  IconTrash,
  IconTruckDelivery,
  IconTypography,
  IconVideo,
  IconWorld,
  IconX,
} from "@tabler/icons-react";

type ImportedStorySection = {
  headline: string;
  subheadline: string;
  mediaUrl?: string;
};

type FontStyle = "modern" | "editorial" | "bold" | "minimal";

type ImportedPreview = {
  sourceName: string;
  sourceUrl: string;
  isShopify?: boolean;
  shopifyCloneHtml?: string;
  blocked?: boolean;
  blockHint?: string;
  title: string;
  description: string;
  images: string[];
  videos?: string[];
  rating: { average: number; count: number } | null;
  badges: string[];
  specifications: { label: string; value: string }[];
  benefits?: { title: string; text?: string }[];
  faq?: { question: string; answer: string }[];
  stories?: ImportedStorySection[];
  reviews: { name: string; text: string; rating: number }[];
  suggestedTheme?: { accentColor: string; fontStyle: FontStyle };
  landingBlocks: Record<string, any>[];
};

type ProductImportModalProps = {
  product: {
    id: string;
    name: string;
    price?: number;
    promoPrice?: number | null;
    description?: string;
    image?: string | null;
    images?: string[];
    landingBlocks?: Record<string, any>[];
    specifications?: { label: string; value: string }[];
  } | null;
  openDirectBuilder?: boolean;
  draftMode?: boolean;
  onClose: () => void;
  onPublishNormal: () => Promise<void>;
  onPublishedWithImport: (saved: any) => void;
  onApplyDraft?: (payload: {
    name?: string;
    description: string;
    images: string[];
    specifications: { label: string; value: string }[];
    landingBlocks: Record<string, any>[];
  }) => void;
};

const LOADING_STEPS = [
  "Conectando con la tienda online...",
  "Extrayendo fotos, GIFs y videos del producto...",
  "Detectando estructura de la tienda (sliders, comparativas, reseñas)...",
  "Clonando la ficha de alta conversión con IA...",
];

const ACCENT_PRESETS: { label: string; hex: string }[] = [
  { label: "Syncro", hex: "#F05822" },
  { label: "Negro Lujo", hex: "#111827" },
  { label: "Rosa Baby", hex: "#EC4899" },
  { label: "Esmeralda", hex: "#059669" },
  { label: "Azul Pro", hex: "#2563EB" },
  { label: "Morado Viral", hex: "#7C3AED" },
  { label: "Rojo Oferta", hex: "#DC2626" },
];

const FONT_PRESETS: { id: FontStyle; label: string; family: string }[] = [
  { id: "modern", label: "Moderna", family: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { id: "editorial", label: "Editorial", family: 'Georgia, "Times New Roman", Cambria, serif' },
  { id: "bold", label: "Bold", family: '"Trebuchet MS", "Arial Black", ui-sans-serif, system-ui, sans-serif' },
  { id: "minimal", label: "Minimal", family: '"Avenir Next", "Helvetica Neue", Helvetica, Arial, sans-serif' },
];

function ShopifyClonePreviewFrame({
  html,
  images,
  accentColor,
  fontFamily,
  deviceKey,
}: {
  html: string;
  images?: string[];
  accentColor?: string;
  fontFamily?: string;
  deviceKey: string;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(820);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (!iframeRef.current || ev.source !== iframeRef.current.contentWindow) return;
      if (ev.data?.type === "syncro-clone-height" && typeof ev.data.height === "number") {
        setHeight(Math.max(320, Math.min(24000, Math.ceil(ev.data.height) + 12)));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const syncAll = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    if (images && images.length > 0) {
      win.postMessage({ type: "syncro-clone-images", images }, "*");
    }
    win.postMessage(
      {
        type: "syncro-clone-theme",
        accentColor: accentColor || "",
        fontFamily: fontFamily || "",
      },
      "*",
    );
  };

  useEffect(() => {
    syncAll();
  }, [accentColor, fontFamily, images]);

  return (
    <div className="w-full overflow-hidden bg-white">
      <iframe
        key={deviceKey}
        ref={iframeRef}
        title="Clon visual de Shopify"
        srcDoc={html}
        onLoad={syncAll}
        sandbox="allow-scripts"
        scrolling="no"
        style={{ height: `${height}px` }}
        className="block w-full border-0 overflow-hidden transition-[height] duration-200"
      />
    </div>
  );
}

export function ProductImportModal({
  product,
  openDirectBuilder = false,
  draftMode = false,
  onClose,
  onPublishNormal,
  onPublishedWithImport,
  onApplyDraft,
}: ProductImportModalProps) {
  const [step, setStep] = useState<"ask" | "url" | "loading" | "ready" | "preview">("ask");
  const [url, setUrl] = useState("");
  const [rawText, setRawText] = useState("");
  const [showRawText, setShowRawText] = useState(false);
  const [loadingMsgIdx, setLoadingMsgIdx] = useState(0);
  const [preview, setPreview] = useState<ImportedPreview | null>(null);
  const [customTitle, setCustomTitle] = useState("");
  const [replaceName, setReplaceName] = useState(true);
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [accentColor, setAccentColor] = useState("#F05822");
  const [fontStyle, setFontStyle] = useState<FontStyle>("modern");
  const [useOriginalShopifyStyle, setUseOriginalShopifyStyle] = useState(true);
  const [editedShopifyHtml, setEditedShopifyHtml] = useState<string | null>(null);
  const [orderModal, setOrderModal] = useState<OrderModalConfig>(DEFAULT_ORDER_MODAL);
  const [stickyBar, setStickyBar] = useState<StickyBarConfig>(DEFAULT_STICKY_BAR);
  const [funnelHeader, setFunnelHeader] = useState<FunnelHeaderConfig>(DEFAULT_FUNNEL_HEADER);
  const [editableModularBlocks, setEditableModularBlocks] = useState<Record<string, any>[]>([]);
  const [device, setDevice] = useState<"desktop" | "mobile">("mobile");
  const [publishing, setPublishing] = useState(false);
  const [blockNotice, setBlockNotice] = useState<string | null>(null);

  const isOpen = Boolean(product);

  const openProductInBuilder = (target: NonNullable<ProductImportModalProps["product"]>) => {
    const baseImages = Array.from(
      new Set(
        [
          ...(Array.isArray(target.images) ? target.images : []),
          ...(target.image ? [target.image] : []),
        ].filter(Boolean),
      ),
    ).slice(0, 12);

    const existingClone = Array.isArray(target.landingBlocks)
      ? target.landingBlocks.find((b) => b?.type === "shopifyClone" && typeof b?.html === "string")
      : undefined;

    const starterHtml =
      existingClone?.html ||
      buildShopifyStarterHtml({
        title: target.name,
        description: target.description,
        price: Number(target.price ?? 0),
        promoPrice: target.promoPrice,
        images: baseImages,
      });

    const cloneImages =
      Array.isArray(existingClone?.images) && existingClone.images.length > 0
        ? existingClone.images
        : baseImages;

    setPreview({
      sourceName: existingClone ? "Constructor Shopify" : "Plantilla Landing Shopify",
      sourceUrl: existingClone?.sourceUrl || "",
      isShopify: true,
      shopifyCloneHtml: starterHtml,
      title: target.name,
      description: target.description || "",
      images: cloneImages,
      rating: { average: 4.9, count: 320 },
      badges: ["Pago al recibir", "Envío rápido"],
      specifications: target.specifications || [],
      reviews: [],
      landingBlocks: [],
    });
    setSelectedImages(cloneImages);
    setEditedShopifyHtml(null);
    setAccentColor(existingClone?.accentColor || "#F05822");
    setFontStyle(existingClone?.fontStyle || "modern");
    setUseOriginalShopifyStyle(!(existingClone?.accentColor || existingClone?.fontStyle));
    setOrderModal({ ...DEFAULT_ORDER_MODAL, ...(existingClone?.orderModal || {}) });
    setStickyBar({ ...DEFAULT_STICKY_BAR, ...(existingClone?.stickyBar || {}) });
    setFunnelHeader({
      ...DEFAULT_FUNNEL_HEADER,
      brandTitle: target.name,
      ...(existingClone?.funnelHeader || {}),
    });
    setEditableModularBlocks([]);
    setStep("preview");
  };

  useEffect(() => {
    if (!product) return;
    setUrl("");
    setRawText("");
    setShowRawText(false);
    setCustomTitle(product.name);
    setReplaceName(true);
    setActivePhotoIdx(0);
    setEditedShopifyHtml(null);
    setDevice("mobile");
    setPublishing(false);
    setBlockNotice(null);

    const baseImages = Array.from(
      new Set([
        ...(Array.isArray(product.images) ? product.images : []),
        ...(product.image ? [product.image] : []),
      ].filter(Boolean)),
    ).slice(0, 12);

    if (openDirectBuilder) {
      openProductInBuilder(product);
      return;
    }

    setStep("ask");
    setPreview(null);
    setSelectedImages(baseImages);
    setAccentColor("#F05822");
    setFontStyle("modern");
    setUseOriginalShopifyStyle(true);
    setOrderModal(DEFAULT_ORDER_MODAL);
    setStickyBar(DEFAULT_STICKY_BAR);
    setFunnelHeader({ ...DEFAULT_FUNNEL_HEADER, brandTitle: product.name });
    setEditableModularBlocks([]);
  }, [isOpen, product?.id, openDirectBuilder]);

  useEffect(() => {
    if (step !== "loading") return;
    setLoadingMsgIdx(0);
    const t = setInterval(() => setLoadingMsgIdx((i) => (i + 1) % LOADING_STEPS.length), 2200);
    return () => clearInterval(t);
  }, [step]);

  const isShopifyClone = Boolean(preview?.isShopify && preview?.shopifyCloneHtml);

  const activeBlocks = useMemo(() => {
    if (!preview) return [];
    if (preview.isShopify && preview.shopifyCloneHtml) {
      return [
        {
          id: "shopify-clone",
          type: "shopifyClone",
          html: editedShopifyHtml || preview.shopifyCloneHtml,
          sourceUrl: preview.sourceUrl,
          images: selectedImages,
          orderModal,
          stickyBar,
          funnelHeader,
          ...(!useOriginalShopifyStyle ? { accentColor, fontStyle } : {}),
        },
      ];
    }
    const base = editableModularBlocks.filter((b) => b?.type !== "theme");
    return [
      { id: "theme-cfg", type: "theme", accentColor, fontStyle },
      ...base,
    ];
  }, [preview, editedShopifyHtml, editableModularBlocks, selectedImages, accentColor, fontStyle, useOriginalShopifyStyle, orderModal, stickyBar, funnelHeader]);

  const moveModularBlock = (index: number, delta: number) => {
    setEditableModularBlocks((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const removeModularBlock = (index: number) => {
    setEditableModularBlocks((prev) => prev.filter((_, i) => i !== index));
  };

  const updateModularBlock = (index: number, patch: Record<string, any>) => {
    setEditableModularBlocks((prev) => prev.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  };

  const activeFontFamily =
    FONT_PRESETS.find((f) => f.id === fontStyle)?.family || FONT_PRESETS[0].family;

  if (!product) return null;

  const displayTitle = replaceName && customTitle.trim() ? customTitle.trim() : product.name;
  const unitPrice = Number(product.price ?? 0);

  const handlePublishAsIs = () => {
    openProductInBuilder(product);
  };

  const handlePublishDirectWithoutBuilder = async () => {
    setPublishing(true);
    try {
      await onPublishNormal();
      onClose();
    } finally {
      setPublishing(false);
    }
  };

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() && !rawText.trim()) {
      toast.error("Pega un enlace de producto o su descripción");
      return;
    }
    setBlockNotice(null);
    setStep("loading");
    try {
      const res = await fetch(`${API_URL}/storefront/admin/import-preview`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({
          url: url.trim() || undefined,
          rawText: rawText.trim() || undefined,
          productName: product.name,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || "No se pudo leer ese enlace");
        setStep("url");
        return;
      }
      const result = data as ImportedPreview;
      if (result.blocked) {
        setBlockNotice(result.blockHint || "Esta tienda bloqueó la lectura directa. Pega el texto del producto aquí abajo.");
        setShowRawText(true);
        setStep("url");
        return;
      }
      setPreview(result);
      setCustomTitle(result.title || product.name);
      setSelectedImages(result.images.slice(0, 12));
      setActivePhotoIdx(0);
      setUseOriginalShopifyStyle(Boolean(result.isShopify && result.shopifyCloneHtml));
      setEditedShopifyHtml(null);
      setEditableModularBlocks((result.landingBlocks ?? []).filter((b) => b?.type !== "theme"));
      if (result.suggestedTheme?.accentColor) setAccentColor(result.suggestedTheme.accentColor);
      if (result.suggestedTheme?.fontStyle) setFontStyle(result.suggestedTheme.fontStyle);
      setStep("ready");
    } catch {
      toast.error("Error de conexión al analizar el enlace");
      setStep("url");
    }
  };

  const toggleImage = (imgUrl: string) => {
    setSelectedImages((prev) => {
      let next: string[];
      if (prev.includes(imgUrl)) {
        next = prev.filter((u) => u !== imgUrl);
      } else {
        if (prev.length >= 12) {
          toast.info("Máximo 12 imágenes en galería");
          return prev;
        }
        next = [...prev, imgUrl];
      }
      setActivePhotoIdx((idx) => (idx >= next.length ? 0 : idx));
      return next;
    });
  };

  const handleApplyAndPublish = async () => {
    if (!preview) return;
    const htmlSource = editedShopifyHtml || preview.shopifyCloneHtml || "";
    const extractedFromHtml =
      selectedImages.length > 0
        ? selectedImages
        : Array.from(htmlSource.matchAll(/<img[^>]+src=["']([^"']+)["']/gi))
            .map((m) => m[1])
            .filter((u) => u && !u.includes("placehold.co"))
            .slice(0, 5);

    if (draftMode || product.id === "draft") {
      onApplyDraft?.({
        ...(replaceName && customTitle.trim() ? { name: customTitle.trim() } : {}),
        description: preview.description,
        images: extractedFromHtml,
        specifications: preview.specifications,
        landingBlocks: activeBlocks,
      });
      toast.success("Página landing lista y aplicada al producto");
      onClose();
      return;
    }
    setPublishing(true);
    try {
      const res = await fetch(`${API_URL}/storefront/admin/import-apply/${product.id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({
          branchId: localStorage.getItem("currentBranchId") || undefined,
          ...(replaceName && customTitle.trim() ? { name: customTitle.trim() } : {}),
          description: preview.description,
          images: extractedFromHtml,
          specifications: preview.specifications,
          landingBlocks: activeBlocks,
          publish: true,
        }),
      });
      const saved = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(saved.message || "No se pudo publicar");
      onApplyDraft?.({
        ...(replaceName && customTitle.trim() ? { name: customTitle.trim() } : {}),
        description: preview.description,
        images: extractedFromHtml,
        specifications: preview.specifications,
        landingBlocks: activeBlocks,
      });
      toast.success(`"${saved.name || displayTitle}" publicado en Syncro Shop`);
      onPublishedWithImport(saved);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "No se pudo guardar y publicar");
    } finally {
      setPublishing(false);
    }
  };

  const galleryForPreview = selectedImages.length > 0 ? selectedImages : product.image ? [product.image] : [];

  return (
    <Dialog open={Boolean(product)} onOpenChange={(open) => { if (!open && !publishing) onClose(); }}>
      <DialogContent
        data-paper="1"
        style={{
          colorScheme: "light",
          ["--background" as any]: "#ffffff",
          ["--foreground" as any]: "#0f172a",
          ["--card" as any]: "#ffffff",
          ["--card-foreground" as any]: "#0f172a",
          ["--popover" as any]: "#ffffff",
          ["--popover-foreground" as any]: "#0f172a",
          ["--secondary" as any]: "#f1f5f9",
          ["--secondary-foreground" as any]: "#0f172a",
          ["--muted" as any]: "#f1f5f9",
          ["--muted-foreground" as any]: "#475569",
          ["--accent" as any]: "#f1f5f9",
          ["--accent-foreground" as any]: "#0f172a",
          ["--border" as any]: "#e2e8f0",
          ["--input" as any]: "#cbd5e1",
          backgroundColor: "#ffffff",
          color: "#0f172a",
        }}
        className={cn(
          "overflow-hidden p-0 bg-white text-slate-900",
          step === "preview"
            ? isShopifyClone
              ? "sm:max-w-[96vw] lg:max-w-[1360px]"
              : "sm:max-w-5xl"
            : step === "ask"
              ? "sm:max-w-md"
              : "sm:max-w-xl",
        )}
      >
        {/* ── STEP 1: ULTRA-MINIMALIST ASK ── */}
        {step === "ask" && (
          <div className="p-6 space-y-5">
            <DialogHeader className="space-y-1.5">
              <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <IconSparkles className="h-5 w-5" />
              </div>
              <DialogTitle className="text-lg font-bold">¿Importar contenido?</DialogTitle>
              <DialogDescription className="text-xs">
                Trae fotos, textos y bloques de venta desde otra tienda para <strong>{product.name}</strong>.
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-2 gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={publishing}
                onClick={handlePublishAsIs}
                className="h-11 rounded-xl font-semibold"
              >
                No, publicar así
              </Button>
              <Button
                type="button"
                disabled={publishing}
                onClick={() => setStep("url")}
                className="h-11 rounded-xl font-bold gap-1.5"
              >
                <IconSparkles className="h-4 w-4" />
                Sí, importar
              </Button>
            </div>
            <button
              type="button"
              disabled={publishing}
              onClick={handlePublishDirectWithoutBuilder}
              className="w-full text-center text-[11px] text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline"
            >
              {publishing ? "Publicando..." : "Publicar rápido sin abrir constructor"}
            </button>
          </div>
        )}

        {/* ── STEP 2: URL INPUT ── */}
        {step === "url" && (
          <form onSubmit={handleExtract} className="p-6 space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-lg font-bold">
                <IconWorld className="h-5 w-5 text-primary" />
                Pegar enlace del producto
              </DialogTitle>
              <DialogDescription className="text-xs">
                Amazon, AliExpress, SHEIN, Mercado Libre, Shopify o cualquier tienda online.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Label htmlFor="import-url" className="text-xs font-semibold">URL del producto</Label>
              <div className="relative">
                <IconLink className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="import-url"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://..."
                  className="pl-9"
                  autoFocus
                />
              </div>
            </div>

            {blockNotice && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                {blockNotice}
              </div>
            )}

            <div>
              <button
                type="button"
                onClick={() => setShowRawText((v) => !v)}
                className="text-xs font-semibold text-primary hover:underline"
              >
                {showRawText ? "Ocultar texto manual" : "Pegar texto/reseñas manualmente"}
              </button>
              {showRawText && (
                <textarea
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  rows={4}
                  placeholder="Pega aquí la descripción o reseñas copiadas..."
                  className="mt-2 w-full rounded-xl border bg-background p-3 text-xs outline-none focus:border-primary"
                />
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep(preview ? "preview" : "ask")}
              >
                <IconArrowLeft className="mr-1 h-4 w-4" /> Volver
              </Button>
              <Button type="submit" className="gap-1.5">
                <IconSparkles className="h-4 w-4" /> Extraer todo
              </Button>
            </div>
          </form>
        )}

        {/* ── STEP 3: LOADING ── */}
        {step === "loading" && (
          <div className="flex flex-col items-center justify-center gap-4 px-6 py-14 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <IconLoader2 className="h-7 w-7 animate-spin" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-foreground">{LOADING_STEPS[loadingMsgIdx]}</p>
              <p className="text-xs text-muted-foreground">Extrayendo imágenes, GIFs, videos y reseñas...</p>
            </div>
          </div>
        )}

        {/* ── STEP 4: READY (SUMMARY + NAME UPDATE + VER / PUBLICAR) ── */}
        {step === "ready" && preview && (
          <div className="max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <DialogHeader>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">{preview.sourceName}</Badge>
                {preview.rating && (
                  <Badge variant="secondary" className="gap-1">
                    <IconStarFilled className="h-3 w-3 text-amber-500" />
                    {preview.rating.average.toFixed(1)} ({preview.rating.count})
                  </Badge>
                )}
                {(preview.videos?.length ?? 0) > 0 && (
                  <Badge variant="outline" className="gap-1">
                    <IconVideo className="h-3 w-3" /> {preview.videos!.length} video(s)
                  </Badge>
                )}
              </div>
              <DialogTitle className="text-lg font-bold">Contenido importado</DialogTitle>
            </DialogHeader>

            {/* Editable Imported Name */}
            <div className="space-y-2 rounded-xl border bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-bold">Cambiar nombre principal del producto</Label>
                <Switch checked={replaceName} onCheckedChange={setReplaceName} />
              </div>
              {replaceName && (
                <Input
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  className="bg-background text-sm font-semibold"
                  placeholder="Nombre comercial del producto"
                />
              )}
            </div>

            {/* Selectable Multimedia (up to 12 photos/GIFs) */}
            {preview.images.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">
                  Multimedia detectada ({selectedImages.length}/{Math.min(12, preview.images.length)} seleccionadas)
                </p>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 max-h-48 overflow-y-auto pr-1">
                  {preview.images.map((imgUrl) => {
                    const active = selectedImages.includes(imgUrl);
                    const isGif = /\.gif(\?|$)/i.test(imgUrl);
                    return (
                      <button
                        key={imgUrl}
                        type="button"
                        onClick={() => toggleImage(imgUrl)}
                        className={cn(
                          "relative aspect-square overflow-hidden rounded-xl border-2 bg-white transition",
                          active ? "border-primary ring-2 ring-primary/20" : "border-border opacity-40 hover:opacity-80",
                        )}
                      >
                        <img src={imgUrl} alt="" className="h-full w-full object-cover" />
                        {isGif && (
                          <span className="absolute left-1 bottom-1 rounded bg-black/75 px-1 text-[9px] font-bold text-white">GIF</span>
                        )}
                        {active && (
                          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-white">
                            <IconCheck className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 rounded-xl border bg-muted/20 p-2.5 text-center">
              <div>
                <p className="text-sm font-extrabold">{preview.images.length + (preview.videos?.length ?? 0)}</p>
                <p className="text-[10px] text-muted-foreground">Fotos / Videos</p>
              </div>
              <div className="border-x">
                <p className="text-sm font-extrabold">{activeBlocks.length}</p>
                <p className="text-[10px] text-muted-foreground">Bloques UI</p>
              </div>
              <div>
                <p className="text-sm font-extrabold">{preview.reviews.length}</p>
                <p className="text-[10px] text-muted-foreground">Reseñas</p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t pt-3">
              <Button type="button" variant="ghost" size="sm" onClick={() => setStep("url")} disabled={publishing}>
                <IconArrowLeft className="mr-1 h-4 w-4" /> Otra URL
              </Button>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={() => setStep("preview")} disabled={publishing} className="gap-1.5">
                  <IconEye className="h-4 w-4" /> Ver
                </Button>
                <Button type="button" onClick={handleApplyAndPublish} disabled={publishing} className="gap-1.5">
                  {publishing ? <IconLoader2 className="h-4 w-4 animate-spin" /> : <IconRocket className="h-4 w-4" />}
                  Publicar
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 5: REALISTIC FINAL PRESENTATION PREVIEW (DESKTOP + MOBILE + 3 TEMPLATES) ── */}
        {step === "preview" && preview && (
          <div className="flex max-h-[92vh] flex-col">
            {/* Top Bar — pr-12 keeps Publish button cleanly clear of Dialog close X */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-4 py-3 pr-12">
              <div className="flex items-center gap-1.5">
                {openDirectBuilder ? (
                  <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={publishing}>
                    <IconX className="mr-1 h-4 w-4" /> Cerrar
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep("ready")} disabled={publishing}>
                    <IconArrowLeft className="mr-1 h-4 w-4" /> Volver
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setStep("url")}
                  disabled={publishing}
                  className="gap-1.5 text-xs"
                >
                  <IconWorld className="h-3.5 w-3.5 text-primary" /> Importar URL
                </Button>
              </div>

              {/* Device Preview Switcher (Mobile iPhone / Desktop) */}
              <div className="flex items-center gap-1 rounded-xl border bg-background p-1">
                <button
                  type="button"
                  onClick={() => setDevice("mobile")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition",
                    device === "mobile" ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <IconDeviceMobile className="h-4 w-4" />
                  Móvil
                </button>
                <button
                  type="button"
                  onClick={() => setDevice("desktop")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition",
                    device === "desktop" ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <IconDeviceDesktop className="h-4 w-4" />
                  Escritorio
                </button>
              </div>

              <Button type="button" size="sm" onClick={handleApplyAndPublish} disabled={publishing} className="gap-1.5">
                {publishing ? <IconLoader2 className="h-4 w-4 animate-spin" /> : <IconRocket className="h-4 w-4" />}
                {draftMode || product.id === "draft" ? "Guardar diseño y activar" : "Publicar ahora"}
              </Button>
            </div>

            {isShopifyClone && preview.shopifyCloneHtml ? (
              /* FULL WYSIWYG VISUAL BUILDER FOR CLONED SHOPIFY PAGES */
              <ShopifyVisualBuilder
                originalHtml={preview.shopifyCloneHtml}
                productName={displayTitle}
                productPrice={unitPrice}
                selectedImages={selectedImages}
                allScrapedImages={preview.images}
                device={device}
                accentColor={accentColor}
                fontStyle={fontStyle}
                useOriginalShopifyStyle={useOriginalShopifyStyle}
                orderModal={orderModal}
                stickyBar={stickyBar}
                funnelHeader={funnelHeader}
                onOrderModalChange={setOrderModal}
                onStickyBarChange={setStickyBar}
                onFunnelHeaderChange={setFunnelHeader}
                onAccentChange={(hex) => {
                  setUseOriginalShopifyStyle(false);
                  setAccentColor(hex);
                }}
                onFontChange={(f) => {
                  setUseOriginalShopifyStyle(false);
                  setFontStyle(f);
                }}
                onUseOriginalStyle={() => setUseOriginalShopifyStyle(true)}
                onHtmlChange={setEditedShopifyHtml}
              />
            ) : (
            <>
            {/* Live Color & Typography Bar (Non-Shopify modular preview) */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-background px-4 py-2.5">
              {/* Accent Color Picker */}
              <div className="flex items-center gap-2">
                {isShopifyClone && (
                  <button
                    type="button"
                    onClick={() => setUseOriginalShopifyStyle(true)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition",
                      useOriginalShopifyStyle
                        ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Original Shopify
                  </button>
                )}
                <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <IconPalette className="h-3.5 w-3.5" /> Color:
                </span>
                <div className="flex items-center gap-1.5">
                  {ACCENT_PRESETS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      onClick={() => {
                        setUseOriginalShopifyStyle(false);
                        setAccentColor(c.hex);
                      }}
                      style={{ backgroundColor: c.hex }}
                      className={cn(
                        "h-5 w-5 rounded-full border transition-transform",
                        !useOriginalShopifyStyle && accentColor.toLowerCase() === c.hex.toLowerCase()
                          ? "scale-115 ring-2 ring-offset-2 ring-slate-900"
                          : "border-black/15 hover:scale-110",
                      )}
                    />
                  ))}
                  <label
                    title="Color personalizado"
                    className="relative flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-slate-400 bg-white text-[10px] font-bold text-slate-600 hover:border-slate-800"
                  >
                    +
                    <input
                      type="color"
                      value={accentColor}
                      onChange={(e) => {
                        setUseOriginalShopifyStyle(false);
                        setAccentColor(e.target.value);
                      }}
                      className="absolute inset-0 cursor-pointer opacity-0"
                    />
                  </label>
                </div>
              </div>

              {/* Typography Picker */}
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <IconTypography className="h-3.5 w-3.5" /> Fuente:
                </span>
                {FONT_PRESETS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setUseOriginalShopifyStyle(false);
                      setFontStyle(f.id);
                    }}
                    style={{ fontFamily: f.family }}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs font-bold transition",
                      !useOriginalShopifyStyle && fontStyle === f.id
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Preview Canvas */}
            <div className="flex-1 overflow-y-auto bg-[#ece8e1] p-4 sm:p-6">
              <div
                style={{ fontFamily: activeFontFamily }}
                className={cn(
                  "mx-auto bg-[#f8fafc] transition-all duration-300",
                  device === "mobile"
                    ? "w-full max-w-[390px] overflow-hidden rounded-[38px] border-[10px] border-slate-900 shadow-2xl"
                    : "w-full rounded-2xl border shadow-sm",
                )}
              >
                {/* iPhone Status Bar when mobile */}
                {device === "mobile" && (
                  <div className="flex items-center justify-between bg-white px-5 pt-2.5 pb-1.5 text-[11px] font-bold text-slate-800 border-b border-slate-100">
                    <span>← Syncro Shop</span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
                      Pagas al recibir
                    </span>
                    <span>🛒</span>
                  </div>
                )}

                <div className={cn("space-y-6", device === "mobile" ? "p-4" : "p-6 sm:p-8")}>
                  {/* HERO: Gallery + Real Final COD Purchase Panel */}
                  <div className={cn("grid gap-6 items-start", device === "desktop" ? "md:grid-cols-2" : "grid-cols-1")}>
                    {/* Gallery */}
                    <div className="space-y-2.5">
                      <div className="relative aspect-square overflow-hidden rounded-2xl border bg-white flex items-center justify-center">
                        {galleryForPreview[activePhotoIdx] ? (
                          <img src={galleryForPreview[activePhotoIdx]} alt={displayTitle} className="h-full w-full object-contain" />
                        ) : (
                          <IconPhoto className="h-12 w-12 text-muted-foreground/30" />
                        )}
                        <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-900 shadow-xs">
                          <IconShieldCheck className="h-3 w-3 text-emerald-600" /> Pagas al recibir
                        </span>
                      </div>
                      {galleryForPreview.length > 1 && (
                        <div className="flex gap-1.5 overflow-x-auto pb-1">
                          {galleryForPreview.map((img, i) => (
                            <button
                              key={img + i}
                              type="button"
                              onClick={() => setActivePhotoIdx(i)}
                              className={cn(
                                "h-12 w-12 shrink-0 overflow-hidden rounded-xl border-2 bg-white",
                                i === activePhotoIdx ? "border-primary" : "border-border opacity-70",
                              )}
                            >
                              <img src={img} alt="" className="h-full w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Real Final Purchase Panel Preview (Packs + 3D Button + WhatsApp COD Form) */}
                    <div className="rounded-2xl border bg-white p-4 sm:p-5 space-y-4 shadow-xs">
                      <div className="flex flex-wrap gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                          <IconFlame className="h-3 w-3" /> Alta demanda
                        </span>
                        {preview.badges.map((b) => (
                          <span key={b} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold text-primary">
                            {b}
                          </span>
                        ))}
                      </div>

                      <h2 className="text-xl font-black leading-tight text-slate-900">{displayTitle}</h2>

                      {preview.rating && (
                        <div className="flex items-center gap-1.5 text-xs">
                          <div className="flex text-amber-400">
                            {[1, 2, 3, 4, 5].map((n) => <IconStarFilled key={n} className="h-3.5 w-3.5" />)}
                          </div>
                          <span className="font-bold">{preview.rating.average.toFixed(1)}</span>
                          <span className="text-slate-500">({preview.rating.count} reseñas)</span>
                        </div>
                      )}

                      <div className="rounded-xl border border-[#f2dfd4] bg-[#FFF7F2] p-3">
                        <p className="text-2xl font-black text-slate-900">${unitPrice.toFixed(2)}</p>
                        <p className="text-[11px] font-semibold text-emerald-700">IVA incluido · Pagas solo al recibir</p>
                      </div>

                      {/* Packs 1x / 2x / 3x Preview */}
                      <div className="space-y-1.5">
                        {[
                          { q: 1, t: "1 Unidad", badge: null },
                          { q: 2, t: "2 Unidades", badge: "MÁS POPULAR" },
                          { q: 3, t: "3 Unidades", badge: "PACK AHORRO" },
                        ].map((pk) => (
                          <div
                            key={pk.q}
                            style={pk.q === 2 ? { borderColor: accentColor, backgroundColor: `${accentColor}12` } : undefined}
                            className={cn(
                              "flex items-center justify-between rounded-xl border-2 px-3 py-2 text-xs",
                              pk.q === 2 ? "" : "border-slate-200 bg-white",
                            )}
                          >
                            <div className="flex items-center gap-2 font-bold text-slate-900">
                              <span>{pk.t}</span>
                              {pk.badge && (
                                <span
                                  style={{ backgroundColor: pk.q === 2 ? accentColor : "#059669" }}
                                  className="rounded-full px-1.5 py-0.5 text-[9px] font-black text-white"
                                >
                                  {pk.badge}
                                </span>
                              )}
                            </div>
                            <span className="font-black text-slate-900">${(unitPrice * pk.q).toFixed(2)}</span>
                          </div>
                        ))}
                      </div>

                      {/* 3D Tactile COD Button Preview */}
                      <div
                        style={{ backgroundColor: accentColor, borderBottomColor: "rgba(0,0,0,0.28)" }}
                        className="w-full rounded-xl border-b-[4px] py-3 text-center text-xs font-extrabold uppercase tracking-wide text-white shadow-md"
                      >
                        ⚡ COMPRAR AHORA · ${(unitPrice * 2).toFixed(2)}
                      </div>

                      {/* Mini COD Form Preview with WhatsApp +58 */}
                      <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                        <p className="text-[11px] font-extrabold text-slate-800">Completa tu pedido (pagas al recibir)</p>
                        <div className="grid grid-cols-3 gap-1 text-[10px] font-bold">
                          <span className="rounded-lg border border-primary bg-primary/10 py-1 text-center text-primary">📞 Llámenme</span>
                          <span className="rounded-lg border bg-white py-1 text-center text-slate-600">💬 WhatsApp</span>
                          <span className="rounded-lg border bg-white py-1 text-center text-slate-600">🕒 Tarde</span>
                        </div>
                        <div className="rounded-lg border bg-white px-2.5 py-1.5 text-[11px] text-slate-400">Nombre y apellido</div>
                        <div className="flex overflow-hidden rounded-lg border border-[#d6cfc2] bg-white text-[11px]">
                          <span className="bg-[#f6efe4] border-r border-[#d6cfc2] px-2 py-1.5 font-extrabold text-slate-900">🟢 +58</span>
                          <span className="px-2.5 py-1.5 text-slate-400">412 123 4567</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* EDITABLE MODULAR BLOCKS FOR NON-SHOPIFY (Move Up/Down, Inline Edit, Delete) */}
                  <div className="space-y-6 pt-2">
                    {editableModularBlocks.map((b, idx) => {
                      const wrapBlock = (content: React.ReactNode) => (
                        <div
                          key={b.id || idx}
                          className="group relative rounded-2xl border border-transparent p-1 transition hover:border-dashed hover:border-primary/70 hover:bg-primary/[0.02]"
                        >
                          <div className="absolute -top-3 right-2 z-10 hidden items-center gap-1 rounded-lg bg-slate-900 px-1.5 py-0.5 text-white shadow-md group-hover:flex">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveModularBlock(idx, -1)}
                              className="rounded p-1 hover:bg-white/15 disabled:opacity-30"
                              title="Subir bloque"
                            >
                              <IconArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === editableModularBlocks.length - 1}
                              onClick={() => moveModularBlock(idx, 1)}
                              className="rounded p-1 hover:bg-white/15 disabled:opacity-30"
                              title="Bajar bloque"
                            >
                              <IconArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeModularBlock(idx)}
                              className="rounded p-1 text-rose-300 hover:bg-rose-600 hover:text-white"
                              title="Eliminar bloque"
                            >
                              <IconTrash className="h-3 w-3" />
                            </button>
                          </div>
                          {content}
                        </div>
                      );

                      if (b.type === "text") {
                        return wrapBlock(
                          <div className="mx-auto max-w-2xl text-center space-y-2 px-2">
                            {b.title && (
                              <h3
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => updateModularBlock(idx, { title: e.currentTarget.textContent || "" })}
                                className={cn("text-xl sm:text-3xl leading-tight text-slate-900 outline-none focus:ring-2 focus:ring-primary/30 rounded-lg", fontStyle === "bold" ? "font-black uppercase" : "font-black tracking-tight")}
                              >
                                {b.title}
                              </h3>
                            )}
                            {b.body && (
                              <p
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => updateModularBlock(idx, { body: e.currentTarget.textContent || "" })}
                                className="text-xs sm:text-sm leading-relaxed text-slate-600 outline-none focus:ring-2 focus:ring-primary/30 rounded-lg"
                              >
                                {b.body}
                              </p>
                            )}
                          </div>,
                        );
                      }
                      if (b.type === "image" && b.url) {
                        return wrapBlock(
                          <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl border bg-white shadow-xs">
                            <img src={b.url} alt="" className="w-full max-h-[460px] object-contain" />
                          </div>,
                        );
                      }
                      if (b.type === "video" && b.url) {
                        return wrapBlock(
                          <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl bg-slate-900 shadow-xs">
                            {/\.(mp4|webm|mov)(\?|$)/i.test(b.url) ? (
                              <video src={b.url} autoPlay muted loop playsInline controls className="w-full" />
                            ) : (
                              <div className="p-6 text-center text-xs text-white">Video incrustado: {b.url}</div>
                            )}
                          </div>,
                        );
                      }
                      if (b.type === "slider" && Array.isArray(b.items)) {
                        return wrapBlock(
                          <div className="space-y-3">
                            <div className="text-center space-y-1 px-2">
                              {b.title && <h3 className="text-lg sm:text-2xl font-black text-slate-900">{b.title}</h3>}
                              {b.subtitle && <p className="text-xs text-slate-600">{b.subtitle}</p>}
                            </div>
                            <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2">
                              {b.items.map((it: any, i: number) => (
                                <div
                                  key={i}
                                  className={cn(
                                    "shrink-0 snap-center overflow-hidden rounded-2xl border bg-white shadow-xs",
                                    device === "mobile" ? "w-[78%]" : "w-[31%]",
                                  )}
                                >
                                  {it.url && (
                                    <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                                      <img src={it.url} alt={it.title} className="h-full w-full object-cover" />
                                    </div>
                                  )}
                                  <div className="p-3 space-y-1">
                                    <span className="inline-block h-1 w-7 rounded-full" style={{ backgroundColor: accentColor }} />
                                    <p className="text-xs font-extrabold text-slate-900">{it.title}</p>
                                    {it.text && <p className="text-[11px] leading-relaxed text-slate-600">{it.text}</p>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>,
                        );
                      }
                      if (b.type === "comparison" && Array.isArray(b.rows)) {
                        return wrapBlock(
                          <div className="space-y-3">
                            {b.title && <h3 className="text-center text-lg sm:text-2xl font-black text-slate-900">{b.title}</h3>}
                            <div className="overflow-hidden rounded-2xl border bg-white shadow-xs">
                              <div className="grid grid-cols-[1fr_76px_76px] items-center border-b text-[11px] font-bold">
                                <div className="px-3 py-2.5 text-slate-500">Característica</div>
                                <div className="px-1.5 py-2.5 text-center text-white" style={{ backgroundColor: accentColor }}>
                                  {b.usLabel || "Nuestro"}
                                </div>
                                <div className="bg-slate-50 px-1.5 py-2.5 text-center text-slate-600">
                                  {b.othersLabel || "Otros"}
                                </div>
                              </div>
                              <div className="divide-y">
                                {b.rows.map((row: any, i: number) => (
                                  <div key={i} className="grid grid-cols-[1fr_76px_76px] items-center text-[11px]">
                                    <div className="px-3 py-2.5 font-medium text-slate-800">{row.feature}</div>
                                    <div className="flex justify-center py-2.5" style={{ backgroundColor: `${accentColor}12` }}>
                                      <span className="flex h-5 w-5 items-center justify-center rounded-full text-white" style={{ backgroundColor: accentColor }}>
                                        <IconCheck className="h-3 w-3" />
                                      </span>
                                    </div>
                                    <div className="flex justify-center bg-slate-50/50 py-2.5">
                                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-slate-500">
                                        {row.others ? <IconCheck className="h-3 w-3 text-emerald-600" /> : <IconX className="h-3 w-3" />}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>,
                        );
                      }
                      if (b.type === "stats" && Array.isArray(b.items)) {
                        return wrapBlock(
                          <div className="rounded-2xl border bg-white p-5 space-y-3.5 shadow-xs">
                            <div className="text-center space-y-0.5">
                              {b.title && <h3 className="text-base sm:text-xl font-black text-slate-900">{b.title}</h3>}
                              {b.subtitle && <p className="text-[11px] text-slate-500">{b.subtitle}</p>}
                            </div>
                            <div className="space-y-3">
                              {b.items.map((st: any, i: number) => (
                                <div key={i} className="space-y-1">
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-xs font-medium text-slate-800">{st.label}</span>
                                    <span className="text-base font-black tabular-nums" style={{ color: accentColor }}>
                                      {st.percent}%
                                    </span>
                                  </div>
                                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                                    <div className="h-full rounded-full" style={{ width: `${st.percent}%`, backgroundColor: accentColor }} />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>,
                        );
                      }
                      if (b.type === "benefits" && Array.isArray(b.items)) {
                        return wrapBlock(
                          <div className="rounded-2xl border bg-white p-5 space-y-3">
                            <h3 className="text-center text-base font-black text-slate-900">{b.title}</h3>
                            <div className={cn("grid gap-2.5", device === "desktop" ? "sm:grid-cols-2" : "grid-cols-1")}>
                              {b.items.map((it: any, i: number) => (
                                <div key={i} className="flex items-start gap-2 rounded-xl bg-slate-50 p-3">
                                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: `${accentColor}1A`, color: accentColor }}>
                                    <IconCheck className="h-3.5 w-3.5" />
                                  </span>
                                  <div>
                                    <p className="text-xs font-bold text-slate-900">{it.title}</p>
                                    {it.text && <p className="text-[11px] text-slate-600">{it.text}</p>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>,
                        );
                      }
                      if (b.type === "testimonials" && Array.isArray(b.items)) {
                        return wrapBlock(
                          <div className="rounded-2xl border bg-white p-5 space-y-3">
                            <h3 className="text-center text-base font-black text-slate-900">{b.title}</h3>
                            <div className={cn("grid gap-3", device === "desktop" ? "sm:grid-cols-2" : "grid-cols-1")}>
                              {b.items.map((r: any, i: number) => (
                                <div key={i} className="rounded-xl border bg-slate-50/70 p-3 space-y-1">
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-slate-900">{r.name}</span>
                                    <span className="text-[11px] text-amber-500">{"★".repeat(r.rating || 5)}</span>
                                  </div>
                                  <p className="text-xs text-slate-600">“{r.text}”</p>
                                </div>
                              ))}
                            </div>
                          </div>,
                        );
                      }
                      if (b.type === "faq" && Array.isArray(b.items)) {
                        return wrapBlock(
                          <div className="rounded-2xl border bg-white p-5 space-y-2">
                            <h3 className="text-center text-base font-black text-slate-900">{b.title}</h3>
                            {b.items.map((f: any, i: number) => (
                              <div key={i} className="rounded-xl bg-slate-50 p-3">
                                <p className="text-xs font-bold text-slate-900">{f.question}</p>
                                <p className="mt-1 text-[11px] text-slate-600">{f.answer}</p>
                              </div>
                            ))}
                          </div>,
                        );
                      }
                      if (b.type === "trust") {
                        return wrapBlock(
                          <div className="grid grid-cols-3 gap-2 rounded-2xl border bg-white p-3 text-center">
                            <div className="space-y-1"><IconShieldCheck className="mx-auto h-4 w-4" style={{ color: accentColor }} /><p className="text-[10px] font-bold">Pagas al recibir</p></div>
                            <div className="space-y-1"><IconPhoneCall className="mx-auto h-4 w-4" style={{ color: accentColor }} /><p className="text-[10px] font-bold">Te llamamos</p></div>
                            <div className="space-y-1"><IconTruckDelivery className="mx-auto h-4 w-4" style={{ color: accentColor }} /><p className="text-[10px] font-bold">Envío rápido</p></div>
                          </div>,
                        );
                      }
                      if (b.type === "cta") {
                        return wrapBlock(
                          <div style={{ backgroundColor: accentColor }} className="rounded-3xl p-6 text-center text-white space-y-2 shadow-sm">
                            <h3
                              contentEditable
                              suppressContentEditableWarning
                              onBlur={(e) => updateModularBlock(idx, { title: e.currentTarget.textContent || "" })}
                              className="text-lg font-black outline-none"
                            >
                              {b.title}
                            </h3>
                            {b.text && <p className="text-xs text-white/90">{b.text}</p>}
                            <span
                              style={{ color: accentColor }}
                              className="mt-2 inline-block rounded-xl border-b-[3px] border-black/15 bg-white px-6 py-2 text-xs font-extrabold uppercase"
                            >
                              {b.buttonLabel || "Pedir ahora"}
                            </span>
                          </div>,
                        );
                      }
                      return null;
                    })}
                  </div>

                  {/* Specs */}
                  {preview.specifications.length > 0 && (
                    <div className="rounded-2xl border bg-white p-4 space-y-2">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Especificaciones</h3>
                      <dl className="divide-y rounded-xl border text-xs overflow-hidden">
                        {preview.specifications.map((s) => (
                          <div key={s.label} className="grid grid-cols-2 gap-2 px-3 py-2 odd:bg-slate-50">
                            <dt className="font-semibold text-slate-600">{s.label}</dt>
                            <dd className="font-medium text-slate-900">{s.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </div>
              </div>
            </div>
            </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
