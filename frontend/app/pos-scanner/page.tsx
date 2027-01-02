"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { API_URL } from "@/lib/constants";
import { connectSocket } from "@/lib/socket";
import { validateLinearBarcode } from "@/lib/barcodes";
import { playScanErrorSound } from "@/lib/ui-sounds";
import { applyTheme, THEMES } from "@/lib/themes";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import type { Socket } from "socket.io-client";
import {
  IconBarcode,
  IconBolt,
  IconBoltOff,
  IconBox,
  IconCamera,
  IconCheck,
  IconLoader2,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSend,
  IconSparkles,
  IconWifi,
  IconWifiOff,
  IconX,
} from "@tabler/icons-react";

interface PublicScannerInfo {
  valid: boolean;
  businessName: string;
  branchName: string;
  userName: string;
  alwaysOn: boolean;
  scannerOpen: boolean;
  active: boolean;
  themeId?: string;
  expiresAt: number;
}

interface ScanHistoryEntry {
  id: string;
  code: string;
  status: "found" | "waitlist" | "invalid" | "paused";
  label: string;
  time: string;
}

interface VisualMatch {
  productId: string;
  variantId: string;
  name: string;
  price: number;
  stock: number;
  sku: string;
  image: string | null;
  categoryName: string | null;
  confidence: "alta" | "media" | "baja";
  reason: string;
}

const LINEAR_BARCODE_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
];

function captureVideoFrame(): string | null {
  const video = document.querySelector<HTMLVideoElement>("#pos-phone-reader video");
  if (!video || !video.videoWidth || !video.videoHeight) return null;
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export default function PosMobileScannerPage() {
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<PublicScannerInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [socketConnected, setSocketConnected] = useState(false);
  const [scannerActive, setScannerActive] = useState(true);
  const [alwaysOn, setAlwaysOn] = useState(false);
  const [cameraPaused, setCameraPaused] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);

  const [manualCode, setManualCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [flashBanner, setFlashBanner] = useState<{
    tone: "ok" | "warn" | "error";
    title: string;
    subtitle?: string;
  } | null>(null);
  const [history, setHistory] = useState<ScanHistoryEntry[]>([]);

  // Visual AI product search panel state
  const [photoSearching, setPhotoSearching] = useState(false);
  const [visualSheetOpen, setVisualSheetOpen] = useState(false);
  const [visualPreview, setVisualPreview] = useState<string | null>(null);
  const [visualDescription, setVisualDescription] = useState("");
  const [visualMatches, setVisualMatches] = useState<VisualMatch[]>([]);
  const [visualSearchError, setVisualSearchError] = useState<string | null>(null);
  const [catalogRefineQuery, setCatalogRefineQuery] = useState("");
  const [refiningSearch, setRefiningSearch] = useState(false);
  const [addingProductId, setAddingProductId] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const qrInstanceRef = useRef<Html5Qrcode | null>(null);
  const scannerActiveRef = useRef(true);
  const cameraPausedRef = useRef(false);
  const visualSheetOpenRef = useRef(false);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const lastPausedAlertRef = useRef<number>(0);
  const scanAudioRef = useRef<HTMLAudioElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  scannerActiveRef.current = scannerActive;
  cameraPausedRef.current = cameraPaused;
  visualSheetOpenRef.current = visualSheetOpen;

  const applyScannerTheme = useCallback((themeId?: string | null) => {
    const matched = THEMES.find((t) => t.id === themeId) || THEMES[0];
    applyTheme(matched);
  }, []);

  useEffect(() => {
    try {
      const audio = new Audio("/scanner.mp3");
      audio.preload = "auto";
      scanAudioRef.current = audio;
    } catch {}
    const params = new URLSearchParams(window.location.search);
    const t = String(params.get("t") || "").trim();
    setToken(t);
    if (!t) {
      setLoading(false);
      setErrorMsg("Falta el token del código QR. Escanéalo nuevamente desde el POS.");
    }
  }, []);

  useEffect(() => {
    if (session?.themeId) {
      applyScannerTheme(session.themeId);
    }
  }, [session?.themeId, applyScannerTheme]);

  const showBanner = useCallback((tone: "ok" | "warn" | "error", title: string, subtitle?: string) => {
    setFlashBanner({ tone, title, subtitle });
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlashBanner(null), 2800);
  }, []);

  const pushHistory = useCallback((entry: Omit<ScanHistoryEntry, "id" | "time">) => {
    const time = new Date().toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setHistory((prev) => [{ ...entry, id: `${Date.now()}-${Math.random()}`, time }, ...prev].slice(0, 8));
  }, []);

  const playSuccessFeedback = useCallback(() => {
    try {
      if (scanAudioRef.current) {
        scanAudioRef.current.currentTime = 0;
        void scanAudioRef.current.play();
      } else {
        void new Audio("/scanner.mp3").play();
      }
      navigator.vibrate?.(65);
    } catch {}
  }, []);

  const loadSession = useCallback(async (t: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(t)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.valid) {
        throw new Error(data?.message || "Este código QR venció. Genera uno nuevo en tu computadora.");
      }
      setSession(data);
      setAlwaysOn(Boolean(data.alwaysOn));
      setScannerActive(Boolean(data.active));
      applyScannerTheme(data.themeId);
    } catch (err: any) {
      setErrorMsg(err?.message || "No se pudo conectar con la cuenta del POS.");
    } finally {
      setLoading(false);
    }
  }, [applyScannerTheme]);

  useEffect(() => {
    if (!token) return;
    void loadSession(token);
  }, [token, loadSession]);

  // Connect WebSocket directly into the scanned account's POS scanner room
  useEffect(() => {
    if (!token || !session?.valid) return;
    const socket = connectSocket({ auth: { scannerToken: token } });
    socketRef.current = socket;

    socket.on("connect", () => setSocketConnected(true));
    socket.on("disconnect", () => setSocketConnected(false));
    socket.on("connect_error", () => setSocketConnected(false));
    socket.on("pos:scanner-status", (d: { active?: boolean; alwaysOn?: boolean; themeId?: string }) => {
      if (typeof d?.alwaysOn === "boolean") setAlwaysOn(d.alwaysOn);
      if (typeof d?.active === "boolean") setScannerActive(d.active);
      if (d?.themeId) applyScannerTheme(d.themeId);
    });

    return () => {
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
      setSocketConnected(false);
    };
  }, [token, session?.valid, applyScannerTheme]);

  const submitBarcode = useCallback(
    async (rawCode: string, fromCamera = true) => {
      const code = rawCode.trim();
      if (!code || !token) return;

      if (!scannerActiveRef.current) {
        const now = Date.now();
        if (!fromCamera || now - lastPausedAlertRef.current > 2200) {
          lastPausedAlertRef.current = now;
          showBanner(
            "warn",
            "Escáner en pausa en el POS",
            'Activa "Escáner siempre activo" o abre Escanear producto en tu PC',
          );
        }
        return;
      }

      if (fromCamera) {
        const now = Date.now();
        if (lastScanRef.current.code === code && now - lastScanRef.current.at < 1200) {
          return;
        }
        lastScanRef.current = { code, at: now };
      }

      setSubmitting(true);
      try {
        let res: any = null;
        const sock = socketRef.current;
        if (sock?.connected) {
          res = await new Promise<any>((resolve) => {
            const timeout = window.setTimeout(() => resolve(null), 2500);
            sock.emit("pos-scanner:submit", { code }, (ack: any) => {
              window.clearTimeout(timeout);
              resolve(ack);
            });
          });
        }

        if (!res) {
          const httpRes = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/scan`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code }),
          });
          res = await httpRes.json().catch(() => null);
          if (httpRes.status === 404) {
            setErrorMsg(res?.message || "La sesión QR venció. Genera uno nuevo en el POS.");
            return;
          }
        }

        if (!res) {
          playScanErrorSound();
          showBanner("error", "Sin respuesta del servidor", "Verifica tu conexión");
          return;
        }

        if (res.paused) {
          setScannerActive(false);
          showBanner("warn", "Escáner en pausa en el POS", res.reason);
          pushHistory({ code, status: "paused", label: "POS en pausa" });
          return;
        }

        if (!res.ok) {
          const fallbackCheck = validateLinearBarcode(code);
          const reason = res.reason || (!fallbackCheck.ok ? fallbackCheck.reason : "Código inválido");
          playScanErrorSound();
          try { navigator.vibrate?.([120, 60, 120]); } catch {}
          showBanner("error", "Código rechazado", reason);
          pushHistory({ code, status: "invalid", label: reason });
          return;
        }

        playSuccessFeedback();
        if (res.found && res.product) {
          const priceStr = `$${Number(res.product.price || 0).toFixed(2)}`;
          showBanner("ok", res.product.name, `${priceStr} · Agregado al POS`);
          pushHistory({ code, status: "found", label: `${res.product.name} (${priceStr})` });
        } else {
          showBanner("warn", `Código nuevo: ${code}`, "Enviado a Lista de espera del POS");
          pushHistory({ code, status: "waitlist", label: "Enviado a Lista de espera" });
        }
      } finally {
        setSubmitting(false);
      }
    },
    [token, showBanner, pushHistory, playSuccessFeedback],
  );

  const submitBarcodeRef = useRef(submitBarcode);
  submitBarcodeRef.current = submitBarcode;

  const handlePhotoSearch = async () => {
    if (!token || photoSearching) return;
    const frame = captureVideoFrame();
    if (!frame) {
      showBanner("error", "Cámara no lista", "Espera a que cargue la cámara antes de tomar la foto");
      return;
    }

    setVisualPreview(frame);
    setPhotoSearching(true);
    setVisualSearchError(null);
    setVisualDescription("");
    setVisualMatches([]);
    setCatalogRefineQuery("");

    try {
      const res = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/photo-search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl: frame }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.message || "No se pudo analizar la imagen.");
      }

      const matches: VisualMatch[] = Array.isArray(data?.matches) ? data.matches : [];
      if (data?.autoAdded === true && matches.length === 1) {
        const exact = matches[0];
        const priceStr = `$${Number(exact.price || 0).toFixed(2)}`;
        setVisualSheetOpen(false);
        playSuccessFeedback();
        showBanner("ok", `Agregado al carrito: ${exact.name}`, `${priceStr} · Coincidencia exacta`);
        pushHistory({
          code: exact.sku || exact.productId,
          status: "found",
          label: `${exact.name} (${priceStr}) · Auto IA`,
        });
        return;
      }

      setVisualDescription(data?.detectedDescription || "");
      setVisualMatches(matches);
      setVisualSheetOpen(true);
    } catch (err: any) {
      setVisualSearchError(err?.message || "Error al buscar el producto por foto.");
      setVisualSheetOpen(true);
    } finally {
      setPhotoSearching(false);
    }
  };

  const handleRefineSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = catalogRefineQuery.trim();
    if (!q || !token || refiningSearch) return;
    setRefiningSearch(true);
    setVisualSearchError(null);
    try {
      const res = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/search?q=${encodeURIComponent(q)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || "No se pudo buscar.");
      setVisualMatches(Array.isArray(data?.matches) ? data.matches : []);
    } catch (err: any) {
      setVisualSearchError(err?.message || "Error en la búsqueda manual.");
    } finally {
      setRefiningSearch(false);
    }
  };

  const handleConfirmAddMatch = async (item: VisualMatch) => {
    if (!token || addingProductId) return;

    setAddingProductId(item.productId);
    try {
      let res: any = null;
      const sock = socketRef.current;
      if (sock?.connected) {
        res = await new Promise<any>((resolve) => {
          const timeout = window.setTimeout(() => resolve(null), 2500);
          sock.emit(
            "pos-scanner:add-product",
            { productId: item.productId, variantId: item.variantId, quantity: 1 },
            (ack: any) => {
              window.clearTimeout(timeout);
              resolve(ack);
            },
          );
        });
      }

      if (!res) {
        const httpRes = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/add-product`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId: item.productId, variantId: item.variantId, quantity: 1 }),
        });
        res = await httpRes.json().catch(() => null);
      }

      if (!res?.ok) {
        playScanErrorSound();
        showBanner("error", "No se pudo agregar", res?.reason || res?.message || "Intenta de nuevo");
        return;
      }

      playSuccessFeedback();
      const priceStr = `$${Number(item.price || 0).toFixed(2)}`;
      setVisualSheetOpen(false);
      showBanner("ok", `Agregado al carrito: ${item.name}`, `${priceStr} · Agregado en el POS`);
      pushHistory({ code: item.sku || item.productId, status: "found", label: `${item.name} (${priceStr})` });
    } finally {
      setAddingProductId(null);
    }
  };

  // Start rear camera continuously in barcode-gun mode
  useEffect(() => {
    if (!token || !session?.valid || cameraPaused) return;
    let cancelled = false;
    let qr: Html5Qrcode | null = null;

    const start = async () => {
      setCameraError(null);
      let el: HTMLElement | null = null;
      for (let i = 0; i < 10; i++) {
        el = document.getElementById("pos-phone-reader");
        if (el) break;
        await new Promise((r) => setTimeout(r, 80));
      }
      if (!el || cancelled) return;

      try {
        qr = new Html5Qrcode("pos-phone-reader", {
          formatsToSupport: LINEAR_BARCODE_FORMATS,
          useBarCodeDetectorIfSupported: true,
          verbose: false,
        });
        qrInstanceRef.current = qr;

        await qr.start(
          { facingMode: "environment" },
          {
            fps: 24,
            qrbox: (vw, vh) => ({
              width: Math.min(340, Math.max(190, Math.round(vw * 0.84))),
              height: Math.min(165, Math.max(100, Math.round(vh * 0.34))),
            }),
            disableFlip: true,
            videoConstraints: {
              facingMode: "environment",
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              // @ts-expect-error focusMode is valid on mobile Chrome/Android
              focusMode: "continuous",
            },
          },
          (decodedText) => {
            if (cameraPausedRef.current || visualSheetOpenRef.current) return;
            void submitBarcodeRef.current(decodedText, true);
          },
          () => {},
        );

        try {
          const caps = qr.getRunningTrackCapabilities?.() as any;
          if (caps && "torch" in caps) {
            setTorchSupported(true);
          }
        } catch {}
      } catch (err: any) {
        if (!cancelled) {
          setCameraError(err?.message || "No se pudo abrir la cámara. Verifica los permisos del navegador.");
        }
      }
    };

    void start();

    return () => {
      cancelled = true;
      setTorchOn(false);
      setTorchSupported(false);
      if (qr) {
        const stop = async () => {
          if (qr?.isScanning) await qr.stop();
        };
        stop().catch(() => {});
      }
      if (qrInstanceRef.current === qr) qrInstanceRef.current = null;
    };
  }, [token, session?.valid, cameraPaused]);

  const toggleTorch = async () => {
    const qr = qrInstanceRef.current;
    if (!qr || !torchSupported) return;
    const next = !torchOn;
    try {
      await qr.applyVideoConstraints({
        // @ts-expect-error torch constraint is valid on mobile browsers
        advanced: [{ torch: next }],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  if (loading) {
    return (
      <div className="h-[100dvh] bg-background text-foreground flex flex-col items-center justify-center gap-3 p-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        <IconLoader2 size={30} className="animate-spin text-primary" />
        <p className="text-sm font-medium text-muted-foreground">Conectando con tu cuenta del POS…</p>
      </div>
    );
  }

  if (errorMsg || !session) {
    return (
      <div className="h-[100dvh] bg-background text-foreground flex flex-col items-center justify-center p-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center gap-4">
        <div className="size-14 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center border border-rose-500/25">
          <IconX size={28} />
        </div>
        <div className="space-y-1 max-w-xs">
          <h1 className="text-base font-bold">Sesión de escáner no disponible</h1>
          <p className="text-xs text-muted-foreground leading-relaxed">{errorMsg || "Escanea el QR nuevamente desde tu POS."}</p>
        </div>
        {token && (
          <button
            type="button"
            onClick={() => void loadSession(token)}
            className="inline-flex items-center gap-2 rounded-xl bg-primary text-primary-foreground nubi-primary-btn px-4 py-2.5 text-xs font-bold min-h-[44px]"
          >
            <IconRefresh size={15} /> Reintentar
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="h-[100dvh] overflow-hidden bg-background text-foreground flex flex-col select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* Top account & live scanner bar */}
      <header className="px-3.5 py-2.5 sm:px-5 sm:py-3 border-b border-border/80 bg-card/85 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <IconBarcode size={17} className="text-primary shrink-0" />
            <h1 className="text-sm font-bold truncate">{session.businessName}</h1>
          </div>
          <p className="text-[11px] text-muted-foreground truncate">
            {session.userName} · {session.branchName}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold border ${
              scannerActive
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-400"
                : "bg-primary/15 border-primary/35 text-primary"
            }`}
          >
            <span className={`size-1.5 rounded-full ${scannerActive ? "bg-emerald-400 animate-pulse" : "bg-primary"}`} />
            {alwaysOn ? "Siempre activo" : scannerActive ? "Activo" : "En pausa"}
          </span>
          <span
            title={socketConnected ? "Conectado en vivo al POS" : "Modo respaldo HTTP"}
            className={`inline-flex items-center justify-center size-8 rounded-full border ${
              socketConnected
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                : "border-border bg-muted text-muted-foreground"
            }`}
          >
            {socketConnected ? <IconWifi size={14} /> : <IconWifiOff size={14} />}
          </span>
        </div>
      </header>

      {/* Camera gun viewport */}
      <div className="relative flex-1 min-h-0 bg-black overflow-hidden flex items-center justify-center">
        {cameraError ? (
          <div className="p-6 text-center space-y-3 max-w-xs">
            <p className="text-sm font-semibold text-rose-400">{cameraError}</p>
            <button
              type="button"
              onClick={() => {
                setCameraPaused(true);
                setTimeout(() => setCameraPaused(false), 120);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-primary text-primary-foreground nubi-primary-btn px-4 py-2.5 text-xs font-bold min-h-[44px]"
            >
              <IconRefresh size={14} /> Reintentar cámara
            </button>
          </div>
        ) : cameraPaused ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-muted-foreground">Cámara en pausa</p>
            <button
              type="button"
              onClick={() => setCameraPaused(false)}
              className="inline-flex items-center gap-2 rounded-xl bg-primary text-primary-foreground nubi-primary-btn px-5 py-2.5 text-xs font-extrabold min-h-[44px]"
            >
              <IconPlayerPlay size={15} /> Reanudar escáner
            </button>
          </div>
        ) : (
          <>
            <div
              id="pos-phone-reader"
              className="w-full h-full [&_video]:object-cover [&_video]:w-full [&_video]:h-full [&_#qr-shaded-region]:hidden"
            />
            {/* Responsive 1D barcode reticle */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-5">
              <div className="relative w-[min(82vw,340px)] h-[clamp(105px,24dvh,165px)] rounded-2xl border border-white/15">
                <span className="absolute -top-0.5 -left-0.5 size-6 border-t-3 border-l-3 border-primary rounded-tl-xl" />
                <span className="absolute -top-0.5 -right-0.5 size-6 border-t-3 border-r-3 border-primary rounded-tr-xl" />
                <span className="absolute -bottom-0.5 -left-0.5 size-6 border-b-3 border-l-3 border-primary rounded-bl-xl" />
                <span className="absolute -bottom-0.5 -right-0.5 size-6 border-b-3 border-r-3 border-primary rounded-br-xl" />
                <div
                  className={`absolute inset-x-4 top-1/2 -translate-y-1/2 h-0.5 transition-opacity ${
                    scannerActive ? "bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.9)]" : "bg-primary/40"
                  }`}
                />
              </div>
            </div>
          </>
        )}

        {/* Camera quick controls overlay */}
        <div className="absolute top-3 inset-x-3 z-20 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handlePhotoSearch()}
            disabled={cameraPaused || Boolean(cameraError) || photoSearching}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 min-h-[40px] text-xs font-extrabold border border-primary/40 bg-primary text-primary-foreground nubi-primary-btn shadow-lg active:scale-95 disabled:opacity-50"
          >
            {photoSearching ? <IconLoader2 size={15} className="animate-spin" /> : <IconSparkles size={15} />}
            {photoSearching ? "Analizando…" : "Buscar por foto (IA)"}
          </button>

          <div className="flex items-center gap-1.5">
            {torchSupported && (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                className={`inline-flex items-center gap-1 rounded-full px-3 min-h-[40px] text-xs font-bold border backdrop-blur-md active:scale-95 ${
                  torchOn
                    ? "bg-primary text-primary-foreground border-primary/50"
                    : "bg-card/75 text-foreground border-border/60"
                }`}
              >
                {torchOn ? <IconBolt size={14} /> : <IconBoltOff size={14} />}
                <span className="hidden xs:inline">Luz</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setCameraPaused((p) => !p)}
              className="inline-flex items-center gap-1 rounded-full px-3 min-h-[40px] text-xs font-bold border bg-card/75 text-foreground border-border/60 backdrop-blur-md active:scale-95"
            >
              {cameraPaused ? <IconPlayerPlay size={14} /> : <IconPlayerPause size={14} />}
              {cameraPaused ? "Activar" : "Pausar"}
            </button>
          </div>
        </div>

        {/* AI Photo Analysis HUD while scanning */}
        {photoSearching && !visualSheetOpen && (
          <div className="absolute bottom-3 inset-x-3 z-20 flex justify-center pointer-events-none">
            <div className="w-full max-w-sm rounded-2xl px-3.5 py-2.5 border border-primary/40 bg-card/90 text-card-foreground shadow-xl backdrop-blur-md flex items-center gap-3">
              {visualPreview && (
                <img src={visualPreview} alt="Captura" className="size-10 rounded-xl object-cover border border-border shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold text-primary flex items-center gap-1.5">
                  <IconLoader2 size={13} className="animate-spin shrink-0" /> Identificando producto con IA…
                </p>
                <p className="text-[11px] text-muted-foreground truncate">Si coincide exacto se agregará directo al carrito</p>
              </div>
            </div>
          </div>
        )}

        {/* Live scan / auto-add result banner */}
        {flashBanner && !visualSheetOpen && !photoSearching && (
          <div className="absolute bottom-3 inset-x-3 z-20 flex justify-center pointer-events-none">
            <div
              className={`w-full max-w-sm rounded-2xl px-4 py-3 border shadow-xl backdrop-blur-md ${
                flashBanner.tone === "ok"
                  ? "bg-emerald-950/92 border-emerald-500/50 text-emerald-100"
                  : flashBanner.tone === "warn"
                    ? "bg-card/95 border-primary/50 text-foreground"
                    : "bg-rose-950/92 border-rose-500/50 text-rose-100"
              }`}
            >
              <p className="text-xs font-extrabold truncate">{flashBanner.title}</p>
              {flashBanner.subtitle && <p className="text-[11px] opacity-85 truncate mt-0.5">{flashBanner.subtitle}</p>}
            </div>
          </div>
        )}
      </div>

      {/* Bottom manual entry + recent scans */}
      <div className="p-3 sm:p-4 border-t border-border/80 bg-card/95 backdrop-blur-md space-y-2.5 shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!manualCode.trim() || submitting) return;
            const c = manualCode;
            setManualCode("");
            void submitBarcode(c, false);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            inputMode="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Escribir código manualmente..."
            className="flex-1 min-w-0 h-11 rounded-xl border border-border bg-background/80 px-3.5 text-sm font-mono text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
          />
          <button
            type="submit"
            disabled={!manualCode.trim() || submitting}
            className="h-11 px-4 rounded-xl bg-primary text-primary-foreground nubi-primary-btn disabled:opacity-40 font-extrabold text-xs inline-flex items-center gap-1.5 shrink-0"
          >
            <IconSend size={15} />
            <span className="hidden xs:inline">Enviar</span>
          </button>
        </form>

        {history.length > 0 && (
          <div className="space-y-1.5 max-h-20 sm:max-h-28 overflow-y-auto">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-background/60 border border-border/70 px-3 py-1.5 text-[11px]"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {item.status === "found" ? (
                    <IconCheck size={13} className="text-emerald-400 shrink-0" />
                  ) : item.status === "invalid" ? (
                    <IconX size={13} className="text-rose-400 shrink-0" />
                  ) : (
                    <IconBarcode size={13} className="text-primary shrink-0" />
                  )}
                  <span className="truncate font-semibold text-foreground">{item.label}</span>
                </span>
                <span className="font-mono text-[10px] text-muted-foreground shrink-0">{item.time}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Visual AI Search Sheet (shown when multiple matches or refinement needed) */}
      {visualSheetOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex flex-col justify-end sm:items-center sm:justify-center sm:p-4">
          <div className="bg-card text-card-foreground border-t sm:border border-border rounded-t-3xl sm:rounded-3xl w-full sm:max-w-lg max-h-[86dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="px-4 py-3.5 border-b border-border flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {visualPreview ? (
                  <img src={visualPreview} alt="Producto" className="size-10 rounded-xl object-cover border border-border shrink-0" />
                ) : (
                  <div className="size-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                    <IconCamera size={18} />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-primary flex items-center gap-1">
                    <IconSparkles size={13} /> Búsqueda visual en inventario
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {photoSearching ? "Analizando producto con IA…" : visualDescription || "Resultados relacionados"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVisualSheetOpen(false)}
                className="size-9 rounded-full bg-muted text-foreground flex items-center justify-center shrink-0"
                aria-label="Cerrar"
              >
                <IconX size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1">
              {/* Optional manual name/keyword refinement */}
              <form onSubmit={handleRefineSearch} className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={catalogRefineQuery}
                    onChange={(e) => setCatalogRefineQuery(e.target.value)}
                    placeholder="Buscar por nombre o palabra clave..."
                    className="w-full h-11 rounded-xl border border-border bg-background/80 pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!catalogRefineQuery.trim() || refiningSearch}
                  className="h-11 px-3.5 rounded-xl bg-muted hover:bg-muted/80 disabled:opacity-40 text-xs font-bold text-foreground shrink-0"
                >
                  {refiningSearch ? <IconLoader2 size={14} className="animate-spin" /> : "Buscar"}
                </button>
              </form>

              {photoSearching ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-center">
                  <IconLoader2 size={28} className="animate-spin text-primary" />
                  <p className="text-xs font-medium text-muted-foreground">Comparando con tu inventario (incluso sin foto)…</p>
                </div>
              ) : visualSearchError ? (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-center space-y-2">
                  <p className="text-xs font-semibold text-rose-300">{visualSearchError}</p>
                  <button
                    type="button"
                    onClick={() => void handlePhotoSearch()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-3.5 py-2 text-xs font-bold min-h-[40px]"
                  >
                    <IconRefresh size={13} /> Tomar otra foto
                  </button>
                </div>
              ) : visualMatches.length === 0 ? (
                <div className="rounded-2xl border border-border bg-background/60 p-5 text-center space-y-1.5">
                  <p className="text-xs font-bold text-foreground">No encontramos coincidencias exactas</p>
                  <p className="text-[11px] text-muted-foreground">Prueba buscando arriba por nombre o vuelve a enfocar la etiqueta.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {visualMatches.map((m) => (
                    <div
                      key={`${m.productId}-${m.variantId}`}
                      className="rounded-2xl border border-border bg-background/70 p-3 flex items-center gap-3"
                    >
                      {m.image ? (
                        <img src={m.image} alt={m.name} className="size-12 rounded-xl object-cover border border-border shrink-0" />
                      ) : (
                        <div className="size-12 rounded-xl bg-muted border border-border flex items-center justify-center text-muted-foreground shrink-0">
                          <IconBox size={20} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-extrabold text-foreground truncate">{m.name}</p>
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                              m.confidence === "alta"
                                ? "bg-emerald-500/20 text-emerald-400"
                                : m.confidence === "media"
                                  ? "bg-primary/20 text-primary"
                                  : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {m.confidence === "alta" ? "Alta" : m.confidence === "media" ? "Media" : "Relacionado"}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate mt-0.5">{m.reason}</p>
                        <div className="flex items-center gap-2 mt-1 text-[11px] font-mono">
                          <span className="font-bold text-primary">${m.price.toFixed(2)}</span>
                          <span className="text-muted-foreground">Stock: {m.stock}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={addingProductId === m.productId}
                        onClick={() => void handleConfirmAddMatch(m)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-primary hover:opacity-90 disabled:opacity-50 text-primary-foreground nubi-primary-btn font-extrabold text-xs inline-flex items-center gap-1 shrink-0 active:scale-95"
                      >
                        {addingProductId === m.productId ? (
                          <IconLoader2 size={14} className="animate-spin" />
                        ) : (
                          <>
                            <IconPlus size={14} /> Agregar
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
