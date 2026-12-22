"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  IconCheck,
  IconEar,
  IconLoader2,
  IconMicrophone,
  IconPlayerStop,
  IconShieldCheck,
  IconTrash,
  IconVolume,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { recordVoiceWavSample } from "@/lib/voice-wav";
import type { VoiceSensitivity } from "@/lib/mascot";

type VoiceProfileItem = {
  id: string;
  label: string;
  sampleCount: number;
  enabled: boolean;
  createdAt: string;
};

const ENROLL_PROMPTS = [
  "Hola Nubi, ¿cómo van las ventas de hoy?",
  "Registra un gasto de veinte dólares en transporte.",
  "Muéstrame los productos con poco inventario en caja.",
];

export function VoiceBiometricsCard({
  sensitivity,
  compact = false,
  onProfilesChanged,
  onEnrolled,
}: {
  sensitivity: VoiceSensitivity;
  compact?: boolean;
  onProfilesChanged?: (count: number) => void;
  onEnrolled?: () => void;
}) {
  const [profiles, setProfiles] = useState<VoiceProfileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(compact);
  const [label, setLabel] = useState("");
  const [clips, setClips] = useState<string[]>([]);
  const [recordingStep, setRecordingStep] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    matched: boolean;
    score: number;
    threshold: number;
    label?: string;
    reason?: string;
  } | null>(null);
  const [level, setLevel] = useState(0);
  const [voiceActive, setVoiceActive] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadProfiles = useCallback(async () => {
    try {
      const res = await apiFetch("/ai-agent/voice-profiles");
      if (res.ok) {
        const list = (await res.json()) as VoiceProfileItem[];
        setProfiles(list);
        onProfilesChanged?.(list.filter((p) => p.enabled).length);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [onProfilesChanged]);

  useEffect(() => {
    void loadProfiles();
    return () => abortRef.current?.abort();
  }, [loadProfiles]);

  const cancelRecording = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRecordingStep(null);
    setTesting(false);
    setLevel(0);
    setVoiceActive(false);
  };

  const recordSample = async (stepIndex: number) => {
    cancelRecording();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRecordingStep(stepIndex);
    window.dispatchEvent(new CustomEvent("nubi-voice:guard-busy", { detail: { busy: true } }));
    try {
      const res = await recordVoiceWavSample({
        maxMs: 5500,
        silenceStopMs: 1100,
        signal: ctrl.signal,
        onLevel: (pct, active) => {
          setLevel(pct);
          setVoiceActive(active);
        },
      });
      if (!res.wavBase64 || !res.hasSpeech) {
        toast.error("No detecté voz suficiente. Habla un poco más cerca del micrófono.");
        return;
      }
      setClips((prev) => {
        const next = [...prev];
        next[stepIndex] = res.wavBase64;
        return next;
      });
      toast.success(`Muestra ${stepIndex + 1} capturada`);
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        toast.error("No se pudo abrir el micrófono. Verifica permisos del navegador.");
      }
    } finally {
      setRecordingStep(null);
      setLevel(0);
      setVoiceActive(false);
      window.dispatchEvent(new CustomEvent("nubi-voice:guard-busy", { detail: { busy: false } }));
    }
  };

  const saveEnrollment = async () => {
    const validClips = clips.filter(Boolean);
    if (validClips.length < 2) {
      toast.error("Graba al menos 2 muestras de voz primero.");
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch("/ai-agent/voice-profiles/enroll", {
        method: "POST",
        body: JSON.stringify({ label: label.trim() || "Dueño", clips: validClips }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.message || "No se pudo guardar la huella vocal.");
        return;
      }
      toast.success(`Huella vocal "${data.profile?.label}" registrada (consistencia ${Math.round((data.consistency || 0) * 100)}%)`);
      setEnrolling(false);
      setClips([]);
      setLabel("");
      await loadProfiles();
      window.dispatchEvent(new CustomEvent("nubi-voice:profiles-changed"));
      onEnrolled?.();
    } catch {
      toast.error("Error de red al registrar huella vocal.");
    } finally {
      setSaving(false);
    }
  };

  const runLiveTest = async () => {
    cancelRecording();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setTesting(true);
    setTestResult(null);
    window.dispatchEvent(new CustomEvent("nubi-voice:guard-busy", { detail: { busy: true } }));
    try {
      const cap = await recordVoiceWavSample({
        maxMs: 4500,
        silenceStopMs: 1000,
        signal: ctrl.signal,
        onLevel: (pct, active) => {
          setLevel(pct);
          setVoiceActive(active);
        },
      });
      if (!cap.wavBase64 || !cap.hasSpeech) {
        toast.error("No se escuchó voz cercana. Intenta de nuevo.");
        return;
      }
      const res = await apiFetch("/ai-agent/voice-profiles/test", {
        method: "POST",
        body: JSON.stringify({ audio: cap.wavBase64, sensitivity }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.message || "Error probando huella vocal.");
        return;
      }
      setTestResult(data);
    } catch (err: any) {
      if (err?.name !== "AbortError") toast.error("No se pudo probar el micrófono.");
    } finally {
      setTesting(false);
      setLevel(0);
      setVoiceActive(false);
      window.dispatchEvent(new CustomEvent("nubi-voice:guard-busy", { detail: { busy: false } }));
    }
  };

  const toggleProfile = async (id: string, enabled: boolean) => {
    setProfiles((prev) => prev.map((p) => (p.id === id ? { ...p, enabled } : p)));
    const res = await apiFetch(`/ai-agent/voice-profiles/${id}`, {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }).catch(() => null);
    if (!res?.ok) {
      toast.error("No se pudo actualizar el perfil");
      void loadProfiles();
    } else {
      onProfilesChanged?.(profiles.filter((p) => (p.id === id ? enabled : p.enabled)).length);
      window.dispatchEvent(new CustomEvent("nubi-voice:profiles-changed"));
    }
  };

  const deleteProfile = async (id: string) => {
    const res = await apiFetch(`/ai-agent/voice-profiles/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) {
      toast.success("Huella vocal eliminada");
      await loadProfiles();
      window.dispatchEvent(new CustomEvent("nubi-voice:profiles-changed"));
    } else {
      toast.error("No se pudo eliminar");
    }
  };

  return (
    <div className={cn("space-y-3", compact ? "px-1 py-1" : "px-5 py-4 space-y-4")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <IconShieldCheck size={16} className="text-emerald-500" />
            Huellas vocales registradas ({profiles.length})
          </p>
          <p className="text-xs text-muted-foreground">
            Nubi analiza el timbre biométrico localmente (\$0 de API) y solo responde si coincide con una voz autorizada.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {profiles.some((p) => p.enabled) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving || recordingStep !== null}
              onClick={() => (testing ? cancelRecording() : void runLiveTest())}
            >
              {testing ? <IconPlayerStop size={14} className="text-rose-500" /> : <IconEar size={14} />}
              {testing ? "Detener prueba" : "Probar voz"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant={enrolling ? "ghost" : "default"}
            onClick={() => {
              cancelRecording();
              setEnrolling((e) => !e);
            }}
          >
            {enrolling ? "Cancelar" : "+ Registrar voz"}
          </Button>
        </div>
      </div>

      {/* Live audio bar during enrollment or test */}
      {(recordingStep !== null || testing) && (
        <div className="rounded-xl border bg-muted/40 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <IconVolume size={14} className={voiceActive ? "text-emerald-500" : "text-muted-foreground"} />
              {testing
                ? "Habla normalmente (2-3 seg) para verificar tu huella…"
                : `Grabando muestra ${recordingStep! + 1}/3 — lee la frase en voz natural`}
            </span>
            <span className="text-[11px] text-muted-foreground">Auto-corte al callar</span>
          </div>
          <div className="relative h-2 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full transition-[width,background-color] duration-75",
                voiceActive ? "bg-emerald-500" : "bg-zinc-400/70",
              )}
              style={{ width: `${Math.max(6, level)}%` }}
            />
            <span className="pointer-events-none absolute bottom-0 left-[55%] top-0 w-0.5 bg-foreground/30" />
          </div>
        </div>
      )}

      {/* Live test result */}
      {testResult && (
        <div
          className={cn(
            "rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2",
            testResult.matched
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
          )}
        >
          <span>
            {testResult.matched
              ? `Voz autorizada reconocida: ${testResult.label} (${Math.round(testResult.score * 100)}% similitud)`
              : `Voz rechazada (${Math.round(testResult.score * 100)}% · mínimo ${Math.round(testResult.threshold * 100)}%)`}
          </span>
          <span className="text-[11px] opacity-80">Verificado offline (\$0)</span>
        </div>
      )}

      {/* Enrollment wizard */}
      {enrolling && (
        <div className="space-y-3 rounded-2xl border border-primary/25 bg-primary/5 p-4">
          <div className="space-y-1.5">
            <label htmlFor="vp-label" className="text-xs font-medium">
              Nombre de la persona autorizada
            </label>
            <Input
              id="vp-label"
              value={label}
              maxLength={40}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ej.: Alexander (Dueño)"
              className="max-w-xs bg-background"
            />
          </div>

          <div className="space-y-2">
            {ENROLL_PROMPTS.map((phrase, idx) => {
              const captured = !!clips[idx];
              const isRec = recordingStep === idx;
              return (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold text-muted-foreground">Frase {idx + 1}</p>
                    <p className="text-xs font-medium text-foreground">“{phrase}”</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={isRec ? "destructive" : captured ? "outline" : "secondary"}
                    disabled={saving || (recordingStep !== null && !isRec)}
                    onClick={() => (isRec ? cancelRecording() : void recordSample(idx))}
                  >
                    {isRec ? (
                      <>
                        <IconLoader2 size={14} className="animate-spin" /> Escuchando…
                      </>
                    ) : captured ? (
                      <>
                        <IconCheck size={14} className="text-emerald-500" /> Regrabar
                      </>
                    ) : (
                      <>
                        <IconMicrophone size={14} /> Grabar
                      </>
                    )}
                  </Button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <p className="text-[11px] text-muted-foreground">
              Muestras listas: {clips.filter(Boolean).length}/3 (mínimo 2 recomendadas 3).
            </p>
            <Button
              type="button"
              size="sm"
              disabled={saving || clips.filter(Boolean).length < 2 || recordingStep !== null}
              onClick={() => void saveEnrollment()}
            >
              {saving && <IconLoader2 size={14} className="animate-spin" />} Guardar huella vocal
            </Button>
          </div>
        </div>
      )}

      {/* Enrolled list */}
      {loading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <IconLoader2 size={14} className="animate-spin" /> Cargando huellas…
        </div>
      ) : profiles.length ? (
        <div className="divide-y rounded-xl border bg-muted/20">
          {profiles.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{p.label}</p>
                <p className="text-[11px] text-muted-foreground">
                  {p.sampleCount} muestras · {p.enabled ? "Activa en Modo Guardia" : "Pausada"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Switch checked={p.enabled} onCheckedChange={(v) => void toggleProfile(p.id, v)} />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-destructive"
                  onClick={() => void deleteProfile(p.id)}
                  title="Eliminar huella vocal"
                >
                  <IconTrash size={14} />
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        !enrolling && (
          <p className="rounded-xl border border-dashed px-3.5 py-3 text-xs text-muted-foreground">
            Aún no hay voces registradas. Pulsa <strong>+ Registrar voz</strong> y graba 3 frases cortas para que Nubi solo se despierte con tu voz.
          </p>
        )
      )}
    </div>
  );
}
