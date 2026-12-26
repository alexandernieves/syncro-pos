"use client";

import React, { useEffect, useRef, useState } from "react";
import { API_URL } from "@/lib/constants";
import {
  IconCamera,
  IconCheck,
  IconClipboardCheck,
  IconLoader2,
  IconPackageImport,
  IconPhoto,
  IconPlus,
  IconRefresh,
  IconSend,
  IconSparkles,
} from "@tabler/icons-react";

type CaptureMode = "inventory_load" | "restock" | "audit";

interface PublicSessionInfo {
  valid: boolean;
  businessName: string;
  branchName: string;
  userName: string;
  status: "waiting" | "uploaded" | "consumed";
  expiresAt: number;
}

const MODES: Array<{
  id: CaptureMode;
  label: string;
  subtitle: string;
  defaultPrompt: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  {
    id: "inventory_load",
    label: "Cargar inventario",
    subtitle: "Productos nuevos, estante o factura",
    defaultPrompt: "Registra estos productos en el inventario",
    icon: IconPackageImport,
  },
  {
    id: "restock",
    label: "Sumar stock",
    subtitle: "Mercancía / cajas que llegaron",
    defaultPrompt: "Suma estas cantidades al inventario existente (ingreso de mercancía)",
    icon: IconPlus,
  },
  {
    id: "audit",
    label: "Conteo físico",
    subtitle: "Auditoría y ajuste de existencias",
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
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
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
        if (data.status === "consumed") {
          setSentDone(true);
        }
      })
      .catch((err) => {
        setErrorMsg(err?.message || "No se pudo conectar con Nubi.");
      })
      .finally(() => setLoading(false));
  }, []);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const compressed = await compressPhoto(file);
      setPreview(compressed);
    } catch {
      setErrorMsg("No se pudo procesar la foto. Intenta de nuevo.");
    }
  };

  const handleUsePhoto = async () => {
    if (!preview || !token || uploading) return;
    setUploading(true);
    setErrorMsg(null);
    const activeMode = MODES.find((m) => m.id === mode) || MODES[0];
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
            imageDataUrl: preview,
            mode,
            prompt: finalPrompt,
            autoSend,
          }),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.message || "No se pudo enviar la foto.");
      }
      setSentDone(true);
    } catch (err: any) {
      setErrorMsg(err?.message || "Error al enviar la foto.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="min-h-svh bg-[#F6F5F2] px-4 py-6 text-[#16140F] flex flex-col items-center justify-center"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 90% 60% at 20% 0%, #fdebe4 0%, #f7eae4 42%, #f6f5f2 100%)",
      }}
    >
      <div className="w-full max-w-md rounded-3xl border border-[#E8E5DE] bg-white/95 p-5 shadow-sm backdrop-blur-xl">
        {/* Header with Nubi branding */}
        <div className="flex items-center gap-3 pb-4 border-b border-[#E8E5DE]">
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
              <p className="text-xs text-[#6B665B]">Captura rápida de inventario</p>
            )}
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-14 text-sm text-[#6B665B]">
            <IconLoader2 size={26} className="animate-spin text-[#F26B3A]" />
            <span>Conectando con tu cuenta de Nubi...</span>
          </div>
        ) : sentDone ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <div className="flex size-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
              <IconCheck size={28} />
            </div>
            <h2 className="text-lg font-bold">¡Foto enviada a Nubi!</h2>
            <p className="text-sm text-[#6B665B]">
              {autoSend
                ? `Ya la estamos procesando en ${session?.businessName || "tu computadora"}.`
                : `Ya aparece lista en el input de ${session?.businessName || "tu computadora"}.`}
            </p>
            <p className="mt-2 rounded-xl bg-[#F6F5F2] px-3 py-2 text-xs text-[#6B665B]">
              Si deseas capturar otra foto, genera un nuevo QR desde el clip en Nubi Desktop.
            </p>
          </div>
        ) : errorMsg && !session ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              {errorMsg}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Mode selector */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#6B665B]">
                ¿Qué va a hacer Nubi con esta foto?
              </span>
              <div className="grid grid-cols-1 gap-2">
                {MODES.map((item) => {
                  const Icon = item.icon;
                  const active = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setMode(item.id)}
                      className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition ${
                        active
                          ? "border-[#F26B3A] bg-[#F26B3A]/8 shadow-xs"
                          : "border-[#E8E5DE] bg-[#FAF7F2]/60 hover:bg-[#F3F1EC]"
                      }`}
                    >
                      <span
                        className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${
                          active
                            ? "bg-[#F26B3A] text-white"
                            : "bg-white text-[#6B665B] border border-[#E8E5DE]"
                        }`}
                      >
                        <Icon size={18} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-[#16140F]">{item.label}</div>
                        <div className="text-xs text-[#6B665B]">{item.subtitle}</div>
                      </div>
                      {active && <IconCheck size={16} className="shrink-0 text-[#F26B3A]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional note */}
            <div className="space-y-1.5">
              <label htmlFor="nubi-cam-note" className="block text-xs font-semibold text-[#6B665B]">
                Nota adicional (opcional)
              </label>
              <input
                id="nubi-cam-note"
                type="text"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="Ej: se pagó en efectivo de caja $35, o son six packs"
                className="w-full rounded-xl border border-[#E8E5DE] bg-[#FAF7F2] px-3 py-2.5 text-sm outline-none focus:border-[#F26B3A]"
              />
            </div>

            {/* Hidden camera & gallery inputs */}
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => void handleFile(e)}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleFile(e)}
            />

            {errorMsg && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {errorMsg}
              </p>
            )}

            {!preview ? (
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => cameraRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#F26B3A] px-4 py-3.5 text-sm font-bold text-white shadow-sm active:scale-[0.99] transition hover:bg-[#e25d2d]"
                >
                  <IconCamera size={20} />
                  <span>Abrir cámara y tomar foto</span>
                </button>
                <button
                  type="button"
                  onClick={() => galleryRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E8E5DE] bg-white px-4 py-2.5 text-xs font-semibold text-[#6B665B] hover:bg-[#F3F1EC]"
                >
                  <IconPhoto size={16} />
                  <span>Elegir foto de la galería</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3 pt-1">
                <div className="relative overflow-hidden rounded-2xl border border-[#E8E5DE] bg-black/5">
                  <img
                    src={preview}
                    alt="Vista previa"
                    className="max-h-72 w-full object-contain"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-[#FAF7F2] px-3 py-2 text-xs text-[#6B665B]">
                  <input
                    type="checkbox"
                    checked={autoSend}
                    onChange={(e) => setAutoSend(e.target.checked)}
                    className="size-4 accent-[#F26B3A]"
                  />
                  <IconSparkles size={14} className="text-[#F26B3A] shrink-0" />
                  <span>Ejecutar automáticamente en Nubi al enviar</span>
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => {
                      setPreview(null);
                      cameraRef.current?.click();
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-2xl border border-[#E8E5DE] bg-white px-3 py-3 text-xs font-semibold text-[#16140F] hover:bg-[#F3F1EC] disabled:opacity-50"
                  >
                    <IconRefresh size={15} />
                    <span>Tomar otra</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => void handleUsePhoto()}
                    className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#F26B3A] px-3 py-3 text-xs font-bold text-white shadow-sm hover:bg-[#e25d2d] disabled:opacity-50"
                  >
                    {uploading ? (
                      <IconLoader2 size={15} className="animate-spin" />
                    ) : (
                      <IconSend size={15} />
                    )}
                    <span>{uploading ? "Enviando..." : "Usar foto"}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
