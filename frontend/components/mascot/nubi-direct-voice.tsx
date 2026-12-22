"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { type ArmVoiceId, type VoiceSensitivity, useMascotSettings } from "@/lib/mascot";
import { encodePcmChunksToWavBase64 } from "@/lib/voice-wav";
import { type OrbState } from "@/components/ui/thinking-orb";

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

type DirectStage =
  | "closed"
  | "guard"
  | "listening"
  | "recording"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "ready";

const AFFIRMATIVE_RE = /^(s[ií]|dale|ok|vale|listo|hazlo|confirma|conf[ií]rmalo|apru[eé]balo|adelante|claro|ci[eé]rrala|cierra|ejec[uú]talo|por favor)\b/i;
const NEGATIVE_RE = /^(no|cancela|canc[eé]lalo|olv[ií]dalo|d[eé]jalo|mejor no)\b/i;

/** Soft 2-tone wake chime when Nubi hears the authorized voice summon it autonomously. */
function playWakeChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx: AudioContext = new AudioCtx();
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    g.connect(ctx.destination);

    const o1 = ctx.createOscillator();
    o1.type = "sine";
    o1.frequency.setValueAtTime(587.33, now);
    o1.frequency.setValueAtTime(880, now + 0.085);
    o1.connect(g);
    o1.start(now);
    o1.stop(now + 0.25);
    window.setTimeout(() => void ctx.close().catch(() => undefined), 350);
  } catch {
    /* ignore */
  }
}

/** Last-resort speech fallback when Fish Audio API or browser autoplay blocks MP3 playback. */
function speakBrowserFallback(text: string, onDone: () => void): boolean {
  try {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*_`#[\]()]/g, "").replace(/```[\s\S]*?```/g, "").trim();
    if (!clean) return false;
    const utter = new SpeechSynthesisUtterance(clean.slice(0, 260));
    utter.lang = "es-ES";
    const voices = window.speechSynthesis.getVoices();
    const esVoice = voices.find((v) => v.lang.toLowerCase().startsWith("es"));
    if (esVoice) utter.voice = esVoice;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      onDone();
    };
    utter.onend = finish;
    utter.onerror = finish;
    window.speechSynthesis.speak(utter);
    window.setTimeout(finish, Math.min(14_000, Math.max(2500, clean.length * 75)));
    return true;
  } catch {
    return false;
  }
}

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
 * Pure Thinking Orbs + Fish Audio voice engine for Nubi ARM.
 * - Acoustic filters match `voice-wav.ts` (180Hz-3800Hz, comp -28dB/4:1) so live speech matches voiceprint tests 1-to-1.
 * - Reuses the open Guard mic stream for direct taps & follow-ups (zero hardware mic conflict or calibration gap).
 * - Uses an unlocked WebAudio context + HTMLAudioElement fallback + clear error reporting so Nubi never vanishes silently.
 */
export function NubiDirectVoice() {
  const pathname = usePathname();
  const router = useRouter();
  const settings = useMascotSettings();

  const [stage, setStage] = useState<DirectStage>("closed");
  const [continuousMode, setContinuousMode] = useState(true);
  const [guardArmed, setGuardArmed] = useState(false);
  const [hasProfiles, setHasProfiles] = useState<boolean | null>(null);
  const [pendingAction, setPendingAction] = useState<{ msgId: string; action: ArmAction } | null>(null);
  const [actionDone, setActionDone] = useState<boolean | "dismissed" | null>(null);

  const silenceTimerRef = useRef<number | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const followUpTimerRef = useRef<number | null>(null);
  const activeCaptureStopRef = useRef<((send: boolean) => void) | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const autoHideRef = useRef<number | null>(null);
  const guardCleanupRef = useRef<(() => void) | null>(null);
  const guardPauseRef = useRef(false);
  const guardCheckingRef = useRef(false);
  const bargeCheckingRef = useRef(false);
  const followUpStrangerRetriesRef = useRef(0);
  const guardManualCaptureRef = useRef<((opts: { followUp: boolean }) => void) | null>(null);
  const proactiveContextRef = useRef<string | null>(null);

  const sessionRef = useRef<string>(`direct-${Date.now()}`);
  const stageRef = useRef<DirectStage>("closed");
  const setDirectStage = useCallback((next: DirectStage) => {
    stageRef.current = next;
    setStage(next);
  }, []);

  const continuousRef = useRef(continuousMode);
  continuousRef.current = continuousMode;
  const guardArmedRef = useRef(guardArmed);
  guardArmedRef.current = guardArmed;
  const pendingActionRef = useRef(pendingAction);
  pendingActionRef.current = pendingAction;
  const actionDoneRef = useRef(actionDone);
  actionDoneRef.current = actionDone;

  const voiceKey: ArmVoiceId = (settings?.armVoice as ArmVoiceId) || "custom_nubi";
  const sensitivity: VoiceSensitivity = (settings?.armVoiceSensitivity as VoiceSensitivity) || "balanced";
  const guardIntentFilter = settings?.armGuardIntentFilter !== false;

  useEffect(() => {
    if (settings) setContinuousMode(settings.armContinuous !== false);
  }, [settings]);

  // Unlock a shared AudioContext on first user interaction so autonomous Guard responses play cleanly
  useEffect(() => {
    const unlock = () => {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        if (!playbackCtxRef.current || playbackCtxRef.current.state === "closed") {
          playbackCtxRef.current = new AudioCtx();
        }
        if (playbackCtxRef.current.state === "suspended") {
          void playbackCtxRef.current.resume().catch(() => undefined);
        }
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("pointerdown", unlock, { passive: true, capture: true });
    window.addEventListener("keydown", unlock, { passive: true, capture: true });
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
  }, []);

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
    if (followUpTimerRef.current) {
      window.clearTimeout(followUpTimerRef.current);
      followUpTimerRef.current = null;
    }
  }, []);

  const broadcastState = useCallback((nextOrb: OrbState, mood?: "happy" | "thinking" | "sad") => {
    window.dispatchEvent(new CustomEvent("nubi-arm:state", { detail: { orbState: nextOrb, mood } }));
  }, []);

  const broadcastGuardState = useCallback((armed: boolean) => {
    window.dispatchEvent(new CustomEvent("nubi-guard:state", { detail: { armed } }));
  }, []);

  const stopAudio = useCallback(() => {
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.onended = null;
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch {
        /* ignore */
      }
      activeSourceRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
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
    if (activeCaptureStopRef.current) {
      activeCaptureStopRef.current(false);
      activeCaptureStopRef.current = null;
    }
  }, []);

  const finishInteraction = useCallback(() => {
    clearTimers();
    stopMic();
    stopAudio();
    setPendingAction(null);
    setActionDone(null);
    if (guardArmedRef.current) {
      guardPauseRef.current = false;
      proactiveContextRef.current = null;
      setDirectStage("guard");
      broadcastState("idle", "happy");
    } else {
      proactiveContextRef.current = null;
      setDirectStage("closed");
      broadcastState("idle");
    }
  }, [broadcastState, clearTimers, setDirectStage, stopAudio, stopMic]);

  useEffect(() => {
    return () => {
      clearTimers();
      stopMic();
      stopAudio();
      guardCleanupRef.current?.();
      if (playbackCtxRef.current && playbackCtxRef.current.state !== "closed") {
        void playbackCtxRef.current.close().catch(() => undefined);
      }
    };
  }, [clearTimers, stopAudio, stopMic]);

  const scheduleAutoClose = useCallback(
    (delayMs = 5500) => {
      if (autoHideRef.current) window.clearTimeout(autoHideRef.current);
      autoHideRef.current = window.setTimeout(() => {
        if (stageRef.current === "ready") finishInteraction();
      }, delayMs);
    },
    [finishInteraction],
  );

  const notifyEnrollmentRequired = useCallback(() => {
    setHasProfiles(false);
    finishInteraction();
    toast.error("Registra tu huella vocal en Configuración → Mascota para hablar con Nubi.", {
      action: {
        label: "Configurar",
        onClick: () => router.push("/dashboard/configuracion?section=mascota"),
      },
    });
  }, [finishInteraction, router]);

  const checkHasProfiles = useCallback(async (): Promise<boolean> => {
    const { token } = getAuth();
    if (!token) return false;
    try {
      const res = await fetch(`${API_URL}/ai-agent/voice-profiles`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return false;
      const list = await res.json();
      const active = Array.isArray(list) && list.some((p: any) => p.enabled);
      setHasProfiles(active);
      return active;
    } catch {
      return false;
    }
  }, []);

  const startListeningRef = useRef<(opts?: { followUp?: boolean }) => void>(() => {});
  const confirmActionRef = useRef<() => Promise<void>>(async () => {});
  const dismissActionRef = useRef<() => Promise<void>>(async () => {});

  const playMp3Buffer = useCallback(
    async (arrayBuf: ArrayBuffer, cleanText: string, afterSpeech: () => void) => {
      try {
        const ctx = playbackCtxRef.current;
        if (ctx && ctx.state !== "closed") {
          try {
            if (ctx.state === "suspended") {
              await Promise.race([
                ctx.resume().catch(() => undefined),
                new Promise<void>((r) => window.setTimeout(r, 150)),
              ]);
            }
            if (ctx.state === "running") {
              const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
              if (stageRef.current !== "speaking") return;
              const source = ctx.createBufferSource();
              source.buffer = decoded;
              source.connect(ctx.destination);
              activeSourceRef.current = source;
              let done = false;
              const finishWebAudio = () => {
                if (done) return;
                done = true;
                activeSourceRef.current = null;
                afterSpeech();
              };
              source.onended = finishWebAudio;
              source.start(0);
              window.setTimeout(finishWebAudio, Math.ceil(decoded.duration * 1000) + 1200);
              return;
            }
          } catch {
            // Fall through to HTMLAudioElement
          }
        }

        const blob = new Blob([arrayBuf], { type: "audio/mpeg" });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        let done = false;
        const finishHtmlAudio = () => {
          if (done) return;
          done = true;
          URL.revokeObjectURL(url);
          audioRef.current = null;
          afterSpeech();
        };
        audio.onended = finishHtmlAudio;
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          if (!speakBrowserFallback(cleanText, afterSpeech)) afterSpeech();
        };
        await audio.play();
      } catch (err: any) {
        const nameErr = String(err?.name || "");
        if (nameErr === "NotAllowedError") {
          toast.info("Haz un clic en Syncro una vez para desbloquear la voz automática de Nubi.", { duration: 4000 });
        }
        if (!speakBrowserFallback(cleanText, afterSpeech)) {
          afterSpeech();
        }
      }
    },
    [],
  );

  const speakCompact = useCallback(
    async (
      text: string,
      hasAction: boolean,
      preloadedBase64?: string,
      preloadedTtsErr?: string,
      forceFollowUp?: boolean,
    ) => {
      const { token } = getAuth();
      const afterSpeech = () => {
        if (stageRef.current === "closed") return;
        if (continuousRef.current || forceFollowUp) {
          setDirectStage("ready");
          broadcastState(hasAction ? "working" : "searching", "happy");
          followUpTimerRef.current = window.setTimeout(() => {
            if (stageRef.current === "ready") {
              startListeningRef.current({ followUp: true });
            }
          }, 160);
        } else {
          setDirectStage("ready");
          broadcastState(hasAction ? "working" : "idle", hasAction ? "happy" : undefined);
          if (!hasAction) scheduleAutoClose(1500);
        }
      };

      const cleanText = text.trim();
      if (!token || !cleanText) {
        afterSpeech();
        return;
      }

      guardPauseRef.current = true;
      setDirectStage("speaking");
      broadcastState("using", "happy");

      if (preloadedBase64) {
        const bin = atob(preloadedBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        await playMp3Buffer(bytes.buffer, cleanText, afterSpeech);
        return;
      }

      if (preloadedTtsErr) {
        toast.error(preloadedTtsErr, { duration: 5000 });
        if (!speakBrowserFallback(cleanText, afterSpeech)) afterSpeech();
        return;
      }

      try {
        const res = await fetch(`${API_URL}/ai-agent/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ text: cleanText, voice: voiceKey, compact: true, armMode: true }),
        });

        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          const msg = errBody?.error || errBody?.message || `Error Fish Audio (HTTP ${res.status})`;
          if (errBody?.requiresEnrollment) {
            notifyEnrollmentRequired();
            return;
          }
          toast.error(msg, { duration: 6000 });
          if (!speakBrowserFallback(cleanText, afterSpeech)) afterSpeech();
          return;
        }

        const arrayBuf = await res.arrayBuffer();
        if (!arrayBuf || arrayBuf.byteLength < 64) {
          toast.error("Fish Audio devolvió un audio vacío.");
          if (!speakBrowserFallback(cleanText, afterSpeech)) afterSpeech();
          return;
        }
        await playMp3Buffer(arrayBuf, cleanText, afterSpeech);
      } catch {
        toast.error("No se pudo reproducir el audio de Fish Audio.");
        if (!speakBrowserFallback(cleanText, afterSpeech)) afterSpeech();
      }
    },
    [broadcastState, notifyEnrollmentRequired, playMp3Buffer, scheduleAutoClose, setDirectStage, voiceKey],
  );

  const runCommand = useCallback(
    async (spoken: string) => {
      const text = spoken.trim();
      if (!text) return;

      if (pendingActionRef.current && actionDoneRef.current === null) {
        if (AFFIRMATIVE_RE.test(text)) {
          await confirmActionRef.current();
          return;
        }
        if (NEGATIVE_RE.test(text)) {
          await dismissActionRef.current();
          return;
        }
      }

      const enrolled = hasProfiles === true ? true : await checkHasProfiles();
      if (!enrolled) {
        notifyEnrollmentRequired();
        return;
      }

      const { token, branchId } = getAuth();
      if (!token) {
        toast.error("Inicia sesión nuevamente para usar a Nubi.");
        finishInteraction();
        return;
      }

      clearTimers();
      stopAudio();
      guardPauseRef.current = true;
      setPendingAction(null);
      setActionDone(null);
      setDirectStage("thinking");
      broadcastState("searching", "thinking");

      let finalText = "";
      let finalAction: ArmAction | null = null;
      let autoExecuted = false;
      let savedId = `direct-${Date.now()}`;

      const outboundMessage = proactiveContextRef.current
        ? `Contexto de mi sugerencia previa: "${proactiveContextRef.current}". Respuesta del usuario: ${text}`
        : text;
      proactiveContextRef.current = null;

      try {
        const res = await fetch(`${API_URL}/ai-agent/chat-stream`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            message: outboundMessage,
            sessionId: sessionRef.current,
            branchId: branchId || undefined,
            route: pathname || undefined,
            voiceMode: true,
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
                  broadcastState(payload.phase, "thinking");
                }
              }
              if (payload.chunk) {
                finalText += payload.chunk;
                broadcastState("reasoning", "thinking");
              }
              if (payload.done) {
                if (payload.requiresEnrollment) {
                  notifyEnrollmentRequired();
                  return;
                }
                savedId = payload.id || savedId;
                finalText = payload.message ?? finalText;
                finalAction = payload.action ?? null;
                autoExecuted = !!payload.autoExecuted;
              }
            } catch {
              /* ignore partial SSE frame */
            }
          }
        }

        if (finalAction?.type === "navigate" && typeof finalAction.data?.path === "string" && finalAction.data.path.startsWith("/")) {
          const targetPath = finalAction.data.path;
          window.setTimeout(() => router.push(targetPath), 120);
          await speakCompact(finalText, false);
          return;
        }
        if (autoExecuted) {
          broadcastState("working", "happy");
          await speakCompact(finalText, false);
          return;
        }
        if (finalText.trim().startsWith("⚠️")) {
          toast.error(finalText.replace(/^⚠️\s*/, ""), { duration: 8000 });
        }
        const actionable = finalAction && finalAction.type !== "info" ? finalAction : null;
        if (actionable) setPendingAction({ msgId: savedId, action: actionable });
        await speakCompact(finalText, !!actionable);
      } catch {
        broadcastState("retrying", "sad");
        toast.error("No pude conectarme ahora. Intenta de nuevo.");
        finishInteraction();
      }
    },
    [
      broadcastState,
      checkHasProfiles,
      clearTimers,
      finishInteraction,
      hasProfiles,
      notifyEnrollmentRequired,
      pathname,
      router,
      setDirectStage,
      speakCompact,
      stopAudio,
    ],
  );

  const processCapturedWav = useCallback(
    async (chunks: Float32Array[], sampleRate: number, opts?: { followUp?: boolean; viaGuard?: boolean }) => {
      const followUp = !!opts?.followUp;
      const wavBase64 = encodePcmChunksToWavBase64(chunks, sampleRate);
      if (!wavBase64 || wavBase64.length < 2000) {
        finishInteraction();
        return;
      }

      const { token, branchId } = getAuth();
      if (!token) {
        finishInteraction();
        return;
      }

      clearTimers();
      stopAudio();
      guardPauseRef.current = true;
      setDirectStage("thinking");
      broadcastState("reasoning", "thinking");

      const currentProactive = proactiveContextRef.current || undefined;
      if (!followUp) {
        followUpStrangerRetriesRef.current = 0;
        proactiveContextRef.current = null;
      }

      try {
        const res = await fetch(`${API_URL}/ai-agent/voice-turn`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            audio: wavBase64,
            sensitivity,
            intentFilter: opts?.viaGuard ? guardIntentFilter : false,
            sessionId: sessionRef.current,
            branchId: branchId || undefined,
            route: pathname || undefined,
            voice: voiceKey,
            proactiveContext: currentProactive,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 403 || data?.requiresEnrollment) {
          proactiveContextRef.current = null;
          notifyEnrollmentRequired();
          return;
        }
        if (!res.ok) {
          proactiveContextRef.current = null;
          toast.error(data?.message || data?.error || `Error de voz (HTTP ${res.status})`);
          finishInteraction();
          return;
        }
        if (data?.matched === false) {
          if (followUp && followUpStrangerRetriesRef.current < 2) {
            followUpStrangerRetriesRef.current += 1;
            proactiveContextRef.current = currentProactive ?? null;
            startListeningRef.current({ followUp: true });
            return;
          }
          proactiveContextRef.current = null;
          if (!followUp && !opts?.viaGuard && typeof data?.score === "number" && data.score >= 0.22) {
            toast.error(`Voz no autorizada (${Math.round(data.score * 100)}%).`);
          }
          finishInteraction();
          return;
        }
        followUpStrangerRetriesRef.current = 0;
        proactiveContextRef.current = null;
        if (data?.wakeOnly) {
          playWakeChime();
          await speakCompact("¿Sí, dime?", false, undefined, undefined, true);
          return;
        }
        if (data?.ignored === "external_chatter" || data?.ignored === "no_speech") {
          finishInteraction();
          return;
        }
        if (data?.error && !data?.message?.trim()) {
          toast.error(String(data.error), { duration: 6000 });
          finishInteraction();
          return;
        }

        const msgText = String(data?.message || "").trim();
        if (!msgText) {
          finishInteraction();
          return;
        }

        if (data?.action?.type === "navigate" && typeof data.action.data?.path === "string" && data.action.data.path.startsWith("/")) {
          const targetPath = data.action.data.path;
          window.setTimeout(() => router.push(targetPath), 100);
          await speakCompact(msgText, false, data?.audioBase64, data?.ttsError);
          return;
        }

        if (data?.autoExecuted) {
          broadcastState("working", "happy");
          setPendingAction(null);
          setActionDone(null);
          await speakCompact(msgText, false, data?.audioBase64, data?.ttsError);
          return;
        }

        if (msgText.startsWith("⚠️")) {
          toast.error(msgText.replace(/^⚠️\s*/, ""), { duration: 8000 });
        }

        const followUpAct = data?.action && data.action.type !== "info" ? data.action : null;
        if (followUpAct) {
          proactiveContextRef.current = `${msgText} (Acción sugerida: ${followUpAct.label})`;
        }
        await speakCompact(msgText, false, data?.audioBase64, data?.ttsError);
      } catch {
        toast.error("Error de red al procesar voz.");
        finishInteraction();
      }
    },
    [
      broadcastState,
      clearTimers,
      finishInteraction,
      guardIntentFilter,
      notifyEnrollmentRequired,
      pathname,
      router,
      sensitivity,
      setDirectStage,
      speakCompact,
      stopAudio,
      voiceKey,
    ],
  );

  /**
   * Grabación WAV 16kHz mono con la misma cadena acústica de `voice-wav.ts` (180Hz-3800Hz, -28dB/4:1)
   * cuando Guard Mode no está activo.
   */
  const startWavRecorderWithVAD = useCallback(
    async (opts?: { followUp?: boolean }) => {
      const followUp = !!opts?.followUp;
      guardPauseRef.current = true;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });

        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx: AudioContext = new AudioCtx();
        if (ctx.state === "suspended") await ctx.resume();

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

        const proc = ctx.createScriptProcessor(2048, 1, 1);
        const zeroGain = ctx.createGain();
        zeroGain.gain.value = 0;

        src.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(comp);
        comp.connect(proc);
        proc.connect(zeroGain);
        zeroGain.connect(ctx.destination);

        const preRoll: Float32Array[] = [];
        const chunks: Float32Array[] = [];
        const startedAt = Date.now();
        const calSamples: number[] = [];
        let calibrated = false;
        let speechThreshold = 0.032;
        let activeFrames = 0;
        let speechFrames = 0;
        let hasSpoken = false;
        let speechStartAt = 0;
        let lastSoundAt = startedAt;
        let closed = false;

        setDirectStage("recording");
        broadcastState("searching", "happy");

        const stopCapture = async (shouldSend: boolean) => {
          if (closed) return;
          closed = true;
          activeCaptureStopRef.current = null;
          try {
            proc.onaudioprocess = null;
            proc.disconnect();
            comp.disconnect();
            lowpass.disconnect();
            highpass.disconnect();
            src.disconnect();
            zeroGain.disconnect();
          } catch {
            /* ignore */
          }
          stream.getTracks().forEach((tr) => tr.stop());
          const sr = ctx.sampleRate;
          void ctx.close().catch(() => undefined);

          if (!shouldSend || stageRef.current === "closed") return;

          if (!hasSpoken || speechFrames < 2) {
            if (!followUp) broadcastState("idle", "sad");
            finishInteraction();
            return;
          }

          void processCapturedWav(chunks, sr, { followUp, viaGuard: false });
        };

        activeCaptureStopRef.current = (send: boolean) => {
          void stopCapture(send);
        };

        const noSpeechTimeoutMs = followUp ? 5500 : 7500;
        const maxDurationMs = 12000;

        proc.onaudioprocess = (ev) => {
          if (closed) return;
          const input = new Float32Array(ev.inputBuffer.getChannelData(0));

          let sum = 0;
          for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
          const rms = Math.sqrt(sum / Math.max(1, input.length));
          const now = Date.now();

          if (!calibrated) {
            calSamples.push(rms);
            if (now - startedAt >= 320) {
              calibrated = true;
              const avgNoise = calSamples.reduce((a, b) => a + b, 0) / Math.max(1, calSamples.length);
              const floorMin = sensitivity === "strict" ? 0.032 : sensitivity === "flexible" ? 0.015 : 0.024;
              const mult = sensitivity === "strict" ? 2.0 : sensitivity === "flexible" ? 1.5 : 1.8;
              const pad = sensitivity === "strict" ? 0.012 : sensitivity === "flexible" ? 0.006 : 0.010;
              speechThreshold = Math.min(0.16, Math.max(floorMin, avgNoise * mult + pad));
            }
            return;
          }

          if (!hasSpoken) {
            preRoll.push(input);
            if (preRoll.length > 6) preRoll.shift();
          } else {
            chunks.push(input);
          }

          if (rms > speechThreshold) {
            activeFrames += 1;
            const reqFrames = sensitivity === "flexible" ? 2 : 3;
            if (activeFrames >= reqFrames) {
              if (!hasSpoken) {
                hasSpoken = true;
                speechStartAt = now;
                speechFrames = activeFrames;
                chunks.push(...preRoll);
                preRoll.length = 0;
              } else {
                speechFrames += 1;
              }
              lastSoundAt = now;
            }
          } else {
            activeFrames = 0;
          }

          if (
            (hasSpoken && now - lastSoundAt > 720) ||
            (!hasSpoken && now - startedAt > noSpeechTimeoutMs) ||
            now - startedAt > maxDurationMs
          ) {
            void stopCapture(true);
          }
        };
      } catch (err: any) {
        const nameErr = String(err?.name || "");
        toast.error(
          nameErr === "NotAllowedError" || nameErr === "PermissionDeniedError"
            ? "Permiso de micrófono bloqueado."
            : nameErr === "NotFoundError"
              ? "No hay micrófono conectado."
              : "No pude abrir el micrófono.",
        );
        finishInteraction();
      }
    },
    [broadcastState, finishInteraction, processCapturedWav, sensitivity, setDirectStage],
  );

  const startListening = useCallback(
    async (opts?: { followUp?: boolean }) => {
      const followUp = !!opts?.followUp;
      clearTimers();
      stopMic();
      stopAudio();

      const enrolled = hasProfiles === true ? true : await checkHasProfiles();
      if (!enrolled) {
        notifyEnrollmentRequired();
        return;
      }

      if (!followUp) {
        setPendingAction(null);
        setActionDone(null);
      }

      // Reuse already-open Guard mic stream if available (0ms startup, zero hardware conflict)
      if (guardCleanupRef.current && guardManualCaptureRef.current) {
        guardManualCaptureRef.current({ followUp });
        return;
      }

      guardPauseRef.current = true;
      if (typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function") {
        void startWavRecorderWithVAD({ followUp });
      } else {
        finishInteraction();
      }
    },
    [checkHasProfiles, clearTimers, finishInteraction, hasProfiles, notifyEnrollmentRequired, startWavRecorderWithVAD, stopAudio, stopMic],
  );

  startListeningRef.current = startListening;

  // ── Voice Biometric Guard Watcher (autonomous hands-free listening) ──
  const stopGuardWatcher = useCallback(() => {
    guardManualCaptureRef.current = null;
    guardCleanupRef.current?.();
    guardCleanupRef.current = null;
    guardPauseRef.current = false;
    setGuardArmed(false);
    broadcastGuardState(false);
    if (stageRef.current === "guard") {
      setDirectStage("closed");
      broadcastState("idle");
    }
  }, [broadcastGuardState, broadcastState, setDirectStage]);

  const startGuardWatcher = useCallback(
    async (opts?: { silent?: boolean }) => {
      const silent = !!opts?.silent;
      if (guardCleanupRef.current) return true;
      const enrolled = await checkHasProfiles();
      if (!enrolled) {
        if (!silent) {
          toast.error("Registra tu huella vocal primero en Configuración → Mascota.");
        }
        return false;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });

        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx: AudioContext = new AudioCtx();
        if (ctx.state === "suspended") await ctx.resume();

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

        const proc = ctx.createScriptProcessor(2048, 1, 1);
        const zeroGain = ctx.createGain();
        zeroGain.gain.value = 0;

        src.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(comp);
        comp.connect(proc);
        proc.connect(zeroGain);
        zeroGain.connect(ctx.destination);

        let disposed = false;
        const preRoll: Float32Array[] = [];
        let utterance: Float32Array[] = [];
        let capturing = false;
        let capStart = 0;
        let lastSpeechAt = 0;
        let activeFrames = 0;
        let guardSpeechFrames = 0;
        let peakGuardRms = 0;
        let probeSent = false;
        let probeMatched = false;
        let probeFlushCount = 0;
        let lastProbeAt = 0;
        let bargeCooldownUntil = 0;
        let calSamples: number[] = [];
        let noiseFloor = 0.014;
        let calibrated = false;
        const mountedAt = Date.now();

        const quickGuardProbe = async (chunksSnapshot: Float32Array[]) => {
          if (disposed || guardPauseRef.current || !capturing) return;
          const wavBase64 = encodePcmChunksToWavBase64(chunksSnapshot, ctx.sampleRate);
          if (!wavBase64 || wavBase64.length < 2000) return;
          const { token } = getAuth();
          if (!token) return;
          try {
            const res = await fetch(`${API_URL}/ai-agent/voice-profiles/test`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({ audio: wavBase64, sensitivity, quick: true }),
            });
            const data = await res.json().catch(() => ({}));
            if (disposed || !capturing) return;
            if (data?.matched) {
              probeMatched = true;
              broadcastState("searching", "happy");
            } else {
              // Prune stranger audio immediately so crowd chatter never hogs a 5-8s capture window
              probeFlushCount += 1;
              if (probeFlushCount >= 3) {
                capturing = false;
                utterance = [];
                preRoll.length = 0;
                guardSpeechFrames = 0;
                peakGuardRms = 0;
                probeSent = false;
                probeMatched = false;
                probeFlushCount = 0;
                broadcastState("idle");
              } else {
                utterance = utterance.slice(-9);
                capStart = Date.now() - 350;
                lastSpeechAt = Date.now();
                guardSpeechFrames = 2;
                peakGuardRms = 0;
                probeSent = false;
              }
            }
          } catch {
            /* ignore transient probe failure */
          }
        };

        let manualSession: {
          followUp: boolean;
          startedAt: number;
          speechStartAt: number;
          lastSoundAt: number;
          hasSpoken: boolean;
          activeFrames: number;
          speechFrames: number;
          preRoll: Float32Array[];
          chunks: Float32Array[];
        } | null = null;

        const finishManualSession = (shouldSend: boolean) => {
          const m = manualSession;
          manualSession = null;
          activeCaptureStopRef.current = null;
          if (!m || !shouldSend || stageRef.current === "closed") return;
          if (!m.hasSpoken || m.speechFrames < 2) {
            if (!m.followUp) broadcastState("idle", "sad");
            finishInteraction();
            return;
          }
          void processCapturedWav(m.chunks, ctx.sampleRate, { followUp: m.followUp, viaGuard: false });
        };

        guardManualCaptureRef.current = ({ followUp }) => {
          if (disposed) return;
          capturing = false;
          utterance = [];
          preRoll.length = 0;
          guardPauseRef.current = false;
          const now = Date.now();
          manualSession = {
            followUp,
            startedAt: now,
            speechStartAt: 0,
            lastSoundAt: now,
            hasSpoken: false,
            activeFrames: 0,
            speechFrames: 0,
            preRoll: [],
            chunks: [],
          };
          activeCaptureStopRef.current = (send: boolean) => finishManualSession(send);
          setDirectStage("recording");
          broadcastState("searching", "happy");
        };

        const sendSegment = async (chunksToVerify: Float32Array[]) => {
          if (disposed || guardCheckingRef.current || guardPauseRef.current) return;
          guardCheckingRef.current = true;
          try {
            await processCapturedWav(chunksToVerify, ctx.sampleRate, { followUp: false, viaGuard: true });
          } finally {
            guardCheckingRef.current = false;
          }
        };

        // Barge-in check while Nubi is speaking: strangers NEVER stop Nubi; ONLY authorized voice interrupts her.
        const sendBargeInSegment = async (chunksToVerify: Float32Array[]) => {
          if (disposed || bargeCheckingRef.current || stageRef.current !== "speaking") return;
          const wavBase64 = encodePcmChunksToWavBase64(chunksToVerify, ctx.sampleRate);
          if (!wavBase64 || wavBase64.length < 2200) return;
          const { token, branchId } = getAuth();
          if (!token) return;

          bargeCheckingRef.current = true;
          try {
            const res = await fetch(`${API_URL}/ai-agent/voice-turn`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({
                audio: wavBase64,
                sensitivity,
                intentFilter: false,
                sessionId: sessionRef.current,
                branchId: branchId || undefined,
                route: pathname || undefined,
                voice: voiceKey,
                proactiveContext: proactiveContextRef.current || undefined,
              }),
            });
            const data = await res.json().catch(() => ({}));
            if (disposed || !res.ok || data?.matched !== true) {
              bargeCooldownUntil = Date.now() + 1400;
              // Stranger or speaker echo -> Nubi keeps speaking without interruption!
              return;
            }
            if (data?.ignored === "external_chatter" || data?.ignored === "no_speech") {
              return;
            }

            // Authorized speaker confirmed! Stop previous playback immediately and answer new order.
            clearTimers();
            stopAudio();
            proactiveContextRef.current = null;
            if (data?.wakeOnly) {
              playWakeChime();
              await speakCompact("¿Sí, dime?", false, undefined, undefined, true);
              return;
            }
            const msgText = String(data?.message || "").trim();
            if (!msgText) {
              void startListeningRef.current({ followUp: false });
              return;
            }
            if (data?.action?.type === "navigate" && typeof data.action.data?.path === "string" && data.action.data.path.startsWith("/")) {
              const targetPath = data.action.data.path;
              window.setTimeout(() => router.push(targetPath), 100);
            }
            if (data?.autoExecuted) {
              broadcastState("working", "happy");
            }
            await speakCompact(msgText, false, data?.audioBase64, data?.ttsError);
          } catch {
            /* ignore network error on barge-in */
          } finally {
            bargeCheckingRef.current = false;
          }
        };

        let bargeCapturing = false;
        let bargeStart = 0;
        let bargeLastSpeechAt = 0;
        let bargeActiveFrames = 0;
        let bargeUtterance: Float32Array[] = [];
        const bargePreRoll: Float32Array[] = [];

        proc.onaudioprocess = (ev) => {
          if (disposed) return;
          const frame = new Float32Array(ev.inputBuffer.getChannelData(0));

          let sum = 0;
          for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
          const rms = Math.sqrt(sum / Math.max(1, frame.length));
          const now = Date.now();

          const floorMin = sensitivity === "strict" ? 0.032 : sensitivity === "flexible" ? 0.015 : 0.024;
          const mult = sensitivity === "strict" ? 2.0 : sensitivity === "flexible" ? 1.5 : 1.8;
          const pad = sensitivity === "strict" ? 0.012 : sensitivity === "flexible" ? 0.006 : 0.010;
          const threshold = Math.min(0.16, Math.max(floorMin, noiseFloor * mult + pad));
          const reqFrames = sensitivity === "flexible" ? 2 : 3;

          // Monitor for authorized barge-in while Nubi is speaking (strangers ignored)
          if (stageRef.current === "speaking" && !bargeCheckingRef.current && now >= bargeCooldownUntil) {
            const bargeThreshold = Math.min(0.22, Math.max(threshold * 1.65, 0.042));
            if (!bargeCapturing) {
              bargePreRoll.push(frame);
              if (bargePreRoll.length > 6) bargePreRoll.shift();
              if (rms > bargeThreshold) {
                bargeActiveFrames += 1;
                if (bargeActiveFrames >= 3) {
                  bargeCapturing = true;
                  bargeStart = now;
                  bargeLastSpeechAt = now;
                  bargeUtterance = [...bargePreRoll];
                  bargePreRoll.length = 0;
                  bargeActiveFrames = 0;
                }
              } else {
                bargeActiveFrames = 0;
              }
            } else {
              bargeUtterance.push(frame);
              if (rms > bargeThreshold) bargeLastSpeechAt = now;
              if (now - bargeLastSpeechAt >= 650 || now - bargeStart >= 6000) {
                const captured = bargeUtterance;
                const durMs = now - bargeStart;
                const activeMs = bargeLastSpeechAt - bargeStart;
                bargeCapturing = false;
                bargeUtterance = [];
                if (durMs >= 500 && activeMs >= 200) {
                  void sendBargeInSegment(captured);
                }
              }
            }
            return;
          }
          if (stageRef.current !== "speaking") {
            bargeCapturing = false;
            bargeUtterance = [];
            bargePreRoll.length = 0;
            bargeActiveFrames = 0;
          }

          // Active manual/follow-up capture reusing the open mic stream (only keeps clean speech + preRoll)
          if (manualSession && stageRef.current === "recording") {
            if (!manualSession.hasSpoken) {
              manualSession.preRoll.push(frame);
              if (manualSession.preRoll.length > 6) manualSession.preRoll.shift();
            } else {
              manualSession.chunks.push(frame);
            }
            if (rms > threshold) {
              manualSession.activeFrames += 1;
              if (manualSession.activeFrames >= reqFrames) {
                if (!manualSession.hasSpoken) {
                  manualSession.hasSpoken = true;
                  manualSession.speechStartAt = now;
                  manualSession.speechFrames = manualSession.activeFrames;
                  manualSession.chunks.push(...manualSession.preRoll);
                  manualSession.preRoll.length = 0;
                } else {
                  manualSession.speechFrames += 1;
                }
                manualSession.lastSoundAt = now;
              }
            } else {
              manualSession.activeFrames = 0;
            }
            const noSpeechMs = manualSession.followUp ? 5500 : 7500;
            if (
              (manualSession.hasSpoken && now - manualSession.lastSoundAt > 720) ||
              (!manualSession.hasSpoken && now - manualSession.startedAt > noSpeechMs) ||
              now - manualSession.startedAt > 12000
            ) {
              finishManualSession(true);
            }
            return;
          }

          if (guardPauseRef.current || guardCheckingRef.current || stageRef.current !== "guard") {
            capturing = false;
            utterance = [];
            preRoll.length = 0;
            return;
          }

          if (!calibrated) {
            calSamples.push(rms);
            if (now - mountedAt >= 500) {
              noiseFloor = calSamples.reduce((a, b) => a + b, 0) / Math.max(1, calSamples.length);
              calibrated = true;
              calSamples = [];
            }
            return;
          }

          if (!capturing) {
            preRoll.push(frame);
            if (preRoll.length > 6) preRoll.shift();

            if (rms > threshold) {
              activeFrames += 1;
              if (activeFrames >= reqFrames) {
                capturing = true;
                capStart = now;
                lastSpeechAt = now;
                guardSpeechFrames = activeFrames;
                peakGuardRms = rms;
                probeSent = false;
                probeMatched = false;
                probeFlushCount = 0;
                utterance = [...preRoll];
                preRoll.length = 0;
                activeFrames = 0;
                broadcastState("searching", "happy");
              }
            } else {
              activeFrames = 0;
              noiseFloor = noiseFloor * 0.97 + rms * 0.03;
            }
            return;
          }

          utterance.push(frame);
          peakGuardRms = Math.max(peakGuardRms * 0.995, rms);
          const fgThreshold = Math.max(threshold, peakGuardRms * 0.35);
          if (rms > fgThreshold) {
            guardSpeechFrames += 1;
            lastSpeechAt = now;
          }

          if (!probeSent && !probeMatched && now - capStart >= 1000 && now - lastProbeAt >= 800) {
            probeSent = true;
            lastProbeAt = now;
            void quickGuardProbe([...utterance]);
          }

          if (now - lastSpeechAt >= 650 || now - capStart >= 5000) {
            const captured = utterance;
            const durMs = now - capStart;
            const voiced = guardSpeechFrames;
            capturing = false;
            guardSpeechFrames = 0;
            peakGuardRms = 0;
            probeSent = false;
            probeMatched = false;
            probeFlushCount = 0;
            utterance = [];
            if (durMs >= 480 && voiced >= 2) {
              void sendSegment(captured);
            } else {
              broadcastState("idle");
            }
          }
        };

        guardCleanupRef.current = () => {
          disposed = true;
          manualSession = null;
          guardManualCaptureRef.current = null;
          try {
            proc.onaudioprocess = null;
            proc.disconnect();
            comp.disconnect();
            lowpass.disconnect();
            highpass.disconnect();
            src.disconnect();
            zeroGain.disconnect();
          } catch {
            /* ignore */
          }
          stream.getTracks().forEach((tr) => tr.stop());
          void ctx.close().catch(() => undefined);
        };

        guardPauseRef.current = false;
        setGuardArmed(true);
        broadcastGuardState(true);
        setDirectStage("guard");
        broadcastState("idle", "happy");
        return true;
      } catch (err: any) {
        const nameErr = String(err?.name || "");
        if (!silent) {
          toast.error(
            nameErr === "NotAllowedError"
              ? "Permite acceso al micrófono para activar escucha autónoma."
              : "No se pudo iniciar el micrófono.",
          );
        }
        stopGuardWatcher();
        return false;
      }
    },
    [
      broadcastGuardState,
      broadcastState,
      checkHasProfiles,
      finishInteraction,
      guardIntentFilter,
      notifyEnrollmentRequired,
      processCapturedWav,
      runCommand,
      sensitivity,
      setDirectStage,
      stopGuardWatcher,
    ],
  );

  // Pause Guard Mode while user tests or enrolls voiceprint in Configuración → Mascota
  useEffect(() => {
    const onBusy = (e: Event) => {
      const busy = !!(e as CustomEvent).detail?.busy;
      guardPauseRef.current = busy;
      if (!busy && guardArmedRef.current && stageRef.current === "guard") {
        broadcastState("idle", "happy");
      }
    };
    window.addEventListener("nubi-voice:guard-busy", onBusy);
    return () => window.removeEventListener("nubi-voice:guard-busy", onBusy);
  }, [broadcastState]);

  // Sync enrolled profiles and auto-arm immediately when enrolled
  useEffect(() => {
    void checkHasProfiles();
    const onChanged = () => {
      void checkHasProfiles().then((has) => {
        if (!has && guardArmedRef.current) stopGuardWatcher();
        else if (has && settings?.armVoiceGuard === true && !guardCleanupRef.current) {
          void startGuardWatcher({ silent: true });
        }
      });
    };
    window.addEventListener("nubi-voice:profiles-changed", onChanged);
    return () => window.removeEventListener("nubi-voice:profiles-changed", onChanged);
  }, [checkHasProfiles, settings?.armVoiceGuard, startGuardWatcher, stopGuardWatcher]);

  // Autonomous Guard Mode: arm on load if permitted, or silently on first user gesture anywhere on screen
  useEffect(() => {
    if (!settings?.armVoiceGuard) {
      if (guardArmedRef.current) stopGuardWatcher();
      return;
    }
    let cancelled = false;
    let cleanupGesture: (() => void) | null = null;

    const tryAutoArm = async () => {
      if (cancelled || guardCleanupRef.current) return;
      const has = await checkHasProfiles();
      if (!has || cancelled || guardCleanupRef.current) return;
      const armed = await startGuardWatcher({ silent: true });
      if (!armed && !cancelled && !guardCleanupRef.current) {
        const onFirstGesture = () => {
          cleanupGesture?.();
          cleanupGesture = null;
          if (!cancelled && !guardCleanupRef.current) {
            void startGuardWatcher({ silent: true });
          }
        };
        window.addEventListener("pointerdown", onFirstGesture, { once: true, capture: true });
        window.addEventListener("keydown", onFirstGesture, { once: true, capture: true });
        cleanupGesture = () => {
          window.removeEventListener("pointerdown", onFirstGesture, true);
          window.removeEventListener("keydown", onFirstGesture, true);
        };
      }
    };

    void tryAutoArm();
    return () => {
      cancelled = true;
      cleanupGesture?.();
    };
  }, [settings?.armVoiceGuard, checkHasProfiles, startGuardWatcher, stopGuardWatcher]);

  // Proactive Voice Initiative: Nubi occasionally speaks up with its own judgment when Guard is armed and idle
  useEffect(() => {
    if (!guardArmed || settings?.armProactiveVoice === false) return;
    let cancelled = false;

    const checkInitiative = async () => {
      if (cancelled || stageRef.current !== "guard" || guardCheckingRef.current || guardPauseRef.current) return;
      const { token } = getAuth();
      if (!token) return;
      try {
        const res = await fetch(`${API_URL}/ai-agent/proactive-voice-suggestion`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled || stageRef.current !== "guard") return;
        const data = await res.json();
        const sug = data?.suggestion;
        if (!sug?.text || cancelled || stageRef.current !== "guard") return;

        guardPauseRef.current = true;
        playWakeChime();
        broadcastState("working", sug.mood || "thinking");
        if (sug.followUpAction) {
          proactiveContextRef.current = `${sug.text} (Acción sugerida: ${sug.followUpAction.label})`;
        } else {
          proactiveContextRef.current = sug.text;
        }
        await speakCompact(sug.text, false);
      } catch {
        /* ignore proactive poll error */
      }
    };

    const firstTimer = window.setTimeout(() => void checkInitiative(), 90_000);
    const intervalTimer = window.setInterval(() => void checkInitiative(), 10 * 60_000);
    return () => {
      cancelled = true;
      window.clearTimeout(firstTimer);
      window.clearInterval(intervalTimer);
    };
  }, [guardArmed, settings?.armProactiveVoice, broadcastState, speakCompact]);

  // Return channel: announce developer replies from Support Chat through Nubi voice in POS
  useEffect(() => {
    const onSupportReply = async (ev: Event) => {
      if (settings?.armEnabled === false || settings?.armProactiveVoice === false) return;
      if (stageRef.current === "recording" || stageRef.current === "thinking" || stageRef.current === "speaking") {
        return;
      }
      const onSupportPage = pathname?.replace(/\/+$/, "") === "/dashboard/soporte";
      const widgetOpen = !!(window as any).__syncroChatWidgetOpen;
      if ((onSupportPage || widgetOpen) && typeof document !== "undefined" && !document.hidden) {
        return;
      }
      const raw = String((ev as CustomEvent)?.detail?.text || "").replace(/[*_`#[\]()]/g, "").trim();
      if (!raw) return;
      const snippet = raw.length > 140 ? `${raw.slice(0, 140)}...` : raw;
      const announcement = `El desarrollador de Syncro respondió en soporte: ${snippet}. ¿Quieres que abra el chat?`;

      guardPauseRef.current = true;
      playWakeChime();
      broadcastState("working", "happy");
      proactiveContextRef.current = `Respuesta de Equipo Syncro en soporte: ${raw}. ¿Quieres que abra el chat?`;
      await speakCompact(announcement, false);
    };

    window.addEventListener("nubi:support-reply", onSupportReply);
    return () => window.removeEventListener("nubi:support-reply", onSupportReply);
  }, [broadcastState, pathname, settings?.armEnabled, settings?.armProactiveVoice, speakCompact]);

  // Optional tap trigger on MascotPet
  useEffect(() => {
    const onToggle = () => {
      if (stageRef.current === "listening") {
        stopMic();
        finishInteraction();
        return;
      }
      if (stageRef.current === "recording") {
        activeCaptureStopRef.current?.(true);
        return;
      }
      if (stageRef.current === "speaking") {
        stopAudio();
        void startListening();
        return;
      }
      void startListening();
    };
    const onGuardToggle = () => {
      if (guardArmedRef.current) stopGuardWatcher();
      else void startGuardWatcher();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "Space") {
        e.preventDefault();
        if (stageRef.current !== "listening" && stageRef.current !== "recording") {
          playWakeChime();
        }
        onToggle();
      }
    };
    window.addEventListener("nubi-direct:toggle", onToggle);
    window.addEventListener("nubi-guard:toggle", onGuardToggle);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("nubi-direct:toggle", onToggle);
      window.removeEventListener("nubi-guard:toggle", onGuardToggle);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [finishInteraction, startGuardWatcher, startListening, stopAudio, stopGuardWatcher, stopMic]);

  const handleConfirm = useCallback(async () => {
    const active = pendingActionRef.current;
    if (!active) return;
    const { token, branchId } = getAuth();
    if (!token) return;
    broadcastState("working", "thinking");
    try {
      const res = await fetch(`${API_URL}/ai-agent/confirm-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: active.action,
          branchId: branchId || "",
          msgId: active.msgId,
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
  }, [broadcastState, speakCompact]);

  const handleDismiss = useCallback(async () => {
    const active = pendingActionRef.current;
    if (!active) return;
    const { token } = getAuth();
    setActionDone("dismissed");
    if (token) {
      await fetch(`${API_URL}/ai-agent/dismiss-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ msgId: active.msgId }),
      }).catch(() => undefined);
    }
    scheduleAutoClose(1200);
  }, [scheduleAutoClose]);

  confirmActionRef.current = handleConfirm;
  dismissActionRef.current = handleDismiss;

  // Pure invisible voice engine: Nubi responds and executes directly by voice via Thinking Orbs + Fish Audio (zero clickable confirmation badges).
  return null;
}
