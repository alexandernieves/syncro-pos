"use client";

import React, { useEffect, useState } from "react";
import { API_URL } from "@/lib/constants";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  IconArrowLeft,
  IconBuildingStore,
  IconCheck,
  IconEye,
  IconLink,
  IconLoader2,
  IconPhoto,
  IconRocket,
  IconShieldCheck,
  IconSparkles,
  IconStarFilled,
  IconTruckDelivery,
  IconWorld,
} from "@tabler/icons-react";

type ImportedPreview = {
  sourceName: string;
  sourceUrl: string;
  blocked?: boolean;
  blockHint?: string;
  title: string;
  description: string;
  images: string[];
  rating: { average: number; count: number } | null;
  badges: string[];
  specifications: { label: string; value: string }[];
  reviews: { name: string; text: string; rating: number }[];
  landingBlocks: Record<string, any>[];
};

type ProductImportModalProps = {
  product: { id: string; name: string; price?: number; image?: string | null } | null;
  onClose: () => void;
  onPublishNormal: () => Promise<void>;
  onPublishedWithImport: (saved: any) => void;
};

const LOADING_STEPS = [
  "Conectando con la tienda online...",
  "Extrayendo galería de imágenes y metadatos...",
  "Analizando reseñas, estrellas y especificaciones...",
  "Redactando ficha de venta estilo Shopify con IA...",
];

export function ProductImportModal({
  product,
  onClose,
  onPublishNormal,
  onPublishedWithImport,
}: ProductImportModalProps) {
  const [step, setStep] = useState<"ask" | "url" | "loading" | "ready" | "preview">("ask");
  const [url, setUrl] = useState("");
  const [rawText, setRawText] = useState("");
  const [showRawText, setShowRawText] = useState(false);
  const [loadingMsgIdx, setLoadingMsgIdx] = useState(0);
  const [preview, setPreview] = useState<ImportedPreview | null>(null);
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [blockNotice, setBlockNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!product) return;
    setStep("ask");
    setUrl("");
    setRawText("");
    setShowRawText(false);
    setPreview(null);
    setSelectedImages([]);
    setActivePhotoIdx(0);
    setPublishing(false);
    setBlockNotice(null);
  }, [product?.id]);

  useEffect(() => {
    if (step !== "loading") return;
    setLoadingMsgIdx(0);
    const t = setInterval(() => {
      setLoadingMsgIdx((i) => (i + 1) % LOADING_STEPS.length);
    }, 2200);
    return () => clearInterval(t);
  }, [step]);

  if (!product) return null;

  const handlePublishAsIs = async () => {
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
      setSelectedImages(result.images.slice(0, 5));
      setActivePhotoIdx(0);
      setStep("ready");
    } catch {
      toast.error("Error de conexión al analizar el enlace");
      setStep("url");
    }
  };

  const toggleImage = (imgUrl: string) => {
    setSelectedImages((prev) => {
      if (prev.includes(imgUrl)) return prev.filter((u) => u !== imgUrl);
      if (prev.length >= 5) {
        toast.info("Máximo 5 imágenes por producto en Syncro Shop");
        return prev;
      }
      return [...prev, imgUrl];
    });
  };

  const handleApplyAndPublish = async () => {
    if (!preview) return;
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
          description: preview.description,
          images: selectedImages,
          specifications: preview.specifications,
          landingBlocks: preview.landingBlocks,
          publish: true,
        }),
      });
      const saved = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(saved.message || "No se pudo publicar");
      toast.success(`"${product.name}" publicado con contenido importado en Syncro Shop`);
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
      <DialogContent className={cn("overflow-hidden p-0", step === "preview" ? "sm:max-w-4xl" : "sm:max-w-xl")}>
        {/* ── STEP 1: ASK YES / NO ── */}
        {step === "ask" && (
          <div className="p-6 space-y-5">
            <DialogHeader>
              <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <IconSparkles className="h-6 w-6" />
              </div>
              <DialogTitle className="text-xl font-bold">
                ¿Quieres importar contenido antes de publicar?
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed">
                Para <strong className="text-foreground">{product.name}</strong> puedes pegar un enlace de{" "}
                <strong>Amazon, AliExpress, SHEIN, Mercado Libre o Shopify</strong> y traer fotos, descripción vendedora, especificaciones, estrellas y reseñas en segundos.
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                disabled={publishing}
                onClick={handlePublishAsIs}
                className="h-auto flex-col items-start gap-1 rounded-2xl border-2 p-4 text-left hover:border-foreground/30"
              >
                <span className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                  {publishing ? <IconLoader2 className="h-4 w-4 animate-spin" /> : <IconBuildingStore className="h-4 w-4" />}
                  No, publicar así
                </span>
                <span className="text-xs font-normal text-muted-foreground">
                  Publica al instante tal como está ahora.
                </span>
              </Button>

              <Button
                type="button"
                disabled={publishing}
                onClick={() => setStep("url")}
                className="h-auto flex-col items-start gap-1 rounded-2xl p-4 text-left shadow-md"
              >
                <span className="flex items-center gap-1.5 text-sm font-bold">
                  <IconSparkles className="h-4 w-4" />
                  Sí, importar contenido
                </span>
                <span className="text-xs font-normal opacity-90">
                  Pega una URL y arma una ficha que venda.
                </span>
              </Button>
            </div>
          </div>
        )}

        {/* ── STEP 2: URL INPUT ── */}
        {step === "url" && (
          <form onSubmit={handleExtract} className="p-6 space-y-5">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-lg font-bold">
                <IconWorld className="h-5 w-5 text-primary" />
                Importar contenido desde cualquier tienda
              </DialogTitle>
              <DialogDescription className="text-xs">
                Pega el enlace del producto. Extraeremos fotos, descripción, especificaciones, beneficios, preguntas frecuentes y reseñas sin tocar tu precio ni stock.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-wrap gap-1.5">
              {["Amazon", "AliExpress", "SHEIN", "Mercado Libre", "Shopify", "Tiendas web"].map((store) => (
                <Badge key={store} variant="secondary" className="text-[11px] font-medium">
                  {store}
                </Badge>
              ))}
            </div>

            <div className="space-y-2">
              <Label htmlFor="import-url" className="text-xs font-semibold">
                Enlace (URL) del producto
              </Label>
              <div className="relative">
                <IconLink className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="import-url"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.amazon.com/... o https://es.aliexpress.com/..."
                  className="pl-9"
                  autoFocus
                />
              </div>
            </div>

            {blockNotice && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                <strong>Aviso:</strong> {blockNotice}
              </div>
            )}

            <div>
              <button
                type="button"
                onClick={() => setShowRawText((v) => !v)}
                className="text-xs font-semibold text-primary hover:underline"
              >
                {showRawText ? "Ocultar texto manual" : "¿La tienda tiene bloqueo? Pegar descripción/reseñas manualmente"}
              </button>
              {showRawText && (
                <textarea
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  rows={4}
                  placeholder="Copia y pega aquí el título, características o reseñas del producto desde tu navegador..."
                  className="mt-2 w-full rounded-xl border bg-background p-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={() => setStep("ask")}>
                <IconArrowLeft className="mr-1 h-4 w-4" />
                Volver
              </Button>
              <Button type="submit" className="gap-1.5">
                <IconSparkles className="h-4 w-4" />
                Extraer contenido
              </Button>
            </div>
          </form>
        )}

        {/* ── STEP 3: LOADING ── */}
        {step === "loading" && (
          <div className="flex flex-col items-center justify-center gap-4 px-6 py-14 text-center">
            <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <IconLoader2 className="h-8 w-8 animate-spin" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-bold text-foreground">{LOADING_STEPS[loadingMsgIdx]}</p>
              <p className="text-xs text-muted-foreground">
                Esto suele tardar entre 4 y 12 segundos.
              </p>
            </div>
          </div>
        )}

        {/* ── STEP 4: READY (VER + PUBLICAR) ── */}
        {step === "ready" && preview && (
          <div className="max-h-[85vh] overflow-y-auto p-6 space-y-5">
            <DialogHeader>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                  Importado de {preview.sourceName}
                </Badge>
                {preview.rating && (
                  <Badge variant="secondary" className="gap-1">
                    <IconStarFilled className="h-3.5 w-3.5 text-amber-500" />
                    {preview.rating.average.toFixed(1)} ({preview.rating.count})
                  </Badge>
                )}
                {preview.badges.map((b) => (
                  <Badge key={b} variant="outline" className="text-[11px]">
                    {b}
                  </Badge>
                ))}
              </div>
              <DialogTitle className="pt-1 text-lg font-bold">
                ¡Contenido listo para «{product.name}»!
              </DialogTitle>
              <DialogDescription className="text-xs">
                Revisa las imágenes seleccionadas (máximo 5). Puedes tocar <strong>Ver</strong> para inspeccionar cómo quedará el perfil completo o <strong>Publicar</strong> directamente.
              </DialogDescription>
            </DialogHeader>

            {/* Selectable Photos */}
            {preview.images.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">
                  Fotos detectadas ({selectedImages.length}/5 seleccionadas · toca para incluir o quitar)
                </p>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                  {preview.images.map((imgUrl) => {
                    const active = selectedImages.includes(imgUrl);
                    return (
                      <button
                        key={imgUrl}
                        type="button"
                        onClick={() => toggleImage(imgUrl)}
                        className={cn(
                          "relative aspect-square overflow-hidden rounded-xl border-2 bg-white transition",
                          active ? "border-primary ring-2 ring-primary/20" : "border-border opacity-45 hover:opacity-80",
                        )}
                      >
                        <img src={imgUrl} alt="" className="h-full w-full object-cover" />
                        {active && (
                          <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-white shadow">
                            <IconCheck className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-dashed p-3 text-xs text-muted-foreground">
                <IconPhoto className="h-4 w-4 shrink-0" />
                No se detectaron fotos nuevas; se mantendrán las fotos actuales de tu producto.
              </div>
            )}

            {/* Extracted Summary Pills */}
            <div className="grid grid-cols-3 gap-2 rounded-2xl border bg-muted/20 p-3 text-center">
              <div>
                <p className="text-base font-extrabold text-foreground">{preview.specifications.length}</p>
                <p className="text-[11px] text-muted-foreground">Especificaciones</p>
              </div>
              <div className="border-x">
                <p className="text-base font-extrabold text-foreground">{preview.landingBlocks.length}</p>
                <p className="text-[11px] text-muted-foreground">Bloques de venta</p>
              </div>
              <div>
                <p className="text-base font-extrabold text-foreground">{preview.reviews.length}</p>
                <p className="text-[11px] text-muted-foreground">Reseñas</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <Button type="button" variant="ghost" size="sm" onClick={() => setStep("url")} disabled={publishing}>
                <IconArrowLeft className="mr-1 h-4 w-4" />
                Cambiar URL
              </Button>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={() => setStep("preview")} disabled={publishing} className="gap-1.5">
                  <IconEye className="h-4 w-4" />
                  Ver
                </Button>
                <Button type="button" onClick={handleApplyAndPublish} disabled={publishing} className="gap-1.5">
                  {publishing ? <IconLoader2 className="h-4 w-4 animate-spin" /> : <IconRocket className="h-4 w-4" />}
                  Publicar
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 5: FULL LIVE PROFILE PREVIEW ── */}
        {step === "preview" && preview && (
          <div className="flex max-h-[90vh] flex-col">
            <div className="flex items-center justify-between gap-3 border-b bg-muted/30 px-5 py-3">
              <Button type="button" variant="ghost" size="sm" onClick={() => setStep("ready")} disabled={publishing}>
                <IconArrowLeft className="mr-1 h-4 w-4" />
                Volver al resumen
              </Button>
              <span className="hidden text-xs font-semibold text-muted-foreground sm:inline">
                Vista previa del perfil en Syncro Shop
              </span>
              <Button type="button" size="sm" onClick={handleApplyAndPublish} disabled={publishing} className="gap-1.5">
                {publishing ? <IconLoader2 className="h-4 w-4 animate-spin" /> : <IconRocket className="h-4 w-4" />}
                Publicar ahora
              </Button>
            </div>

            <div className="overflow-y-auto bg-[#f8fafc] p-5 sm:p-7 space-y-6">
              {/* Top 2-col product hero */}
              <div className="grid gap-6 md:grid-cols-2 items-start">
                <div className="space-y-3">
                  <div className="aspect-square overflow-hidden rounded-2xl border bg-white flex items-center justify-center">
                    {galleryForPreview[activePhotoIdx] ? (
                      <img src={galleryForPreview[activePhotoIdx]} alt={product.name} className="h-full w-full object-contain" />
                    ) : (
                      <IconPhoto className="h-12 w-12 text-muted-foreground/30" />
                    )}
                  </div>
                  {galleryForPreview.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {galleryForPreview.map((img, i) => (
                        <button
                          key={img + i}
                          type="button"
                          onClick={() => setActivePhotoIdx(i)}
                          className={cn(
                            "h-14 w-14 shrink-0 overflow-hidden rounded-xl border-2 bg-white",
                            i === activePhotoIdx ? "border-primary" : "border-border opacity-70",
                          )}
                        >
                          <img src={img} alt="" className="h-full w-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border bg-white p-5 space-y-4 shadow-xs">
                  <div className="flex flex-wrap gap-1.5">
                    {preview.badges.map((b) => (
                      <span key={b} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
                        {b}
                      </span>
                    ))}
                  </div>
                  <h2 className="text-xl font-black text-foreground leading-tight">{product.name}</h2>
                  {preview.rating && (
                    <div className="flex items-center gap-1.5 text-xs">
                      <div className="flex text-amber-400">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <IconStarFilled key={n} className="h-3.5 w-3.5" />
                        ))}
                      </div>
                      <span className="font-bold">{preview.rating.average.toFixed(1)}</span>
                      <span className="text-muted-foreground">({preview.rating.count} opiniones)</span>
                    </div>
                  )}
                  {product.price != null && (
                    <div className="rounded-xl bg-[#FFF7F2] border border-[#f2dfd4] p-3">
                      <p className="text-2xl font-black text-foreground">${Number(product.price).toFixed(2)}</p>
                      <p className="text-xs text-emerald-700 font-semibold">Pagas solo al recibir · Tu precio real del POS</p>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                    <div className="flex items-center gap-1.5 rounded-xl bg-muted/40 p-2.5 font-semibold">
                      <IconShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                      Pagas al recibir
                    </div>
                    <div className="flex items-center gap-1.5 rounded-xl bg-muted/40 p-2.5 font-semibold">
                      <IconTruckDelivery className="h-4 w-4 text-primary shrink-0" />
                      Envío rápido
                    </div>
                  </div>
                </div>
              </div>

              {/* Description & Specs */}
              <div className="grid gap-5 md:grid-cols-2">
                <div className="rounded-2xl border bg-white p-5 space-y-2">
                  <h3 className="text-sm font-extrabold">Descripción</h3>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                    {preview.description}
                  </p>
                </div>

                {preview.specifications.length > 0 && (
                  <div className="rounded-2xl border bg-white p-5 space-y-2">
                    <h3 className="text-sm font-extrabold">Especificaciones</h3>
                    <dl className="divide-y rounded-xl border text-xs overflow-hidden">
                      {preview.specifications.map((s) => (
                        <div key={s.label} className="grid grid-cols-2 gap-2 px-3 py-2 odd:bg-muted/20">
                          <dt className="font-semibold text-muted-foreground">{s.label}</dt>
                          <dd className="font-medium text-foreground">{s.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </div>

              {/* Landing Blocks Preview */}
              {preview.landingBlocks.map((b, idx) => {
                if (b.type === "benefits" && Array.isArray(b.items)) {
                  return (
                    <div key={b.id || idx} className="rounded-2xl border bg-white p-5 space-y-3">
                      <h3 className="text-sm font-extrabold">{b.title || "Beneficios"}</h3>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {b.items.map((it: any, i: number) => (
                          <div key={i} className="flex items-start gap-2 rounded-xl bg-muted/20 p-3">
                            <IconCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            <div>
                              <p className="text-xs font-bold text-foreground">{it.title}</p>
                              {it.text && <p className="text-[11px] text-muted-foreground">{it.text}</p>}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }
                if (b.type === "testimonials" && Array.isArray(b.items)) {
                  return (
                    <div key={b.id || idx} className="rounded-2xl border bg-white p-5 space-y-3">
                      <h3 className="text-sm font-extrabold">{b.title || "Reseñas"}</h3>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {b.items.map((r: any, i: number) => (
                          <div key={i} className="rounded-xl border bg-muted/10 p-3 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold">{r.name}</span>
                              <span className="text-[11px] text-amber-500">{"★".repeat(r.rating || 5)}</span>
                            </div>
                            <p className="text-xs text-muted-foreground">“{r.text}”</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }
                if (b.type === "faq" && Array.isArray(b.items)) {
                  return (
                    <div key={b.id || idx} className="rounded-2xl border bg-white p-5 space-y-2.5">
                      <h3 className="text-sm font-extrabold">{b.title || "Preguntas frecuentes"}</h3>
                      <div className="space-y-2">
                        {b.items.map((f: any, i: number) => (
                          <div key={i} className="rounded-xl bg-muted/20 p-3">
                            <p className="text-xs font-bold text-foreground">{f.question}</p>
                            <p className="mt-1 text-[11px] text-muted-foreground">{f.answer}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }
                return null;
              })}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
