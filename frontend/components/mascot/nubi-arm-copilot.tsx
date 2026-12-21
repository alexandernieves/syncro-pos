"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  IconCheck,
  IconHeadset,
  IconLoader2,
  IconMicrophone,
  IconMicrophoneOff,
  IconPlayerStop,
  IconRotateClockwise,
  IconSend,
  IconShieldLock,
  IconSparkles,
  IconTrash,
  IconVolume,
  IconVolumeOff,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { cn } from "@/lib/utils";
import {
  ARM_VOICES,
  type ArmVoiceId,
  type VoiceSensitivity,
  saveMascotSettings,
  setNubiArmRolledBack,
  useMascotSettings,
} from "@/lib/mascot";
import { recordVoiceWavSample } from "@/lib/voice-wav";
import { SyncroAvatar, type AvatarEmotion } from "@/components/syncro-avatar";
import { ThinkingOrb, type OrbState } from "@/components/ui/thinking-orb";
import { Button } from "@/components/ui/button";

type ArmAction = {
  type:
    | "register_expense"
    | "register_income"
    | "create_purchase_order"
    | "close_shift"
    | "create_category"
    | "create_supplier"
    | "create_product"
    | "edit_product"
    | "delete_product"
    | "reconcile_inventory"
    | "create_sale"
    | "create_client"
    | "edit_client"
    | "register_client_payment"
    | "sync_bcv_rate"
    | "contact_support"
    | "navigate"
    | "info";
  label: string;
  data: Record<string, any>;
};

type ArmMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  action?: ArmAction | null;
  actionConfirmed?: boolean | "dismissed" | null;
  streaming?: boolean;
};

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
      (typeof window !== "undefined" && (localStorage.getItem("activeBranchId") || sessionStorage.getItem("activeBranchId"))) ||
      user?.branchId ||
      "";
    return { token, user, branchId };
  } catch {
    return { token: null, user: null, branchId: "" };
  }
}

function routeContextInfo(pathname: string | null) {
  const p = (pathname || "").toLowerCase();
  if (p.includes("/inventario") || p.includes("/productos")) {
    return {
      label: "Inventario",
      prompts: [
        "¿Qué productos están por agotarse?",
        "Crea la categoría Ofertas",
        "Ajusta el precio de un producto",
      ],
    };
  }
  if (p.includes("/contabilidad") || p.includes("/gastos") || p.includes("/turnos")) {
    return {
      label: "Caja y Finanzas",
      prompts: [
        "Resumen de ventas y caja de hoy",
        "Registrar un gasto operativo",
        "¿Cuánto efectivo debe haber en caja?",
      ],
    };
  }
  if (p.includes("/clientes")) {
    return {
      label: "Clientes",
      prompts: [
        "¿Quiénes tienen deuda pendiente?",
        "Resumen de cuentas por cobrar",
        "¿Cómo van las ventas de hoy?",
      ],
    };
  }
  if (p.includes("/proveedores") || p.includes("/compras")) {
    return {
      label: "Proveedores",
      prompts: [
        "Prepara orden de compra de stock bajo",
        "Crear un nuevo proveedor",
        "¿Qué artículos urge reponer?",
      ],
    };
  }
  if (p.includes("/pos")) {
    return {
      label: "Punto de Venta",
      prompts: [
        "¿Cómo va el turno actual?",
        "Registrar un gasto rápido de caja",
        "¿Qué productos tienen bajo stock?",
      ],
    };
  }
  return {
    label: "Panel Operativo",
    prompts: [
      "Dame el resumen operativo de hoy",
      "¿Qué productos tienen stock crítico?",
      "Registrar un gasto o ingreso",
    ],
  };
}

export function NubiArmCopilot({ unreadSupport = 0 }: { unreadSupport?: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const settings = useMascotSettings();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ArmMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [phaseLabel, setPhaseLabel] = useState("Listo para operar");
  const [mood, setMood] = useState<AvatarEmotion | undefined>(undefined);
  const [sessionId, setSessionId] = useState(() => {
    if (typeof window === "undefined") return "arm-default";
    return localStorage.getItem("nubi_arm_session") || `arm-${Date.now()}`;
  });
  const [autoVoice, setAutoVoice] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("nubi_arm_autovoice") === "1";
  });
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [hasVoiceProfile, setHasVoiceProfile] = useState<boolean | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const micAbortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const historyLoaded = useRef(false);

  const routeInfo = useMemo(() => routeContextInfo(pathname), [pathname]);
  const voiceKey: ArmVoiceId = (settings?.armVoice as ArmVoiceId) || "custom_nubi";
  const sensitivity: VoiceSensitivity = (settings?.armVoiceSensitivity as VoiceSensitivity) || "balanced";
  const name = settings?.name || "Nubi";

  const refreshVoiceGate = useCallback(async () => {
    const { token } = getAuth();
    if (!token) return false;
    try {
      const res = await fetch(`${API_URL}/ai-agent/voice-profiles`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return false;
      const list = await res.json();
      const active = Array.isArray(list) && list.some((p: any) => p.enabled);
      setHasVoiceProfile(active);
      return active;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (open) void refreshVoiceGate();
    const onChanged = () => {
      void refreshVoiceGate();
    };
    window.addEventListener("nubi-voice:profiles-changed", onChanged);
    return () => window.removeEventListener("nubi-voice:profiles-changed", onChanged);
  }, [open, refreshVoiceGate]);

  // Broadcast orb state so the floating MascotPet on screen mirrors Nubi ARM's Thinking Orb core
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("nubi-arm:state", {
        detail: { orbState: busy || speakingId ? orbState : open ? "idle" : "idle" },
      }),
    );
  }, [orbState, busy, speakingId, open]);

  // Listen to open / close / toggle events from MascotPet or external buttons
  useEffect(() => {
    const onToggle = () => setOpen((o) => !o);
    const onOpen = () => setOpen(true);
    const onClose = () => setOpen(false);
    window.addEventListener("nubi-arm:toggle", onToggle);
    window.addEventListener("nubi-arm:open", onOpen);
    window.addEventListener("nubi-arm:close", onClose);
    return () => {
      window.removeEventListener("nubi-arm:toggle", onToggle);
      window.removeEventListener("nubi-arm:open", onOpen);
      window.removeEventListener("nubi-arm:close", onClose);
    };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem("nubi_arm_session", sessionId);
  }, [sessionId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, busy]);

  // Load recent history when opened for the first time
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
            .map((m: any) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              action: m.action ?? null,
              actionConfirmed: m.actionConfirmed ?? null,
            })),
        );
      })
      .catch(() => undefined);
  }, [open, sessionId]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    setSpeakingId(null);
    setOrbState("idle");
    setMood(undefined);
    setPhaseLabel("Listo para operar");
  }, []);

  useEffect(() => () => stopAudio(), [stopAudio]);

  const speakText = useCallback(
    async (msgId: string, text: string) => {
      if (!text.trim()) return;
      if (speakingId === msgId) {
        stopAudio();
        return;
      }
      stopAudio();
      const { token } = getAuth();
      if (!token) return;
      try {
        setSpeakingId(msgId);
        setOrbState("using");
        setMood("happy");
        setPhaseLabel("Sintetizando voz Fish Audio...");
        const res = await fetch(`${API_URL}/ai-agent/tts`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ text, voice: voiceKey, armMode: true }),
        });
        if (!res.ok) throw new Error("No se pudo generar el audio");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        setPhaseLabel(`${name} hablando...`);
        audio.onended = () => {
          URL.revokeObjectURL(url);
          stopAudio();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          stopAudio();
        };
        await audio.play();
      } catch {
        stopAudio();
        toast.error("No se pudo reproducir la voz de Nubi");
      }
    },
    [speakingId, stopAudio, voiceKey, name],
  );

  const sendMessage = useCallback(
    async (rawText?: string, forceVoiceReply = false) => {
      const text = (rawText ?? input).trim();
      if (!text || busy) return;
      if (hasVoiceProfile === false) {
        toast.error("Registra tu huella vocal primero para comunicarte con Nubi.");
        return;
      }
      const { token, branchId } = getAuth();
      if (!token) {
        toast.error("Inicia sesión nuevamente para usar a Nubi.");
        return;
      }

      if (!rawText) setInput("");
      stopAudio();

      const userMsgId = `u-${Date.now()}`;
      const botMsgId = `a-${Date.now() + 1}`;
      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user", content: text },
        { id: botMsgId, role: "assistant", content: "", streaming: true },
      ]);
      setBusy(true);
      setOrbState("searching");
      setMood("thinking");
      setPhaseLabel("Consultando negocio e inventario...");

      let finalText = "";
      let finalAction: ArmAction | null = null;
      let savedId = botMsgId;

      try {
        const res = await fetch(`${API_URL}/ai-agent/chat-stream`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            message: text,
            sessionId,
            branchId: branchId || undefined,
            route: pathname || undefined,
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
              if (payload.phase) {
                if (payload.phase === "searching" || payload.phase === "reasoning" || payload.phase === "working") {
                  setOrbState(payload.phase);
                }
                if (payload.detail) setPhaseLabel(payload.detail);
              }
              if (payload.chunk) {
                finalText += payload.chunk;
                setOrbState("reasoning");
                const visibleContent = finalText.replace(/```action[\s\S]*?(```|$)/g, "").trim();
                setMessages((prev) =>
                  prev.map((m) => (m.id === botMsgId ? { ...m, content: visibleContent } : m)),
                );
              }
              if (payload.done) {
                savedId = payload.id || botMsgId;
                finalText = payload.message ?? finalText;
                finalAction = payload.action ?? null;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === botMsgId
                      ? { ...m, id: savedId, content: finalText, action: finalAction, streaming: false }
                      : m,
                  ),
                );
              }
            } catch {
              /* ignore partial SSE frame */
            }
          }
        }

        if (finalAction?.type === "navigate" && typeof finalAction.data?.path === "string" && finalAction.data.path.startsWith("/")) {
          const targetPath = finalAction.data.path;
          window.setTimeout(() => router.push(targetPath), 120);
        }

        setBusy(false);
        setMood(finalAction ? "happy" : undefined);
        if (finalAction && finalAction.type !== "navigate") {
          setOrbState("working");
          setPhaseLabel("Acción lista para aprobar");
        } else {
          setOrbState("idle");
          setPhaseLabel("Listo para operar");
        }

        if ((autoVoice || forceVoiceReply) && finalText.trim()) {
          void speakText(savedId, finalText);
        }
      } catch {
        setBusy(false);
        setOrbState("retrying");
        setMood("sad");
        setPhaseLabel("Error de conexión");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === botMsgId
              ? { ...m, content: "No pude conectarme ahora mismo. Intenta de nuevo en un momento.", streaming: false }
              : m,
          ),
        );
      }
    },
    [input, busy, stopAudio, sessionId, pathname, autoVoice, speakText],
  );

  const confirmAction = async (msgId: string, action: ArmAction) => {
    const { token, branchId } = getAuth();
    if (!token) return;
    setOrbState("working");
    setPhaseLabel(`Ejecutando: ${action.label}`);
    try {
      const res = await fetch(`${API_URL}/ai-agent/confirm-action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action, branchId: branchId || "", msgId }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message);
        setMood("happy");
        setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, actionConfirmed: true } : m)));
      } else {
        toast.error(data.message || "No se pudo ejecutar la acción");
      }
    } catch {
      toast.error("Error de conexión al confirmar");
    } finally {
      setOrbState("idle");
      setPhaseLabel("Listo para operar");
    }
  };

  const undoAction = async (msgId: string) => {
    const { token } = getAuth();
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/ai-agent/undo-action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ msgId }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message);
        setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, actionConfirmed: false } : m)));
      } else {
        toast.error(data.message || "No se pudo deshacer");
      }
    } catch {
      toast.error("Error al deshacer");
    }
  };

  const dismissAction = async (msgId: string) => {
    const { token } = getAuth();
    if (!token) return;
    await fetch(`${API_URL}/ai-agent/dismiss-action`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ msgId }),
    }).catch(() => undefined);
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, actionConfirmed: "dismissed" } : m)));
  };

  const toggleVoiceInput = async () => {
    if (listening) {
      micAbortRef.current?.abort();
      micAbortRef.current = null;
      setListening(false);
      setOrbState("idle");
      setPhaseLabel("Listo para operar");
      return;
    }
    const enrolled = hasVoiceProfile === true ? true : await refreshVoiceGate();
    if (!enrolled) {
      toast.error("Registra tu huella vocal primero para hablar con Nubi.");
      return;
    }
    const { token } = getAuth();
    if (!token) return;

    const ctrl = new AbortController();
    micAbortRef.current = ctrl;
    setListening(true);
    setOrbState("searching");
    setPhaseLabel("Escuchando tu voz...");
    try {
      const cap = await recordVoiceWavSample({
        maxMs: 8000,
        silenceStopMs: 1200,
        signal: ctrl.signal,
      });
      if (!cap.wavBase64 || !cap.hasSpeech) {
        setOrbState("idle");
        setPhaseLabel("Listo para operar");
        return;
      }
      setOrbState("reasoning");
      setPhaseLabel("Verificando huella vocal...");
      const res = await fetch(`${API_URL}/ai-agent/voice-guard-check`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ audio: cap.wavBase64, sensitivity, intentFilter: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.requiresEnrollment) {
        setHasVoiceProfile(false);
        toast.error("Registra tu huella vocal primero para comunicarte con Nubi.");
        return;
      }
      if (!data?.matched) {
        toast.error(`Voz no autorizada (${Math.round((Number(data?.score) || 0) * 100)}%).`);
        setOrbState("idle");
        setPhaseLabel("Voz no reconocida");
        return;
      }
      if (data?.text?.trim()) {
        void sendMessage(data.text.trim(), true);
      } else {
        setOrbState("idle");
        setPhaseLabel("Listo para operar");
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") toast.error("No pude escucharte bien. Intenta otra vez.");
      setOrbState("idle");
      setPhaseLabel("Listo para operar");
    } finally {
      setListening(false);
      micAbortRef.current = null;
    }
  };

  const handleNewChat = () => {
    stopAudio();
    historyLoaded.current = true;
    setMessages([]);
    setSessionId(`arm-${Date.now()}`);
  };

  const handleRollbackClassic = async () => {
    stopAudio();
    setOpen(false);
    setNubiArmRolledBack(true);
    void saveMascotSettings({ armEnabled: false }).catch(() => undefined);
    toast.success("Modo clásico restaurado. Puedes reactivar Nubi ARM en Configuración → Mascota.");
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label={`${name} Asistente ARM`}
      className="fixed bottom-4 right-4 z-[60] flex h-[min(640px,calc(100vh-32px))] w-[min(420px,calc(100vw-24px))] flex-col overflow-hidden rounded-3xl border border-border/80 bg-background/95 shadow-2xl backdrop-blur-md"
    >
      {/* Header with live 3D Translucent Nubi + Thinking Orbs */}
      <div className="flex items-center justify-between gap-2 border-b bg-gradient-to-r from-primary/10 via-background to-background px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative flex size-14 shrink-0 items-center justify-center">
            <SyncroAvatar size={56} orbState={orbState} emotion={mood} title={name} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-sm font-bold">{name} ARM</p>
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                {routeInfo.label}
              </span>
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
              {orbState === "idle" ? (
                <span className="size-2 shrink-0 rounded-full bg-emerald-500" />
              ) : (() => {
                const orbColor =
                  orbState === "reasoning"
                    ? "text-violet-500"
                    : orbState === "searching"
                      ? "text-cyan-500"
                      : orbState === "working"
                        ? "text-orange-500"
                        : orbState === "using"
                          ? "text-emerald-500"
                          : "text-rose-500";
                if (orbState === "searching") return <ThinkingOrb state="searching" variant="lighthouse" size={15} className={orbColor} />;
                if (orbState === "reasoning") return <ThinkingOrb state="reasoning" variant="twins" size={15} className={orbColor} />;
                return <ThinkingOrb state={orbState} size={15} className={orbColor} />;
              })()}
              <span className="truncate">{phaseLabel}</span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              const next = !autoVoice;
              setAutoVoice(next);
              localStorage.setItem("nubi_arm_autovoice", next ? "1" : "0");
              if (!next) stopAudio();
              toast.info(next ? "Voz automática activada" : "Voz solo bajo demanda");
            }}
            title={autoVoice ? "Auto-voz activa (clic para silenciar)" : "Activar voz automática (Fish Audio)"}
            className={cn(
              "flex size-8 items-center justify-center rounded-full transition",
              autoVoice ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {autoVoice ? <IconVolume size={16} /> : <IconVolumeOff size={16} />}
          </button>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              window.dispatchEvent(new CustomEvent("support-chat:open", { detail: { from: "mascot" } }));
            }}
            title="Hablar con Equipo Syncro (soporte humano)"
            className="relative flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <IconHeadset size={16} />
            {unreadSupport > 0 && (
              <span className="absolute right-0.5 top-0.5 size-2 rounded-full bg-primary" />
            )}
          </button>

          <button
            type="button"
            onClick={handleRollbackClassic}
            title="Volver al Nubi clásico (retroceder)"
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <IconRotateClockwise size={15} />
          </button>

          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Cerrar Nubi ARM"
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <IconX size={16} />
          </button>
        </div>
      </div>

      {/* Voice selector strip */}
      <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-3.5 py-1.5 text-[11px]">
        <label htmlFor="nubi-voice-select" className="flex items-center gap-1.5 text-muted-foreground">
          <IconSparkles size={12} className="text-primary" />
          Voz Fish Audio:
        </label>
        <div className="flex items-center gap-2">
          <select
            id="nubi-voice-select"
            value={voiceKey}
            onChange={(e) => {
              const v = e.target.value as ArmVoiceId;
              void saveMascotSettings({ armVoice: v }).catch(() => undefined);
            }}
            className="rounded-full border bg-background px-2 py-0.5 text-[11px] font-medium outline-none"
          >
            {ARM_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleNewChat}
              title="Nueva conversación"
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <IconTrash size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Messages */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {hasVoiceProfile === false ? (
          <div className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4">
            <div className="flex items-start gap-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600">
                <IconShieldLock size={18} />
              </span>
              <div>
                <p className="text-sm font-bold text-foreground">Huella vocal obligatoria</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Para comunicarte con {name}, primero registra tu huella vocal en <strong>Configuración → Mascota</strong>.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setOpen(false);
                router.push("/dashboard/configuracion?section=mascota");
              }}
              className="h-8 w-full rounded-xl text-xs"
            >
              Ir a Configuración → Mascota
            </Button>
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-3 py-3">
            <div className="rounded-2xl border border-primary/20 bg-primary/5 p-3.5 text-xs leading-relaxed">
              <p className="font-semibold text-foreground">
                ¡Hola! Soy {name}, tu operador ARM en Syncro POS.
              </p>
              <p className="mt-1 text-muted-foreground">
                Puedo consultar ventas, caja, inventario y clientes, y preparar gastos, ingresos, categorías, proveedores, ediciones de productos o cierres de caja para que apruebes en 1 clic.
              </p>
            </div>
            <p className="px-1 text-[11px] font-medium text-muted-foreground">
              Sugerencias para {routeInfo.label}:
            </p>
            <div className="flex flex-col items-start gap-1.5">
              {routeInfo.prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void sendMessage(p)}
                  className="rounded-full border bg-card px-3 py-1.5 text-left text-xs transition hover:border-primary/40 hover:bg-primary/5"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={cn("flex flex-col gap-1", m.role === "user" ? "items-end" : "items-start")}
            >
              <div
                className={cn(
                  "max-w-[88%] rounded-2xl border px-3.5 py-2.5 text-[13px] leading-relaxed",
                  m.role === "user"
                    ? "rounded-tr-sm bg-card text-foreground shadow-xs"
                    : "rounded-tl-sm border-primary/25 bg-primary/5 text-foreground",
                )}
              >
                {m.content ? (
                  <p className="whitespace-pre-wrap break-words">{m.content}</p>
                ) : m.streaming ? (
                  <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                    <ThinkingOrb state={orbState} size={16} className="text-primary" />
                    {phaseLabel}
                  </span>
                ) : null}

                {/* Assistant audio playback + action confirmation */}
                {m.role === "assistant" && !m.streaming && m.content && (
                  <div className="mt-2 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => void speakText(m.id, m.content)}
                      className="inline-flex items-center gap-1 rounded-full bg-background/80 px-2 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border transition hover:text-primary"
                    >
                      {speakingId === m.id ? <IconPlayerStop size={12} /> : <IconVolume size={12} />}
                      {speakingId === m.id ? "Detener" : "Escuchar"}
                    </button>
                  </div>
                )}

                {m.role === "assistant" && m.action && m.action.type !== "info" && m.action.type !== "navigate" && !m.streaming && (
                  <div className="mt-2.5 space-y-2 rounded-xl border border-primary/25 bg-background/90 p-2.5 text-xs">
                    <p className="font-semibold text-foreground">{m.action.label}</p>
                    {m.actionConfirmed === true ? (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-emerald-600">
                        <span className="flex items-center gap-1 font-semibold">
                          <IconCheck size={14} /> Ejecutado
                        </span>
                        {(m.action.type === "register_expense" || m.action.type === "register_income") && (
                          <button
                            type="button"
                            onClick={() => void undoAction(m.id)}
                            className="text-[11px] font-semibold text-rose-600 underline"
                          >
                            Deshacer
                          </button>
                        )}
                      </div>
                    ) : m.actionConfirmed === "dismissed" ? (
                      <p className="text-[11px] text-muted-foreground">Acción cancelada</p>
                    ) : (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => void confirmAction(m.id, m.action!)}
                          className="h-7 flex-1 rounded-lg bg-emerald-600 text-[11px] text-white hover:bg-emerald-700"
                        >
                          Confirmar
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void dismissAction(m.id)}
                          className="h-7 flex-1 rounded-lg text-[11px]"
                        >
                          Cancelar
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="flex items-center gap-1.5 border-t bg-background px-3 py-2.5"
      >
        <button
          type="button"
          onClick={() => void toggleVoiceInput()}
          disabled={hasVoiceProfile === false}
          title={listening ? "Detener micrófono" : "Hablarle a Nubi"}
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40",
            listening
              ? "animate-pulse bg-rose-500 text-white"
              : "bg-muted text-muted-foreground hover:text-foreground",
          )}
        >
          {listening ? <IconMicrophoneOff size={17} /> : <IconMicrophone size={17} />}
        </button>

        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={hasVoiceProfile === false}
          placeholder={hasVoiceProfile === false ? "Registra tu huella vocal primero..." : `Pídele una tarea a ${name}...`}
          className="h-9 min-w-0 flex-1 rounded-full border bg-muted/40 px-3.5 text-sm outline-none focus:border-primary/50 disabled:opacity-50"
        />

        <Button
          type="submit"
          size="icon"
          disabled={!input.trim() || busy || hasVoiceProfile === false}
          className="size-9 shrink-0 rounded-full"
        >
          {busy ? <IconLoader2 size={16} className="animate-spin" /> : <IconSend size={16} />}
        </Button>
      </form>
    </div>
  );
}
