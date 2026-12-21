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
 * Combina Web Speech API ($0) + detección automática de fallo con MediaRecorder + VAD de silencio
 * (para Safari / Brave / Arc / Firefox / móviles) + respuesta hablada corta de Fish Audio.
 */
export function NubiDirectVoice() {
  const pathname = usePathname();
  const settings = useMascotSettings();
  const [stage, setStage] = useState<DirectStage>("closed");
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [statusText, setStatusText] = useState("");
  const [heardText, setHeardText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [voiceActive, setVoiceActive] = useState(false);
  const [noiseFiltered, setNoiseFiltered] = useState(false);
  const [pendingAction, setPendingAction] = useState<{ msgId: string; action: ArmAction } | null>(null);
  const [actionDone, setActionDone] = useState<boolean | "dismissed" | null>(null);
  const [fallbackInput, setFallbackInput] = useState("");

  const recRef = useRef<any>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<BlobPart[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const autoHideRef = useRef<number | null>(null);
  const sessionRef = useRef<string>(`direct-${Date.now()}`);
  const stageRef = useRef<DirectStage>("closed");
  stageRef.current = stage;

  const voiceKey: ArmVoiceId = (settings?.armVoice as ArmVoiceId) || "verity_es";
  const name = settings?.name || "Nubi";

  const clearTimers = useCallback(() => {
    if (autoHideRef.current) {
      window.clearTimeout(autoHideRef.current);
      autoHideRef.current = null;
    }
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (watchdogRef.current) {
      window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    if (vadTimerRef.current) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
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

  const cleanupVad = useCallback(() => {
    if (vadTimerRef.current) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const stopMic = useCallback(() => {
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (watchdogRef.current) {
      window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    if (recRef.current) {
      try {
        recRef.current.onend = null;
        recRef.current.onerror = null;
        recRef.current.stop();
      } catch {
        /* ignore */
      }
      recRef.current = null;
    }
    if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
      try {
        mediaRecRef.current.stop();
      } catch {
        /* ignore */
      }
    } else {
      cleanupVad();
    }
  }, [cleanupVad]);

  const closeDirect = useCallback(() => {
    clearTimers();
    stopMic();
    stopAudio();
    setStage("closed");
    setPendingAction(null);
    setActionDone(null);
    broadcastState("idle");
  }, [clearTimers, stopMic, stopAudio, broadcastState]);

  useEffect(() => () => closeDirect(), [closeDirect]);

  const scheduleAutoClose = useCallback(
    (delayMs = 7000) => {
      if (autoHideRef.current) window.clearTimeout(autoHideRef.current);
      autoHideRef.current = window.setTimeout(() => {
        if (stageRef.current === "ready") closeDirect();
      }, delayMs);
    },
    [closeDirect],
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

      clearTimers();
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
    [broadcastState, clearTimers, closeDirect, pathname, scheduleAutoClose, speakCompact, stopAudio],
  );

  /**
   * Grabación real por MediaRecorder + detector automático de silencio (Web Audio VAD).
   * Funciona en todos los navegadores (Chrome, Safari, Brave, Arc, Firefox, iOS/Android).
   */
  const startRecorderWithVAD = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "audio/mp4";

      // Voice-band filter (180Hz..3800Hz) + compressor cuts TV bass/rumble & stabilizes close voice
      let recordStream: MediaStream = stream;
      let analyser: AnalyserNode | null = null;
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        if (ctx.state === "suspended") await ctx.resume();
        audioCtxRef.current = ctx;

        const src = ctx.createMediaStreamSource(stream);
        const highpass = ctx.createBiquadFilter();
        highpass.type = "highpass";
        highpass.frequency.value = 180;

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = "lowpass";
        lowpass.frequency.value = 3800;

        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -28;
        comp.knee.value = 18;
        comp.ratio.value = 4;

        analyser = ctx.createAnalyser();
        analyser.fftSize = 256;

        const dest = ctx.createMediaStreamDestination();
        src.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(comp);
        comp.connect(analyser);
        comp.connect(dest);
        if (dest.stream.getAudioTracks().length > 0) {
          recordStream = dest.stream;
        }
      } catch {
        analyser = null;
      }

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(recordStream, { mimeType });
      } catch {
        recorder = new MediaRecorder(stream);
      }
      mediaRecRef.current = recorder;
      mediaChunksRef.current = [];
      setVoiceActive(false);
      setNoiseFiltered(false);
      setStage("recording");
      setStatusText("Calibrando ruido ambiente…");
      broadcastState("searching", "happy");

      let discarded = false;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) mediaChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        cleanupVad();
        setVoiceActive(false);
        mediaRecRef.current = null;
        if (discarded || stageRef.current === "closed") return;
        const blob = new Blob(mediaChunksRef.current, { type: mimeType });
        if (blob.size < 450) {
          setStage("typing");
          setStatusText("Audio muy corto · habla más cerca o escribe");
          broadcastState("idle");
          return;
        }
        setStage("transcribing");
        setStatusText("Entendiendo tu voz...");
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
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            setStage("typing");
            setStatusText(data?.message || data?.error || `Error de voz (HTTP ${res.status})`);
            broadcastState("idle");
            return;
          }
          if (data?.text?.trim()) {
            void runCommand(data.text.trim());
          } else {
            setStage("typing");
            setStatusText(
              data?.error
                ? `No pude procesar voz (${data.error.slice(0, 45)})`
                : "Solo capté ruido de fondo · acércate o escribe",
            );
            broadcastState("idle");
          }
        } catch {
          setStage("typing");
          setStatusText("Error de red al procesar voz · escribe aquí");
          broadcastState("idle");
        }
      };

      recorder.start(200);

      if (analyser) {
        const activeAnalyser = analyser;
        const buf = new Uint8Array(activeAnalyser.frequencyBinCount);
        const startedAt = Date.now();
        const calSamples: number[] = [];
        let calibrated = false;
        let speechThreshold = 0.04;
        let activeFrames = 0;
        let hasSpoken = false;
        let lastSoundAt = Date.now();

        vadTimerRef.current = window.setInterval(() => {
          if (!mediaRecRef.current || mediaRecRef.current.state !== "recording") return;
          activeAnalyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / buf.length);
          const now = Date.now();

          // First 400ms: measure ambient/TV noise floor automatically
          if (!calibrated) {
            calSamples.push(rms);
            if (now - startedAt >= 400) {
              calibrated = true;
              const avgNoise = calSamples.reduce((a, b) => a + b, 0) / Math.max(1, calSamples.length);
              speechThreshold = Math.min(0.18, Math.max(0.036, avgNoise * 1.95 + 0.012));
              const noisyRoom = avgNoise > 0.016;
              setNoiseFiltered(noisyRoom);
              setStatusText(noisyRoom ? "Te escucho (ruido filtrado)…" : "Te escucho…");
            }
            setMicLevel(Math.min(40, Math.round(rms * 400)));
            return;
          }

          const ratio = rms / speechThreshold;
          const pct = Math.min(100, Math.round(ratio * 55));
          setMicLevel(pct);

          if (rms > speechThreshold) {
            activeFrames += 1;
            setVoiceActive(true);
            if (activeFrames >= 2) {
              hasSpoken = true;
              lastSoundAt = now;
            }
          } else {
            activeFrames = 0;
            setVoiceActive(false);
          }

          // Auto-stop: 1.3s below adaptive noise threshold after close speech, OR 7.5s silence, OR 12s max
          if ((hasSpoken && now - lastSoundAt > 1300) || (!hasSpoken && now - startedAt > 7500) || now - startedAt > 12000) {
            if (!hasSpoken) discarded = true;
            try {
              mediaRecRef.current?.stop();
            } catch {
              /* ignore */
            }
            if (discarded) {
              setStage("typing");
              setStatusText("Solo detecté ruido de fondo · acércate al mic");
              broadcastState("idle");
            }
          }
        }, 70);
      } else {
        setStatusText("Te escucho…");
        watchdogRef.current = window.setTimeout(() => {
          try {
            mediaRecRef.current?.stop();
          } catch {
            /* ignore */
          }
        }, 6500);
      }
    } catch (err: any) {
      cleanupVad();
      const nameErr = String(err?.name || "");
      setStage("typing");
      setStatusText(
        nameErr === "NotAllowedError" || nameErr === "PermissionDeniedError"
          ? "Permiso de micrófono bloqueado"
          : nameErr === "NotFoundError"
            ? "No hay micrófono conectado"
            : "No pude abrir el micrófono · escribe aquí",
      );
      broadcastState("idle");
    }
  }, [broadcastState, cleanupVad, runCommand]);

  const startListening = useCallback(() => {
    clearTimers();
    stopMic();
    stopAudio();
    setHeardText("");
    setReplyText("");
    setPendingAction(null);
    setActionDone(null);

    const preferRecorder =
      typeof window !== "undefined" && sessionStorage.getItem("nubi_prefer_recorder") === "1";

    const SpeechRec =
      !preferRecorder &&
      typeof window !== "undefined" &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

    if (!SpeechRec) {
      if (typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function") {
        void startRecorderWithVAD();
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
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      recRef.current = rec;

      let latest = "";
      let handled = false;
      let audioStarted = false;
      setStage("listening");
      setStatusText("Te escucho…");
      broadcastState("searching", "happy");

      const switchToRecorder = () => {
        if (handled) return;
        handled = true;
        try {
          sessionStorage.setItem("nubi_prefer_recorder", "1");
        } catch {
          /* ignore */
        }
        try {
          rec.onend = null;
          rec.onerror = null;
          rec.stop();
        } catch {
          /* ignore */
        }
        recRef.current = null;
        void startRecorderWithVAD();
      };

      // If Web Speech doesn't start audio within 1.8s (Brave/Arc/blocked Google endpoint), switch automatically
      watchdogRef.current = window.setTimeout(() => {
        if (!audioStarted && !latest && stageRef.current === "listening") {
          switchToRecorder();
        }
      }, 1800);

      rec.onaudiostart = () => {
        audioStarted = true;
      };

      rec.onresult = (ev: any) => {
        audioStarted = true;
        let full = "";
        for (let i = 0; i < ev.results.length; i++) {
          full += ev.results[i][0].transcript;
        }
        latest = full.trim();
        if (latest) {
          setHeardText(latest);
          if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = window.setTimeout(() => {
            if (!handled && latest) {
              handled = true;
              try {
                rec.stop();
              } catch {
                /* ignore */
              }
              void runCommand(latest);
            }
          }, 1500);
        }
      };

      rec.onerror = (ev: any) => {
        if (handled) return;
        const err = String(ev?.error || "");
        if (err === "not-allowed" || err === "service-not-allowed") {
          handled = true;
          setStage("typing");
          setStatusText("Permiso de micrófono bloqueado");
          broadcastState("idle");
        } else if (err === "network" || err === "audio-capture" || err === "aborted") {
          switchToRecorder();
        } else if (err === "no-speech") {
          switchToRecorder();
        }
      };

      rec.onend = () => {
        if (handled) return;
        if (latest.trim()) {
          handled = true;
          void runCommand(latest.trim());
        } else if (stageRef.current === "listening") {
          switchToRecorder();
        }
      };

      rec.start();
    } catch {
      void startRecorderWithVAD();
    }
  }, [broadcastState, clearTimers, runCommand, startRecorderWithVAD, stopAudio, stopMic]);

  // Listen to tap trigger on MascotPet
  useEffect(() => {
    const onToggle = () => {
      if (stageRef.current === "listening") {
        stopMic();
        closeDirect();
        return;
      }
      if (stageRef.current === "recording") {
        // Second tap sends immediately instead of discarding
        try {
          mediaRecRef.current?.stop();
        } catch {
          closeDirect();
        }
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
      onMouseEnter={() => {
        if (autoHideRef.current) window.clearTimeout(autoHideRef.current);
      }}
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
                if (stage === "recording") {
                  try {
                    mediaRecRef.current?.stop();
                  } catch {
                    /* ignore */
                  }
                } else if (stage === "listening") {
                  stopMic();
                  setStage("typing");
                  setStatusText("Escribe tu orden rápida");
                  broadcastState("idle");
                } else {
                  startListening();
                }
              }}
              title={stage === "listening" || stage === "recording" ? "Enviar / detener" : "Hablar de nuevo"}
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

      {/* Live audio level meter when recording (lights emerald above TV noise gate) */}
      {stage === "recording" && (
        <div className="mt-2 space-y-1">
          <div className="flex items-center gap-2">
            <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  "h-full rounded-full transition-[width,background-color] duration-75",
                  voiceActive ? "bg-emerald-500" : "bg-zinc-400/70",
                )}
                style={{ width: `${Math.max(8, micLevel)}%` }}
              />
              {/* Adaptive speech threshold marker at 55% */}
              <span className="pointer-events-none absolute bottom-0 left-[55%] top-0 w-0.5 bg-foreground/30" />
            </div>
            <button
              type="button"
              onClick={() => {
                try {
                  mediaRecRef.current?.stop();
                } catch {
                  /* ignore */
                }
              }}
              className="rounded-full bg-primary/15 px-2.5 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/25"
            >
              Enviar
            </button>
          </div>
          {noiseFiltered && (
            <p className="text-[10px] text-muted-foreground">
              Filtro de ruido activo: habla cerca para pasar la marca verde.
            </p>
          )}
        </div>
      )}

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
