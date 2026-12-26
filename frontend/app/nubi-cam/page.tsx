"use client";

import React, { useEffect, useRef, useState } from "react";
import { API_URL } from "@/lib/constants";
import {
  IconAlertTriangle,
  IconCamera,
  IconCheck,
  IconClipboardCheck,
  IconLoader2,
  IconPackageImport,
  IconPhoto,
  IconPlus,
  IconSend,
  IconSparkles,
  IconX,
} from "@tabler/icons-react";

type CaptureMode = "inventory_load" | "restock" | "audit";

interface LastResultInfo {
  batchId: string;
  state: "queued" | "processing" | "completed" | "error";
  summary?: string;
}

interface PublicSessionInfo {
  valid: boolean;
  businessName: string;
  branchName: string;
  userName: string;
  expiresAt: number;
  lastResult: LastResultInfo | null;
}

interface ValidationResult {
  valid: boolean;
  severity: "ok" | "warning" | "block";
  documentType: string;
  recommendedMode: CaptureMode;
  allowOverride: boolean;
  title: string;
  reason: string;
  detectedItemsCount: number;
  matchedCatalogCount: number;
  detectedItemsPreview: string[];
}

const MAX_PHOTOS = 5;

const MODES: Array<{
  id: CaptureMode;
  label: string;
  shortHint: string;
  defaultPrompt: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  {
    id: "inventory_load",
    label: "Cargar inventario",
    shortHint: "Crear productos nuevos",
    defaultPrompt: "Registra estos productos en el inventario",
    icon: IconPackageImport,
  },
  {
    id: "restock",
    label: "Sumar stock",
    shortHint: "Mercancía nueva que llegó",
    defaultPrompt: "Suma estas cantidades al inventario existente (ingreso de mercancía)",
    icon: IconPlus,
  },
  {
    id: "audit",
    label: "Conteo físico",
    shortHint: "Cuadrar lo que hay real",
    defaultPrompt: "Toma estas cantidades como conteo físico y finaliza la auditoría de inventario",
    icon: IconClipboardCheck,
  },
];

async function compressPhoto(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("No se pudo leer la foto"));
    reader.readAsDataURL(file);
  });

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = dataUrl;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    if (scale >= 1 && dataUrl.length < 600_000) return dataUrl;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.88);
  } catch {
    return dataUrl;
  }
}

export default function NubiCamPage() {
  const [token, setToken] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<PublicSessionInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [mode, setMode] = useState<CaptureMode>("inventory_load");
  const [customNote, setCustomNote] = useState("");
  const [autoSend, setAutoSend] = useState(true);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [validationIssue, setValidationIssue] = useState<ValidationResult | null>(null);

  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [liveResult, setLiveResult] = useState<LastResultInfo | null>(null);
  const [sentDone, setSentDone] = useState(false);

  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("t") || "";
    setToken(t);
    if (!t) {
      setErrorMsg("Enlace incompleto. Escanea el código QR desde Nubi Desktop.");
      setLoading(false);
      return;
    }

    fetch(`${API_URL}/ai-agent/mobile-capture/public/${encodeURIComponent(t)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.valid) {
          throw new Error(data?.message || "Este código QR venció. Genera uno nuevo en Nubi.");
        }
        setSession(data);
      })
      .catch((err) => {
        setErrorMsg(err?.message || "No se pudo conectar con Nubi.");
      })
      .finally(() => setLoading(false));
  }, []);

  // Poll desktop completion result while waiting after upload
  useEffect(() => {
    if (!sentDone || !token) return;
    if (liveResult?.state === "completed" || liveResult?.state === "error") return;
    let alive = true;
    const id = window.setInterval(async () => {
      try {
        const res = await fetch(`${API_URL}/ai-agent/mobile-capture/public/${encodeURIComponent(token)}`, {
          cache: "no-store",
        });
        if (!alive || !res.ok) return;
        const data = (await res.json()) as PublicSessionInfo;
        if (!alive) return;
        if (data.lastResult && (!activeBatchId || data.lastResult.batchId === activeBatchId)) {
          setLiveResult(data.lastResult);
        }
      } catch {
        // ignore transient errors while polling status
      }
    }, 1200);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [sentDone, token, activeBatchId, liveResult?.state]);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = "";
    if (!fileList.length) return;
    setErrorMsg(null);
    setValidationIssue(null);
    const remaining = Math.max(0, MAX_PHOTOS - photos.length);
    const toProcess = fileList.slice(0, remaining);
    try {
      const compressed = await Promise.all(toProcess.map((f) => compressPhoto(f)));
      setPhotos((prev) => [...prev, ...compressed].slice(0, MAX_PHOTOS));
    } catch {
      setErrorMsg("No se pudo procesar una de las fotos. Intenta de nuevo.");
    }
  };

  const submitPhotos = async (targetMode: CaptureMode = mode, forceOverride = false) => {
    if (!photos.length || !token || uploading) return;
    setUploading(true);
    setErrorMsg(null);
    setValidationIssue(null);
    const activeMode = MODES.find((m) => m.id === targetMode) || MODES[0];
    const finalPrompt = customNote.trim()
      ? `${activeMode.defaultPrompt}. ${customNote.trim()}`
      : activeMode.defaultPrompt;

    try {
      const res = await fetch(
        `${API_URL}/ai-agent/mobile-capture/public/${encodeURIComponent(token)}/upload`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            images: photos,
            mode: targetMode,
            prompt: finalPrompt,
            autoSend,
            forceOverride,
          }),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.message || "No se pudo enviar la foto.");
      }

      if (!data?.ok && data?.validation) {
        setValidationIssue(data.validation);
        return;
      }

      setMode(targetMode);
      setActiveBatchId(data.batchId || null);
      setLiveResult({
        batchId: data.batchId || "",
        state: "queued",
        summary: data?.validation?.title || `${photos.length} foto(s) validada(s)`,
      });
      setSentDone(true);
    } catch (err: any) {
      setErrorMsg(err?.message || "Error al enviar la foto.");
    } finally {
      setUploading(false);
    }
  };

  const resetForNextRecord = () => {
    setPhotos([]);
    setCustomNote("");
    setValidationIssue(null);
    setErrorMsg(null);
    setActiveBatchId(null);
    setLiveResult(null);
    setSentDone(false);
  };

  const recommendedMeta = validationIssue
    ? MODES.find((m) => m.id === validationIssue.recommendedMode)
    : null;

  return (
    <div
      className="min-h-svh bg-[#F6F5F2] px-4 py-5 text-[#16140F] flex flex-col items-center justify-center"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 90% 60% at 20% 0%, #fdebe4 0%, #f7eae4 42%, #f6f5f2 100%)",
      }}
    >
      <div className="w-full max-w-md rounded-3xl border border-[#E8E5DE] bg-white/95 p-5 shadow-sm backdrop-blur-xl">
        {/* Header */}
        <div className="flex items-center gap-3 pb-3.5 border-b border-[#E8E5DE]">
          <img
            src="/finance-nubi-512.png"
            alt="Nubi"
            className="size-10 rounded-xl object-cover shadow-xs"
          />
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-bold tracking-tight">Cámara Nubi</h1>
            {session ? (
              <p className="truncate text-xs font-medium text-[#6B665B]">
                {session.businessName} · {session.branchName}
              </p>
            ) : (
              <p className="text-xs text-[#6B665B]">Captura inteligente de inventario</p>
            )}
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-14 text-sm text-[#6B665B]">
            <IconLoader2 size={26} className="animate-spin text-[#F26B3A]" />
            <span>Conectando con Nubi...</span>
          </div>
        ) : sentDone ? (
          <div className="flex flex-col items-center justify-center gap-3.5 py-7 text-center">
            {liveResult?.state === "completed" ? (
              <div className="flex size-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
                <IconCheck size={28} />
              </div>
            ) : liveResult?.state === "error" ? (
              <div className="flex size-14 items-center justify-center rounded-full bg-rose-500/15 text-rose-600">
                <IconAlertTriangle size={28} />
              </div>
            ) : (
              <div className="flex size-14 items-center justify-center rounded-full bg-[#F26B3A]/15 text-[#F26B3A]">
                <IconLoader2 size={26} className="animate-spin" />
              </div>
            )}

            <h2 className="text-lg font-bold">
              {liveResult?.state === "completed"
                ? "¡Registro completado!"
                : liveResult?.state === "error"
                  ? "No se pudo completar"
                  : liveResult?.state === "processing"
                    ? "Nubi está procesando..."
                    : "Fotos enviadas a tu PC"}
            </h2>

            <div className="w-full rounded-2xl border border-[#E8E5DE] bg-[#FAF7F2] px-4 py-3 text-xs leading-relaxed text-[#16140F]">
              {liveResult?.summary || "Analizando imagen en Nubi Desktop..."}
            </div>

            <button
              type="button"
              onClick={resetForNextRecord}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#F26B3A] px-4 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#e25d2d]"
            >
              <IconCamera size={18} />
              <span>Realizar otro registro</span>
            </button>
          </div>
        ) : errorMsg && !session ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              {errorMsg}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Short 3-mode selector */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#6B665B]">
                Elige qué vas a hacer
              </span>
              <div className="grid grid-cols-1 gap-2">
                {MODES.map((item) => {
                  const Icon = item.icon;
                  const active = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMode(item.id);
                        setValidationIssue(null);
                      }}
                      className={`flex items-center gap-3 rounded-2xl border p-2.5 text-left transition ${
                        active
                          ? "border-[#F26B3A] bg-[#F26B3A]/8 shadow-xs"
                          : "border-[#E8E5DE] bg-[#FAF7F2]/60 hover:bg-[#F3F1EC]"
                      }`}
                    >
                      <span
                        className={`flex size-8 shrink-0 items-center justify-center rounded-xl ${
                          active
                            ? "bg-[#F26B3A] text-white"
                            : "bg-white text-[#6B665B] border border-[#E8E5DE]"
                        }`}
                      >
                        <Icon size={17} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold leading-tight text-[#16140F]">
                          {item.label}
                        </div>
                        <div className="text-[11.5px] text-[#6B665B]">{item.shortHint}</div>
                      </div>
                      {active && <IconCheck size={16} className="shrink-0 text-[#F26B3A]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional note */}
            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Nota opcional (ej. se pagó por Pago Móvil $35)"
              className="w-full rounded-xl border border-[#E8E5DE] bg-[#FAF7F2] px-3 py-2 text-sm outline-none focus:border-[#F26B3A]"
            />

            {/* Hidden inputs */}
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => void handleFiles(e)}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void handleFiles(e)}
            />

            {errorMsg && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {errorMsg}
              </p>
            )}

            {/* Gemini AI Validation Alert */}
            {validationIssue && (
              <div
                className={`rounded-2xl border p-3.5 text-left space-y-2.5 ${
                  validationIssue.severity === "block"
                    ? "border-rose-300 bg-rose-50 text-rose-900"
                    : "border-amber-300 bg-amber-50 text-amber-950"
                }`}
              >
                <div className="flex items-start gap-2">
                  <IconAlertTriangle size={18} className="mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold">{validationIssue.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed opacity-90">
                      {validationIssue.reason}
                    </p>
                  </div>
                </div>

                {validationIssue.allowOverride &&
                  recommendedMeta &&
                  recommendedMeta.id !== mode && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => void submitPhotos(recommendedMeta.id, true)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#F26B3A] px-3 py-2 text-xs font-bold text-white hover:bg-[#e25d2d] disabled:opacity-50"
                    >
                      <IconCheck size={14} />
                      <span>Cambiar a &quot;{recommendedMeta.label}&quot; y enviar</span>
                    </button>
                  )}

                {validationIssue.allowOverride && (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => void submitPhotos(mode, true)}
                    className="w-full text-center text-[11px] font-semibold underline opacity-80 hover:opacity-100"
                  >
                    Mantener &quot;{MODES.find((m) => m.id === mode)?.label}&quot; y enviar igual
                  </button>
                )}
              </div>
            )}

            {/* Multi-photo staging tray */}
            {photos.length === 0 ? (
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => cameraRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#F26B3A] px-4 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#e25d2d] active:scale-[0.99]"
                >
                  <IconCamera size={20} />
                  <span>Tomar foto(s)</span>
                </button>
                <button
                  type="button"
                  onClick={() => galleryRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E8E5DE] bg-white px-4 py-2.5 text-xs font-semibold text-[#6B665B] hover:bg-[#F3F1EC]"
                >
                  <IconPhoto size={16} />
                  <span>Elegir de galería (hasta {MAX_PHOTOS})</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between text-xs font-semibold text-[#6B665B]">
                  <span>
                    {photos.length} de {MAX_PHOTOS} {photos.length === 1 ? "foto" : "fotos"}
                  </span>
                  {photos.length < MAX_PHOTOS && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => cameraRef.current?.click()}
                        className="inline-flex items-center gap-1 text-[#F26B3A] hover:underline"
                      >
                        <IconCamera size={14} /> + Cámara
                      </button>
                      <button
                        type="button"
                        onClick={() => galleryRef.current?.click()}
                        className="inline-flex items-center gap-1 text-[#6B665B] hover:underline"
                      >
                        <IconPhoto size={14} /> + Galería
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {photos.map((src, idx) => (
                    <div
                      key={idx}
                      className="relative aspect-square overflow-hidden rounded-2xl border border-[#E8E5DE] bg-black/5"
                    >
                      <img
                        src={src}
                        alt={`Foto ${idx + 1}`}
                        className="size-full object-cover"
                      />
                      <span className="absolute bottom-1 left-1 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => {
                          setPhotos((prev) => prev.filter((_, i) => i !== idx));
                          setValidationIssue(null);
                        }}
                        className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-black/70 text-white hover:bg-rose-600"
                      >
                        <IconX size={12} />
                      </button>
                    </div>
                  ))}
                </div>

                <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-[#FAF7F2] px-3 py-2 text-xs text-[#6B665B]">
                  <input
                    type="checkbox"
                    checked={autoSend}
                    onChange={(e) => setAutoSend(e.target.checked)}
                    className="size-4 accent-[#F26B3A]"
                  />
                  <IconSparkles size={14} className="shrink-0 text-[#F26B3A]" />
                  <span>Procesar automáticamente en Nubi Desktop</span>
                </label>

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void submitPhotos(mode, false)}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#F26B3A] px-4 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#e25d2d] disabled:opacity-60"
                >
                  {uploading ? (
                    <>
                      <IconLoader2 size={16} className="animate-spin" />
                      <span>Validando con IA y enviando...</span>
                    </>
                  ) : (
                    <>
                      <IconSend size={16} />
                      <span>
                        Usar {photos.length === 1 ? "foto" : `${photos.length} fotos`}
                      </span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
