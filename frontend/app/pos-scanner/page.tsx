"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_URL } from "@/lib/constants";
import { connectSocket } from "@/lib/socket";
import { findBarcodeOwner, validateLinearBarcode } from "@/lib/barcodes";
import { playScanErrorSound, playUiSound } from "@/lib/ui-sounds";
import { applyTheme, THEMES } from "@/lib/themes";
import { cn } from "@/lib/utils";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import type { Socket } from "socket.io-client";
import {
  IconArrowBackUp,
  IconArrowRight,
  IconBarcode,
  IconBolt,
  IconBoltOff,
  IconBox,
  IconCamera,
  IconCheck,
  IconChecks,
  IconClipboardCheck,
  IconLoader2,
  IconMinus,
  IconPackage,
  IconPackageImport,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerSkipForward,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSend,
  IconShoppingCart,
  IconSparkles,
  IconTrash,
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

interface CatalogVariant {
  id: string;
  name: string;
  price: number;
  stock: number;
  minStock: number;
  sku: string;
  barcode: string;
  secondaryBarcodes: string[];
}

interface CatalogProduct {
  id: string;
  name: string;
  image?: string | null;
  category?: { id?: string; name: string } | null;
  variants: CatalogVariant[];
}

interface ScanHistoryEntry {
  id: string;
  code: string;
  status: "found" | "waitlist" | "invalid" | "paused";
  label: string;
  time: string;
  canLink?: boolean;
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

interface ReceiveLine {
  productId: string;
  variantId: string;
  label: string;
  stock: number;
  quantity: string;
}

interface GuidedHistoryEntry {
  productId: string;
  variantId: string;
  productName: string;
  code: string;
}

interface PendingStockStep {
  productId: string;
  variantId: string;
  productName: string;
  code: string;
}

type AppMode = "pos" | "merch";
type MerchTab = "receive" | "guided";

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

const plain = (s: string) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const sameCode = (a?: string | null, b?: string | null) => {
  if (!a || !b) return false;
  const x = a.trim().replace(/^0+/, "");
  const y = b.trim().replace(/^0+/, "");
  if (!x || !y) return false;
  if (x.toLowerCase() === y.toLowerCase()) return true;
  return x.length >= 12 && y.length >= 12 && (x.endsWith(y) || y.endsWith(x));
};

const hasAnyBarcode = (v?: CatalogVariant | null) =>
  Boolean(
    v?.barcode?.trim() ||
      (Array.isArray(v?.secondaryBarcodes) && v.secondaryBarcodes.some((c) => c?.trim())),
  );

const labelOf = (p: CatalogProduct, v: CatalogVariant) =>
  p.name +
  (v.name && !["Principal", "Única", "Unica", "Default"].includes(v.name) ? ` · ${v.name}` : "");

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

  const [appMode, setAppMode] = useState<AppMode>("pos");
  const [merchTab, setMerchTab] = useState<MerchTab>("receive");

  const [socketConnected, setSocketConnected] = useState(false);
  const [scannerActive, setScannerActive] = useState(true);
  const [alwaysOn, setAlwaysOn] = useState(false);
  const [cameraPaused, setCameraPaused] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);

  // Full branch catalog for suggestions, merchandise restock, barcode linking & guided count
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  // Caja (POS) mode state
  const [manualCode, setManualCode] = useState("");
  const [posSuggestionsOpen, setPosSuggestionsOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [flashBanner, setFlashBanner] = useState<{
    tone: "ok" | "warn" | "error";
    title: string;
    subtitle?: string;
    actionCode?: string;
  } | null>(null);
  const [history, setHistory] = useState<ScanHistoryEntry[]>([]);

  // Visual AI product search state
  const [photoSearching, setPhotoSearching] = useState(false);
  const [visualSheetOpen, setVisualSheetOpen] = useState(false);
  const [visualPreview, setVisualPreview] = useState<string | null>(null);
  const [visualDescription, setVisualDescription] = useState("");
  const [visualMatches, setVisualMatches] = useState<VisualMatch[]>([]);
  const [visualSearchError, setVisualSearchError] = useState<string | null>(null);
  const [catalogRefineQuery, setCatalogRefineQuery] = useState("");
  const [refiningSearch, setRefiningSearch] = useState(false);
  const [addingProductId, setAddingProductId] = useState<string | null>(null);

  // Mercancía -> Sumar entrada state
  const [receiveEntry, setReceiveEntry] = useState("");
  const [receiveSuggestionsOpen, setReceiveSuggestionsOpen] = useState(false);
  const [receiveLines, setReceiveLines] = useState<ReceiveLine[]>([]);
  const [receiveFlashId, setReceiveFlashId] = useState<string | null>(null);
  const [receiveSaving, setReceiveSaving] = useState(false);

  // Link Barcode bottom sheet (Anclar código de barra con Sugeridos)
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [linkContext, setLinkContext] = useState<"receive" | "pos">("receive");
  const [linkQuery, setLinkQuery] = useState("");
  const [linkOnlyNoBarcode, setLinkOnlyNoBarcode] = useState(false);
  const [linkSavingId, setLinkSavingId] = useState<string | null>(null);

  // Mercancía -> Guiado + código (Conteo físico + Anclar códigos)
  const [guidedScope, setGuidedScope] = useState<"missing" | "all">("missing");
  const [guidedCategory, setGuidedCategory] = useState<string>("all");
  const [guidedAdjustStock, setGuidedAdjustStock] = useState(true);
  const [guidedExtraBarcodeMode, setGuidedExtraBarcodeMode] = useState(false);
  const [guidedSkippedIds, setGuidedSkippedIds] = useState<string[]>([]);
  const [guidedCountedIds, setGuidedCountedIds] = useState<string[]>([]);
  const [guidedPinnedId, setGuidedPinnedId] = useState<string | null>(null);
  const [guidedManualBarcode, setGuidedManualBarcode] = useState("");
  const [guidedStockInput, setGuidedStockInput] = useState("");
  const [guidedPendingStock, setGuidedPendingStock] = useState<PendingStockStep | null>(null);
  const [guidedSaving, setGuidedSaving] = useState(false);
  const [guidedHistory, setGuidedHistory] = useState<GuidedHistoryEntry[]>([]);
  const [guidedPickerOpen, setGuidedPickerOpen] = useState(false);
  const [guidedPickerQuery, setGuidedPickerQuery] = useState("");

  const socketRef = useRef<Socket | null>(null);
  const qrInstanceRef = useRef<Html5Qrcode | null>(null);
  const scannerActiveRef = useRef(true);
  const cameraPausedRef = useRef(false);
  const appModeRef = useRef<AppMode>("pos");
  const merchTabRef = useRef<MerchTab>("receive");
  const modalBlockingCameraRef = useRef(false);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const lastPausedAlertRef = useRef<number>(0);
  const scanAudioRef = useRef<HTMLAudioElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  scannerActiveRef.current = scannerActive;
  cameraPausedRef.current = cameraPaused;
  appModeRef.current = appMode;
  merchTabRef.current = merchTab;
  modalBlockingCameraRef.current = Boolean(visualSheetOpen || linkCode || guidedPickerOpen);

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

  const showBanner = useCallback(
    (tone: "ok" | "warn" | "error", title: string, subtitle?: string, actionCode?: string) => {
      setFlashBanner({ tone, title, subtitle, actionCode });
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setFlashBanner(null), actionCode ? 4500 : 2800);
    },
    [],
  );

  const pushHistory = useCallback((entry: Omit<ScanHistoryEntry, "id" | "time">) => {
    const time = new Date().toLocaleTimeString("es-VE", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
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

  const loadCatalog = useCallback(async (t: string) => {
    if (!t) return;
    setCatalogLoading(true);
    try {
      const res = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(t)}/catalog`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.products)) {
        setCatalog(data.products);
      }
    } catch {} finally {
      setCatalogLoading(false);
    }
  }, []);

  const loadSession = useCallback(
    async (t: string) => {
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
        void loadCatalog(t);
      } catch (err: any) {
        setErrorMsg(err?.message || "No se pudo conectar con la cuenta del POS.");
      } finally {
        setLoading(false);
      }
    },
    [applyScannerTheme, loadCatalog],
  );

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

  // Precomputed variant index matching POS findByCode + suggestions
  const flatVariants = useMemo(
    () =>
      catalog.flatMap((p) =>
        (p.variants ?? []).map((v) => {
          const threshold = Number(v.minStock ?? 5);
          const codeCount = (v.barcode?.trim() ? 1 : 0) + (v.secondaryBarcodes?.length ?? 0);
          return {
            p,
            v,
            label: labelOf(p, v),
            noBarcode: codeCount === 0,
            lowStock: v.stock <= threshold,
            priority: v.stock <= 0 ? 0 : v.stock <= threshold ? 1 : 2,
            hay: plain(
              `${p.name} ${v.name} ${v.sku} ${v.barcode ?? ""} ${(v.secondaryBarcodes ?? []).join(" ")} ${p.category?.name ?? ""}`,
            ),
          };
        }),
      ),
    [catalog],
  );

  const findVariantByCode = useCallback(
    (code: string) =>
      flatVariants.find(
        ({ v }) =>
          sameCode(v.barcode, code) ||
          v.sku.toLowerCase() === code.trim().toLowerCase() ||
          v.secondaryBarcodes?.some((c) => sameCode(c, code)),
      ),
    [flatVariants],
  );

  const patchLocalBarcode = useCallback((productId: string, variantId: string, code: string) => {
    setCatalog((prev) =>
      prev.map((p) =>
        p.id !== productId
          ? p
          : {
              ...p,
              variants: p.variants.map((v) => {
                if (v.id !== variantId) return v;
                if (!v.barcode?.trim()) return { ...v, barcode: code };
                if (v.secondaryBarcodes.some((c) => sameCode(c, code))) return v;
                return { ...v, secondaryBarcodes: [...v.secondaryBarcodes, code] };
              }),
            },
      ),
    );
  }, []);

  const unpatchLocalBarcode = useCallback((productId: string, variantId: string, code: string) => {
    setCatalog((prev) =>
      prev.map((p) =>
        p.id !== productId
          ? p
          : {
              ...p,
              variants: p.variants.map((v) => {
                if (v.id !== variantId) return v;
                const remSec = (v.secondaryBarcodes ?? []).filter((c) => !sameCode(c, code));
                const rmPrimary = sameCode(v.barcode, code);
                return {
                  ...v,
                  barcode: rmPrimary ? (remSec[0] ?? "") : v.barcode,
                  secondaryBarcodes: rmPrimary ? remSec.slice(1) : remSec,
                };
              }),
            },
      ),
    );
  }, []);

  const patchLocalStock = useCallback((productId: string, variantId: string, mode: "delta" | "set", qty: number) => {
    setCatalog((prev) =>
      prev.map((p) =>
        p.id !== productId
          ? p
          : {
              ...p,
              variants: p.variants.map((v) =>
                v.id !== variantId
                  ? v
                  : {
                      ...v,
                      stock: mode === "set" ? qty : Math.round((Number(v.stock || 0) + qty) * 100) / 100,
                    },
              ),
            },
      ),
    );
  }, []);

  // ---------- MODO CAJA (POS CART + SUGGESTIONS) ----------
  const posSuggestions = useMemo(() => {
    const q = manualCode.trim();
    const words = plain(q).split(/\s+/).filter(Boolean);
    const base = [...flatVariants].sort((a, b) => a.p.name.localeCompare(b.p.name));
    if (!words.length) return base.slice(0, 14);
    return base.filter((r) => words.every((w) => r.hay.includes(w))).slice(0, 16);
  }, [flatVariants, manualCode]);

  const submitBarcodeToPos = useCallback(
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
            'Activa "Escáner siempre activo" o cambia a Mercancía · Conteo',
          );
        }
        return;
      }

      if (fromCamera) {
        const now = Date.now();
        if (lastScanRef.current.code === code && now - lastScanRef.current.at < 1200) return;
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
          try {
            navigator.vibrate?.([120, 60, 120]);
          } catch {}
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
          showBanner("warn", `Código no registrado: ${code}`, "Ánclalo en el POS o aquí a un producto", code);
          pushHistory({
            code,
            status: "waitlist",
            label: "Código nuevo (toca Anclar si ya existe)",
            canLink: true,
          });
        }
      } finally {
        setSubmitting(false);
      }
    },
    [token, showBanner, pushHistory, playSuccessFeedback],
  );

  const handleConfirmAddToPos = async (item: { productId: string; variantId: string; name: string; price: number; sku?: string }) => {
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
      setPosSuggestionsOpen(false);
      setManualCode("");
      showBanner("ok", `Agregado al carrito: ${item.name}`, `${priceStr} · Agregado en el POS`);
      pushHistory({
        code: item.sku || item.productId,
        status: "found",
        label: `${item.name} (${priceStr})`,
      });
    } finally {
      setAddingProductId(null);
    }
  };

  // ---------- FOTO IA ----------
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
      const res = await fetch(
        `${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/search?q=${encodeURIComponent(q)}`,
        { cache: "no-store" },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || "No se pudo buscar.");
      setVisualMatches(Array.isArray(data?.matches) ? data.matches : []);
    } catch (err: any) {
      setVisualSearchError(err?.message || "Error en la búsqueda manual.");
    } finally {
      setRefiningSearch(false);
    }
  };

  // ---------- MERCANCÍA -> SUMAR ENTRADA ----------
  const addReceiveLine = useCallback((p: CatalogProduct, v: CatalogVariant, qty = 1) => {
    playUiSound("tap-soft");
    try {
      navigator.vibrate?.(45);
    } catch {}
    setReceiveLines((prev) => {
      const idx = prev.findIndex((l) => l.variantId === v.id);
      if (idx >= 0) {
        const copy = [...prev];
        const [item] = copy.splice(idx, 1);
        return [{ ...item, quantity: String((parseFloat(item.quantity) || 0) + qty) }, ...copy];
      }
      return [
        {
          productId: p.id,
          variantId: v.id,
          label: labelOf(p, v),
          stock: Number(v.stock ?? 0),
          quantity: String(qty),
        },
        ...prev,
      ];
    });
    setReceiveFlashId(v.id);
    window.setTimeout(() => setReceiveFlashId((cur) => (cur === v.id ? null : cur)), 850);
    setReceiveEntry("");
    setReceiveSuggestionsOpen(false);
  }, []);

  const receiveSuggestions = useMemo(() => {
    const words = plain(receiveEntry).split(/\s+/).filter(Boolean);
    const sorted = [...flatVariants].sort((a, b) => a.v.stock - b.v.stock || a.p.name.localeCompare(b.p.name));
    if (!words.length) return sorted.slice(0, 12);
    return sorted.filter((r) => words.every((w) => r.hay.includes(w))).slice(0, 12);
  }, [flatVariants, receiveEntry]);

  const handleReceiveBarcodeScan = useCallback(
    (rawCode: string, fromCamera = true) => {
      const code = rawCode.trim();
      if (!code) return;
      if (fromCamera) {
        const now = Date.now();
        if (lastScanRef.current.code === code && now - lastScanRef.current.at < 1200) return;
        lastScanRef.current = { code, at: now };
      }

      const hit = findVariantByCode(code);
      if (hit) {
        playSuccessFeedback();
        addReceiveLine(hit.p, hit.v, 1);
        showBanner("ok", `+1 ${hit.label}`, `Stock hoy: ${hit.v.stock}`);
        return;
      }

      const check = validateLinearBarcode(code);
      if (!check.ok) {
        playScanErrorSound();
        try {
          navigator.vibrate?.([120, 60, 120]);
        } catch {}
        showBanner("error", "Código rechazado", check.reason);
        return;
      }

      // Unknown valid barcode: open LinkBarcode sheet with POS suggestions!
      playUiSound("tick");
      setLinkContext("receive");
      setLinkCode(check.code);
      setLinkQuery("");
      setLinkOnlyNoBarcode(false);
    },
    [findVariantByCode, addReceiveLine, playSuccessFeedback, showBanner],
  );

  const receiveTotalUnits = useMemo(
    () => receiveLines.reduce((sum, l) => sum + (parseFloat(l.quantity) || 0), 0),
    [receiveLines],
  );

  const confirmReceiveEntry = async () => {
    const items = receiveLines
      .map((l) => ({ variantId: l.variantId, productId: l.productId, quantity: parseFloat(l.quantity) }))
      .filter((i) => Number.isFinite(i.quantity) && i.quantity > 0);
    if (!items.length || !token || receiveSaving) return;

    setReceiveSaving(true);
    try {
      const res = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/inventory/restock-bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map(({ variantId, quantity }) => ({ variantId, quantity })),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        playScanErrorSound();
        showBanner("error", "No se pudo guardar", data?.message || "Intenta nuevamente");
        return;
      }
      for (const it of items) {
        patchLocalStock(it.productId, it.variantId, "delta", it.quantity);
      }
      playSuccessFeedback();
      setReceiveLines([]);
      showBanner("ok", `Entrada confirmada (${data?.units ?? receiveTotalUnits} uds)`, "Stock actualizado en POS y kardex");
    } catch {
      playScanErrorSound();
      showBanner("error", "Error de conexión", "No se pudo registrar la entrada");
    } finally {
      setReceiveSaving(false);
    }
  };

  // ---------- LINK BARCODE SHEET (ANCLAR CÓDIGO CON SUGERIDOS DEL POS) ----------
  const linkBaseRows = useMemo(
    () =>
      [...flatVariants].sort((a, b) => {
        if (linkContext === "pos" && a.noBarcode !== b.noBarcode) return a.noBarcode ? -1 : 1;
        return a.priority - b.priority || a.v.stock - b.v.stock || a.p.name.localeCompare(b.p.name);
      }),
    [flatVariants, linkContext],
  );

  const linkNoBarcodeCount = useMemo(() => linkBaseRows.filter((r) => r.noBarcode).length, [linkBaseRows]);

  const linkFilteredRows = useMemo(() => {
    const words = plain(linkQuery).split(/\s+/).filter(Boolean);
    const base = linkOnlyNoBarcode ? linkBaseRows.filter((r) => r.noBarcode) : linkBaseRows;
    if (!words.length) return base.slice(0, 30);
    return base.filter((r) => words.every((w) => r.hay.includes(w))).slice(0, 30);
  }, [linkBaseRows, linkOnlyNoBarcode, linkQuery]);

  const handleLinkRowClick = async (row: (typeof flatVariants)[number]) => {
    if (!linkCode || !token || linkSavingId) return;
    setLinkSavingId(row.v.id);
    try {
      const res = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/barcodes/link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variantId: row.v.id, barcode: linkCode }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        playScanErrorSound();
        showBanner("error", "No se pudo vincular", data?.message || "El código ya pertenece a otro producto");
        return;
      }
      patchLocalBarcode(row.p.id, row.v.id, linkCode);
      playSuccessFeedback();
      const assignedCode = linkCode;
      setLinkCode(null);
      if (linkContext === "receive") {
        addReceiveLine(row.p, row.v, 1);
        showBanner("ok", `Anclado y sumado: ${row.label}`, `Código ${assignedCode}`);
      } else {
        showBanner("ok", `Código anclado a ${row.label}`, `Código ${assignedCode} · Guardado en POS`);
        void handleConfirmAddToPos({
          productId: row.p.id,
          variantId: row.v.id,
          name: row.p.name,
          price: row.v.price,
          sku: row.v.sku,
        });
      }
    } finally {
      setLinkSavingId(null);
    }
  };

  // ---------- MERCANCÍA -> GUIADO + CÓDIGO (CONTEO FÍSICO + ANCLAR CÓDIGOS) ----------
  const validProducts = useMemo(() => catalog.filter((p) => p.variants?.length > 0), [catalog]);
  const missingBarcodeProducts = useMemo(
    () => validProducts.filter((p) => !hasAnyBarcode(p.variants[0])),
    [validProducts],
  );
  const barcodedCount = useMemo(
    () => validProducts.filter((p) => p.variants.some((v) => hasAnyBarcode(v))).length,
    [validProducts],
  );

  const guidedScopedProducts = useMemo(() => {
    if (guidedScope === "missing") return missingBarcodeProducts;
    const countedSet = new Set(guidedCountedIds);
    return validProducts.filter((p) => !countedSet.has(p.id) || p.id === guidedPinnedId);
  }, [guidedScope, missingBarcodeProducts, validProducts, guidedCountedIds, guidedPinnedId]);

  const guidedCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of guidedScopedProducts) {
      const name = p.category?.name?.trim() || "Sin categoría";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [guidedScopedProducts]);

  const guidedQueue = useMemo(() => {
    const filtered =
      guidedCategory === "all"
        ? guidedScopedProducts
        : guidedScopedProducts.filter((p) => (p.category?.name?.trim() || "Sin categoría") === guidedCategory);

    const skippedOrder = new Map(guidedSkippedIds.map((id, idx) => [id, idx]));
    return [...filtered].sort((a, b) => {
      if (a.id === guidedPinnedId) return -1;
      if (b.id === guidedPinnedId) return 1;
      const sa = skippedOrder.get(a.id);
      const sb = skippedOrder.get(b.id);
      if (sa === undefined && sb === undefined) return a.name.localeCompare(b.name);
      if (sa === undefined) return -1;
      if (sb === undefined) return 1;
      return sa - sb;
    });
  }, [guidedScopedProducts, guidedCategory, guidedSkippedIds, guidedPinnedId]);

  const guidedPendingProduct = useMemo(
    () => (guidedPendingStock ? catalog.find((p) => p.id === guidedPendingStock.productId) ?? null : null),
    [guidedPendingStock, catalog],
  );

  const guidedCurrent = guidedPendingProduct ?? guidedQueue[0] ?? null;
  const guidedCurrentVariant = guidedPendingStock
    ? guidedCurrent?.variants?.find((v) => v.id === guidedPendingStock.variantId) ??
      guidedCurrent?.variants?.[0] ??
      null
    : guidedCurrent?.variants?.[0] ?? null;

  const guidedCurrentHasCode = hasAnyBarcode(guidedCurrentVariant);
  const guidedShowStockForm =
    Boolean(guidedPendingStock) || (guidedAdjustStock && guidedCurrentHasCode && !guidedExtraBarcodeMode);

  useEffect(() => {
    if (!guidedPendingStock && guidedCurrentVariant) {
      setGuidedStockInput(String(guidedCurrentVariant.stock ?? 0));
      setGuidedExtraBarcodeMode(false);
    }
  }, [guidedCurrent?.id, guidedCurrentVariant?.id, guidedPendingStock]);

  const guidedPickerMatches = useMemo(() => {
    const q = plain(guidedPickerQuery.trim());
    const base = guidedScope === "missing" ? missingBarcodeProducts : validProducts;
    const sorted = [...base].sort((a, b) => (a.variants[0]?.stock ?? 0) - (b.variants[0]?.stock ?? 0) || a.name.localeCompare(b.name));
    if (!q) return sorted.slice(0, 30);
    const words = q.split(/\s+/).filter(Boolean);
    return sorted
      .filter((p) => {
        const v = p.variants[0];
        const hay = plain(
          `${p.name} ${p.category?.name ?? ""} ${v?.sku ?? ""} ${v?.barcode ?? ""} ${(v?.secondaryBarcodes ?? []).join(" ")}`,
        );
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 30);
  }, [guidedScope, missingBarcodeProducts, validProducts, guidedPickerQuery]);

  const handleGuidedBarcodeScan = useCallback(
    async (rawCode: string, fromCamera = true) => {
      const code = rawCode.trim();
      if (!code || !guidedCurrent || !guidedCurrentVariant || guidedSaving || guidedPendingStock || !token) return;

      if (guidedAdjustStock && guidedCurrentHasCode && !guidedExtraBarcodeMode) {
        return;
      }

      if (fromCamera) {
        const now = Date.now();
        if (lastScanRef.current.code === code && now - lastScanRef.current.at < 1200) return;
        lastScanRef.current = { code, at: now };
      }

      if (code.length > 64 || /\s/.test(code)) {
        playScanErrorSound();
        showBanner("error", "Código inválido", "Sin espacios y máximo 64 caracteres");
        setGuidedManualBarcode("");
        return;
      }

      const check = validateLinearBarcode(code);
      if (fromCamera && !check.ok) {
        playScanErrorSound();
        showBanner("error", "Lectura incompleta", check.reason);
        return;
      }

      const owner = findBarcodeOwner(catalog as any, code, { excludeVariantId: guidedCurrentVariant.id });
      if (owner) {
        playScanErrorSound();
        try {
          navigator.vibrate?.([120, 60, 120]);
        } catch {}
        showBanner("error", `Ya pertenece a "${owner.product.name}"`, `Código ${code}`);
        setGuidedManualBarcode("");
        return;
      }

      setGuidedSaving(true);
      const targetP = guidedCurrent;
      const targetV = guidedCurrentVariant;
      try {
        const res = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/barcodes/link`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ variantId: targetV.id, barcode: code }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          playScanErrorSound();
          showBanner("error", "No se pudo guardar", data?.message || "Intenta de nuevo");
          setGuidedManualBarcode("");
          return;
        }

        playSuccessFeedback();
        patchLocalBarcode(targetP.id, targetV.id, code);
        setGuidedHistory((prev) => [
          { productId: targetP.id, variantId: targetV.id, productName: targetP.name, code },
          ...prev.slice(0, 29),
        ]);
        setGuidedPinnedId((prev) => (prev === targetP.id ? null : prev));
        setGuidedSkippedIds((prev) => prev.filter((id) => id !== targetP.id));
        setGuidedManualBarcode("");
        setGuidedExtraBarcodeMode(false);

        if (guidedAdjustStock) {
          setGuidedStockInput(String(targetV.stock ?? 0));
          setGuidedPendingStock({
            productId: targetP.id,
            variantId: targetV.id,
            productName: targetP.name,
            code,
          });
          showBanner("ok", `Código anclado: ${code}`, `Ahora ajusta el stock físico de ${targetP.name}`);
        } else {
          showBanner("ok", `${targetP.name} → ${code}`, "Siguiente producto listo");
        }
      } finally {
        setGuidedSaving(false);
      }
    },
    [
      guidedCurrent,
      guidedCurrentVariant,
      guidedSaving,
      guidedPendingStock,
      token,
      guidedAdjustStock,
      guidedCurrentHasCode,
      guidedExtraBarcodeMode,
      catalog,
      patchLocalBarcode,
      playSuccessFeedback,
      showBanner,
    ],
  );

  const submitGuidedStock = async (skipStock = false) => {
    const targetP = guidedPendingProduct ?? guidedCurrent;
    const targetV = guidedCurrentVariant;
    if (!targetP || !targetV || guidedSaving || !token) return;

    const codeLabel = guidedPendingStock?.code || targetV.barcode || "";
    if (skipStock) {
      setGuidedCountedIds((prev) => (prev.includes(targetP.id) ? prev : [...prev, targetP.id]));
      setGuidedPinnedId((prev) => (prev === targetP.id ? null : prev));
      setGuidedPendingStock(null);
      showBanner("ok", codeLabel ? `Código ${codeLabel} guardado` : `${targetP.name} omitido`);
      return;
    }

    const qty = parseFloat(guidedStockInput.replace(",", "."));
    if (!Number.isFinite(qty) || qty < 0) {
      playScanErrorSound();
      showBanner("error", "Stock inválido", "Escribe una cantidad mayor o igual a 0");
      return;
    }

    setGuidedSaving(true);
    try {
      const res = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/inventory/reconcile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ variantId: targetV.id, quantity: qty }] }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        playScanErrorSound();
        showBanner("error", "No se pudo ajustar el stock", data?.message || "Intenta de nuevo");
        return;
      }
      patchLocalStock(targetP.id, targetV.id, "set", qty);
      setGuidedCountedIds((prev) => (prev.includes(targetP.id) ? prev : [...prev, targetP.id]));
      setGuidedPinnedId((prev) => (prev === targetP.id ? null : prev));
      setGuidedPendingStock(null);
      playSuccessFeedback();
      showBanner("ok", `${targetP.name} · Stock real: ${qty}`, "Conteo guardado en inventario");
    } finally {
      setGuidedSaving(false);
    }
  };

  const handleGuidedSkip = () => {
    if (!guidedCurrent || guidedPendingStock) return;
    setGuidedPinnedId((prev) => (prev === guidedCurrent.id ? null : prev));
    setGuidedSkippedIds((prev) => [...prev.filter((id) => id !== guidedCurrent.id), guidedCurrent.id]);
    setGuidedManualBarcode("");
  };

  const handleGuidedUndo = async () => {
    const last = guidedHistory[0];
    if (!last || guidedSaving || !token) return;
    setGuidedSaving(true);
    try {
      const res = await fetch(`${API_URL}/pos-scanner/public/${encodeURIComponent(token)}/barcodes/unlink`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variantId: last.variantId, barcode: last.code }),
      });
      if (!res.ok) {
        playScanErrorSound();
        showBanner("error", "No se pudo deshacer");
        return;
      }
      unpatchLocalBarcode(last.productId, last.variantId, last.code);
      setGuidedCountedIds((prev) => prev.filter((id) => id !== last.productId));
      setGuidedPendingStock(null);
      setGuidedPinnedId(last.productId);
      setGuidedHistory((prev) => prev.slice(1));
      showBanner("ok", `Deshecho: ${last.productName}`, "Volvió a la cola");
    } finally {
      setGuidedSaving(false);
    }
  };

  // ---------- CENTRAL CAMERA DISPATCH REFS ----------
  const submitBarcodePosRef = useRef(submitBarcodeToPos);
  submitBarcodePosRef.current = submitBarcodeToPos;
  const handleReceiveScanRef = useRef(handleReceiveBarcodeScan);
  handleReceiveScanRef.current = handleReceiveBarcodeScan;
  const handleGuidedScanRef = useRef(handleGuidedBarcodeScan);
  handleGuidedScanRef.current = handleGuidedBarcodeScan;

  // Start rear camera continuously without restarting across mode tabs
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
              height: Math.min(165, Math.max(96, Math.round(vh * 0.42))),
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
            if (cameraPausedRef.current || modalBlockingCameraRef.current) return;
            if (appModeRef.current === "merch") {
              if (merchTabRef.current === "receive") {
                handleReceiveScanRef.current(decodedText, true);
              } else {
                void handleGuidedScanRef.current(decodedText, true);
              }
              return;
            }
            void submitBarcodePosRef.current(decodedText, true);
          },
          () => {},
        );

        try {
          const caps = qr.getRunningTrackCapabilities?.() as any;
          if (caps && "torch" in caps) setTorchSupported(true);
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

  const cameraCollapsedForStock =
    appMode === "merch" && merchTab === "guided" && guidedShowStockForm;

  return (
    <div className="h-[100dvh] overflow-hidden bg-background text-foreground flex flex-col select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* Top account bar */}
      <header className="px-3.5 py-2 sm:px-5 border-b border-border/80 bg-card/90 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <IconBarcode size={16} className="text-primary shrink-0" />
            <h1 className="text-sm font-bold truncate">{session.businessName}</h1>
          </div>
          <p className="text-[11px] text-muted-foreground truncate">
            {session.userName} · {session.branchName}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border",
              appMode === "merch" || scannerActive
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-400"
                : "bg-primary/15 border-primary/35 text-primary",
            )}
          >
            <span
              className={cn(
                "size-1.5 rounded-full",
                appMode === "merch" || scannerActive ? "bg-emerald-400 animate-pulse" : "bg-primary",
              )}
            />
            {appMode === "merch"
              ? "Inventario"
              : alwaysOn
                ? "Siempre activo"
                : scannerActive
                  ? "Activo"
                  : "En pausa"}
          </span>
          <span
            title={socketConnected ? "Conectado en vivo al POS" : "Modo respaldo HTTP"}
            className={cn(
              "inline-flex items-center justify-center size-7 rounded-full border",
              socketConnected
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                : "border-border bg-muted text-muted-foreground",
            )}
          >
            {socketConnected ? <IconWifi size={13} /> : <IconWifiOff size={13} />}
          </span>
        </div>
      </header>

      {/* Main Mode Switcher: Caja vs Mercancía · Conteo */}
      <div className="px-3 py-2 bg-card/70 border-b border-border/60 shrink-0">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/70 p-1">
          <button
            type="button"
            onClick={() => {
              setAppMode("pos");
              setReceiveSuggestionsOpen(false);
            }}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg py-2 px-2.5 text-xs font-extrabold transition-all min-h-[38px]",
              appMode === "pos"
                ? "bg-primary text-primary-foreground nubi-primary-btn shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <IconShoppingCart size={15} />
            <span>Caja · Venta</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAppMode("merch");
              setPosSuggestionsOpen(false);
              if (!catalog.length && !catalogLoading) void loadCatalog(token);
            }}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg py-2 px-2.5 text-xs font-extrabold transition-all min-h-[38px]",
              appMode === "merch"
                ? "bg-primary text-primary-foreground nubi-primary-btn shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <IconPackageImport size={15} />
            <span>Mercancía · Conteo</span>
            {missingBarcodeProducts.length > 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                  appMode === "merch"
                    ? "bg-black/20 text-primary-foreground"
                    : "bg-primary/15 text-primary",
                )}
              >
                {missingBarcodeProducts.length}
              </span>
            )}
          </button>
        </div>

        {appMode === "merch" && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-background/60 border border-border/60 p-1 mt-2">
            <button
              type="button"
              onClick={() => setMerchTab("receive")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-xs font-bold transition-all min-h-[34px]",
                merchTab === "receive"
                  ? "bg-card text-foreground border border-border shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <IconPackageImport size={14} className={merchTab === "receive" ? "text-primary" : ""} />
              <span>Sumar entrada</span>
              {receiveLines.length > 0 && (
                <span className="rounded-full bg-primary/20 text-primary px-1.5 text-[10px] font-extrabold tabular-nums">
                  {receiveLines.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMerchTab("guided")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-xs font-bold transition-all min-h-[34px]",
                merchTab === "guided"
                  ? "bg-card text-foreground border border-border shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <IconBarcode size={14} className={merchTab === "guided" ? "text-primary" : ""} />
              <span>Guiado + código</span>
            </button>
          </div>
        )}
      </div>

      {/* Persistent live camera viewport (adapts height per mode smoothly without restarting stream) */}
      <div
        className={cn(
          "relative bg-black overflow-hidden flex items-center justify-center transition-all duration-200",
          cameraCollapsedForStock
            ? "h-0 min-h-0"
            : appMode === "pos"
              ? "flex-1 min-h-[180px]"
              : "h-[clamp(132px,22dvh,195px)] shrink-0",
        )}
      >
        {cameraError ? (
          <div className="p-4 text-center space-y-2.5 max-w-xs">
            <p className="text-xs sm:text-sm font-semibold text-rose-400">{cameraError}</p>
            <button
              type="button"
              onClick={() => {
                setCameraPaused(true);
                setTimeout(() => setCameraPaused(false), 120);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-primary text-primary-foreground nubi-primary-btn px-4 py-2 text-xs font-bold min-h-[40px]"
            >
              <IconRefresh size={14} /> Reintentar cámara
            </button>
          </div>
        ) : cameraPaused ? (
          <div className="p-4 text-center space-y-2.5">
            <p className="text-xs sm:text-sm font-semibold text-muted-foreground">Cámara en pausa</p>
            <button
              type="button"
              onClick={() => setCameraPaused(false)}
              className="inline-flex items-center gap-2 rounded-xl bg-primary text-primary-foreground nubi-primary-btn px-4 py-2 text-xs font-extrabold min-h-[40px]"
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
              <div
                className={cn(
                  "relative rounded-2xl border border-white/15",
                  appMode === "pos"
                    ? "w-[min(82vw,340px)] h-[clamp(105px,24dvh,165px)]"
                    : "w-[min(84vw,330px)] h-[clamp(86px,15dvh,126px)]",
                )}
              >
                <span className="absolute -top-0.5 -left-0.5 size-5 border-t-3 border-l-3 border-primary rounded-tl-xl" />
                <span className="absolute -top-0.5 -right-0.5 size-5 border-t-3 border-r-3 border-primary rounded-tr-xl" />
                <span className="absolute -bottom-0.5 -left-0.5 size-5 border-b-3 border-l-3 border-primary rounded-bl-xl" />
                <span className="absolute -bottom-0.5 -right-0.5 size-5 border-b-3 border-r-3 border-primary rounded-br-xl" />
                <div
                  className={cn(
                    "absolute inset-x-4 top-1/2 -translate-y-1/2 h-0.5",
                    appMode === "merch" || scannerActive
                      ? "bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.9)]"
                      : "bg-primary/40",
                  )}
                />
              </div>
            </div>
          </>
        )}

        {/* Camera quick controls overlay */}
        {!cameraCollapsedForStock && (
          <div className="absolute top-2.5 inset-x-2.5 z-20 flex flex-wrap items-center justify-between gap-2">
            {appMode === "pos" ? (
              <button
                type="button"
                onClick={() => void handlePhotoSearch()}
                disabled={cameraPaused || Boolean(cameraError) || photoSearching}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 min-h-[38px] text-xs font-extrabold border border-primary/40 bg-primary text-primary-foreground nubi-primary-btn shadow-lg active:scale-95 disabled:opacity-50"
              >
                {photoSearching ? <IconLoader2 size={15} className="animate-spin" /> : <IconSparkles size={15} />}
                {photoSearching ? "Analizando…" : "Buscar por foto (IA)"}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full px-3 min-h-[32px] text-[11px] font-bold border border-border/60 bg-card/80 text-foreground backdrop-blur-md">
                <IconBarcode size={14} className="text-primary" />
                {merchTab === "receive" ? "Escanea para sumar +1" : "Apunta al código para anclar"}
              </span>
            )}

            <div className="flex items-center gap-1.5">
              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void toggleTorch()}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-3 min-h-[36px] text-xs font-bold border backdrop-blur-md active:scale-95",
                    torchOn
                      ? "bg-primary text-primary-foreground border-primary/50"
                      : "bg-card/80 text-foreground border-border/60",
                  )}
                >
                  {torchOn ? <IconBolt size={14} /> : <IconBoltOff size={14} />}
                  <span className="hidden xs:inline">Luz</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCameraPaused((p) => !p)}
                className="inline-flex items-center gap-1 rounded-full px-3 min-h-[36px] text-xs font-bold border bg-card/80 text-foreground border-border/60 backdrop-blur-md active:scale-95"
              >
                {cameraPaused ? <IconPlayerPlay size={14} /> : <IconPlayerPause size={14} />}
                {cameraPaused ? "Activar" : "Pausar"}
              </button>
            </div>
          </div>
        )}

        {/* AI Photo Analysis HUD */}
        {photoSearching && !visualSheetOpen && !cameraCollapsedForStock && (
          <div className="absolute bottom-2.5 inset-x-3 z-20 flex justify-center pointer-events-none">
            <div className="w-full max-w-sm rounded-2xl px-3.5 py-2.5 border border-primary/40 bg-card/92 text-card-foreground shadow-xl backdrop-blur-md flex items-center gap-3">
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
      </div>

      {/* Global Toast / Flash Banner (works across Caja & Mercancía) */}
      {flashBanner && !visualSheetOpen && !linkCode && (
        <div className="px-3 pt-2 shrink-0 bg-background">
          <div
            className={cn(
              "rounded-2xl px-3.5 py-2.5 border shadow-sm flex items-center justify-between gap-2",
              flashBanner.tone === "ok"
                ? "bg-emerald-950/90 border-emerald-500/45 text-emerald-100"
                : flashBanner.tone === "warn"
                  ? "bg-card border-primary/50 text-foreground"
                  : "bg-rose-950/90 border-rose-500/45 text-rose-100",
            )}
          >
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold truncate">{flashBanner.title}</p>
              {flashBanner.subtitle && <p className="text-[11px] opacity-85 truncate mt-0.5">{flashBanner.subtitle}</p>}
            </div>
            {flashBanner.actionCode && (
              <button
                type="button"
                onClick={() => {
                  setLinkContext("pos");
                  setLinkCode(flashBanner.actionCode || null);
                  setLinkQuery("");
                  setLinkOnlyNoBarcode(true);
                  setFlashBanner(null);
                }}
                className="shrink-0 rounded-xl bg-primary text-primary-foreground px-3 py-1.5 text-[11px] font-extrabold active:scale-95"
              >
                Anclar aquí
              </button>
            )}
          </div>
        </div>
      )}

      {/* ---------------- MODO CAJA: INPUT + SUGERENCIAS DE PRODUCTOS + HISTORIAL ---------------- */}
      {appMode === "pos" && (
        <div className="relative p-3 sm:p-4 border-t border-border/80 bg-card/95 backdrop-blur-md space-y-2.5 shrink-0">
          {/* Sugerencias de productos (tal cual POS, responsive mobile) */}
          {posSuggestionsOpen && (
            <div className="absolute inset-x-3 bottom-full mb-2 z-30 rounded-2xl border border-border bg-card shadow-2xl overflow-hidden flex flex-col max-h-[44dvh]">
              <div className="px-3.5 py-2 border-b border-border/70 bg-muted/40 flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] font-extrabold text-primary flex items-center gap-1.5">
                  <IconSearch size={13} /> Sugerencias del POS ({posSuggestions.length})
                </span>
                <button
                  type="button"
                  onClick={() => setPosSuggestionsOpen(false)}
                  className="text-[11px] font-bold text-muted-foreground hover:text-foreground px-2 py-0.5 rounded-md"
                >
                  Cerrar
                </button>
              </div>
              <div className="overflow-y-auto divide-y divide-border/60">
                {catalogLoading ? (
                  <div className="p-4 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                    <IconLoader2 size={14} className="animate-spin text-primary" /> Cargando catálogo…
                  </div>
                ) : posSuggestions.length === 0 ? (
                  <p className="p-4 text-center text-xs text-muted-foreground">Sin productos coincidentes</p>
                ) : (
                  posSuggestions.map((r) => (
                    <button
                      key={r.v.id}
                      type="button"
                      disabled={addingProductId === r.p.id}
                      onClick={() =>
                        void handleConfirmAddToPos({
                          productId: r.p.id,
                          variantId: r.v.id,
                          name: r.label,
                          price: r.v.price,
                          sku: r.v.sku,
                        })
                      }
                      className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-primary/10 active:bg-primary/15 transition-colors"
                    >
                      {r.p.image ? (
                        <img src={r.p.image} alt={r.label} className="size-10 rounded-xl object-cover border border-border shrink-0" />
                      ) : (
                        <div className="size-10 rounded-xl bg-muted border border-border flex items-center justify-center text-muted-foreground shrink-0">
                          <IconBox size={17} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-foreground truncate">{r.label}</p>
                          {r.noBarcode && (
                            <span className="shrink-0 rounded-full bg-orange-500/15 border border-orange-500/30 px-1.5 py-0.5 text-[9px] font-bold text-orange-400">
                              Sin código
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {r.p.category?.name || "General"} · {r.v.sku || "S/SKU"} · Stock: {r.v.stock}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-extrabold text-primary tabular-nums">${r.v.price.toFixed(2)}</span>
                        <span className="block text-[10px] text-emerald-400 font-bold">+ Agregar</span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const val = manualCode.trim();
              if (!val || submitting) return;
              // If text looks like a barcode, send as barcode scan; otherwise pick first product suggestion
              const looksNumeric = /^\d{4,}$/.test(val);
              if (looksNumeric || findVariantByCode(val)) {
                setManualCode("");
                setPosSuggestionsOpen(false);
                void submitBarcodeToPos(val, false);
              } else if (posSuggestions[0]) {
                const top = posSuggestions[0];
                void handleConfirmAddToPos({
                  productId: top.p.id,
                  variantId: top.v.id,
                  name: top.label,
                  price: top.v.price,
                  sku: top.v.sku,
                });
              } else {
                setManualCode("");
                void submitBarcodeToPos(val, false);
              }
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1 min-w-0">
              <IconSearch size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                inputMode="text"
                value={manualCode}
                onFocus={() => setPosSuggestionsOpen(true)}
                onChange={(e) => {
                  setManualCode(e.target.value);
                  setPosSuggestionsOpen(true);
                }}
                placeholder="Buscar producto, SKU o código..."
                className="w-full h-11 rounded-xl border border-border bg-background/80 pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
              />
              {manualCode && (
                <button
                  type="button"
                  onClick={() => setManualCode("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <IconX size={14} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPosSuggestionsOpen((v) => !v)}
              title="Sugerencias del catálogo"
              className={cn(
                "h-11 px-3 rounded-xl border font-bold text-xs inline-flex items-center gap-1 shrink-0",
                posSuggestionsOpen
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-background/70 text-foreground",
              )}
            >
              <IconBox size={16} />
              <span className="hidden xs:inline">Catálogo</span>
            </button>
            <button
              type="submit"
              disabled={!manualCode.trim() || submitting}
              className="h-11 px-3.5 rounded-xl bg-primary text-primary-foreground nubi-primary-btn disabled:opacity-40 font-extrabold text-xs inline-flex items-center gap-1.5 shrink-0"
            >
              <IconSend size={15} />
            </button>
          </form>

          {history.length > 0 && (
            <div className="space-y-1.5 max-h-20 sm:max-h-24 overflow-y-auto">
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
                  {item.canLink ? (
                    <button
                      type="button"
                      onClick={() => {
                        setLinkContext("pos");
                        setLinkCode(item.code);
                        setLinkQuery("");
                        setLinkOnlyNoBarcode(true);
                      }}
                      className="shrink-0 rounded-lg bg-primary/15 text-primary border border-primary/30 px-2 py-0.5 text-[10px] font-bold"
                    >
                      Anclar
                    </button>
                  ) : (
                    <span className="font-mono text-[10px] text-muted-foreground shrink-0">{item.time}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---------------- MODO MERCANCÍA: SUB-TAB 1 SUMAR ENTRADA ---------------- */}
      {appMode === "merch" && merchTab === "receive" && (
        <div className="flex-1 min-h-0 flex flex-col bg-background">
          {/* Search / Suggestions Bar */}
          <div className="relative p-3 border-b border-border/70 bg-card/60 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const text = receiveEntry.trim();
                if (!text) return;
                const hit = findVariantByCode(text);
                if (hit) {
                  addReceiveLine(hit.p, hit.v, 1);
                  return;
                }
                if (receiveSuggestions[0] && !/^\d{6,}$/.test(text)) {
                  addReceiveLine(receiveSuggestions[0].p, receiveSuggestions[0].v, 1);
                  return;
                }
                handleReceiveBarcodeScan(text, false);
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1 min-w-0">
                <IconSearch size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={receiveEntry}
                  onFocus={() => setReceiveSuggestionsOpen(true)}
                  onChange={(e) => {
                    setReceiveEntry(e.target.value);
                    setReceiveSuggestionsOpen(true);
                  }}
                  placeholder="Escanea código o busca producto..."
                  className="w-full h-10 rounded-xl border border-border bg-background/85 pl-9 pr-8 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                />
                {receiveEntry && (
                  <button
                    type="button"
                    onClick={() => setReceiveEntry("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                  >
                    <IconX size={14} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setReceiveSuggestionsOpen((v) => !v)}
                className={cn(
                  "h-10 px-3 rounded-xl border text-xs font-bold shrink-0 inline-flex items-center gap-1",
                  receiveSuggestionsOpen
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-background/80 text-foreground",
                )}
              >
                <IconBox size={15} />
                <span>Sugeridos</span>
              </button>
            </form>

            {/* POS-style Suggestions Dropdown on Mobile */}
            {receiveSuggestionsOpen && (
              <div className="absolute inset-x-3 top-full mt-1.5 z-30 rounded-2xl border border-border bg-card shadow-2xl overflow-hidden flex flex-col max-h-[38dvh]">
                <div className="px-3.5 py-2 border-b border-border/70 bg-muted/40 flex items-center justify-between">
                  <span className="text-[11px] font-extrabold text-primary">
                    Sugerencias de productos (menor stock primero)
                  </span>
                  <button
                    type="button"
                    onClick={() => setReceiveSuggestionsOpen(false)}
                    className="text-[11px] font-bold text-muted-foreground"
                  >
                    Cerrar
                  </button>
                </div>
                <div className="overflow-y-auto divide-y divide-border/60">
                  {receiveSuggestions.length === 0 ? (
                    <p className="p-4 text-center text-xs text-muted-foreground">Sin coincidencias</p>
                  ) : (
                    receiveSuggestions.map((r) => (
                      <button
                        key={r.v.id}
                        type="button"
                        onClick={() => addReceiveLine(r.p, r.v, 1)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-primary/10 active:bg-primary/15"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-foreground">{r.label}</span>
                            {r.noBarcode && (
                              <span className="shrink-0 rounded-full bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-bold text-orange-400">
                                Sin código
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {r.p.category?.name || "General"} · {r.v.sku || "S/SKU"}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 text-xs font-bold tabular-nums",
                            r.lowStock ? "text-amber-400" : "text-muted-foreground",
                          )}
                        >
                          Stock: {r.v.stock}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Incoming Merchandise Lines */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
            {receiveLines.length === 0 ? (
              <div className="h-full min-h-[120px] rounded-2xl border border-dashed border-border/80 bg-card/40 flex flex-col items-center justify-center gap-1.5 p-5 text-center text-muted-foreground">
                <IconBarcode size={26} stroke={1.5} className="text-primary opacity-75" />
                <p className="text-xs font-bold text-foreground">Listo para sumar mercancía con la cámara</p>
                <p className="text-[11px] leading-relaxed max-w-xs">
                  Cada escaneo suma 1 unidad. Si el código no está registrado, podrás anclarlo al producto al instante.
                </p>
              </div>
            ) : (
              receiveLines.map((l) => {
                const qty = parseFloat(l.quantity) || 0;
                return (
                  <div
                    key={l.variantId}
                    className={cn(
                      "rounded-2xl border border-border bg-card px-3 py-2.5 flex items-center gap-2.5 transition-colors",
                      receiveFlashId === l.variantId && "border-primary bg-primary/10",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-foreground">{l.label}</p>
                      <p className="text-[11px] text-muted-foreground">
                        Hoy: <strong className="tabular-nums text-foreground">{l.stock}</strong> · quedarán{" "}
                        <strong className="text-emerald-400 tabular-nums">
                          {Math.round((l.stock + qty) * 100) / 100}
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setReceiveLines((prev) =>
                            prev.map((x) =>
                              x.variantId === l.variantId
                                ? { ...x, quantity: String(Math.max(0, (parseFloat(x.quantity) || 0) - 1)) }
                                : x,
                            ),
                          )
                        }
                        className="size-9 rounded-xl border border-border bg-background flex items-center justify-center active:scale-95"
                      >
                        <IconMinus size={13} />
                      </button>
                      <input
                        value={l.quantity}
                        inputMode="decimal"
                        onChange={(e) =>
                          setReceiveLines((prev) =>
                            prev.map((x) =>
                              x.variantId === l.variantId
                                ? { ...x, quantity: e.target.value.replace(",", ".") }
                                : x,
                            ),
                          )
                        }
                        className="h-9 w-12 rounded-xl border border-border bg-background text-center text-xs font-extrabold tabular-nums outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setReceiveLines((prev) =>
                            prev.map((x) =>
                              x.variantId === l.variantId
                                ? { ...x, quantity: String((parseFloat(x.quantity) || 0) + 1) }
                                : x,
                            ),
                          )
                        }
                        className="size-9 rounded-xl border border-border bg-background flex items-center justify-center active:scale-95"
                      >
                        <IconPlus size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setReceiveLines((prev) => prev.filter((x) => x.variantId !== l.variantId))}
                        className="size-9 rounded-xl text-muted-foreground hover:text-rose-400 flex items-center justify-center"
                      >
                        <IconTrash size={14} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Sticky Footer Confirm */}
          <div className="px-3.5 py-2.5 border-t border-border/80 bg-card/95 flex items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-muted-foreground">
              <strong className="text-foreground tabular-nums">{receiveLines.length}</strong> prod ·{" "}
              <strong className="text-primary tabular-nums">{Math.round(receiveTotalUnits * 100) / 100}</strong> uds
            </div>
            <button
              type="button"
              disabled={receiveSaving || receiveLines.length === 0 || receiveTotalUnits <= 0}
              onClick={() => void confirmReceiveEntry()}
              className="h-11 px-4 rounded-xl bg-primary text-primary-foreground nubi-primary-btn disabled:opacity-40 font-extrabold text-xs inline-flex items-center gap-1.5"
            >
              {receiveSaving ? <IconLoader2 size={15} className="animate-spin" /> : <IconArrowRight size={15} />}
              Confirmar entrada
            </button>
          </div>
        </div>
      )}

      {/* ---------------- MODO MERCANCÍA: SUB-TAB 2 GUIADO + CÓDIGO (ANCLAR + CONTEO FÍSICO) ---------------- */}
      {appMode === "merch" && merchTab === "guided" && (
        <div className="flex-1 min-h-0 flex flex-col bg-background overflow-y-auto p-3 space-y-2.5">
          {/* Scope + Category + Stock Toggle Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-muted/70 p-0.5 border border-border/60">
              <button
                type="button"
                disabled={Boolean(guidedPendingStock)}
                onClick={() => setGuidedScope("missing")}
                className={cn(
                  "px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all",
                  guidedScope === "missing" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground",
                )}
              >
                Sin código ({missingBarcodeProducts.length})
              </button>
              <button
                type="button"
                disabled={Boolean(guidedPendingStock)}
                onClick={() => setGuidedScope("all")}
                className={cn(
                  "px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all",
                  guidedScope === "all" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground",
                )}
              >
                Todos ({validProducts.length})
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={Boolean(guidedPendingStock)}
                onClick={() => setGuidedAdjustStock((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-colors",
                  guidedAdjustStock
                    ? "border-primary/50 bg-primary/15 text-primary"
                    : "border-border bg-card text-muted-foreground",
                )}
              >
                <IconClipboardCheck size={14} />
                <span>Conteo físico: {guidedAdjustStock ? "Sí" : "No"}</span>
              </button>
            </div>
          </div>

          {/* Category filter + Progress + Pick product / Undo */}
          <div className="flex items-center gap-2">
            <select
              value={guidedCategory}
              disabled={Boolean(guidedPendingStock)}
              onChange={(e) => setGuidedCategory(e.target.value)}
              className="flex-1 min-w-0 h-9 rounded-xl border border-border bg-card px-2.5 text-xs font-semibold text-foreground outline-none focus:border-primary"
            >
              <option value="all">Todas las categorías ({guidedScopedProducts.length})</option>
              {guidedCategories.map(([name, count]) => (
                <option key={name} value={name}>
                  {name} ({count})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={Boolean(guidedPendingStock)}
              onClick={() => {
                setGuidedPickerQuery("");
                setGuidedPickerOpen(true);
              }}
              className="h-9 px-3 rounded-xl border border-border bg-card text-xs font-bold inline-flex items-center gap-1 shrink-0"
            >
              <IconSearch size={13} className="text-primary" /> Elegir
            </button>
            <button
              type="button"
              disabled={guidedHistory.length === 0 || guidedSaving}
              onClick={() => void handleGuidedUndo()}
              className="h-9 px-2.5 rounded-xl border border-border bg-card text-xs font-bold inline-flex items-center gap-1 shrink-0 disabled:opacity-40"
              title="Deshacer último código"
            >
              <IconArrowBackUp size={14} />
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-muted-foreground px-0.5">
            <span>
              <strong className="text-foreground tabular-nums">{barcodedCount}</strong> / {validProducts.length} con código
            </span>
            <span>
              Pendientes en vista: <strong className="text-primary tabular-nums">{guidedQueue.length}</strong>
            </span>
          </div>

          {/* Current Product Card + Action Step */}
          {!guidedCurrent || !guidedCurrentVariant ? (
            <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-5 text-center space-y-3">
              <div className="size-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
                <IconChecks size={26} />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-extrabold text-foreground">
                  {guidedScope === "missing"
                    ? "¡Todos los productos ya tienen código!"
                    : "¡Conteo de la cola completado!"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Puedes cambiar a "Todos" para revisar stock o pasar a "Sumar entrada".
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {guidedScope === "missing" ? (
                  <button
                    type="button"
                    onClick={() => setGuidedScope("all")}
                    className="h-10 px-4 rounded-xl bg-primary text-primary-foreground nubi-primary-btn text-xs font-extrabold"
                  >
                    Ver todos para conteo físico
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setGuidedCountedIds([])}
                    className="h-10 px-4 rounded-xl bg-primary text-primary-foreground nubi-primary-btn text-xs font-extrabold"
                  >
                    Reiniciar lista de conteo
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="nubi-card rounded-2xl border border-border bg-card p-3.5 space-y-3">
              {/* Product Summary Header */}
              <div className="flex items-start gap-3">
                {guidedCurrent.image ? (
                  <img
                    src={guidedCurrent.image}
                    alt={guidedCurrent.name}
                    className="size-14 rounded-xl object-cover border border-border shrink-0"
                  />
                ) : (
                  <div className="size-14 rounded-xl bg-muted border border-border flex items-center justify-center text-muted-foreground shrink-0">
                    <IconPackage size={24} />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-extrabold text-foreground leading-snug line-clamp-2">
                      {guidedCurrent.name}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="rounded-full bg-muted px-2 py-0.5 font-semibold text-muted-foreground">
                      {guidedCurrent.category?.name || "Sin categoría"}
                    </span>
                    <span className="rounded-full bg-primary/15 text-primary px-2 py-0.5 font-bold tabular-nums">
                      Stock: {guidedCurrentVariant.stock}
                    </span>
                    {guidedCurrentVariant.barcode ? (
                      <span className="rounded-full bg-emerald-500/15 text-emerald-400 px-2 py-0.5 font-mono font-bold">
                        {guidedCurrentVariant.barcode}
                      </span>
                    ) : (
                      <span className="rounded-full bg-orange-500/15 text-orange-400 px-2 py-0.5 font-bold">
                        Sin código
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* STEP 2: Physical Stock Count OR STEP 1: Barcode Scan/Link */}
              {guidedShowStockForm ? (
                <div className="space-y-3 pt-1 border-t border-border/70">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-primary flex items-center gap-1.5">
                      <IconClipboardCheck size={15} /> Stock físico real en estante
                    </span>
                    <span className="text-muted-foreground">
                      Sistema: <strong className="text-foreground tabular-nums">{guidedCurrentVariant.stock}</strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setGuidedStockInput((v) => String(Math.max(0, (parseFloat(v.replace(",", ".")) || 0) - 1)))
                      }
                      className="h-12 w-12 rounded-xl border border-border bg-background flex items-center justify-center shrink-0 active:scale-95"
                    >
                      <IconMinus size={18} />
                    </button>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={guidedStockInput}
                      onChange={(e) => setGuidedStockInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void submitGuidedStock(false);
                        }
                      }}
                      className="flex-1 min-w-0 h-12 rounded-xl border border-primary/50 bg-background text-center text-lg font-black tabular-nums outline-none focus:ring-2 focus:ring-primary/30"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setGuidedStockInput((v) => String((parseFloat(v.replace(",", ".")) || 0) + 1))
                      }
                      className="h-12 w-12 rounded-xl border border-border bg-background flex items-center justify-center shrink-0 active:scale-95"
                    >
                      <IconPlus size={18} />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={guidedSaving}
                      onClick={() => void submitGuidedStock(false)}
                      className="flex-1 min-w-[160px] h-11 px-4 rounded-xl bg-primary text-primary-foreground nubi-primary-btn font-extrabold text-xs inline-flex items-center justify-center gap-1.5"
                    >
                      {guidedSaving ? <IconLoader2 size={15} className="animate-spin" /> : <IconCheck size={15} />}
                      Guardar stock y siguiente
                    </button>
                    <button
                      type="button"
                      disabled={guidedSaving}
                      onClick={() => void submitGuidedStock(true)}
                      className="h-11 px-3 rounded-xl border border-border bg-background text-xs font-bold text-muted-foreground"
                    >
                      Omitir
                    </button>
                    {!guidedPendingStock && (
                      <button
                        type="button"
                        onClick={() => setGuidedExtraBarcodeMode(true)}
                        className="h-11 px-3 rounded-xl border border-primary/40 bg-primary/10 text-primary text-xs font-bold inline-flex items-center gap-1"
                      >
                        <IconBarcode size={14} /> + Código
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 pt-1 border-t border-border/70">
                  <p className="text-[11px] font-semibold text-primary flex items-center gap-1.5">
                    <IconBarcode size={14} />
                    {guidedExtraBarcodeMode
                      ? "Escanea con la cámara el código adicional para este producto"
                      : "Apunta la cámara al código de barras de este producto para anclarlo"}
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!guidedManualBarcode.trim()) return;
                      void handleGuidedBarcodeScan(guidedManualBarcode, false);
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={guidedManualBarcode}
                      onChange={(e) => setGuidedManualBarcode(e.target.value)}
                      placeholder="O escribe el código manualmente..."
                      className="flex-1 min-w-0 h-10 rounded-xl border border-border bg-background/85 px-3 text-xs font-mono text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      disabled={!guidedManualBarcode.trim() || guidedSaving}
                      className="h-10 px-3.5 rounded-xl bg-primary text-primary-foreground nubi-primary-btn disabled:opacity-40 text-xs font-extrabold shrink-0"
                    >
                      Anclar
                    </button>
                    <button
                      type="button"
                      onClick={guidedExtraBarcodeMode ? () => setGuidedExtraBarcodeMode(false) : handleGuidedSkip}
                      className="h-10 px-3 rounded-xl border border-border bg-background text-xs font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      <IconPlayerSkipForward size={14} />
                      <span>{guidedExtraBarcodeMode ? "Volver" : "Saltar"}</span>
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Visual AI Search Sheet */}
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
                            className={cn(
                              "text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0",
                              m.confidence === "alta"
                                ? "bg-emerald-500/20 text-emerald-400"
                                : m.confidence === "media"
                                  ? "bg-primary/20 text-primary"
                                  : "bg-muted text-muted-foreground",
                            )}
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
                        onClick={() =>
                          void handleConfirmAddToPos({
                            productId: m.productId,
                            variantId: m.variantId,
                            name: m.name,
                            price: m.price,
                            sku: m.sku,
                          })
                        }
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

      {/* Link Barcode Sheet (Mobile POS Suggestions for linking unknown scanned barcode) */}
      {linkCode && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex flex-col justify-end sm:items-center sm:justify-center sm:p-4">
          <div className="bg-card text-card-foreground border-t sm:border border-border rounded-t-3xl sm:rounded-3xl w-full sm:max-w-lg max-h-[88dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="px-4 py-3.5 border-b border-border flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-primary flex items-center gap-1.5">
                  <IconBarcode size={15} /> Anclar código de barras
                </p>
                <p className="text-[11px] font-mono font-bold text-foreground truncate mt-0.5">{linkCode}</p>
              </div>
              <button
                type="button"
                onClick={() => setLinkCode(null)}
                className="size-9 rounded-full bg-muted text-foreground flex items-center justify-center shrink-0"
              >
                <IconX size={16} />
              </button>
            </div>

            <div className="p-3.5 border-b border-border/70 space-y-2 shrink-0">
              <div className="relative">
                <IconSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  autoFocus
                  value={linkQuery}
                  onChange={(e) => setLinkQuery(e.target.value)}
                  placeholder="Buscar producto registrado o SKU..."
                  className="w-full h-11 rounded-xl border border-border bg-background/85 pl-9 pr-3 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                {linkNoBarcodeCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setLinkOnlyNoBarcode((v) => !v)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-[11px] font-bold transition-colors",
                      linkOnlyNoBarcode
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-background text-muted-foreground",
                    )}
                  >
                    Solo sin código ({linkNoBarcodeCount})
                  </button>
                ) : (
                  <span />
                )}
                <span className="text-[11px] text-muted-foreground">
                  {linkContext === "pos" ? "Sugeridos (sin código primero)" : "Sugeridos (agotados primero)"}
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {linkFilteredRows.length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">No hay productos con ese nombre.</p>
              ) : (
                linkFilteredRows.map((r) => (
                  <button
                    key={r.v.id}
                    type="button"
                    disabled={Boolean(linkSavingId)}
                    onClick={() => void handleLinkRowClick(r)}
                    className="w-full rounded-2xl border border-border bg-background/70 hover:border-primary/50 p-3 flex items-center gap-3 text-left active:scale-[0.99] transition-all"
                  >
                    {r.p.image ? (
                      <img src={r.p.image} alt={r.label} className="size-11 rounded-xl object-cover border border-border shrink-0" />
                    ) : (
                      <div className="size-11 rounded-xl bg-muted border border-border flex items-center justify-center text-muted-foreground shrink-0">
                        <IconBox size={18} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-extrabold text-foreground truncate">{r.label}</p>
                        {r.noBarcode && (
                          <span className="shrink-0 rounded-full bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-bold text-orange-400">
                            Sin código
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                        {r.p.category?.name || "General"} · {r.v.sku || "S/SKU"}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={cn(
                          "text-xs font-bold tabular-nums",
                          r.lowStock ? "text-amber-400" : "text-muted-foreground",
                        )}
                      >
                        Stock: {r.v.stock}
                      </span>
                      <span className="block text-[10px] font-extrabold text-primary">
                        {linkSavingId === r.v.id ? "Guardando…" : "Anclar"}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Guided Picker Sheet ("Elegir / Sugerencias" in Guiado + código) */}
      {guidedPickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex flex-col justify-end sm:items-center sm:justify-center sm:p-4">
          <div className="bg-card text-card-foreground border-t sm:border border-border rounded-t-3xl sm:rounded-3xl w-full sm:max-w-lg max-h-[86dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="px-4 py-3.5 border-b border-border flex items-center justify-between gap-2 shrink-0">
              <p className="text-xs font-extrabold text-primary flex items-center gap-1.5">
                <IconSearch size={15} /> Elegir producto del catálogo
              </p>
              <button
                type="button"
                onClick={() => setGuidedPickerOpen(false)}
                className="size-9 rounded-full bg-muted text-foreground flex items-center justify-center shrink-0"
              >
                <IconX size={16} />
              </button>
            </div>
            <div className="p-3.5 border-b border-border/70 shrink-0">
              <input
                type="text"
                autoFocus
                value={guidedPickerQuery}
                onChange={(e) => setGuidedPickerQuery(e.target.value)}
                placeholder="Buscar producto por nombre, SKU o categoría..."
                className="w-full h-11 rounded-xl border border-border bg-background/85 px-3.5 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {guidedPickerMatches.length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">Sin productos coincidentes</p>
              ) : (
                guidedPickerMatches.map((p) => {
                  const v = p.variants[0];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setGuidedPinnedId(p.id);
                        setGuidedCountedIds((prev) => prev.filter((id) => id !== p.id));
                        setGuidedPickerOpen(false);
                      }}
                      className="w-full rounded-2xl border border-border bg-background/70 hover:border-primary/50 p-3 flex items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-extrabold text-foreground truncate">{p.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                          {p.category?.name || "Sin categoría"} · {v?.barcode || "Sin código"}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-primary/15 text-primary px-2.5 py-1 text-[11px] font-bold tabular-nums">
                        Stock: {v?.stock ?? 0}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
