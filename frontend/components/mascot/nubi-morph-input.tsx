"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  IconCheck,
  IconHeadset,
  IconLoader2,
  IconPaperclip,
  IconSend,
  IconSparkles,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useMascotSettings } from "@/lib/mascot";
import { SyncroAvatar, type AvatarEmotion } from "@/components/syncro-avatar";

type MorphAction = {
  type: string;
  label: string;
  data: Record<string, any>;
};

export type MorphAnchor = {
  x: number;
  y: number;
  size: number;
};

const MIN_TEXTAREA_H = 38;
const MAX_TEXTAREA_H = 164;

function getAuth() {
  try {
    const pwa = typeof window !== "undefined" && window.matchMedia("(display-mode: standalone)").matches;
    const token =
      (pwa ? sessionStorage.getItem("token") : localStorage.getItem("token")) ||
      localStorage.getItem("token") ||
      sessionStorage.getItem("token");
    const userStr =
      (pwa ? sessionStorage.getItem("user") : localStorage.getItem("user")) ||
      localStorage.getItem("user") ||
      sessionStorage.getItem("user");
    const user = JSON.parse(userStr || "null");
    const branchId =
      (typeof window !== "undefined" &&
        (localStorage.getItem("activeBranchId") ||
          sessionStorage.getItem("activeBranchId") ||
          localStorage.getItem("currentBranchId"))) ||
      user?.branchId ||
      "";
    return { token, user, branchId };
  } catch {
    return { token: null, user: null, branchId: "" };
  }
}

function quickSuggestions(pathname: string | null) {
  const p = (pathname || "").toLowerCase();
  if (p.includes("/pos")) {
    return [
      "Gasto de caja $5 en bolsas",
      "¿Cómo va el turno actual?",
      "¿Qué productos están por agotarse?",
    ];
  }
  if (p.includes("/inventario") || p.includes("/productos")) {
    return [
      "¿Qué productos tienen bajo stock?",
      "Sube 10% a las bebidas",
      "Crea la categoría Ofertas",
    ];
  }
  if (p.includes("/clientes")) {
    return [
      "¿Quiénes tienen saldo pendiente?",
      "Resumen de cuentas por cobrar",
      "¿Cómo van las ventas de hoy?",
    ];
  }
  return [
    "Resumen de ventas de hoy",
    "¿Qué productos están por agotarse?",
    "Propón 2 combos para mover stock",
  ];
}

async function compressImageFile(file: File | Blob): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("No se pudo leer la imagen"));
    reader.readAsDataURL(file);
  });

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = dataUrl;
    });
    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    if (scale >= 1 && dataUrl.length < 350_000) return dataUrl;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.84);
  } catch {
    return dataUrl;
  }
}

/**
 * Nubi Morph Input:
 * Smoothly transforms the 3D sphere into a unified glazed-ceramic capsule input.
 * The real 3D Nubi head blends seamlessly into the top-center of the capsule, tracking
 * the typed text word-by-word and line-by-line while the textarea smoothly expands vertically.
 */
export function NubiMorphInput({
  open,
  anchor,
  onOpenChange,
}: {
  open: boolean;
  anchor: MorphAnchor;
  onOpenChange: (next: boolean) => void;
}) {
  const settings = useMascotSettings();
  const pathname = usePathname();
  const router = useRouter();
  const name = settings?.name || "Nubi";

  const [input, setInput] = useState("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [pendingAction, setPendingAction] = useState<MorphAction | null>(null);
  const [actionMsgId, setActionMsgId] = useState<string | null>(null);
  const [actionStatus, setActionStatus] = useState<"auto" | "confirmed" | "dismissed" | null>(null);
  const [sessionId, setSessionId] = useState(() => `nubi_morph_${Date.now()}`);
  const [happyMood, setHappyMood] = useState(false);

  // Multiline auto-grow + real 3D reading gaze
  const [areaHeight, setAreaHeight] = useState(MIN_TEXTAREA_H);
  const [caretIndex, setCaretIndex] = useState(0);
  const [gaze, setGaze] = useState<{ x: number; y: number }>({ x: 0, y: 0.25 });
  const [focused, setFocused] = useState(false);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const caretMarkerRef = useRef<HTMLSpanElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const suggestions = useMemo(() => quickSuggestions(pathname), [pathname]);

  // Auto-focus when morphed open
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 220);
    return () => window.clearTimeout(t);
  }, [open]);

  // Close on Escape or outside pointerdown
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapperRef.current?.contains(e.target as Node)) return;
      onOpenChange(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    const t = window.setTimeout(() => {
      document.addEventListener("pointerdown", onDown, true);
      window.addEventListener("keydown", onKey);
    }, 0);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  // Measure multiline height & update real 3D reading gaze along wrapped lines
  const measureAndSync = useCallback(
    (nextVal?: string, nextCaret?: number) => {
      const val = nextVal ?? input;
      const el = textareaRef.current;

      if (el) {
        const prevH = el.style.height;
        el.style.height = "auto";
        const needed = Math.min(MAX_TEXTAREA_H, Math.max(MIN_TEXTAREA_H, el.scrollHeight));
        el.style.height = prevH;
        setAreaHeight(needed);
      } else {
        setAreaHeight(MIN_TEXTAREA_H);
      }

      if (busy) {
        setGaze({ x: 0, y: -0.35 });
        return;
      }
      if (!val) {
        setGaze(focused ? { x: -0.45, y: 0.38 } : { x: 0, y: 0.22 });
        return;
      }

      if (typeof nextCaret === "number") {
        setCaretIndex(nextCaret);
      }

      window.requestAnimationFrame(() => {
        const mirror = mirrorRef.current;
        const marker = caretMarkerRef.current;
        if (!mirror || !marker) return;
        const w = Math.max(120, mirror.clientWidth);
        const h = Math.max(MIN_TEXTAREA_H, mirror.clientHeight);
        const relX = Math.max(0, Math.min(1, marker.offsetLeft / w));
        const relY = Math.max(0, Math.min(1, marker.offsetTop / Math.max(60, h)));
        setGaze({
          x: Number(((relX * 2 - 1) * 0.85).toFixed(2)),
          y: Number((0.36 + relY * 0.42).toFixed(2)),
        });
      });
    },
    [busy, focused, input],
  );

  useEffect(() => {
    measureAndSync(input, textareaRef.current?.selectionStart ?? input.length);
  }, [busy, focused, input, measureAndSync]);

  const clearConversation = () => {
    abortRef.current?.abort();
    setBusy(false);
    setPhaseLabel(null);
    setReplyText("");
    setPendingAction(null);
    setActionMsgId(null);
    setActionStatus(null);
    setImagePreview(null);
    setSessionId(`nubi_morph_${Date.now()}`);
    textareaRef.current?.focus();
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((i) => i.type.startsWith("image/"));
    if (!imgItem) return;
    const blob = imgItem.getAsFile();
    if (!blob) return;
    e.preventDefault();
    try {
      const compressed = await compressImageFile(blob);
      setImagePreview(compressed);
      toast.success("Imagen adjuntada — escribe qué quieres que Nubi haga con ella");
    } catch {
      toast.error("No se pudo adjuntar la imagen");
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setImagePreview(compressed);
    } catch {
      toast.error("No se pudo leer el archivo");
    }
  };

  const sendCommand = useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? input).trim() || (imagePreview ? "Analiza esta imagen y dime qué debo registrar o configurar en Syncro." : "");
      if (!text || busy) return;

      const { token, branchId } = getAuth();
      if (!token) {
        toast.error("Inicia sesión nuevamente para usar a Nubi.");
        return;
      }

      const attachedImg = imagePreview;
      if (!rawText) {
        setInput("");
        setAreaHeight(MIN_TEXTAREA_H);
        setCaretIndex(0);
      }
      setImagePreview(null);
      setBusy(true);
      setPhaseLabel(attachedImg ? "Leyendo imagen..." : "Consultando tu negocio...");
      setReplyText("");
      setPendingAction(null);
      setActionMsgId(null);
      setActionStatus(null);

      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      let finalText = "";
      let finalAction: MorphAction | null = null;
      let autoExecuted = false;
      let savedId: string | null = null;

      try {
        const res = await fetch(`${API_URL}/ai-agent/chat-stream`, {
          method: "POST",
          signal: ctrl.signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            message: text,
            sessionId,
            branchId: branchId || undefined,
            route: pathname || undefined,
            screenshot: attachedImg || undefined,
            armMode: true,
          }),
        });

        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data: ")) continue;
            try {
              const payload = JSON.parse(trimmed.slice(6));
              if (payload.phase && payload.detail) {
                setPhaseLabel(payload.detail);
              }
              if (payload.chunk) {
                finalText += payload.chunk;
                const clean = finalText.replace(/```action[\s\S]*?(```|$)/g, "").trim();
                setReplyText(clean);
              }
              if (payload.done) {
                savedId = payload.id || null;
                finalText = (payload.message ?? finalText).trim();
                finalAction = payload.action ?? null;
                autoExecuted = !!payload.autoExecuted;
                setReplyText(finalText);
              }
            } catch {
              /* ignore partial frame */
            }
          }
        }

        if (finalAction?.type === "navigate" && typeof finalAction.data?.path === "string" && finalAction.data.path.startsWith("/")) {
          const targetPath = finalAction.data.path;
          window.setTimeout(() => router.push(targetPath), 150);
        }

        if (autoExecuted) {
          setActionStatus("auto");
          setHappyMood(true);
          window.setTimeout(() => setHappyMood(false), 1800);
          window.dispatchEvent(new Event("nubi-worker:updated"));
        } else if (finalAction && !["navigate", "info"].includes(finalAction.type)) {
          setPendingAction(finalAction);
          setActionMsgId(savedId);
        } else if (finalText) {
          setHappyMood(true);
          window.setTimeout(() => setHappyMood(false), 1300);
        }

        setPhaseLabel(null);
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          setPhaseLabel(null);
          setReplyText("⚠️ No se pudo conectar con Nubi en este momento.");
        }
      } finally {
        setBusy(false);
        window.setTimeout(() => textareaRef.current?.focus(), 40);
      }
    },
    [busy, imagePreview, input, pathname, router, sessionId],
  );

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const { token, branchId } = getAuth();
    if (!token) return;
    setBusy(true);
    setPhaseLabel(`Ejecutando: ${pendingAction.label}...`);
    try {
      const res = await fetch(`${API_URL}/ai-agent/confirm-action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: pendingAction,
          branchId: branchId || "",
          msgId: actionMsgId,
          executionSource: "NUBI_INPUT",
        }),
      });
      const data = await res.json();
      if (data.success) {
        setActionStatus("confirmed");
        setPendingAction(null);
        setHappyMood(true);
        window.setTimeout(() => setHappyMood(false), 1800);
        window.dispatchEvent(new Event("nubi-worker:updated"));
        toast.success(data.message);
      } else {
        toast.error(data.message || "No se pudo ejecutar");
      }
    } catch {
      toast.error("Error de conexión al confirmar");
    } finally {
      setBusy(false);
      setPhaseLabel(null);
    }
  };

  const handleDismissAction = async () => {
    const id = actionMsgId;
    setPendingAction(null);
    setActionStatus("dismissed");
    const { token } = getAuth();
    if (token && id) {
      await fetch(`${API_URL}/ai-agent/dismiss-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ msgId: id }),
      }).catch(() => undefined);
    }
  };

  // Layout geometry anchored gracefully to Nubi's position on screen
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const pillW = Math.min(470, vw - 32);
  const onRightSide = anchor.x + anchor.size / 2 > vw / 2;
  const left = Math.max(16, Math.min(vw - pillW - 16, onRightSide ? anchor.x + anchor.size - pillW : anchor.x));
  const openBelow = anchor.y + anchor.size / 2 < vh * 0.54;
  const top = Math.max(64, Math.min(vh - 110, anchor.y + 12));

  const nubiEmotion: AvatarEmotion | undefined = busy ? "thinking" : happyMood ? "happy" : undefined;
  const showPanel = busy || !!replyText || !!pendingAction || actionStatus === "auto" || actionStatus === "confirmed" || !input;
  const canSend = !busy && (!!input.trim() || !!imagePreview);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={wrapperRef}
          data-mascot-ignore
          data-paper
          initial={{
            opacity: 0,
            scaleX: 0.22,
            scaleY: 1.25,
            borderRadius: 999,
          }}
          animate={{
            opacity: 1,
            scaleX: 1,
            scaleY: 1,
            borderRadius: 30,
          }}
          exit={{
            opacity: 0,
            scaleX: 0.22,
            scaleY: 1.25,
            borderRadius: 999,
          }}
          transition={{
            duration: 0.58,
            ease: [0.16, 1, 0.3, 1],
          }}
          style={{
            position: "fixed",
            left,
            top,
            width: pillW,
            zIndex: 65,
            transformOrigin: onRightSide ? "right center" : "left center",
          }}
          className="pointer-events-auto select-none font-sans"
        >
          {/* Unified Porcelain Ceramic Sphere-Capsule */}
          <div
            className={cn(
              "relative rounded-[30px] px-4 pt-9 pb-3 transition-shadow duration-500",
              busy && "ring-2 ring-primary/35",
            )}
            style={{
              background: "radial-gradient(120% 170% at 35% 0%, #ffffff 0%, #f4f7fa 58%, #e2e7ee 100%)",
              boxShadow:
                "0 26px 58px -14px rgba(15, 23, 42, 0.30), 0 0 0 1px rgba(255,255,255,0.95), inset 0 2px 3px rgba(255,255,255,0.98), inset 0 -6px 14px rgba(148,163,184,0.24)",
            }}
          >
            {/* Real 3D Nubi head seamlessly melted into the top-center of the ceramic capsule */}
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.78 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.78 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute -top-[42px] left-1/2 -translate-x-1/2"
              style={{
                maskImage: "linear-gradient(to bottom, #000000 58%, rgba(0,0,0,0.65) 75%, transparent 94%)",
                WebkitMaskImage: "linear-gradient(to bottom, #000000 58%, rgba(0,0,0,0.65) 75%, transparent 94%)",
              }}
            >
              <SyncroAvatar
                size={84}
                emotion={nubiEmotion}
                gazeOverride={gaze}
                noSleep
                title={name}
              />
            </motion.div>

            {/* Specular highlight across the porcelain top rim */}
            <span className="pointer-events-none absolute left-8 top-2 h-2.5 w-24 rounded-full bg-white/85 blur-[2px]" />

            {/* Auto-growing multiline input + subtle ceramic controls */}
            <div className="flex items-end gap-2">
              <div className="relative min-w-0 flex-1">
                {/* Invisible mirror to measure caret (x, y) inside wrapped lines accurately */}
                <div
                  ref={mirrorRef}
                  aria-hidden
                  className="pointer-events-none invisible absolute inset-x-0 top-0 whitespace-pre-wrap break-words px-1 py-1.5 text-[14px] font-medium leading-[1.45]"
                >
                  {input.slice(0, caretIndex)}
                  <span ref={caretMarkerRef}>&#8203;</span>
                  {input.slice(caretIndex)}
                </div>

                <motion.div
                  animate={{ height: areaHeight }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={input}
                    onChange={(e) => {
                      const val = e.target.value;
                      const pos = e.target.selectionStart ?? val.length;
                      setInput(val);
                      measureAndSync(val, pos);
                    }}
                    onClick={(e) => measureAndSync(undefined, e.currentTarget.selectionStart ?? input.length)}
                    onKeyUp={(e) => measureAndSync(undefined, e.currentTarget.selectionStart ?? input.length)}
                    onSelect={(e) => measureAndSync(undefined, e.currentTarget.selectionStart ?? input.length)}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    onPaste={(e) => void handlePaste(e)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendCommand();
                      }
                    }}
                    placeholder={`Dile a ${name} qué hacer o pega una imagen...`}
                    style={{ height: areaHeight }}
                    className={cn(
                      "w-full resize-none bg-transparent px-1 py-1.5 text-[14px] font-medium leading-[1.45] text-stone-800 outline-none placeholder:text-stone-400",
                      areaHeight >= MAX_TEXTAREA_H ? "overflow-y-auto" : "overflow-hidden",
                    )}
                  />
                </motion.div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleFileChange(e)}
              />

              <div className="flex shrink-0 items-center gap-1 pb-0.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Adjuntar o pegar imagen (Cmd+V)"
                  className="flex size-8 items-center justify-center rounded-full text-stone-500 transition hover:bg-white/80 hover:text-stone-800"
                >
                  <IconPaperclip size={16} />
                </button>

                {(replyText || pendingAction) && !busy && (
                  <button
                    type="button"
                    onClick={clearConversation}
                    title="Limpiar respuesta"
                    className="flex size-8 items-center justify-center rounded-full text-stone-400 transition hover:bg-white/80 hover:text-stone-700"
                  >
                    <IconTrash size={14} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void sendCommand()}
                  disabled={!canSend}
                  aria-label={`Enviar orden a ${name}`}
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full transition-all duration-200",
                    canSend
                      ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90"
                      : "bg-stone-200/80 text-stone-400",
                  )}
                >
                  {busy ? <IconLoader2 size={15} className="animate-spin" /> : <IconSend size={14} />}
                </button>

                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label={`Cerrar ${name}`}
                  title="Cerrar (Esc)"
                  className="flex size-7 items-center justify-center rounded-full text-stone-400 transition hover:bg-white/80 hover:text-stone-700"
                >
                  <IconX size={14} />
                </button>
              </div>
            </div>

            {/* Attached image thumbnail pill */}
            {imagePreview && (
              <div className="mt-2 flex items-center gap-2 rounded-2xl bg-white/80 px-2.5 py-1.5 text-xs text-stone-700 ring-1 ring-stone-200/80">
                <img src={imagePreview} alt="Adjunto" className="h-8 w-8 rounded-lg object-cover" />
                <span className="flex-1 truncate font-medium">Imagen adjunta lista para analizar</span>
                <button
                  type="button"
                  onClick={() => setImagePreview(null)}
                  className="rounded-full p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                >
                  <IconX size={12} />
                </button>
              </div>
            )}
          </div>

          {/* Attached Glossy Result / Quick Suggestions Card */}
          <AnimatePresence>
            {showPanel && (
              <motion.div
                initial={{ opacity: 0, y: openBelow ? -6 : 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: openBelow ? -4 : 4, scale: 0.97 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className={cn(
                  "rounded-[24px] px-4 py-3 text-[13px] leading-relaxed text-stone-800",
                  openBelow ? "mt-2" : "mb-2",
                )}
                style={{
                  position: openBelow ? "relative" : "absolute",
                  bottom: openBelow ? undefined : "calc(100% + 44px)",
                  left: 0,
                  right: 0,
                  background: "radial-gradient(120% 140% at 25% 0%, #ffffff 0%, #f6f8fb 60%, #e8edf2 100%)",
                  boxShadow:
                    "0 18px 40px -12px rgba(15,23,42,0.26), 0 0 0 1px rgba(255,255,255,0.92), inset 0 2px 0 rgba(255,255,255,0.92)",
                }}
              >
                {/* Idle quick suggestions */}
                {!busy && !replyText && !pendingAction && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-stone-500">
                      <span className="flex items-center gap-1">
                        <IconSparkles size={12} className="text-emerald-600" />
                        Sugerencias rápidas · o pega una imagen (Cmd+V)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          window.dispatchEvent(new CustomEvent("support-chat:open", { detail: { from: "mascot" } }));
                        }}
                        className="inline-flex items-center gap-1 text-[11px] text-stone-500 hover:text-stone-800"
                      >
                        <IconHeadset size={12} /> Soporte
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {suggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => void sendCommand(s)}
                          className="rounded-full bg-white px-2.5 py-1 text-[11.5px] font-medium text-stone-700 shadow-xs ring-1 ring-stone-200/90 transition hover:bg-stone-50 hover:ring-stone-300"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {busy && phaseLabel && (
                  <p className="mb-1 flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-700">
                    <IconLoader2 size={12} className="animate-spin" />
                    {phaseLabel}
                  </p>
                )}

                {replyText && (
                  <div className="max-h-56 overflow-y-auto whitespace-pre-wrap pr-1 text-[13px] text-stone-800">
                    {replyText}
                  </div>
                )}

                {(actionStatus === "auto" || actionStatus === "confirmed") && (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <IconCheck size={12} />
                    Acción ejecutada en el sistema
                  </div>
                )}

                {pendingAction && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white/90 px-3 py-2">
                    <span className="text-xs font-medium text-stone-800">{pendingAction.label}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleConfirmAction()}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <IconCheck size={12} /> Confirmar
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDismissAction()}
                        className="rounded-full px-2.5 py-1 text-[11px] font-medium text-stone-500 hover:bg-stone-100"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
