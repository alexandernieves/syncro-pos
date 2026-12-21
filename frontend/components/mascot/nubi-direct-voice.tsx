"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  IconCheck,
  IconHeadset,
  IconMessage,
  IconMicrophone,
  IconMicrophoneOff,
  IconPlayerStop,
  IconSend,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { type ArmVoiceId, useMascotSettings } from "@/lib/mascot";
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
    | "edit_product"
    | "reconcile_inventory"
    | "info";
  label: string;
  data: Record<string, any>;
};

type DirectStage =
  | "closed"
  | "listening"
  | "recording"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "ready"
  | "typing";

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
        (localStorage.getItem("activeBranchId") || sessionStorage.getItem("activeBranchId"))) ||
      user?.branchId ||
      "";
    return { token, user, branchId };
  } catch {
    return { token: null, user: null, branchId: "" };
  }
}

/**
 * "Toque y Habla" directo con Nubi sin abrir una ventana de chat tradicional.
 * Al tocar a Nubi, activa micrófono automático, anima su esfera translúcida con Thinking Orbs,
 * responde con voz corta de Fish Audio y muestra una micro-tarjeta flotante para confirmar acciones.
 */
export function NubiDirectVoice() {
  const pathname = usePathname();
  const settings = useMascotSettings();
  const [stage, setStage] = useState<DirectStage>("closed");
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [statusText, setStatusText] = useState("");
  const [heardText, setHeardText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [pendingAction, setPendingAction] = useState<{ msgId: string; action: ArmAction } | null>(null);
  const [actionDone, setActionDone] = useState<boolean | "dismissed" | null>(null);
  const [fallbackInput, setFallbackInput] = useState("");

  const recRef = useRef<any>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<BlobPart[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const autoHideRef = useRef<number | null>(null);
  const sessionRef = useRef<string>(`direct-${Date.now()}`);
  const stageRef = useRef<DirectStage>("closed");
  stageRef.current = stage;

  const voiceKey: ArmVoiceId = (settings?.armVoice as ArmVoiceId) || "verity_es";
  const name = settings?.name || "Nubi";

  const clearAutoHide = useCallback(() => {
    if (autoHideRef.current) {
      window.clearTimeout(autoHideRef.current);
      autoHideRef.current = null;
    }
  }, []);

  const broadcastState = useCallback((nextOrb: OrbState, mood?: "happy" | "thinking" | "sad") => {
    setOrbState(nextOrb);
    window.dispatchEvent(new CustomEvent("nubi-arm:state", { detail: { orbState: nextOrb, mood } }));
  }, []);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
  }, []);

  const stopMic = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      /* ignore */
    }
    recRef.current = null;
    if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
      try {
        mediaRecRef.current.stop();
      } catch {
        /* ignore */
      }
    }
  }, []);

  const closeDirect = useCallback(() => {
    clearAutoHide();
    stopMic();
    stopAudio();
    setStage("closed");
    setPendingAction(null);
    setActionDone(null);
    broadcastState("idle");
  }, [clearAutoHide, stopMic, stopAudio, broadcastState]);

  useEffect(() => () => closeDirect(), [closeDirect]);

  const scheduleAutoClose = useCallback(
    (delayMs = 7000) => {
      clearAutoHide();
      autoHideRef.current = window.setTimeout(() => {
        if (stageRef.current === "ready") closeDirect();
      }, delayMs);
    },
    [clearAutoHide, closeDirect],
  );

  const speakCompact = useCallback(
    async (text: string, hasAction: boolean) => {
      const { token } = getAuth();
      if (!token || !text.trim()) {
        setStage("ready");
        broadcastState(hasAction ? "working" : "idle", hasAction ? "happy" : undefined);
        if (!hasAction) scheduleAutoClose(6500);
        return;
      }
      try {
        setStage("speaking");
        setStatusText(`${name} hablando...`);
        broadcastState("using", "happy");
        const res = await fetch(`${API_URL}/ai-agent/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ text, voice: voiceKey, compact: true }),
        });
        if (!res.ok) throw new Error("TTS failed");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          setStage("ready");
          setStatusText(hasAction ? "Confirma para ejecutar" : "Listo");
          broadcastState(hasAction ? "working" : "idle", hasAction ? "happy" : undefined);
          if (!hasAction) scheduleAutoClose(5500);
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          setStage("ready");
          broadcastState(hasAction ? "working" : "idle");
          if (!hasAction) scheduleAutoClose(5500);
        };
        await audio.play();
      } catch {
        setStage("ready");
        setStatusText(hasAction ? "Confirma para ejecutar" : "Listo");
        broadcastState(hasAction ? "working" : "idle");
        if (!hasAction) scheduleAutoClose(6000);
      }
    },
    [broadcastState, name, scheduleAutoClose, voiceKey],
  );

  const runCommand = useCallback(
    async (spoken: string) => {
      const text = spoken.trim();
      if (!text) return;
      const { token, branchId } = getAuth();
      if (!token) {
        toast.error("Inicia sesión nuevamente para usar a Nubi.");
        closeDirect();
        return;
      }

      clearAutoHide();
      stopAudio();
      setHeardText(text);
      setReplyText("");
      setPendingAction(null);
      setActionDone(null);
      setStage("thinking");
      setStatusText("Consultando negocio...");
      broadcastState("searching", "thinking");

      let finalText = "";
      let finalAction: ArmAction | null = null;
      let savedId = `direct-${Date.now()}`;

      try {
        const res = await fetch(`${API_URL}/ai-agent/chat-stream`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            message: text,
            sessionId: sessionRef.current,
            branchId: branchId || undefined,
            route: pathname || undefined,
            voiceMode: true,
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
                  broadcastState(payload.phase, "thinking");
                }
                if (payload.detail) setStatusText(payload.detail);
              }
              if (payload.chunk) {
                finalText += payload.chunk;
                broadcastState("reasoning", "thinking");
                setReplyText(finalText.replace(/```action[\s\S]*?(```|$)/g, "").trim());
              }
              if (payload.done) {
                savedId = payload.id || savedId;
                finalText = payload.message ?? finalText;
                finalAction = payload.action ?? null;
                setReplyText(finalText);
              }
            } catch {
              /* ignore partial SSE frame */
            }
          }
        }

        const actionable = finalAction && finalAction.type !== "info" ? finalAction : null;
        if (actionable) setPendingAction({ msgId: savedId, action: actionable });
        await speakCompact(finalText, !!actionable);
      } catch {
        setStage("ready");
        setReplyText("No pude conectarme ahora. Toca a Nubi para intentar de nuevo.");
        broadcastState("retrying", "sad");
        scheduleAutoClose(4500);
      }
    },
    [broadcastState, clearAutoHide, closeDirect, pathname, scheduleAutoClose, speakCompact, stopAudio],
  );

  const startFallbackRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecRef.current = recorder;
      mediaChunksRef.current = [];
      setStage("recording");
      setStatusText("Grabando… toca para enviar");
      broadcastState("searching", "thinking");

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) mediaChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(mediaChunksRef.current, { type: mimeType });
        if (blob.size < 400) {
          setStage("typing");
          setStatusText("Escribe tu orden rápida");
          broadcastState("idle");
          return;
        }
        setStage("transcribing");
        setStatusText("Procesando voz...");
        broadcastState("reasoning", "thinking");
        try {
          const { token } = getAuth();
          const b64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ""));
            reader.readAsDataURL(blob);
          });
          const res = await fetch(`${API_URL}/ai-agent/transcribe`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ audio: b64, mimeType }),
          });
          const data = await res.json();
          if (data?.text?.trim()) {
            void runCommand(data.text.trim());
          } else {
            setStage("typing");
            setStatusText("No te escuché claro, escribe aquí");
            broadcastState("idle");
          }
        } catch {
          setStage("typing");
          setStatusText("Escribe tu orden rápida");
          broadcastState("idle");
        }
      };
      recorder.start();
    } catch {
      setStage("typing");
      setStatusText("Permiso de mic bloqueado · escribe aquí");
      broadcastState("idle");
    }
  }, [broadcastState, runCommand]);

  const startListening = useCallback(() => {
    clearAutoHide();
    stopMic();
    stopAudio();
    setHeardText("");
    setReplyText("");
    setPendingAction(null);
    setActionDone(null);

    const SpeechRec =
      typeof window !== "undefined" &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

    if (!SpeechRec) {
      if (typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function") {
        void startFallbackRecording();
      } else {
        setStage("typing");
        setStatusText("Escribe tu orden rápida");
        broadcastState("idle");
      }
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = "es-VE";
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      recRef.current = rec;

      let latest = "";
      let handled = false;
      setStage("listening");
      setStatusText("Te escucho…");
      broadcastState("searching", "happy");

      rec.onresult = (ev: any) => {
        let interim = "";
        let finalSeg = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) finalSeg += r[0].transcript;
          else interim += r[0].transcript;
        }
        latest = (finalSeg || interim || latest).trim();
        if (latest) setHeardText(latest);
        if (finalSeg.trim() && !handled) {
          handled = true;
          try {
            rec.stop();
          } catch {
            /* ignore */
          }
          void runCommand(finalSeg.trim());
        }
      };

      rec.onerror = (ev: any) => {
        if (handled) return;
        const err = String(ev?.error || "");
        if (err === "not-allowed" || err === "service-not-allowed") {
          setStage("typing");
          setStatusText("Micrófono bloqueado · escribe rápido");
          broadcastState("idle");
        } else if (err === "no-speech") {
          setStage("typing");
          setStatusText("No te escuché · escribe o reintenta");
          broadcastState("idle");
        } else {
          void startFallbackRecording();
        }
      };

      rec.onend = () => {
        if (!handled && stageRef.current === "listening") {
          if (latest.trim()) {
            handled = true;
            void runCommand(latest.trim());
          } else {
            setStage("typing");
            setStatusText("Toca el mic o escribe aquí");
            broadcastState("idle");
          }
        }
      };

      rec.start();
    } catch {
      void startFallbackRecording();
    }
  }, [broadcastState, clearAutoHide, runCommand, startFallbackRecording, stopAudio, stopMic]);

  // Listen to tap trigger on MascotPet
  useEffect(() => {
    const onToggle = () => {
      if (stageRef.current === "listening") {
        stopMic();
        closeDirect();
        return;
      }
      if (stageRef.current === "recording") {
        stopMic();
        return;
      }
      if (stageRef.current === "speaking") {
        stopAudio();
        startListening();
        return;
      }
      startListening();
    };
    window.addEventListener("nubi-direct:toggle", onToggle);
    return () => window.removeEventListener("nubi-direct:toggle", onToggle);
  }, [closeDirect, startListening, stopAudio, stopMic]);

  const handleConfirm = async () => {
    if (!pendingAction) return;
    const { token, branchId } = getAuth();
    if (!token) return;
    broadcastState("working", "thinking");
    setStatusText(`Ejecutando: ${pendingAction.action.label}`);
    try {
      const res = await fetch(`${API_URL}/ai-agent/confirm-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: pendingAction.action,
          branchId: branchId || "",
          msgId: pendingAction.msgId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setActionDone(true);
        toast.success(data.message);
        void speakCompact("Listo, ejecutado.", false);
      } else {
        toast.error(data.message || "No se pudo ejecutar");
        broadcastState("idle");
      }
    } catch {
      toast.error("Error de conexión al confirmar");
      broadcastState("idle");
    }
  };

  const handleDismiss = async () => {
    if (!pendingAction) return;
    const { token } = getAuth();
    setActionDone("dismissed");
    if (token) {
      await fetch(`${API_URL}/ai-agent/dismiss-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ msgId: pendingAction.msgId }),
      }).catch(() => undefined);
    }
    scheduleAutoClose(2000);
  };

  if (stage === "closed") return null;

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

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={clearAutoHide}
      className="fixed bottom-28 right-5 z-[55] w-[min(340px,calc(100vw-32px))] rounded-2xl border border-border/80 bg-background/95 p-3 shadow-2xl backdrop-blur-md transition-all"
    >
      {/* Top status bar with Thinking Orb */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {orbState === "idle" ? (
            <span className="size-2 shrink-0 rounded-full bg-emerald-500" />
          ) : orbState === "searching" ? (
            <ThinkingOrb state="searching" variant="lighthouse" size={18} className={orbColor} />
          ) : orbState === "reasoning" ? (
            <ThinkingOrb state="reasoning" variant="twins" size={18} className={orbColor} />
          ) : (
            <ThinkingOrb state={orbState} size={18} className={orbColor} />
          )}
          <span className="truncate text-xs font-semibold text-foreground">
            {statusText || `${name} ARM`}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {stage === "speaking" ? (
            <button
              type="button"
              onClick={() => {
                stopAudio();
                setStage("ready");
                broadcastState("idle");
              }}
              title="Detener voz"
              className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <IconPlayerStop size={14} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (stage === "recording") stopMic();
                else startListening();
              }}
              title={stage === "listening" || stage === "recording" ? "Detener micrófono" : "Hablar de nuevo"}
              className={cn(
                "flex size-7 items-center justify-center rounded-full transition",
                stage === "listening" || stage === "recording"
                  ? "animate-pulse bg-rose-500 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {stage === "listening" || stage === "recording" ? (
                <IconMicrophoneOff size={14} />
              ) : (
                <IconMicrophone size={14} />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              closeDirect();
              window.dispatchEvent(new CustomEvent("nubi-arm:open"));
            }}
            title="Abrir chat completo"
            className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <IconMessage size={14} />
          </button>

          <button
            type="button"
            onClick={() => {
              closeDirect();
              window.dispatchEvent(new CustomEvent("support-chat:open", { detail: { from: "mascot" } }));
            }}
            title="Hablar con Equipo Syncro (soporte)"
            className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <IconHeadset size={14} />
          </button>

          <button
            type="button"
            onClick={closeDirect}
            aria-label="Cerrar"
            className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <IconX size={14} />
          </button>
        </div>
      </div>

      {/* Live transcript / reply / quick fallback input */}
      {heardText && (
        <p className="mt-2 truncate rounded-lg bg-muted/60 px-2.5 py-1 text-[11px] italic text-muted-foreground">
          “{heardText}”
        </p>
      )}

      {replyText && (
        <p className="mt-2 text-xs leading-relaxed text-foreground">
          {replyText}
        </p>
      )}

      {pendingAction && (
        <div className="mt-2.5 space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-2.5 text-xs">
          <p className="font-semibold text-foreground">{pendingAction.action.label}</p>
          {actionDone === true ? (
            <p className="flex items-center gap-1 font-semibold text-emerald-600">
              <IconCheck size={14} /> Acción ejecutada
            </p>
          ) : actionDone === "dismissed" ? (
            <p className="text-[11px] text-muted-foreground">Cancelado</p>
          ) : (
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => void handleConfirm()}
                className="h-7 flex-1 rounded-lg bg-emerald-600 text-[11px] text-white hover:bg-emerald-700"
              >
                Confirmar
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleDismiss()}
                className="h-7 flex-1 rounded-lg text-[11px]"
              >
                Cancelar
              </Button>
            </div>
          )}
        </div>
      )}

      {stage === "typing" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = fallbackInput.trim();
            if (!v) return;
            setFallbackInput("");
            void runCommand(v);
          }}
          className="mt-2 flex items-center gap-1.5"
        >
          <input
            autoFocus
            value={fallbackInput}
            onChange={(e) => setFallbackInput(e.target.value)}
            placeholder={`Dile algo a ${name}...`}
            className="h-8 min-w-0 flex-1 rounded-full border bg-muted/40 px-3 text-xs outline-none focus:border-primary/50"
          />
          <Button type="submit" size="icon" disabled={!fallbackInput.trim()} className="size-8 shrink-0 rounded-full">
            <IconSend size={14} />
          </Button>
        </form>
      )}
    </div>
  );
}
