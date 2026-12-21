"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  IconCheck,
  IconHeadset,
  IconInfinity,
  IconMessage,
  IconMicrophone,
  IconMicrophoneOff,
  IconPlayerStop,
  IconSend,
  IconShieldCheck,
  IconShieldLock,
  IconShieldOff,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { type ArmVoiceId, type VoiceSensitivity, useMascotSettings } from "@/lib/mascot";
import { encodePcmChunksToWavBase64 } from "@/lib/voice-wav";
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
  | "enroll_required"
  | "guard"
  | "listening"
  | "recording"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "ready"
  | "typing";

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
    o1.frequency.setValueAtTime(587.33, now); // D5
    o1.frequency.setValueAtTime(880, now + 0.085); // A5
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
 * Nubi Direct Voice + Conversación Continua + Modo Guardia por Huella Vocal.
 * - Al terminar de hablar, Nubi mantiene el oído abierto por 5.5s para seguir conversando sin volver a tocarlo.
 * - Si Modo Guardia está activo, escucha continuamente tras 1 clic inicial y solo despierta con voces registradas ($0 cuando hablan otras personas).
 */
export function NubiDirectVoice() {
  const pathname = usePathname();
  const router = useRouter();
  const settings = useMascotSettings();

  const [stage, setStage] = useState<DirectStage>("closed");
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [statusText, setStatusText] = useState("");
  const [heardText, setHeardText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [speakerBadge, setSpeakerBadge] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [voiceActive, setVoiceActive] = useState(false);
  const [noiseFiltered, setNoiseFiltered] = useState(false);
  const [continuousMode, setContinuousMode] = useState(true);
  const [guardArmed, setGuardArmed] = useState(false);
  const [guardHint, setGuardHint] = useState("");
  const [hasProfiles, setHasProfiles] = useState<boolean | null>(null);
  const [pendingAction, setPendingAction] = useState<{ msgId: string; action: ArmAction } | null>(null);
  const [actionDone, setActionDone] = useState<boolean | "dismissed" | null>(null);
  const [fallbackInput, setFallbackInput] = useState("");

  const recRef = useRef<any>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const followUpTimerRef = useRef<number | null>(null);
  const activeCaptureStopRef = useRef<((send: boolean) => void) | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const autoHideRef = useRef<number | null>(null);
  const guardCleanupRef = useRef<(() => void) | null>(null);
  const guardPauseRef = useRef(false);
  const guardCheckingRef = useRef(false);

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

  const voiceKey: ArmVoiceId = (settings?.armVoice as ArmVoiceId) || "verity_es";
  const sensitivity: VoiceSensitivity = (settings?.armVoiceSensitivity as VoiceSensitivity) || "balanced";
  const guardIntentFilter = settings?.armGuardIntentFilter !== false;
  const name = settings?.name || "Nubi";

  useEffect(() => {
    if (settings) {
      setContinuousMode(settings.armContinuous !== false);
    }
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
    setOrbState(nextOrb);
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
    if (activeCaptureStopRef.current) {
      activeCaptureStopRef.current(false);
      activeCaptureStopRef.current = null;
    }
    setMicLevel(0);
    setVoiceActive(false);
  }, []);

  const finishInteraction = useCallback(() => {
    clearTimers();
    stopMic();
    stopAudio();
    setPendingAction(null);
    setActionDone(null);
    if (guardArmedRef.current) {
      guardPauseRef.current = false;
      setStage("guard");
      setGuardHint("");
      broadcastState("idle", "happy");
    } else {
      setStage("closed");
      broadcastState("idle");
    }
  }, [broadcastState, clearTimers, stopAudio, stopMic]);

  const closeDirect = useCallback(() => {
    guardPauseRef.current = false;
    finishInteraction();
  }, [finishInteraction]);

  useEffect(() => {
    return () => {
      clearTimers();
      stopMic();
      stopAudio();
      guardCleanupRef.current?.();
    };
  }, [clearTimers, stopAudio, stopMic]);

  const scheduleAutoClose = useCallback(
    (delayMs = 6500) => {
      if (autoHideRef.current) window.clearTimeout(autoHideRef.current);
      autoHideRef.current = window.setTimeout(() => {
        if (stageRef.current === "ready") finishInteraction();
      }, delayMs);
    },
    [finishInteraction],
  );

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

  // Forward declarations resolved via refs so continuous follow-up + voice confirm stay cycle-free
  const startListeningRef = useRef<(opts?: { followUp?: boolean; keepBadge?: boolean }) => void>(() => {});
  const confirmActionRef = useRef<() => Promise<void>>(async () => {});
  const dismissActionRef = useRef<() => Promise<void>>(async () => {});

  const speakCompact = useCallback(
    async (text: string, hasAction: boolean) => {
      const { token } = getAuth();
      const afterSpeech = () => {
        if (stageRef.current === "closed") return;
        if (continuousRef.current) {
          setStage("ready");
          setStatusText(hasAction ? "Di 'sí' para confirmar o sigue hablando…" : "Escuchando continuación…");
          broadcastState(hasAction ? "working" : "searching", "happy");
          followUpTimerRef.current = window.setTimeout(() => {
            if (stageRef.current === "ready") {
              startListeningRef.current({ followUp: true });
            }
          }, 320);
        } else {
          setStage("ready");
          setStatusText(hasAction ? "Confirma para ejecutar" : "Listo");
          broadcastState(hasAction ? "working" : "idle", hasAction ? "happy" : undefined);
          if (!hasAction) scheduleAutoClose(5500);
        }
      };

      if (!token || !text.trim()) {
        afterSpeech();
        return;
      }

      try {
        guardPauseRef.current = true;
        setStage("speaking");
        setStatusText(`${name} hablando...`);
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
    [broadcastState, name, scheduleAutoClose, voiceKey],
  );

  const runCommand = useCallback(
    async (spoken: string) => {
      const text = spoken.trim();
      if (!text) return;

      // In continuous follow-up, let user confirm or cancel a pending action just by speaking
      if (pendingActionRef.current && actionDoneRef.current === null) {
        if (AFFIRMATIVE_RE.test(text)) {
          setHeardText(text);
          await confirmActionRef.current();
          return;
        }
        if (NEGATIVE_RE.test(text)) {
          setHeardText(text);
          await dismissActionRef.current();
          return;
        }
      }

      const enrolled = hasProfiles === true ? true : await checkHasProfiles();
      if (!enrolled) {
        setStage("enroll_required");
        setStatusText("Huella vocal obligatoria");
        broadcastState("idle");
        return;
      }

      const { token, branchId } = getAuth();
      if (!token) {
        toast.error("Inicia sesión nuevamente para usar a Nubi.");
        closeDirect();
        return;
      }

      clearTimers();
      stopAudio();
      guardPauseRef.current = true;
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
                if (payload.detail) setStatusText(payload.detail);
              }
              if (payload.chunk) {
                finalText += payload.chunk;
                broadcastState("reasoning", "thinking");
                setReplyText(finalText.replace(/```action[\s\S]*?(```|$)/g, "").trim());
              }
              if (payload.done) {
                if (payload.requiresEnrollment) {
                  setHasProfiles(false);
                  setStage("enroll_required");
                  setStatusText("Huella vocal obligatoria");
                  broadcastState("idle");
                  return;
                }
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

        const chunks: Float32Array[] = [];
        const startedAt = Date.now();
        const calSamples: number[] = [];
        let calibrated = false;
        let speechThreshold = 0.038;
        let activeFrames = 0;
        let hasSpoken = false;
        let lastSoundAt = startedAt;
        let closed = false;

        setVoiceActive(false);
        setNoiseFiltered(false);
        setStage("recording");
        setStatusText(followUp ? "Te escucho (seguimiento)…" : "Calibrando ruido ambiente…");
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
          setMicLevel(0);
          setVoiceActive(false);

          if (!shouldSend || stageRef.current === "closed") return;

          if (!hasSpoken) {
            if (followUp) {
              finishInteraction();
            } else {
              setStage("typing");
              setStatusText("Solo detecté ruido de fondo · acércate o escribe");
              broadcastState("idle");
            }
            return;
          }

          const wavBase64 = encodePcmChunksToWavBase64(chunks, sr);
          if (!wavBase64 || wavBase64.length < 3000) {
            if (followUp) finishInteraction();
            else {
              setStage("typing");
              setStatusText("Audio muy corto · habla más cerca o escribe");
              broadcastState("idle");
            }
            return;
          }

          setStage("transcribing");
          setStatusText("Entendiendo tu voz...");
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
              setHasProfiles(false);
              setStage("enroll_required");
              setStatusText("Huella vocal obligatoria");
              broadcastState("idle");
              return;
            }
            if (!res.ok) {
              setStage("typing");
              setStatusText(data?.message || data?.error || `Error de voz (HTTP ${res.status})`);
              broadcastState("idle");
              return;
            }
            if (data?.ignored === "voice_mismatch") {
              if (followUp) {
                finishInteraction();
              } else {
                setStage("ready");
                setStatusText("Voz no autorizada · solo voces registradas");
                setReplyText(data?.error || "Tu voz no coincide con ninguna huella registrada.");
                broadcastState("idle", "sad");
                scheduleAutoClose(4200);
              }
              return;
            }
            if (data?.text?.trim()) {
              void runCommand(data.text.trim());
            } else if (followUp) {
              finishInteraction();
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
            if (now - startedAt >= 360) {
              calibrated = true;
              const avgNoise = calSamples.reduce((a, b) => a + b, 0) / Math.max(1, calSamples.length);
              speechThreshold = Math.min(0.18, Math.max(0.034, avgNoise * 1.95 + 0.012));
              const noisyRoom = avgNoise > 0.016;
              setNoiseFiltered(noisyRoom);
              setStatusText(
                followUp
                  ? "Sigue hablando o di 'sí'…"
                  : noisyRoom
                    ? "Te escucho (ruido filtrado)…"
                    : "Te escucho…",
              );
            }
            setMicLevel(Math.min(40, Math.round(rms * 380)));
            return;
          }

          const pct = Math.min(100, Math.round((rms / speechThreshold) * 55));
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

          if (
            (hasSpoken && now - lastSoundAt > 1250) ||
            (!hasSpoken && now - startedAt > noSpeechTimeoutMs) ||
            now - startedAt > maxDurationMs
          ) {
            void stopCapture(true);
          }
        };
      } catch (err: any) {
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
    },
    [broadcastState, finishInteraction, runCommand],
  );

  const startListening = useCallback(
    async (opts?: { followUp?: boolean; keepBadge?: boolean }) => {
      const followUp = !!opts?.followUp;
      const keepBadge = !!opts?.keepBadge;
      clearTimers();
      stopMic();
      stopAudio();
      guardPauseRef.current = true;

      const enrolled = hasProfiles === true ? true : await checkHasProfiles();
      if (!enrolled) {
        setStage("enroll_required");
        setStatusText("Huella vocal obligatoria");
        broadcastState("idle");
        return;
      }

      if (!followUp) {
        setHeardText("");
        setReplyText("");
        if (!keepBadge) setSpeakerBadge(null);
        setPendingAction(null);
        setActionDone(null);
      }

      // Mandatory biometric verification: always capture 16kHz WAV so server verifies voiceprint before Gemini
      if (typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function") {
        void startWavRecorderWithVAD({ followUp });
      } else if (followUp) {
        finishInteraction();
      } else {
        setStage("typing");
        setStatusText("Escribe tu orden rápida");
        broadcastState("idle");
      }
    },
    [broadcastState, checkHasProfiles, clearTimers, finishInteraction, hasProfiles, startWavRecorderWithVAD, stopAudio, stopMic],
  );

  startListeningRef.current = startListening;

  // ── Voice Biometric Guard Watcher (hands-free continuous room listening) ──
  const stopGuardWatcher = useCallback(() => {
    guardCleanupRef.current?.();
    guardCleanupRef.current = null;
    guardPauseRef.current = false;
    setGuardArmed(false);
    setGuardHint("");
    broadcastGuardState(false);
    if (stageRef.current === "guard") {
      setStage("closed");
      broadcastState("idle");
    }
  }, [broadcastGuardState, broadcastState]);

  const startGuardWatcher = useCallback(async (opts?: { silent?: boolean }) => {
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
        if (!wavBase64 || wavBase64.length < 3000) return;

        try {
          const res = await fetch(`${API_URL}/ai-agent/voice-profiles/test`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ audio: wavBase64, sensitivity }),
          });
          const data = await res.json().catch(() => ({}));
          if (disposed || !capturing) return;
          if (data?.matched) {
            // Instant visual wake-up while the authorized user is still speaking!
            broadcastState("searching", "happy");
          } else {
            peekRejected = true;
            broadcastState("idle");
          }
        } catch {
          /* ignore peek network blip; full verification handles it */
        }
      };

      const sendSegment = async (chunksToVerify: Float32Array[]) => {
        if (disposed || guardCheckingRef.current || guardPauseRef.current) return;
        const { token } = getAuth();
        if (!token) return;
        const wavBase64 = encodePcmChunksToWavBase64(chunksToVerify, ctx.sampleRate);
        if (!wavBase64 || wavBase64.length < 4000) {
          broadcastState("idle");
          return;
        }

        guardCheckingRef.current = true;
        setGuardHint("Verificando huella vocal…");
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

          if (!res.ok) {
            setGuardHint("");
            broadcastState("idle");
            return;
          }

          if (!data.matched) {
            const pctScore = Math.round((Number(data.score) || 0) * 100);
            setGuardHint(`Otra voz ignorada (${pctScore}%)`);
            broadcastState("idle");
            window.setTimeout(() => {
              if (stageRef.current === "guard") setGuardHint("");
            }, 2200);
            return;
          }

          const pctScore = Math.round((Number(data.score) || 0) * 100);
          if (data.wakeOnly) {
            // User called Nubi ("Nubi", "Oye Nubi"): chime + open active listening automatically!
            setSpeakerBadge(`${data.label || "Voz verificada"} · ${pctScore}%`);
            setGuardHint("");
            playWakeChime();
            void startListeningRef.current({ followUp: false, keepBadge: true });
            return;
          }

          if (data.ignored === "external_chatter" || !data.text?.trim()) {
            setGuardHint(
              data.ignored === "external_chatter"
                ? `${data.label}: charla externa ignorada`
                : "Sin orden clara para Nubi",
            );
            broadcastState("idle");
            window.setTimeout(() => {
              if (stageRef.current === "guard") setGuardHint("");
            }, 2200);
            return;
          }

          setSpeakerBadge(`${data.label || "Voz verificada"} · ${pctScore}%`);
          setGuardHint("");
          void runCommand(data.text.trim());
        } catch {
          setGuardHint("");
          broadcastState("idle");
        } finally {
          guardCheckingRef.current = false;
        }
      };

      proc.onaudioprocess = (ev) => {
        if (disposed) return;
        const frame = new Float32Array(ev.inputBuffer.getChannelData(0));

        // Do not listen while Nubi is speaking, thinking or actively recording a manual turn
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

        const threshold = Math.min(0.16, Math.max(0.032, noiseFloor * 2.0 + 0.012));

        if (!capturing) {
          preRoll.push(frame);
          if (preRoll.length > 4) preRoll.shift();

          if (rms > threshold) {
            activeFrames += 1;
            if (activeFrames >= 2) {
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
            // Slowly adapt room/TV baseline noise while quiet
            noiseFloor = noiseFloor * 0.992 + rms * 0.008;
          }
          return;
        }

        utterance.push(frame);
        if (rms > threshold) {
          lastSpeechAt = now;
        }

        // At 1.15s of speech, run a $0 local ONNX peek while user keeps speaking so Nubi wakes visually in real time
        if (!peekSent && now - capStart >= 1150) {
          peekSent = true;
          void peekSpeaker([...utterance]);
        }

        if (now - lastSpeechAt >= 950 || now - capStart >= 8500) {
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
          if (durMs >= 650) {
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
      setGuardHint("");
      broadcastState("idle", "happy");
      return true;
    } catch (err: any) {
      const nameErr = String(err?.name || "");
      if (!silent) {
        toast.error(
          nameErr === "NotAllowedError"
            ? "Permite acceso al micrófono para activar Modo Guardia."
            : "No se pudo iniciar el micrófono para Modo Guardia.",
        );
      }
      stopGuardWatcher();
      return false;
    }
  }, [broadcastGuardState, broadcastState, checkHasProfiles, guardIntentFilter, runCommand, sensitivity, stopGuardWatcher]);

  // Keep enrolled status synced across settings changes and mount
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

  // Autonomous Guard Mode: arm on load if permitted, or silently on the user's first interaction anywhere on screen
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

  // Listen to tap trigger on MascotPet + Guard pill toggle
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
        startListening();
        return;
      }
      startListening();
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
    setStatusText(`Ejecutando: ${active.action.label}`);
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
    scheduleAutoClose(1800);
  }, [scheduleAutoClose]);

  confirmActionRef.current = handleConfirm;
  dismissActionRef.current = handleDismiss;

  if (stage === "enroll_required") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-28 right-5 z-[55] w-[min(330px,calc(100vw-32px))] rounded-2xl border border-amber-500/40 bg-background/95 p-3.5 shadow-2xl backdrop-blur-md"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600">
              <IconShieldLock size={16} />
            </span>
            <div>
              <p className="text-xs font-bold text-foreground">Huella vocal obligatoria</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                Registra tu voz en <strong>Configuración → Mascota</strong> para comunicarte con {name}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeDirect}
            aria-label="Cerrar"
            className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
          >
            <IconX size={14} />
          </button>
        </div>

        <Button
          size="sm"
          onClick={() => {
            closeDirect();
            router.push("/dashboard/configuracion?section=mascota");
          }}
          className="mt-3 h-8 w-full rounded-xl text-xs"
        >
          Ir a Configuración → Mascota
        </Button>
      </div>
    );
  }

  // Autonomous passive guard: Nubi stays clean and alive on screen without extra floating pills
  if (stage === "guard" || stage === "closed") return null;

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
      className="fixed bottom-28 right-5 z-[55] w-[min(350px,calc(100vw-32px))] rounded-2xl border border-border/80 bg-background/95 p-3 shadow-2xl backdrop-blur-md transition-all"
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

        <div className="flex shrink-0 items-center gap-0.5">
          {/* Toggle Continuous Conversation */}
          <button
            type="button"
            onClick={() => setContinuousMode((c) => !c)}
            title={continuousMode ? "Conversación continua: ON" : "Conversación continua: OFF"}
            className={cn(
              "flex size-7 items-center justify-center rounded-full transition",
              continuousMode
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <IconInfinity size={14} />
          </button>

          {/* Toggle Biometric Guard Mode */}
          {hasProfiles !== false && (
            <button
              type="button"
              onClick={() => (guardArmed ? stopGuardWatcher() : void startGuardWatcher())}
              title={guardArmed ? "Guardia por huella vocal: ON" : "Activar Guardia por huella vocal"}
              className={cn(
                "flex size-7 items-center justify-center rounded-full transition",
                guardArmed
                  ? "bg-emerald-500/15 text-emerald-600"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {guardArmed ? <IconShieldCheck size={14} /> : <IconShieldOff size={14} />}
            </button>
          )}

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
                  activeCaptureStopRef.current?.(true);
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
              <span className="pointer-events-none absolute bottom-0 left-[55%] top-0 w-0.5 bg-foreground/30" />
            </div>
            <button
              type="button"
              onClick={() => activeCaptureStopRef.current?.(true)}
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

      {speakerBadge && (
        <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
          <IconShieldCheck size={12} /> {speakerBadge}
        </div>
      )}

      {heardText && (
        <p className="mt-2 truncate rounded-lg bg-muted/60 px-2.5 py-1 text-[11px] italic text-muted-foreground">
          “{heardText}”
        </p>
      )}

      {replyText && <p className="mt-2 text-xs leading-relaxed text-foreground">{replyText}</p>}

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
