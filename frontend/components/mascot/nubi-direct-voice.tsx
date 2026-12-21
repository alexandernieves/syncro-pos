"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { type ArmVoiceId, type VoiceSensitivity, useMascotSettings } from "@/lib/mascot";
import { encodePcmChunksToWavBase64 } from "@/lib/voice-wav";
import { type OrbState } from "@/components/ui/thinking-orb";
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

type DirectStage =
  | "closed"
  | "guard"
  | "listening"
  | "recording"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "ready";

const AFFIRMATIVE_RE = /^(s[ií]|dale|ok|vale|listo|hazlo|confirma|conf[ií]rmalo|apru[eé]balo|adelante|claro|por favor|ejec[uú]talo)[.!?\s]*$/i;
const NEGATIVE_RE = /^(no|cancela|canc[eé]lalo|olv[ií]dalo|d[eé]jalo|mejor no)[.!?\s]*$/i;

/** Soft 2-tone wake chime when Nubi hears the authorized voice summon it autonomously. */
function playWakeChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx: AudioContext = new AudioCtx();
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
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
 * - Zero intrusive popup cards during normal speech: Nubi expresses state through its own Thinking Orbs & eyes.
 * - Autonomous Guard Mode wakes only for enrolled voiceprints ($0 API for anyone else) and ignores external chatter.
 * - Continuous Conversation stays ready for follow-ups or voice confirmation after Nubi speaks.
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
  const autoHideRef = useRef<number | null>(null);
  const guardCleanupRef = useRef<(() => void) | null>(null);
  const guardPauseRef = useRef(false);
  const guardCheckingRef = useRef(false);
  const proactiveContextRef = useRef<string | null>(null);

  const sessionRef = useRef<string>(`direct-${Date.now()}`);
  const stageRef = useRef<DirectStage>("closed");
  stageRef.current = stage;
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
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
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
      setStage("guard");
      broadcastState("idle", "happy");
    } else {
      proactiveContextRef.current = null;
      setStage("closed");
      broadcastState("idle");
    }
  }, [broadcastState, clearTimers, stopAudio, stopMic]);

  useEffect(() => {
    return () => {
      clearTimers();
      stopMic();
      stopAudio();
      guardCleanupRef.current?.();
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

  const speakCompact = useCallback(
    async (text: string, hasAction: boolean) => {
      const { token } = getAuth();
      const afterSpeech = () => {
        if (stageRef.current === "closed") return;
        if (continuousRef.current) {
          setStage("ready");
          broadcastState(hasAction ? "working" : "searching", "happy");
          followUpTimerRef.current = window.setTimeout(() => {
            if (stageRef.current === "ready") {
              startListeningRef.current({ followUp: true });
            }
          }, 320);
        } else {
          setStage("ready");
          broadcastState(hasAction ? "working" : "idle", hasAction ? "happy" : undefined);
          if (!hasAction) scheduleAutoClose(1500);
        }
      };

      if (!token || !text.trim()) {
        afterSpeech();
        return;
      }

      try {
        guardPauseRef.current = true;
        setStage("speaking");
        broadcastState("using", "happy");
        const res = await fetch(`${API_URL}/ai-agent/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ text, voice: voiceKey, compact: true, armMode: true }),
        });
        if (!res.ok) throw new Error("TTS failed");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          afterSpeech();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          afterSpeech();
        };
        await audio.play();
      } catch {
        afterSpeech();
      }
    },
    [broadcastState, scheduleAutoClose, voiceKey],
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
      setStage("thinking");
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
      speakCompact,
      stopAudio,
    ],
  );

  /**
   * Grabación WAV 16kHz mono con filtro de banda vocal (180Hz-3800Hz) y puerta de ruido adaptativa.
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
        highpass.frequency.value = 100;

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = "lowpass";
        lowpass.frequency.value = 3800;

        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -36;
        comp.knee.value = 20;
        comp.ratio.value = 5;

        const proc = ctx.createScriptProcessor(2048, 1, 1);
        const zeroGain = ctx.createGain();
        zeroGain.gain.value = 0;

        src.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(comp);
        comp.connect(proc);
        proc.connect(zeroGain);
        zeroGain.connect(ctx.destination);

        const chunks: Float32Array[] = [];
        const startedAt = Date.now();
        const calSamples: number[] = [];
        let calibrated = false;
        let speechThreshold = 0.038;
        let activeFrames = 0;
        let hasSpoken = false;
        let lastSoundAt = startedAt;
        let closed = false;

        setStage("recording");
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

          if (!hasSpoken) {
            if (!followUp) broadcastState("idle", "sad");
            finishInteraction();
            return;
          }

          const wavBase64 = encodePcmChunksToWavBase64(chunks, sr);
          if (!wavBase64 || wavBase64.length < 2200) {
            finishInteraction();
            return;
          }

          setStage("transcribing");
          broadcastState("reasoning", "thinking");

          try {
            const { token } = getAuth();
            const res = await fetch(`${API_URL}/ai-agent/transcribe`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({ audio: wavBase64, mimeType: "audio/wav", sensitivity }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.status === 403 || data?.requiresEnrollment) {
              notifyEnrollmentRequired();
              return;
            }
            if (!res.ok) {
              toast.error(data?.message || data?.error || `Error de voz (HTTP ${res.status})`);
              finishInteraction();
              return;
            }
            if (data?.ignored === "voice_mismatch") {
              if (!followUp) toast.error("Voz no autorizada.");
              finishInteraction();
              return;
            }
            if (data?.text?.trim()) {
              void runCommand(data.text.trim());
            } else {
              finishInteraction();
            }
          } catch {
            toast.error("Error de red al procesar voz.");
            finishInteraction();
          }
        };

        activeCaptureStopRef.current = (send: boolean) => {
          void stopCapture(send);
        };

        const noSpeechTimeoutMs = followUp ? 5200 : 7500;
        const maxDurationMs = 12000;

        proc.onaudioprocess = (ev) => {
          if (closed) return;
          const input = ev.inputBuffer.getChannelData(0);
          chunks.push(new Float32Array(input));

          let sum = 0;
          for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
          const rms = Math.sqrt(sum / Math.max(1, input.length));
          const now = Date.now();

          if (!calibrated) {
            calSamples.push(rms);
            if (now - startedAt >= 320) {
              calibrated = true;
              const avgNoise = calSamples.reduce((a, b) => a + b, 0) / Math.max(1, calSamples.length);
              const floorMin = sensitivity === "strict" ? 0.022 : sensitivity === "flexible" ? 0.008 : 0.012;
              const mult = sensitivity === "strict" ? 2.1 : sensitivity === "flexible" ? 1.5 : 1.75;
              const pad = sensitivity === "strict" ? 0.011 : sensitivity === "flexible" ? 0.004 : 0.007;
              speechThreshold = Math.min(0.16, Math.max(floorMin, avgNoise * mult + pad));
            }
            return;
          }

          if (rms > speechThreshold) {
            activeFrames += 1;
            const reqFrames = sensitivity === "flexible" ? 1 : 2;
            if (activeFrames >= reqFrames) {
              hasSpoken = true;
              lastSoundAt = now;
            }
          } else {
            activeFrames = 0;
          }

          if (
            (hasSpoken && now - lastSoundAt > 1350) ||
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
    [broadcastState, finishInteraction, notifyEnrollmentRequired, runCommand, sensitivity],
  );

  const startListening = useCallback(
    async (opts?: { followUp?: boolean }) => {
      const followUp = !!opts?.followUp;
      clearTimers();
      stopMic();
      stopAudio();
      guardPauseRef.current = true;

      const enrolled = hasProfiles === true ? true : await checkHasProfiles();
      if (!enrolled) {
        notifyEnrollmentRequired();
        return;
      }

      if (!followUp) {
        setPendingAction(null);
        setActionDone(null);
      }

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
    guardCleanupRef.current?.();
    guardCleanupRef.current = null;
    guardPauseRef.current = false;
    setGuardArmed(false);
    broadcastGuardState(false);
    if (stageRef.current === "guard") {
      setStage("closed");
      broadcastState("idle");
    }
  }, [broadcastGuardState, broadcastState]);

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
        highpass.frequency.value = 100;

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = "lowpass";
        lowpass.frequency.value = 3800;

        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -36;
        comp.knee.value = 20;
        comp.ratio.value = 5;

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
        let peekSent = false;
        let peekRejected = false;
        let calSamples: number[] = [];
        let noiseFloor = 0.015;
        let calibrated = false;
        const mountedAt = Date.now();

        const peekSpeaker = async (chunksSnapshot: Float32Array[]) => {
          if (disposed || guardCheckingRef.current || guardPauseRef.current) return;
          const { token } = getAuth();
          if (!token) return;
          const wavBase64 = encodePcmChunksToWavBase64(chunksSnapshot, ctx.sampleRate);
          if (!wavBase64 || wavBase64.length < 2200) return;

          try {
            const res = await fetch(`${API_URL}/ai-agent/voice-profiles/test`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({ audio: wavBase64, sensitivity }),
            });
            const data = await res.json().catch(() => ({}));
            if (disposed || !capturing) return;
            if (data?.matched) {
              broadcastState("searching", "happy");
            } else {
              peekRejected = true;
              broadcastState("idle");
            }
          } catch {
            /* ignore */
          }
        };

        const sendSegment = async (chunksToVerify: Float32Array[]) => {
          if (disposed || guardCheckingRef.current || guardPauseRef.current) return;
          const { token } = getAuth();
          if (!token) return;
          const wavBase64 = encodePcmChunksToWavBase64(chunksToVerify, ctx.sampleRate);
          if (!wavBase64 || wavBase64.length < 2400) {
            broadcastState("idle");
            return;
          }

          guardCheckingRef.current = true;
          broadcastState("reasoning", "thinking");

          try {
            const res = await fetch(`${API_URL}/ai-agent/voice-guard-check`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({
                audio: wavBase64,
                sensitivity,
                intentFilter: guardIntentFilter,
              }),
            });
            const data = await res.json().catch(() => ({}));
            if (disposed) return;

            if (!res.ok || !data.matched) {
              broadcastState("idle");
              return;
            }

            if (data.wakeOnly) {
              playWakeChime();
              void startListeningRef.current({ followUp: false });
              return;
            }

            if (data.ignored === "external_chatter" || !data.text?.trim()) {
              broadcastState("idle");
              return;
            }

            void runCommand(data.text.trim());
          } catch {
            broadcastState("idle");
          } finally {
            guardCheckingRef.current = false;
          }
        };

        proc.onaudioprocess = (ev) => {
          if (disposed) return;
          const frame = new Float32Array(ev.inputBuffer.getChannelData(0));

          if (guardPauseRef.current || guardCheckingRef.current || stageRef.current !== "guard") {
            capturing = false;
            peekSent = false;
            peekRejected = false;
            utterance = [];
            preRoll.length = 0;
            return;
          }

          let sum = 0;
          for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
          const rms = Math.sqrt(sum / Math.max(1, frame.length));
          const now = Date.now();

          if (!calibrated) {
            calSamples.push(rms);
            if (now - mountedAt >= 500) {
              noiseFloor = calSamples.reduce((a, b) => a + b, 0) / Math.max(1, calSamples.length);
              calibrated = true;
              calSamples = [];
            }
            return;
          }

          const floorMin = sensitivity === "strict" ? 0.022 : sensitivity === "flexible" ? 0.008 : 0.012;
          const mult = sensitivity === "strict" ? 2.1 : sensitivity === "flexible" ? 1.5 : 1.75;
          const pad = sensitivity === "strict" ? 0.011 : sensitivity === "flexible" ? 0.004 : 0.007;
          const threshold = Math.min(0.16, Math.max(floorMin, noiseFloor * mult + pad));
          const reqFrames = sensitivity === "flexible" ? 1 : 2;

          if (!capturing) {
            preRoll.push(frame);
            if (preRoll.length > 6) preRoll.shift();

            if (rms > threshold) {
              activeFrames += 1;
              if (activeFrames >= reqFrames) {
                capturing = true;
                peekSent = false;
                peekRejected = false;
                capStart = now;
                lastSpeechAt = now;
                utterance = [...preRoll];
                preRoll.length = 0;
                activeFrames = 0;
              }
            } else {
              activeFrames = 0;
              noiseFloor = noiseFloor * 0.992 + rms * 0.008;
            }
            return;
          }

          utterance.push(frame);
          if (rms > threshold) lastSpeechAt = now;

          if (!peekSent && now - capStart >= 1150) {
            peekSent = true;
            void peekSpeaker([...utterance]);
          }

          if (now - lastSpeechAt >= 1150 || now - capStart >= 8500) {
            const captured = utterance;
            const durMs = now - capStart;
            const wasRejected = peekRejected;
            capturing = false;
            peekSent = false;
            peekRejected = false;
            utterance = [];
            if (wasRejected) {
              broadcastState("idle");
              return;
            }
            if (durMs >= 480) {
              void sendSegment(captured);
            } else {
              broadcastState("idle");
            }
          }
        };

        guardCleanupRef.current = () => {
          disposed = true;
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
        setStage("guard");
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
    [broadcastGuardState, broadcastState, checkHasProfiles, guardIntentFilter, runCommand, sensitivity, stopGuardWatcher],
  );

  // Sync enrolled profiles and auto-arm immediately when enrolled
  useEffect(() => {
    void checkHasProfiles();
    const onChanged = () => {
      void checkHasProfiles().then((has) => {
        if (!has && guardArmedRef.current) stopGuardWatcher();
        else if (has && settings?.armVoiceGuard !== false && !guardCleanupRef.current) {
          void startGuardWatcher({ silent: true });
        }
      });
    };
    window.addEventListener("nubi-voice:profiles-changed", onChanged);
    return () => window.removeEventListener("nubi-voice:profiles-changed", onChanged);
  }, [checkHasProfiles, settings?.armVoiceGuard, startGuardWatcher, stopGuardWatcher]);

  // Autonomous Guard Mode: arm on load if permitted, or silently on first user gesture anywhere on screen
  useEffect(() => {
    if (settings?.armVoiceGuard === false) {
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
          setPendingAction({ msgId: `proactive-${Date.now()}`, action: sug.followUpAction });
        } else {
          proactiveContextRef.current = sug.text;
        }
        await speakCompact(sug.text, !!sug.followUpAction);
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
      proactiveContextRef.current = `Respuesta de Equipo Syncro en soporte: ${raw}`;
      setPendingAction({
        msgId: `support-${Date.now()}`,
        action: { type: "navigate", label: "Abrir chat de soporte", data: { path: "/dashboard/soporte" } },
      });
      await speakCompact(announcement, true);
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
    window.addEventListener("nubi-direct:toggle", onToggle);
    window.addEventListener("nubi-guard:toggle", onGuardToggle);
    return () => {
      window.removeEventListener("nubi-direct:toggle", onToggle);
      window.removeEventListener("nubi-guard:toggle", onGuardToggle);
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

  // Render nothing during normal voice interaction — Nubi communicates through its Thinking Orbs + Fish Audio voice.
  // Show only a minimal pill when an operational action awaits confirmation (also confirmable by voice "sí"/"no").
  if (!pendingAction || actionDone !== null) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => {
        if (autoHideRef.current) window.clearTimeout(autoHideRef.current);
      }}
      className="fixed bottom-28 right-5 z-[55] w-[min(290px,calc(100vw-32px))] rounded-2xl border border-primary/30 bg-background/95 p-3 text-xs shadow-xl backdrop-blur-md"
    >
      <p className="font-semibold text-foreground">{pendingAction.action.label}</p>
      <div className="mt-2 flex gap-2">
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
    </div>
  );
}
