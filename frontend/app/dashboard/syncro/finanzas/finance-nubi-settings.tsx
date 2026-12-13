"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Bot, Brain, CalendarDays, CheckCircle2, Clock, Copy, Cpu, ExternalLink, Link2, LogOut, MessageCircle, Pencil, Plus, QrCode, Send, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { NubiFace } from "@/components/portal/nubi-face";
import { adminApi } from "@/lib/syncro-admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { FinanceSelect } from "./finance-fields";

const path = "/finance-nubi";
const workspaceNames = { personal: "Mis finanzas", company: "Empresa Syncro" };
type Phone = { phone: string; workspace: "personal" | "company"; activeUntil: string | null };
type AiUsage = {
  totalCalls: number;
  audioCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  month: string;
  monthCalls: number;
  monthTokens: number;
  monthCostUsd: number;
  lastCallAt: string | null;
};
type OpenRouterKeyInfo = {
  usage: number;
  usageDaily: number;
  usageWeekly: number;
  usageMonthly: number;
  limit: number | null;
  limitRemaining: number | null;
};
type GeminiStatus = {
  configured: boolean;
  valid: boolean;
  activeModel: string | null;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
  availableModelsCount: number;
  error: string | null;
};
type GeminiUsage = {
  day: string;
  dayCalls: number;
  dayTokens: number;
  daySearches: number;
  month: string;
  monthCalls: number;
  monthTokens: number;
  monthSearches: number;
  monthCostUsd: number;
  totalCalls: number;
  totalTokens: number;
  totalCostUsd: number;
  audioCalls: number;
  totalSearches?: number;
  promptTokens: number;
  completionTokens: number;
  lastCallAt?: string | null;
  lastError?: string | null;
  lastErrorAt?: string | null;
};
type GeminiPlan = {
  tier: "free" | "paid" | "promo";
  expiresAt: string | null;
  note: string | null;
};
type BotPersona = {
  name: string;
  role: string;
  company: string;
  tone: string;
  instructions: string;
};
type NubiConnectionStatus = "connected" | "partial" | "disconnected" | "not_integrated";
type NubiConnection = {
  id: string;
  name: string;
  category: string;
  status: NubiConnectionStatus;
  statusLabel: string;
  account?: string | null;
  detail: string;
  permissions: string[];
};
type TelegramChat = { chatId: string; workspace: "personal" | "company"; activeUntil: string | null };
type Settings = {
  connected: boolean;
  state: string;
  phones: Phone[];
  telegram?: { configured: boolean; connected: boolean; botUsername: string | null; webhookUrl: string | null };
  telegramChats?: TelegramChat[];
  model: string;
  availableModels?: { id: string; label: string }[];
  aiConfigured: boolean;
  geminiConfigured?: boolean;
  openRouterConfigured?: boolean;
  googleCalendar?: { configured: boolean; connected: boolean; email: string | null };
  aiUsage?: AiUsage | null;
  openRouterKey?: OpenRouterKeyInfo | null;
  geminiStatus?: GeminiStatus | null;
  geminiUsage?: GeminiUsage | null;
  geminiPlan?: GeminiPlan | null;
  botPersona?: BotPersona | null;
  memories?: string[];
  connections?: NubiConnection[];
};
const usdMicro = (value: number) => `$${(value || 0).toFixed(4)}`;
const intFmt = (value: number) => (value || 0).toLocaleString("es-VE");
const compactTokens = (value: number | null | undefined) => {
  if (!value) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace(/\.00$/, "")}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
  return String(value);
};
const geminiTierLabels: Record<GeminiPlan["tier"], string> = {
  free: "Free Tier Gratis",
  paid: "Pago por uso (Tier 1+)",
  promo: "Créditos promocionales",
};
function formatPlanExpiration(expiresAt: string | null | undefined): { label: string; expired: boolean } {
  if (!expiresAt) return { label: "Sin vencimiento fijo", expired: false };
  const target = new Date(`${expiresAt}T00:00:00`);
  if (Number.isNaN(target.getTime())) return { label: expiresAt, expired: false };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (diffDays === 0) return { label: `Vence hoy (${expiresAt})`, expired: false };
  if (diffDays > 0) return { label: `Vence en ${diffDays} ${diffDays === 1 ? "día" : "días"} (${expiresAt})`, expired: false };
  const ago = Math.abs(diffDays);
  return { label: `Vencido hace ${ago} ${ago === 1 ? "día" : "días"} (${expiresAt})`, expired: true };
}

export default function FinanceNubiSettings() {
  const [settings, setSettings] = useState<Settings>();
  const [qr, setQr] = useState("");
  const [code, setCode] = useState<{ phone: string; code: string; expiresAt: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [planTier, setPlanTier] = useState<GeminiPlan["tier"]>("free");
  const [planExpiresAt, setPlanExpiresAt] = useState("");
  const [planNote, setPlanNote] = useState("");
  const [editingPersona, setEditingPersona] = useState(false);
  const [personaName, setPersonaName] = useState("Nubi");
  const [personaRole, setPersonaRole] = useState("Jefe de operaciones");
  const [personaCompany, setPersonaCompany] = useState("Syncro");
  const [personaTone, setPersonaTone] = useState("Directo, estratégico y resolutivo");
  const [personaInstructions, setPersonaInstructions] = useState("");
  const [newMemory, setNewMemory] = useState("");

  const load = useCallback(async () => {
    const result = await adminApi<Settings>(path);
    setSettings(result);
    if (result.connected) setQr("");
    if (result.geminiPlan) {
      setPlanTier(result.geminiPlan.tier);
      setPlanExpiresAt(result.geminiPlan.expiresAt ?? "");
      setPlanNote(result.geminiPlan.note ?? "");
    }
    if (result.botPersona) {
      setPersonaName(result.botPersona.name);
      setPersonaRole(result.botPersona.role);
      setPersonaCompany(result.botPersona.company);
      setPersonaTone(result.botPersona.tone);
      setPersonaInstructions(result.botPersona.instructions);
    }
  }, []);

  useEffect(() => {
    void load().catch(failure => setError(failure.message));
  }, [load]);

  useEffect(() => {
    if (!qr) return;
    const polling = window.setInterval(() => { void load().catch(() => {}); }, 4000);
    return () => window.clearInterval(polling);
  }, [load, qr]);

  useEffect(() => {
    if (!code) return;
    const timeout = window.setTimeout(() => setCode(undefined), Math.max(0, Date.parse(code.expiresAt) - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [code]);

  async function act(action: () => Promise<unknown>) {
    setError("");
    setBusy(true);
    try {
      await action();
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo completar la acción.");
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void act(async () => {
      await adminApi(path + "/phones", {
        method: "POST", body: JSON.stringify({ phone: values.get("phone"), workspace: "personal" }),
      });
      form.reset();
    });
  }

  function addTelegram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void act(async () => {
      await adminApi(path + "/telegram/chats", {
        method: "POST",
        body: JSON.stringify({ chatId: values.get("chatId"), workspace: "personal" }),
      });
      form.reset();
    });
  }

  function saveGeminiPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act(async () => {
      await adminApi(path + "/gemini-plan", {
        method: "PUT",
        body: JSON.stringify({
          tier: planTier,
          expiresAt: planExpiresAt.trim() || null,
          note: planNote.trim() || null,
        }),
      });
      setEditingPlan(false);
    });
  }

  function savePersona(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act(async () => {
      await adminApi(path + "/persona", {
        method: "PUT",
        body: JSON.stringify({
          name: personaName.trim() || "Nubi",
          role: personaRole.trim() || "Jefe de operaciones",
          company: personaCompany.trim() || "Syncro",
          tone: personaTone.trim() || "Directo, estratégico y resolutivo",
          instructions: personaInstructions.trim(),
        }),
      });
      setEditingPersona(false);
    });
  }

  function addMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = newMemory.trim();
    if (!note) return;
    const current = settings?.memories ?? [];
    void act(async () => {
      await adminApi(path + "/memories", {
        method: "PUT",
        body: JSON.stringify({ notes: [...current.filter(item => item !== note), note].slice(-20) }),
      });
      setNewMemory("");
    });
  }

  function removeMemory(note: string) {
    const current = settings?.memories ?? [];
    void act(async () => {
      await adminApi(path + "/memories", {
        method: "PUT",
        body: JSON.stringify({ notes: current.filter(item => item !== note) }),
      });
    });
  }

  const connected = !!settings?.connected;
  const qrImage = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(qr) ? qr : "";
  const rawImage = /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(qr) ? "data:image/png;base64," + qr : "";
  const image = qrImage || rawImage;

  return <div className="space-y-4">
    {error && <p role="alert" className="rounded-xl border bg-card p-3 text-destructive">{error}</p>}
    {!settings && !error && <div role="status" aria-label="Cargando Nubi WhatsApp" className="space-y-3">
      <Skeleton className="h-32 rounded-2xl" /><Skeleton className="h-28 rounded-2xl" />
    </div>}
    {settings && <>
      <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <NubiFace className="size-12 shrink-0" mood="happy" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">{settings.botPersona?.name ?? "Nubi"}</h2>
                <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {settings.botPersona?.role ?? "Jefe de operaciones"}
                </span>
                <span className="text-xs text-muted-foreground">· {settings.botPersona?.company ?? "Syncro"}</span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Estilo: {settings.botPersona?.tone ?? "Directo, estratégico y resolutivo"}
              </p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setEditingPersona(prev => !prev)}>
            <Pencil className="size-3.5" /> {editingPersona ? "Cerrar edición" : "Personalizar agente"}
          </Button>
        </div>

        {settings.botPersona?.instructions && !editingPersona && (
          <div className="rounded-xl border bg-muted/30 p-3 text-xs">
            <p className="font-medium text-foreground">Instrucciones personalizadas activas</p>
            <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{settings.botPersona.instructions}</p>
          </div>
        )}

        {editingPersona && (
          <form onSubmit={savePersona} className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">Nombre del agente</label>
                <Input value={personaName} onChange={e => setPersonaName(e.target.value)} placeholder="Nubi" maxLength={40} required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">Cargo en la empresa</label>
                <Input value={personaRole} onChange={e => setPersonaRole(e.target.value)} placeholder="Jefe de operaciones" maxLength={60} required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">Empresa</label>
                <Input value={personaCompany} onChange={e => setPersonaCompany(e.target.value)} placeholder="Syncro" maxLength={60} required />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Tono y forma de responder</label>
              <Input value={personaTone} onChange={e => setPersonaTone(e.target.value)} placeholder="Directo, estratégico y resolutivo" maxLength={120} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Instrucciones personalizadas (como Custom GPT)</label>
              <textarea
                value={personaInstructions}
                onChange={e => setPersonaInstructions(e.target.value)}
                maxLength={1500}
                rows={4}
                placeholder="Ej: Prioriza el cobro de suscripciones vencidas, respóndeme con KPIs accionables, recuérdame revisar clientes inactivos cada lunes..."
                className="w-full rounded-xl border bg-background px-3 py-2 text-sm shadow-xs outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">{personaInstructions.length}/1500 caracteres · Se aplica en Telegram y WhatsApp.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={busy}>Guardar identidad</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditingPersona(false)}>Cancelar</Button>
            </div>
          </form>
        )}

        <div className="space-y-2 border-t pt-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium">
              <Brain className="size-3.5 text-primary" />
              <span>Memoria persistente ({settings.memories?.length ?? 0}/20)</span>
            </div>
            <span className="text-[11px] text-muted-foreground">También puedes decir «recordar ...» en el chat</span>
          </div>
          {(settings.memories?.length ?? 0) > 0 && (
            <ul className="space-y-1.5">
              {settings.memories!.map(note => (
                <li key={note} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-2.5 py-1.5 text-xs">
                  <span className="min-w-0 break-words">{note}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => removeMemory(note)}
                    aria-label="Eliminar memoria"
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={addMemory} className="flex gap-2">
            <Input
              value={newMemory}
              onChange={e => setNewMemory(e.target.value)}
              placeholder="Agregar regla o dato fijo para Nubi..."
              maxLength={250}
              className="h-8 text-xs"
            />
            <Button type="submit" size="sm" variant="outline" disabled={busy || !newMemory.trim()}>
              <Plus className="size-3.5" /> Guardar
            </Button>
          </form>
        </div>
      </section>

      {settings.connections && settings.connections.length > 0 && (
        <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 className="size-5 text-primary" />
              <div>
                <h2 className="font-semibold">Accesos y Conexiones de {settings.botPersona?.name ?? "Nubi"}</h2>
                <p className="text-xs text-muted-foreground">
                  {settings.connections.filter(c => c.status === "connected").length} de {settings.connections.length} integraciones activas ahora mismo
                </p>
              </div>
            </div>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void act(load)}>Actualizar</Button>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {settings.connections.map(conn => {
              const isOk = conn.status === "connected";
              const isPartial = conn.status === "partial";
              const badgeCls = isOk
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : isPartial
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "bg-muted text-muted-foreground";
              return (
                <div key={conn.id} className="flex flex-col justify-between gap-2 rounded-xl border bg-muted/20 p-3">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{conn.category}</p>
                        <p className="truncate text-sm font-semibold">{conn.name}</p>
                      </div>
                      <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${badgeCls}`}>
                        {isOk ? <CheckCircle2 className="size-3" /> : isPartial ? <Clock className="size-3" /> : <XCircle className="size-3" />}
                        {conn.statusLabel}
                      </span>
                    </div>
                    {conn.account && (
                      <p className="truncate text-xs font-medium text-primary">{conn.account}</p>
                    )}
                    <p className="text-xs text-muted-foreground">{conn.detail}</p>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {conn.permissions.map(perm => (
                      <span key={perm} className="rounded-md border bg-background/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {perm}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Send className="size-5 text-primary" />
            <h2 className="font-semibold">Nubi en Telegram (Recomendado · Sin bloqueos)</h2>
          </div>
          {settings.telegram?.connected && (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              Conectado{settings.telegram.botUsername ? ` · @${settings.telegram.botUsername}` : ""}
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Usa la API oficial de Telegram con acceso unificado a Google Search, lectura de URLs, operaciones de Syncro Central, tus finanzas, Google Calendar, notas de voz y botones rápidos.
        </p>
        {!settings.telegram?.configured ? (
          <p className="text-xs text-muted-foreground">
            Falta configurar <code className="rounded bg-muted px-1">SYNCRO_FINANCE_TELEGRAM_BOT_TOKEN</code> en <code className="rounded bg-muted px-1">backend.env</code> (créalo gratis en @BotFather).
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void act(() => adminApi(path + "/telegram/connect", { method: "POST" }))}
            >
              <Send className="size-4" /> {settings.telegram.connected ? "Re-vincular webhook" : "Activar bot de Telegram"}
            </Button>
            {settings.telegram.connected && (
              <Button
                type="button"
                variant="outline"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={busy}
                onClick={() => void act(() => adminApi(path + "/telegram/disconnect", { method: "POST" }))}
              >
                <LogOut className="size-4" /> Desconectar Telegram
              </Button>
            )}
          </div>
        )}
        <form onSubmit={addTelegram} className="flex flex-wrap items-end gap-2 pt-1">
          <label className="text-sm font-medium">
            Tu Chat ID de Telegram
            <Input name="chatId" inputMode="numeric" placeholder="Ej. 123456789" required maxLength={20} />
          </label>
          <Button type="submit" disabled={busy}>Autorizar Chat ID</Button>
        </form>
        <p className="text-xs text-muted-foreground">
          Tip: escribe <code className="rounded bg-muted px-1">/start</code> a tu bot en Telegram y él mismo te dirá tu Chat ID exacto para copiarlo aquí.
        </p>
        {(settings.telegramChats?.length ?? 0) > 0 && (
          <ul className="space-y-2">
            {settings.telegramChats!.map(chat => (
              <li key={chat.chatId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                <div>
                  <p className="font-medium">Chat ID: {chat.chatId}</p>
                  <p className="text-xs text-muted-foreground">Asistente unificado · siempre activo</p>
                </div>
                <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => void act(() => adminApi(`${path}/telegram/chats/${chat.chatId}`, { method: "DELETE" }))}>
                  Revocar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-2"><MessageCircle className="size-5 text-primary" /><h2 className="font-semibold">Conecta el número de Nubi</h2></div>
        <p role="status" className="text-sm">{connected ? "WhatsApp conectado" : settings.state === "NOT_CONFIGURED" ? "Falta configurar Evolution o el secreto del webhook en el backend." : "WhatsApp sin conectar"}</p>
        {settings.aiConfigured ? <p className="text-xs text-muted-foreground">Modelo: {settings.model}</p> : <p className="text-sm text-destructive">Falta configurar GEMINI_API_KEY o OPENROUTER_API_KEY en el backend.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={busy || settings.state === "NOT_CONFIGURED"} onClick={() => void act(async () => {
            const result = await adminApi<{ qr: string | null; connected: boolean }>(path + "/connect", { method: "POST" });
            setQr(result.qr ?? "");
            if (!result.qr && !result.connected) throw new Error("El QR todavía no está disponible. Vuelve a generarlo.");
          })}><QrCode /> {connected ? "Reparar conexión" : qr ? "Actualizar QR" : "Generar código QR"}</Button>
          {connected && (
            <Button
              type="button"
              variant="outline"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={busy}
              onClick={() => void act(async () => {
                await adminApi(path + "/disconnect", { method: "POST" });
                setQr("");
              })}
            >
              <LogOut className="size-4" /> Desconectar WhatsApp
            </Button>
          )}
        </div>
        {qr && <div className="space-y-2">
          <div className="w-fit max-w-full rounded-xl bg-white p-3">
            {image ? <img src={image} width={224} height={224} alt="QR para vincular WhatsApp de Nubi Finanzas" />
              : <QRCodeSVG value={qr} size={224} level="M" aria-label="QR para vincular WhatsApp de Nubi Finanzas" />}
          </div>
          <p className="text-sm text-muted-foreground">En el WhatsApp del bot abre Dispositivos vinculados y escanea el QR.</p>
        </div>}
      </section>
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="size-5 text-primary" />
            <h2 className="font-semibold">Motor de IA (Google Gemini directo / OpenRouter)</h2>
          </div>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void act(load)}>Actualizar</Button>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className={`rounded-full px-2.5 py-0.5 font-medium ${settings.geminiConfigured ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}>
            Google Gemini API: {settings.geminiConfigured ? "Conectado (Internet + Audio/PDF)" : "Sin GEMINI_API_KEY"}
          </span>
          <span className={`rounded-full px-2.5 py-0.5 font-medium ${settings.openRouterConfigured ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}>
            OpenRouter: {settings.openRouterConfigured ? "Configurado" : "No configurado"}
          </span>
        </div>
        {settings.aiConfigured && settings.availableModels && settings.availableModels.length > 0 && (
          <div className="max-w-md">
            <FinanceSelect
              label="Modelo de IA activo"
              value={settings.model}
              options={[
                ...(settings.availableModels.some(m => m.id === settings.model) ? [] : [[settings.model, `${settings.model} (Actual en .env)`] as const]),
                ...settings.availableModels.map(m => [m.id, m.label] as const),
              ]}
              onChange={nextModel => {
                if (nextModel === settings.model) return;
                void act(() => adminApi(path + "/model", { method: "PUT", body: JSON.stringify({ model: nextModel }) }));
              }}
            />
          </div>
        )}
        {(() => {
          const useGeminiMetrics = Boolean(settings.geminiConfigured || settings.model.startsWith("gemini:"));
          if (!useGeminiMetrics) {
            return (
              <>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl border bg-muted/30 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">Costo este mes (chat)</p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums text-primary">{usdMicro(settings.aiUsage?.monthCostUsd ?? 0)}</p>
                    <p className="text-[11px] text-muted-foreground">{intFmt(settings.aiUsage?.monthCalls ?? 0)} mensajes</p>
                  </div>
                  <div className="rounded-xl border bg-muted/30 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">Tokens este mes</p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums">{intFmt(settings.aiUsage?.monthTokens ?? 0)}</p>
                    <p className="text-[11px] text-muted-foreground">{intFmt(settings.aiUsage?.audioCalls ?? 0)} audios totales</p>
                  </div>
                  <div className="rounded-xl border bg-muted/30 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">Costo acumulado (chat)</p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums">{usdMicro(settings.aiUsage?.totalCostUsd ?? 0)}</p>
                    <p className="text-[11px] text-muted-foreground">{intFmt(settings.aiUsage?.totalTokens ?? 0)} tokens</p>
                  </div>
                  <div className="rounded-xl border bg-muted/30 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">OpenRouter API Key</p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums">
                      {settings.openRouterKey ? usdMicro(settings.openRouterKey.usageMonthly) : "—"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {settings.openRouterKey
                        ? settings.openRouterKey.limitRemaining != null
                          ? `Quedan $${settings.openRouterKey.limitRemaining.toFixed(2)}`
                          : `Hoy: ${usdMicro(settings.openRouterKey.usageDaily)}`
                        : "Sin datos de key"}
                    </p>
                  </div>
                </div>
                {settings.aiUsage && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Detalle acumulado de Nubi Finanzas: {intFmt(settings.aiUsage.promptTokens)} tokens entrada · {intFmt(settings.aiUsage.completionTokens)} tokens salida · {intFmt(settings.aiUsage.totalCalls)} llamadas totales.
                  </p>
                )}
              </>
            );
          }

          const gStatus = settings.geminiStatus;
          const gUsage = settings.geminiUsage;
          const gPlan = settings.geminiPlan ?? { tier: "free" as const, expiresAt: null, note: null };
          const expInfo = formatPlanExpiration(gPlan.expiresAt);

          return (
            <>
              {(gUsage?.lastError || (gStatus && gStatus.configured && !gStatus.valid)) && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div className="space-y-0.5">
                    <p className="font-medium">
                      {gStatus && !gStatus.valid ? "Error al validar API Key de Gemini" : "Último aviso de cuota / error en Gemini"}
                    </p>
                    <p className="break-all opacity-90">{gStatus && !gStatus.valid ? gStatus.error : gUsage?.lastError}</p>
                    {gUsage?.lastErrorAt && (
                      <p className="text-[11px] opacity-75">Registrado: {new Date(gUsage.lastErrorAt).toLocaleString("es-VE")}</p>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border bg-muted/30 p-3">
                  <p className="text-[11px] font-medium text-muted-foreground">API Key Google Gemini</p>
                  <p className={`mt-0.5 text-lg font-bold ${gStatus?.valid ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                    {gStatus?.valid ? "Activa" : gStatus?.configured ? "Con error" : "Sin clave"}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {gStatus?.valid
                      ? `${compactTokens(gStatus.inputTokenLimit)} in / ${compactTokens(gStatus.outputTokenLimit)} out · ${gStatus.availableModelsCount} modelos`
                      : gStatus?.error ?? "Verifica GEMINI_API_KEY"}
                  </p>
                </div>

                <div className="rounded-xl border bg-muted/30 p-3">
                  <p className="text-[11px] font-medium text-muted-foreground">Uso de hoy (Gemini)</p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums text-primary">{intFmt(gUsage?.dayCalls ?? 0)} llamadas</p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {intFmt(gUsage?.dayTokens ?? 0)} tokens · {intFmt(gUsage?.daySearches ?? 0)} búsquedas · Reinicio 00:00 PT
                  </p>
                </div>

                <div className="rounded-xl border bg-muted/30 p-3">
                  <p className="text-[11px] font-medium text-muted-foreground">Uso este mes (Gemini)</p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums">
                    {gPlan.tier === "free" ? "$0.0000 (Gratis)" : usdMicro(gUsage?.monthCostUsd ?? 0)}
                  </p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {intFmt(gUsage?.monthCalls ?? 0)} llamadas · {intFmt(gUsage?.monthTokens ?? 0)} tok · {intFmt(gUsage?.audioCalls ?? 0)} audios
                  </p>
                </div>

                <div className="rounded-xl border bg-muted/30 p-3">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[11px] font-medium text-muted-foreground">Plan y vencimiento</p>
                    <button
                      type="button"
                      onClick={() => setEditingPlan(prev => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                    >
                      <Pencil className="size-3" />
                      {editingPlan ? "Cerrar" : "Editar"}
                    </button>
                  </div>
                  <p className="mt-0.5 truncate text-sm font-bold">{geminiTierLabels[gPlan.tier]}</p>
                  <p className={`text-[11px] ${expInfo.expired ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                    {expInfo.label}
                  </p>
                  <a
                    href="https://aistudio.google.com/rate-limit"
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  >
                    Ver límites RPM/RPD <ExternalLink className="size-3" />
                  </a>
                </div>
              </div>

              {editingPlan && (
                <form onSubmit={saveGeminiPlan} className="grid gap-3 rounded-xl border bg-muted/20 p-3 sm:grid-cols-4 sm:items-end">
                  <div>
                    <FinanceSelect
                      label="Tipo de plan"
                      value={planTier}
                      options={[
                        ["free", "Free Tier Gratis"],
                        ["paid", "Pago por uso (Tier 1+)"],
                        ["promo", "Créditos promocionales"],
                      ]}
                      onChange={v => setPlanTier(v as GeminiPlan["tier"])}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">Fecha de vencimiento (opcional)</label>
                    <Input type="date" value={planExpiresAt} onChange={e => setPlanExpiresAt(e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">Nota (opcional)</label>
                    <Input
                      value={planNote}
                      onChange={e => setPlanNote(e.target.value)}
                      placeholder="Ej: Créditos $300 Google Cloud"
                      maxLength={120}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" disabled={busy}>Guardar plan</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditingPlan(false)}>Cancelar</Button>
                  </div>
                </form>
              )}

              {gPlan.note && !editingPlan && (
                <p className="text-xs text-muted-foreground">Nota del plan: {gPlan.note}</p>
              )}

              <p className="text-xs text-muted-foreground tabular-nums">
                {gUsage
                  ? `Acumulado Gemini en Syncro: ${intFmt(gUsage.promptTokens)} tokens entrada · ${intFmt(gUsage.completionTokens)} tokens salida · ${intFmt(gUsage.totalCalls)} llamadas · ${intFmt(gUsage.totalSearches ?? 0)} búsquedas web.`
                  : "Aún no hay llamadas registradas con Google Gemini directo; escribe a @nubi_alex_finanzas_bot para empezar a medirlas."}
                {!gStatus?.valid ? "" : " Google Gemini no expone saldo ni RPM restantes vía API Key; consulta tus cuotas exactas en AI Studio."}
              </p>

              {settings.aiUsage && settings.aiUsage.totalCalls > 0 && (
                <p className="text-[11px] text-muted-foreground/80 tabular-nums">
                  Histórico previo (OpenRouter): {usdMicro(settings.aiUsage.totalCostUsd)} · {intFmt(settings.aiUsage.totalTokens)} tokens · {intFmt(settings.aiUsage.totalCalls)} llamadas.
                </p>
              )}
            </>
          );
        })()}
      </section>
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-2"><CalendarDays className="size-5 text-primary" /><h2 className="font-semibold">Google Calendar (Agenda personal)</h2></div>
        <p className="text-sm text-muted-foreground">
          Conecta tu calendario personal de Google para que Nubi pueda agendar tus reuniones de trabajo, citas o recordatorios de pago directo desde WhatsApp (solo para tu usuario).
        </p>
        {settings.googleCalendar?.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 p-3">
            <div>
              <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">Google Calendar conectado</p>
              {settings.googleCalendar.email && <p className="text-xs text-muted-foreground">{settings.googleCalendar.email}</p>}
            </div>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void act(() => adminApi(path + "/google", { method: "DELETE" }))}>
              Desconectar
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {!settings.googleCalendar?.configured && (
              <p className="text-xs text-muted-foreground">
                Falta configurar <code className="rounded bg-muted px-1">GOOGLE_CALENDAR_CLIENT_ID</code> y <code className="rounded bg-muted px-1">GOOGLE_CALENDAR_CLIENT_SECRET</code> en el backend.
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={busy || !settings.googleCalendar?.configured}
              onClick={() => void act(async () => {
                const res = await adminApi<{ url: string }>(path + "/google/auth-url");
                window.location.href = res.url;
              })}
            >
              <CalendarDays className="size-4" /> Conectar Google Calendar
            </Button>
          </div>
        )}
      </section>
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-primary" /><h2 className="font-semibold">Números autorizados por ti</h2></div>
        <p className="text-sm text-muted-foreground">Autoriza únicamente números que controlas y que sean distintos del número que escanea el QR.</p>
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium">Número de WhatsApp<Input name="phone" type="tel" inputMode="tel" placeholder="+58 412 0000000" required maxLength={24} /></label>
          <Button type="submit" disabled={busy}>Autorizar</Button>
        </form>
        {settings.phones.length === 0 ? <p className="text-sm text-muted-foreground">Todavía no autorizaste números.</p> : <ul className="space-y-2">
          {settings.phones.map(row => <li key={row.phone} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
            <div><p className="font-medium">+{row.phone}</p><p className="text-xs text-muted-foreground">Asistente unificado{row.activeUntil && Date.parse(row.activeUntil) > Date.now() ? " · sesión activa" : ""}</p></div>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" type="button" variant="outline" disabled={busy || !connected} onClick={() => void act(async () => {
                const issued = await adminApi<{ code: string; expiresAt: string }>(`${path}/phones/${row.phone}/code`, { method: "POST" });
                setCopied(false);
                setCode({ ...issued, phone: row.phone });
              })}>Código de acceso</Button>
              <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => void act(async () => {
                await adminApi(`${path}/phones/${row.phone}`, { method: "DELETE" });
                if (code?.phone === row.phone) setCode(undefined);
              })}>Revocar</Button>
            </div>
          </li>)}
        </ul>}
        {code && <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3" role="status">
          <p className="text-sm">Desde +{code.phone}, escribe <strong>finanza</strong> al número de Nubi y luego envía este código. Vence en cinco minutos.</p>
          <div className="flex items-center gap-2">
            <code className="font-mono text-xl font-semibold tracking-widest">{code.code}</code>
            <Button type="button" variant="ghost" size="sm" onClick={() => {
              void navigator.clipboard?.writeText(code.code).then(() => setCopied(true)).catch(() => {});
            }}><Copy /> {copied ? "Copiado" : "Copiar"}</Button>
          </div>
        </div>}
      </section>
    </>}
  </div>;
}
