"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  IconCheck,
  IconCopy,
  IconGripVertical,
  IconLoader2,
  IconMicrophone,
  IconPaperclip,
  IconPlayerStop,
  IconSend,
  IconTrash,
  IconVolume,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useMascotSettings } from "@/lib/mascot";
import { playUiSound } from "@/lib/ui-sounds";

type MorphAction = {
  type: string;
  label: string;
  data: Record<string, any>;
};

type MorphMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  image?: string | null;
  action?: MorphAction | null;
  actionStatus?: "auto" | "confirmed" | "dismissed" | null;
  streaming?: boolean;
};

export type MorphAnchor = {
  x: number;
  y: number;
  size: number;
};

const MIN_TEXTAREA_H = 34;
const MAX_TEXTAREA_H = 164;
const SESSION_KEY = "nubi_morph_session";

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
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    if (scale >= 1 && dataUrl.length < 450_000) return dataUrl;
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

/**
 * Nubi Morph Input:
 * Smoothly transforms the 3D sphere into a draggable glazed-ceramic capsule input.
 * Supports multiline auto-grow, image paste (Cmd+V), voice-to-text dictation,
 * floating scrollable conversation cards (user = glassmorphism, Nubi = glossy ceramic),
 * and per-message copy + listen controls.
 */
export function NubiMorphInput({
  open,
  anchor,
  onOpenChange,
  onMorphComplete,
}: {
  open: boolean;
  anchor: MorphAnchor;
  onOpenChange: (next: boolean) => void;
  onMorphComplete?: () => void;
}) {
  const settings = useMascotSettings();
  const pathname = usePathname();
  const router = useRouter();
  const name = settings?.name || "Nubi";

  const [input, setInput] = useState("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string>("Pensando...");
  const [messages, setMessages] = useState<MorphMessage[]>([]);
  const [sessionId, setSessionId] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem(SESSION_KEY) || `nubi_morph_${Date.now()}`;
    }
    return `nubi_morph_${Date.now()}`;
  });
  const [areaHeight, setAreaHeight] = useState(MIN_TEXTAREA_H);

  // Dragging state for moving capsule + floating cards together
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);

  // Mic dictation & TTS playback state
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listEndRef = useRef<HTMLDivElement>(null);
  const historyLoaded = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem(SESSION_KEY, sessionId);
  }, [sessionId]);

  // Reset initial position whenever reopened cleanly from Nubi's sphere
  useEffect(() => {
    if (open) {
      setDragPos(null);
      const t = window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 240);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [open]);

  // Load persisted conversation history as floating cards on first open
  useEffect(() => {
    if (!open || historyLoaded.current) return;
    historyLoaded.current = true;
    const { token } = getAuth();
    if (!token) return;
    fetch(`${API_URL}/ai-agent/history?sessionId=${encodeURIComponent(sessionId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (!Array.isArray(rows) || !rows.length) return;
        setMessages(
          rows
            .filter((m: any) => m.role === "user" || m.role === "assistant")
            .slice(-16)
            .map((m: any) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              action: m.action ?? null,
              actionStatus:
                m.actionConfirmed === true ? "confirmed" : m.actionConfirmed === "dismissed" ? "dismissed" : null,
            })),
        );
      })
      .catch(() => undefined);
  }, [open, sessionId]);

  // Auto-scroll stacked floating cards when messages update
  useEffect(() => {
    if (!open || !messages.length) return;
    listEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [open, messages]);

  // Close on Escape (avoid closing on outside click while user scrolls/interacts or when dragged; Escape or X closes cleanly, or outside click if not dragging)
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (dragRef.current) return;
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

  // Cleanup audio/mic on unmount
  const stopPlayback = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = "";
      audioElRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [stopPlayback]);

  // Smoothly grow/shrink multiline height as lines wrap
  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) {
      setAreaHeight(MIN_TEXTAREA_H);
      return;
    }
    const prevH = el.style.height;
    el.style.height = "auto";
    const needed = Math.min(MAX_TEXTAREA_H, Math.max(MIN_TEXTAREA_H, el.scrollHeight));
    el.style.height = prevH;
    setAreaHeight(needed);
  }, []);

  useEffect(() => {
    syncTextareaHeight();
  }, [input, syncTextareaHeight]);

  // Global drag listeners for the capsule + response stack
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pillW = Math.min(470, vw - 32);
      setDragPos({
        left: Math.max(12, Math.min(vw - pillW - 12, e.clientX - d.dx)),
        top: Math.max(12, Math.min(vh - 76, e.clientY - d.dy)),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      setIsDragging(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  const startDrag = (e: React.PointerEvent, currentLeft: number, currentTop: number) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("textarea, input, button, [data-no-drag]")) return;
    e.preventDefault();
    setIsDragging(true);
    dragRef.current = { dx: e.clientX - currentLeft, dy: e.clientY - currentTop };
  };

  const clearConversation = async () => {
    abortRef.current?.abort();
    stopPlayback();
    setBusy(false);
    setMessages([]);
    setImagePreview(null);
    const { token } = getAuth();
    if (token) {
      await fetch(`${API_URL}/ai-agent/history?sessionId=${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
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
      playUiSound("options");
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
      playUiSound("options");
    } catch {
      toast.error("No se pudo leer el archivo");
    }
  };

  // Voice-to-text dictation button inside the capsule
  const toggleMicDictation = async () => {
    if (transcribing) return;
    if (recording) {
      playUiSound("switch-off");
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      playUiSound("switch-on");
      micStreamRef.current = stream;
      audioChunksRef.current = [];
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "audio/webm";
      const rec = new MediaRecorder(stream, { mimeType: mime });
      recorderRef.current = rec;

      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        const blob = new Blob(audioChunksRef.current, { type: mime });
        audioChunksRef.current = [];
        if (blob.size < 400) return;

        setTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const s = String(reader.result || "");
              resolve(s.includes(",") ? s.split(",")[1] : s);
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });

          const { token } = getAuth();
          const res = await fetch(`${API_URL}/ai-agent/transcribe`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ audio: base64, mimeType: mime.split(";")[0] }),
          });
          const data = await res.json().catch(() => ({}));
          const spoken = String(data?.text || "").trim();
          if (spoken) {
            setInput((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
            window.setTimeout(() => {
              syncTextareaHeight();
              textareaRef.current?.focus();
            }, 30);
          } else {
            toast.info("No se detectó voz clara para transcribir");
          }
        } catch {
          toast.error("No se pudo convertir el audio a texto");
        } finally {
          setTranscribing(false);
        }
      };

      rec.start();
      setRecording(true);
    } catch {
      toast.error("Permite acceso al micrófono para dictar texto");
    }
  };

  // Listen to a specific AI card response on demand
  const toggleSpeakMessage = async (msgId: string, text: string) => {
    if (!text.trim()) return;
    if (speakingId === msgId) {
      stopPlayback();
      return;
    }
    stopPlayback();
    setSpeakingId(msgId);
    const { token } = getAuth();
    if (!token) {
      setSpeakingId(null);
      return;
    }
    try {
      const res = await fetch(`${API_URL}/ai-agent/tts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text, voice: "custom_nubi", compact: false }),
      });
      if (!res.ok) throw new Error("TTS fallback");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioElRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setSpeakingId(null);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setSpeakingId(null);
      };
      await audio.play();
    } catch {
      // Clean browser speech synthesis fallback if audio service is unavailable
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const utt = new SpeechSynthesisUtterance(text);
        utt.lang = "es-ES";
        utt.onend = () => setSpeakingId(null);
        utt.onerror = () => setSpeakingId(null);
        window.speechSynthesis.speak(utt);
      } else {
        setSpeakingId(null);
        toast.error("No se pudo reproducir el audio");
      }
    }
  };

  const copyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedId(msgId);
      playUiSound("options");
      toast.success("Respuesta copiada");
      window.setTimeout(() => setCopiedId((cur) => (cur === msgId ? null : cur)), 1800);
    } catch {
      toast.error("No se pudo copiar");
    }
  };

  const sendCommand = useCallback(
    async (rawText?: string) => {
      const text =
        (rawText ?? input).trim() ||
        (imagePreview
          ? "Analiza esta imagen. Si ves productos, una factura, nota de entrega o lista de precios, regístralos automáticamente en el sistema con sus fotos de internet; si es otro documento, dime o ejecuta lo que corresponda en Syncro."
          : "");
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
      }
      setImagePreview(null);
      setBusy(true);
      setPhaseLabel("Pensando...");
      playUiSound("nubi-send");

      const userMsgId = `u_${Date.now()}`;
      const botMsgId = `a_${Date.now() + 1}`;
      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user", content: text, image: attachedImg },
        { id: botMsgId, role: "assistant", content: "", streaming: true },
      ]);

      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      let finalText = "";
      let finalAction: MorphAction | null = null;
      let autoExecuted = false;
      let savedId = botMsgId;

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
              if (payload.phase === "working" && payload.detail) {
                setPhaseLabel(payload.detail);
              } else if (payload.phase) {
                setPhaseLabel("Pensando...");
              }
              if (payload.chunk) {
                finalText += payload.chunk;
                const clean = finalText.replace(/```action[\s\S]*?(```|$)/g, "").trim();
                setMessages((prev) => prev.map((m) => (m.id === botMsgId ? { ...m, content: clean } : m)));
              }
              if (payload.done) {
                savedId = payload.id || botMsgId;
                finalText = (payload.message ?? finalText).trim();
                finalAction = payload.action ?? null;
                autoExecuted = !!payload.autoExecuted;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === botMsgId
                      ? {
                          ...m,
                          id: savedId,
                          content: finalText,
                          action: finalAction,
                          actionStatus: autoExecuted ? "auto" : null,
                          streaming: false,
                        }
                      : m,
                  ),
                );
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
          playUiSound("fish");
          window.dispatchEvent(new Event("nubi-worker:updated"));
          window.dispatchEvent(new CustomEvent("nubi:data-changed", { detail: { action: finalAction } }));
          if (finalAction?.type === "bulk_create_products") {
            window.setTimeout(() => {
              window.dispatchEvent(new CustomEvent("nubi:data-changed", { detail: { action: finalAction } }));
              router.refresh();
            }, 7000);
          }
          router.refresh();
        } else if (finalText) {
          playUiSound("nubi-reply");
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botMsgId
                ? { ...m, content: "⚠️ No se pudo conectar con Nubi en este momento.", streaming: false }
                : m,
            ),
          );
        }
      } finally {
        setBusy(false);
        setPhaseLabel("Pensando...");
        window.setTimeout(() => textareaRef.current?.focus(), 40);
      }
    },
    [busy, imagePreview, input, pathname, router, sessionId],
  );

  const handleConfirmAction = async (msg: MorphMessage) => {
    if (!msg.action) return;
    const { token, branchId } = getAuth();
    if (!token) return;
    playUiSound("slide-confirm");
    setBusy(true);
    setPhaseLabel(`Ejecutando: ${msg.action.label}...`);
    try {
      const res = await fetch(`${API_URL}/ai-agent/confirm-action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: msg.action,
          branchId: branchId || "",
          msgId: msg.id,
          executionSource: "NUBI_INPUT",
        }),
      });
      const data = await res.json();
      if (data.success) {
        playUiSound("fish");
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, actionStatus: "confirmed" } : m)));
        window.dispatchEvent(new Event("nubi-worker:updated"));
        window.dispatchEvent(new CustomEvent("nubi:data-changed", { detail: { action: msg.action } }));
        if (msg.action.type === "bulk_create_products") {
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent("nubi:data-changed", { detail: { action: msg.action } }));
            router.refresh();
          }, 7000);
        }
        router.refresh();
        toast.success(data.message);
      } else {
        toast.error(data.message || "No se pudo ejecutar");
      }
    } catch {
      toast.error("Error de conexión al confirmar");
    } finally {
      setBusy(false);
      setPhaseLabel("Pensando...");
    }
  };

  const handleDismissAction = async (msg: MorphMessage) => {
    setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, actionStatus: "dismissed" } : m)));
    const { token } = getAuth();
    if (token) {
      await fetch(`${API_URL}/ai-agent/dismiss-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ msgId: msg.id }),
      }).catch(() => undefined);
    }
  };

  // Layout geometry anchored gracefully to Nubi's position on screen (or user's dragged coords)
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const pillW = Math.min(470, vw - 32);
  const onRightSide = anchor.x + anchor.size / 2 > vw / 2;
  const defaultLeft = Math.max(16, Math.min(vw - pillW - 16, onRightSide ? anchor.x + anchor.size - pillW : anchor.x));
  const defaultTop = Math.max(20, Math.min(vh - 110, anchor.y + 18));
  const left = dragPos ? dragPos.left : defaultLeft;
  const top = dragPos ? dragPos.top : defaultTop;
  const capsuleH = areaHeight + 20 + (imagePreview ? 52 : 0);
  const openBelow = top < vh * 0.56;
  // Visual 3D porcelain head inside the 96x96 canvas box (~78x74 centered slightly low)
  const sphereW = Math.round(anchor.size * 0.81);
  const sphereH = Math.round(anchor.size * 0.77);
  const sphereX = Math.round(anchor.x + (anchor.size - sphereW) / 2);
  const sphereY = Math.round(anchor.y + (anchor.size - sphereH) / 2 + 2);

  const canSend = !busy && (!!input.trim() || !!imagePreview);

  const floatingStack = messages.length > 0 && (
    <div
      className={cn(
        "syncro-noscroll max-h-[min(52vh,400px)] space-y-2 overflow-y-auto px-0.5 pt-3 pb-4",
        openBelow ? "mt-1" : "mb-1",
      )}
      style={{
        ...(openBelow
          ? {}
          : {
              position: "absolute",
              bottom: "calc(100% + 6px)",
              left: 0,
              right: 0,
            }),
        maskImage: "linear-gradient(to bottom, transparent 0%, #000 10px, #000 calc(100% - 12px), transparent 100%)",
        WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, #000 10px, #000 calc(100% - 12px), transparent 100%)",
      }}
    >
      {messages.map((msg) =>
        msg.role === "user" ? (
          /* User Card: iPhone Liquid Glass Pill (text-sized, luminous Fresnel rim, zero murky outer shadow) */
          <div key={msg.id} className="flex justify-end">
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-fit max-w-[85%] overflow-hidden rounded-[22px] px-3.5 py-2 text-[13px] leading-relaxed text-stone-800 backdrop-blur-2xl backdrop-saturate-[1.8]"
              style={{
                background:
                  "linear-gradient(145deg, rgba(255,255,255,0.66) 0%, rgba(255,255,255,0.26) 50%, rgba(238,243,250,0.44) 100%)",
                boxShadow:
                  "0 0 0 1px rgba(255,255,255,0.9), inset 0 1.5px 1.5px rgba(255,255,255,0.96), inset 0 -2px 6px rgba(203,213,225,0.26)",
              }}
            >
              <span className="pointer-events-none absolute inset-x-4 top-0.5 h-[1.5px] rounded-full bg-gradient-to-r from-white/95 via-white/50 to-transparent" />
              {msg.image && (
                <img src={msg.image} alt="Imagen enviada" className="mb-2 max-h-32 rounded-xl border border-white/80 object-cover" />
              )}
              <p className="whitespace-pre-wrap font-medium">{msg.content}</p>
            </motion.div>
          </div>
        ) : msg.streaming && !msg.content ? (
          /* Compact Liquid Glass Thinking Pill */
          <div key={msg.id} className="flex justify-start">
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative inline-flex w-fit items-center gap-2 overflow-hidden rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-stone-600 backdrop-blur-2xl backdrop-saturate-[1.8]"
              style={{
                background:
                  "radial-gradient(125% 160% at 25% -10%, rgba(255,255,255,0.9) 0%, rgba(244,247,252,0.7) 58%, rgba(232,238,246,0.62) 100%)",
                boxShadow:
                  "0 0 0 1px rgba(255,255,255,0.92), inset 0 1.5px 1.5px rgba(255,255,255,0.98), inset 0 -3px 6px rgba(203,213,225,0.28)",
              }}
            >
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                {[0, 0.16, 0.32].map((delay, idx) => (
                  <motion.span
                    key={idx}
                    className="size-1.5 rounded-full bg-primary/75"
                    animate={{ opacity: [0.25, 1, 0.25], scale: [0.82, 1.15, 0.82] }}
                    transition={{ duration: 1.05, repeat: Infinity, delay, ease: "easeInOut" }}
                  />
                ))}
              </span>
              <span>{phaseLabel || "Pensando..."}</span>
            </motion.div>
          </div>
        ) : (
          /* AI Response Card: Nubi Glazed Porcelain + Liquid Glass (text-sized, clean edges) */
          <div key={msg.id} className="flex justify-start">
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-fit max-w-[92%] overflow-hidden rounded-[24px] px-4 py-3 text-[13px] leading-relaxed text-stone-800 backdrop-blur-2xl backdrop-saturate-150"
              style={{
                background:
                  "radial-gradient(125% 150% at 22% -5%, rgba(255,255,255,0.93) 0%, rgba(246,248,252,0.78) 60%, rgba(235,240,247,0.72) 100%)",
                boxShadow:
                  "0 0 0 1px rgba(255,255,255,0.95), 0 2px 6px -2px rgba(15,23,42,0.035), inset 0 2px 2px rgba(255,255,255,0.98), inset 0 -4px 10px rgba(203,213,225,0.3)",
              }}
            >
              <span className="pointer-events-none absolute left-6 top-1 h-1 w-24 rounded-full bg-white/90 blur-[1px]" />
              <p className="whitespace-pre-wrap">{msg.content}</p>

              {(msg.actionStatus === "auto" || msg.actionStatus === "confirmed") && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <IconCheck size={12} />
                  Acción ejecutada en el sistema
                </div>
              )}

              {msg.action &&
                !["navigate", "info"].includes(msg.action.type) &&
                !msg.actionStatus &&
                !msg.streaming && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200/80 bg-white/90 px-3 py-2">
                    <span className="text-xs font-medium text-stone-800">{msg.action.label}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleConfirmAction(msg)}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <IconCheck size={12} /> Confirmar
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDismissAction(msg)}
                        className="rounded-full px-2.5 py-1 text-[11px] font-medium text-stone-500 hover:bg-stone-100"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

              {!msg.streaming && msg.content && (
                <div className="mt-2 flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => void copyMessage(msg.id, msg.content)}
                    title="Copiar respuesta"
                    className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] text-stone-500 transition hover:bg-white/80 hover:text-stone-800"
                  >
                    {copiedId === msg.id ? <IconCheck size={13} className="text-emerald-600" /> : <IconCopy size={13} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleSpeakMessage(msg.id, msg.content)}
                    title={speakingId === msg.id ? "Detener audio" : "Escuchar respuesta"}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] transition hover:bg-white/80",
                      speakingId === msg.id ? "bg-primary/15 text-primary" : "text-stone-500 hover:text-stone-800",
                    )}
                  >
                    {speakingId === msg.id ? <IconPlayerStop size={13} /> : <IconVolume size={13} />}
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        ),
      )}
      <div ref={listEndRef} />
    </div>
  );

  return (
    <AnimatePresence onExitComplete={onMorphComplete}>
      {open && (
        <div
          ref={wrapperRef}
          data-mascot-ignore
          data-paper
          style={{ position: "fixed", inset: 0, zIndex: 65, pointerEvents: "none" }}
          className="select-none font-sans"
        >
          {/* Floating scrollable cards stack anchored cleanly to capsule coordinates */}
          {messages.length > 0 && (
            <motion.div
              initial={{ scaleY: 0.75, scaleX: 0.85 }}
              animate={{ scaleY: 1, scaleX: 1 }}
              exit={{ scaleY: 0.65, scaleX: 0.7 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              style={{
                position: "fixed",
                left,
                width: pillW,
                ...(openBelow
                  ? { top: top + capsuleH + 4 }
                  : { bottom: vh - top + 6 }),
                transformOrigin: openBelow ? "top center" : "bottom center",
                pointerEvents: "auto",
              }}
            >
              {floatingStack}
            </motion.div>
          )}

          {/* Pure Physical Morph: Nubi's exact head sphere molds seamlessly into the glazed-ceramic capsule (0 fade, 0 ghosting) */}
          <motion.div
            onPointerDown={(e) => startDrag(e, left, top)}
            initial={{
              left: sphereX,
              top: sphereY,
              width: sphereW,
              height: sphereH,
              borderRadius: Math.round(sphereW / 2),
            }}
            animate={{
              left,
              top,
              width: pillW,
              height: capsuleH,
              borderRadius: 30,
            }}
            exit={{
              left: sphereX,
              top: sphereY,
              width: sphereW,
              height: sphereH,
              borderRadius: Math.round(sphereW / 2),
            }}
            transition={
              isDragging
                ? { duration: 0 }
                : {
                    type: "spring",
                    stiffness: 250,
                    damping: 25,
                    mass: 0.92,
                  }
            }
            style={{
              position: "fixed",
              pointerEvents: "auto",
              background:
                "radial-gradient(125% 165% at 32% -10%, rgba(255,255,255,0.96) 0%, rgba(245,248,252,0.88) 55%, rgba(230,236,245,0.84) 100%)",
              boxShadow:
                "0 0 0 1px rgba(255,255,255,0.96), 0 4px 14px -4px rgba(15,23,42,0.08), inset 0 2px 3px rgba(255,255,255,0.99), inset 0 -5px 11px rgba(195,207,222,0.38)",
            }}
            className={cn(
              "cursor-grab overflow-hidden px-3.5 py-2.5 backdrop-blur-2xl backdrop-saturate-[1.7] active:cursor-grabbing",
              busy && "ring-2 ring-primary/35",
            )}
          >
            {/* Specular highlight across the porcelain top rim */}
            <span className="pointer-events-none absolute left-9 top-1 h-1.5 w-28 rounded-full bg-white/90 blur-[1.5px]" />

            <motion.div
              initial={{ clipPath: "inset(0 48% 0 48%)" }}
              animate={{
                clipPath: "inset(0 0% 0 0%)",
                transition: { duration: 0.2, delay: 0.08, ease: [0.16, 1, 0.3, 1] },
              }}
              exit={{
                clipPath: "inset(0 50% 0 50%)",
                transition: { duration: 0.08, ease: "easeIn" },
              }}
              className="flex items-end gap-1.5"
            >
              {/* Vertically centered drag handle */}
              <span
                title="Arrastrar cápsula y tarjetas"
                className="flex h-[34px] w-5 shrink-0 self-center items-center justify-center text-stone-400/80"
              >
                <IconGripVertical size={15} />
              </span>

              <div className="relative min-w-0 flex-1">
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
                      setInput(e.target.value);
                      syncTextareaHeight();
                    }}
                    onPaste={(e) => void handlePaste(e)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendCommand();
                      }
                    }}
                    placeholder={
                      recording
                        ? "Escuchando voz..."
                        : transcribing
                          ? "Convirtiendo voz a texto..."
                          : imagePreview
                            ? `Ej: Registra estos productos`
                            : `Dile a ${name} qué hacer`
                    }
                    style={{ height: areaHeight }}
                    className={cn(
                      "w-full resize-none bg-transparent px-1 py-[7px] text-[14px] font-medium leading-[20px] text-stone-800 outline-none placeholder:text-stone-400",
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

              <div className="flex h-[34px] shrink-0 items-center gap-1">
                {/* Voice-to-text microphone */}
                <button
                  type="button"
                  disabled={transcribing || busy}
                  onClick={() => void toggleMicDictation()}
                  title={recording ? "Detener dictado" : "Dictar con micrófono"}
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full transition",
                    recording
                      ? "bg-rose-500 text-white animate-pulse shadow-sm"
                      : transcribing
                        ? "bg-stone-200/80 text-stone-500"
                        : "text-stone-500 hover:bg-white/80 hover:text-stone-800",
                  )}
                >
                  {transcribing ? (
                    <IconLoader2 size={15} className="animate-spin" />
                  ) : recording ? (
                    <IconPlayerStop size={15} />
                  ) : (
                    <IconMicrophone size={16} />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Adjuntar o pegar imagen (Cmd+V)"
                  className="flex size-8 items-center justify-center rounded-full text-stone-500 transition hover:bg-white/80 hover:text-stone-800"
                >
                  <IconPaperclip size={16} />
                </button>

                {messages.length > 0 && !busy && (
                  <button
                    type="button"
                    onClick={() => void clearConversation()}
                    title="Limpiar conversación"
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
              </div>
            </motion.div>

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
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
