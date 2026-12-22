"use client";

import { useEffect, useState } from "react";
import { IconBrain, IconBrandWhatsapp, IconCheck, IconCopy, IconLoader2, IconSparkles, IconTrash } from "@tabler/icons-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { SyncroAvatar } from "@/components/syncro-avatar";
import { type MascotSettings, favouriteOutfit, isChristmasSeason, isNubiArmRolledBack, saveMascotSettings, setNubiArmRolledBack, useMascotSettings } from "@/lib/mascot";

function openWaDirectChat(phone: string, message: string) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = `58${digits.slice(1)}`;
  } else if (digits.length === 10 && (digits.startsWith("4") || digits.startsWith("2"))) {
    digits = `58${digits}`;
  }
  const encoded = encodeURIComponent(message);
  const url =
    typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
      ? `https://wa.me/${digits}?text=${encoded}`
      : `https://web.whatsapp.com/send?phone=${digits}&text=${encoded}`;
  const win = window.open(url, "syncro-whatsapp-web");
  if (win) {
    try { win.opener = null; } catch { /* cross-origin */ }
    win.focus?.();
  }
}

const LEVELS = [
  { value: "less", label: "Menos" },
  { value: "default", label: "Predeterminado" },
  { value: "more", label: "Más" },
];

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      <div className="divide-y rounded-2xl border bg-card">{children}</div>
    </section>
  );
}

function Row({ title, description, children, htmlFor }: { title: string; description?: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className="flex items-center justify-between gap-6 px-5 py-4">
      <label htmlFor={htmlFor} className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        {description && <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>}
      </label>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Choice({ id, value, options, onChange }: { id: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-44 rounded-full"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/**
 * Configuración → Mascota: show or hide Nubi, let it roam, its ideas and how often, its
 * personality (like ChatGPT's personalization), custom instructions and its memory.
 */
export function MascotSettingsPanel() {
  const settings = useMascotSettings();
  const [texts, setTexts] = useState({ name: "", instructions: "", aboutMe: "" });
  const [memory, setMemory] = useState<string[] | null>(null);
  const [savingTexts, setSavingTexts] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [preview, setPreview] = useState(false);
  const [rolledBack, setRolledBack] = useState(() => isNubiArmRolledBack());
  const [runningWorker, setRunningWorker] = useState(false);
  const [raasUsage, setRaasUsage] = useState<{
    monthCalls: number;
    monthTtsCalls: number;
    monthTtsCachedHits: number;
    monthActionsConfirmed: number;
    monthCostUsd: number;
    workReport?: {
      monthTotalTasks: number;
      todayTasks: number;
      sales: number;
      expensesAndIncome: number;
      inventoryAndProducts: number;
      clientsAndCredits: number;
      bcvAndOps: number;
      supportBridges: number;
      estimatedMinutesSaved: number;
    };
    worker?: {
      lastRunAt: string | null;
      reconciledTotal: number;
      crmSentTotal: number;
      bcvSyncedTotal: number;
      pendingDrafts: {
        clientId: string;
        clientName: string;
        phone: string;
        debtUsd: number;
        message: string;
        createdAt: string;
      }[];
    } | null;
  } | null>(null);

  const loadRaasUsage = async () => {
    try {
      const r = await apiFetch("/ai-agent/raas-usage");
      if (r.ok) setRaasUsage(await r.json());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const onRb = (e: Event) => setRolledBack(!!(e as CustomEvent).detail?.rolledBack);
    window.addEventListener("nubi-arm:rollback-changed", onRb);
    void loadRaasUsage();
    return () => window.removeEventListener("nubi-arm:rollback-changed", onRb);
  }, []);

  useEffect(() => {
    if (settings) setTexts({ name: settings.name, instructions: settings.instructions, aboutMe: settings.aboutMe });
    // Only when they first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings === null]);

  useEffect(() => {
    apiFetch("/mascot/memory").then(async (r) => setMemory(r.ok ? await r.json() : [])).catch(() => setMemory([]));
  }, []);

  if (!settings) {
    return <div className="flex justify-center py-20 text-muted-foreground"><IconLoader2 className="animate-spin" /></div>;
  }

  const runWorkerNow = async () => {
    if (runningWorker) return;
    setRunningWorker(true);
    try {
      const res = await apiFetch("/ai-agent/worker/run-now", { method: "POST" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err?.message || `No se pudo ejecutar la rutina (HTTP ${res.status})`);
        return;
      }
      const data = await res.json();
      await loadRaasUsage();
      window.dispatchEvent(new Event("nubi-worker:updated"));
      toast.success(
        `Rutina lista: ${data.reconciledSales ?? 0} asientos contables, ${data.crmSent ?? 0} cobros WhatsApp${data.crmDrafts ? ` (${data.crmDrafts} en cola)` : ""}`,
      );
    } catch {
      toast.error("Error de conexión al ejecutar la rutina autónoma");
    } finally {
      setRunningWorker(false);
    }
  };

  const save = async (patch: Partial<MascotSettings>, message?: string) => {
    try {
      await saveMascotSettings(patch);
      if (message) toast.success(message);
    } catch {
      toast.error("No se pudo guardar. Intenta de nuevo.");
    }
  };

  const textsChanged = texts.name !== settings.name || texts.instructions !== settings.instructions || texts.aboutMe !== settings.aboutMe;
  const saveTexts = async () => {
    setSavingTexts(true);
    await save({ name: texts.name.trim() || "Nubi", instructions: texts.instructions, aboutMe: texts.aboutMe }, "Listo, ya lo tengo en cuenta");
    setSavingTexts(false);
  };

  const clearMemory = async () => {
    setConfirmClear(false);
    const res = await apiFetch("/mascot/memory", { method: "DELETE" }).catch(() => null);
    if (res?.ok) { setMemory([]); toast.success("Memoria borrada"); } else toast.error("No se pudo borrar");
  };

  const name = settings.name || "Nubi";

  return (
    <div className="mx-auto max-w-3xl space-y-8 pb-10">
      {/* Who it is */}
      <div className="flex items-center gap-5 rounded-3xl border bg-gradient-to-br from-card to-muted/40 p-5">
        <button type="button" onClick={() => setPreview((p) => !p)} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary" title="Tócalo">
          <SyncroAvatar size={110} emotion={preview ? "happy" : undefined} outfit={preview && isChristmasSeason() ? favouriteOutfit() : "none"} />
        </button>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">{name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Tu asistente y trabajador digital en Syncro. Tócalo o presiona Alt+Espacio para escribirle órdenes, pegar imágenes o delegarle tareas del negocio.
          </p>
        </div>
      </div>

      <Section title="Trabajador Digital Nubi" description="Activa o desactiva al instante el asistente inteligente sin afectar tus datos.">
        <Row title="Asistente y trabajador digital" description="Si lo apagas, vuelve a ser solo el botón clásico de soporte." htmlFor="m-arm">
          <Switch
            id="m-arm"
            checked={settings.armEnabled !== false && !rolledBack}
            disabled={!settings.visible}
            onCheckedChange={(v) => {
              setNubiArmRolledBack(!v);
              setRolledBack(!v);
              void save({ armEnabled: v }, v ? "Asistente Nubi activado" : "Modo clásico restaurado");
            }}
          />
        </Row>
        <Row title="Ejecución directa al dar orden" description="Al enviar una instrucción escrita, Nubi registra ventas, gastos, cambios de precio o imágenes de una vez (salvo eliminaciones)." htmlFor="m-arm-autoexec">
          <Switch
            id="m-arm-autoexec"
            checked={settings.armAutoExecute !== false}
            disabled={!settings.visible || settings.armEnabled === false || rolledBack}
            onCheckedChange={(v) => save({ armAutoExecute: v }, v ? "Ejecución directa activada" : "Pedirá confirmación antes de ejecutar")}
          />
        </Row>
        <Row title="Búsqueda autónoma en internet" description="Nubi decide cuándo buscar en internet en tiempo real (tendencias, precios, imágenes o ideas para tu negocio)." htmlFor="m-arm-web">
          <Switch
            id="m-arm-web"
            checked={settings.armWebSearch !== false}
            disabled={!settings.visible || settings.armEnabled === false || rolledBack}
            onCheckedChange={(v) => save({ armWebSearch: v }, v ? "Búsqueda en internet activada" : "Solo datos locales del negocio")}
          />
        </Row>
        <Row title="Contabilidad autónoma al día" description="Cada 15 min concilia en segundo plano ventas sin asiento contable y sincroniza la tasa BCV sin interrumpir al cajero." htmlFor="m-arm-accounting">
          <Switch
            id="m-arm-accounting"
            checked={settings.armAutoAccounting !== false}
            disabled={!settings.visible || settings.armEnabled === false || rolledBack}
            onCheckedChange={(v) => save({ armAutoAccounting: v }, v ? "Conciliación contable autónoma activada" : "Contabilidad autónoma pausada")}
          />
        </Row>
        <Row title="CRM y cobranza autónoma por WhatsApp" description="Hace seguimiento a deudas vencidas en horario laboral (8 a. m.–8 p. m.) y prepara mensajes listos para enviar en 1 clic." htmlFor="m-arm-wacrm">
          <Switch
            id="m-arm-wacrm"
            checked={settings.armAutoWhatsappCrm !== false}
            disabled={!settings.visible || settings.armEnabled === false || rolledBack}
            onCheckedChange={(v) => save({ armAutoWhatsappCrm: v }, v ? "CRM autónomo de WhatsApp activado" : "CRM autónomo de WhatsApp pausado")}
          />
        </Row>
        {raasUsage && (
          <div className="space-y-3 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">Trabajo hecho por {name} (Mes actual)</p>
                <p className="text-xs text-muted-foreground">
                  Resumen auditado de tareas que {name} ejecutó por tu negocio
                </p>
              </div>
              {raasUsage.workReport && (
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  ~{raasUsage.workReport.estimatedMinutesSaved} min operativos ahorrados
                </span>
              )}
            </div>
            {raasUsage.workReport && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div className="rounded-xl border bg-emerald-500/5 p-2.5">
                  <p className="text-[11px] text-muted-foreground">Tareas totales (hoy)</p>
                  <p className="text-base font-bold tabular-nums text-emerald-600">
                    {raasUsage.workReport.monthTotalTasks}{" "}
                    <span className="text-xs font-normal text-muted-foreground">({raasUsage.workReport.todayTasks} hoy)</span>
                  </p>
                </div>
                <div className="rounded-xl border bg-muted/25 p-2.5">
                  <p className="text-[11px] text-muted-foreground">Ventas procesadas</p>
                  <p className="text-base font-bold tabular-nums">{raasUsage.workReport.sales}</p>
                </div>
                <div className="rounded-xl border bg-muted/25 p-2.5">
                  <p className="text-[11px] text-muted-foreground">Gastos e ingresos</p>
                  <p className="text-base font-bold tabular-nums">{raasUsage.workReport.expensesAndIncome}</p>
                </div>
                <div className="rounded-xl border bg-muted/25 p-2.5">
                  <p className="text-[11px] text-muted-foreground">Productos y compras</p>
                  <p className="text-base font-bold tabular-nums">{raasUsage.workReport.inventoryAndProducts}</p>
                </div>
                <div className="rounded-xl border bg-muted/25 p-2.5">
                  <p className="text-[11px] text-muted-foreground">Clientes y cobros</p>
                  <p className="text-base font-bold tabular-nums">{raasUsage.workReport.clientsAndCredits}</p>
                </div>
                <div className="rounded-xl border bg-muted/25 p-2.5">
                  <p className="text-[11px] text-muted-foreground">BCV / Caja / Soporte</p>
                  <p className="text-base font-bold tabular-nums">
                    {raasUsage.workReport.bcvAndOps + raasUsage.workReport.supportBridges}
                  </p>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl border bg-muted/15 p-2">
                <p className="text-[10px] text-muted-foreground">Consultas IA (mes)</p>
                <p className="text-sm font-semibold tabular-nums">{raasUsage.monthCalls}</p>
              </div>
              <div className="rounded-xl border bg-muted/15 p-2">
                <p className="text-[10px] text-muted-foreground">Acciones registradas</p>
                <p className="text-sm font-semibold tabular-nums">{raasUsage.monthActionsConfirmed}</p>
              </div>
              <div className="rounded-xl border bg-muted/15 p-2">
                <p className="text-[10px] text-muted-foreground">Audios (caché $0)</p>
                <p className="text-sm font-semibold tabular-nums">
                  {raasUsage.monthTtsCalls} <span className="text-[11px] font-normal text-muted-foreground">({raasUsage.monthTtsCachedHits})</span>
                </p>
              </div>
              <div className="rounded-xl border bg-muted/15 p-2">
                <p className="text-[10px] text-muted-foreground">Costo IA real</p>
                <p className="text-sm font-semibold tabular-nums text-primary">${raasUsage.monthCostUsd.toFixed(4)}</p>
              </div>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold">Trabajador Digital Autónomo (Segundo plano · sin interrumpir caja)</p>
                  <p className="text-[11px] text-muted-foreground">
                    {raasUsage.worker?.lastRunAt
                      ? `Última rutina: ${new Date(raasUsage.worker.lastRunAt).toLocaleString("es-VE")}`
                      : "Corre automáticamente cada 15 minutos en el servidor"}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={runningWorker || settings.armEnabled === false || rolledBack}
                  onClick={() => void runWorkerNow()}
                >
                  {runningWorker ? <IconLoader2 size={14} className="animate-spin" /> : <IconSparkles size={14} />}
                  {runningWorker ? "Ejecutando..." : "Ejecutar rutina ahora"}
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border bg-background/60 p-2">
                  <p className="text-[10px] text-muted-foreground">Asientos conciliados</p>
                  <p className="text-sm font-semibold tabular-nums">{raasUsage.worker?.reconciledTotal ?? 0}</p>
                </div>
                <div className="rounded-lg border bg-background/60 p-2">
                  <p className="text-[10px] text-muted-foreground">Tasas BCV sincronizadas</p>
                  <p className="text-sm font-semibold tabular-nums">{raasUsage.worker?.bcvSyncedTotal ?? 0}</p>
                </div>
                <div className="rounded-lg border bg-background/60 p-2">
                  <p className="text-[10px] text-muted-foreground">Cobros WhatsApp</p>
                  <p className="text-sm font-semibold tabular-nums">{raasUsage.worker?.crmSentTotal ?? 0}</p>
                </div>
                <div className="rounded-lg border bg-background/60 p-2">
                  <p className="text-[10px] text-muted-foreground">Borradores en cola</p>
                  <p className="text-sm font-semibold tabular-nums">{raasUsage.worker?.pendingDrafts?.length ?? 0}</p>
                </div>
              </div>
              {raasUsage.worker?.pendingDrafts && raasUsage.worker.pendingDrafts.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Mensajes preparados (WhatsApp desconectado · listos para copiar/enviar):
                  </p>
                  <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                    {raasUsage.worker.pendingDrafts.slice(0, 5).map((d) => (
                      <div key={d.clientId} className="rounded-lg border bg-background/80 px-2.5 py-2 text-[11px] space-y-1.5">
                        <div className="flex items-center justify-between gap-2 font-medium">
                          <span>{d.clientName} ({d.phone || "sin tel."})</span>
                          <span className="tabular-nums text-amber-600">${Number(d.debtUsd || 0).toFixed(2)}</span>
                        </div>
                        <p className="line-clamp-2 text-muted-foreground">{d.message}</p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 px-2 text-[11px] text-emerald-700 dark:text-emerald-400"
                            onClick={() => openWaDirectChat(d.phone, d.message)}
                          >
                            <IconBrandWhatsapp size={12} />
                            Enviar WhatsApp
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[11px]"
                            onClick={() => {
                              void navigator.clipboard?.writeText(d.message);
                              toast.success("Mensaje copiado");
                            }}
                          >
                            <IconCopy size={12} />
                            Copiar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[11px] text-emerald-600"
                            onClick={async () => {
                              const res = await apiFetch("/ai-agent/worker/resolve-draft", {
                                method: "POST",
                                body: JSON.stringify({ clientId: d.clientId, outcome: "sent" }),
                              });
                              if (res.ok) {
                                await loadRaasUsage();
                                window.dispatchEvent(new Event("nubi-worker:updated"));
                                toast.success("Marcado como enviado");
                              }
                            }}
                          >
                            <IconCheck size={12} />
                            Marcar enviado
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </Section>

      <Section title="En tu pantalla">
        <Row title={`Mostrar a ${name}`} description="Si lo apagas, el chat de soporte vuelve a ser una pestaña en el borde." htmlFor="m-visible">
          <Switch id="m-visible" checked={settings.visible} onCheckedChange={(v) => save({ visible: v })} />
        </Row>
        <Row title="Que pasee por la pantalla" description="Puedes dejarlo en cualquier parte de la página (se achica entre tarjetas y salta por encima). Apagado, siempre vuelve al marco de la pantalla." htmlFor="m-roam">
          <Switch id="m-roam" checked={settings.roam} disabled={!settings.visible} onCheckedChange={(v) => save({ roam: v })} />
        </Row>
      </Section>

      <Section title="Ideas sobre tu negocio" description={`${name} mira tus ventas, gastos, inventario y clientes, y te avisa con un bombillo. Si es importante y no lo abres, te lo dice solo.`}>
        <Row title="Tener ideas" htmlFor="m-ideas">
          <Switch id="m-ideas" checked={settings.ideas} disabled={!settings.visible} onCheckedChange={(v) => save({ ideas: v })} />
        </Row>
        <Row title="Frecuencia" description="Cada cuánto puede prenderse el bombillo." htmlFor="m-frequency">
          <Choice id="m-frequency" value={settings.frequency} onChange={(v) => save({ frequency: v as MascotSettings["frequency"] })} options={[
            { value: "few", label: "Pocas (cada 4 h)" },
            { value: "normal", label: "Normal (hora y media)" },
            { value: "many", label: "Muchas (media hora)" },
          ]} />
        </Row>
      </Section>

      <Section title="Personalidad" description="Cómo te habla. No cambia lo que sabe, solo su forma de decirlo.">
        <Row title="Estilo y tono principales" htmlFor="m-tone">
          <Choice id="m-tone" value={settings.tone} onChange={(v) => save({ tone: v as MascotSettings["tone"] })} options={[
            { value: "default", label: "Predeterminado" },
            { value: "professional", label: "Profesional" },
            { value: "friendly", label: "Amigable" },
            { value: "direct", label: "Directo" },
            { value: "playful", label: "Divertido" },
          ]} />
        </Row>
        <Row title="Calidez" htmlFor="m-warmth"><Choice id="m-warmth" value={settings.warmth} options={LEVELS} onChange={(v) => save({ warmth: v as MascotSettings["warmth"] })} /></Row>
        <Row title="Entusiasmo" htmlFor="m-enthusiasm"><Choice id="m-enthusiasm" value={settings.enthusiasm} options={LEVELS} onChange={(v) => save({ enthusiasm: v as MascotSettings["enthusiasm"] })} /></Row>
        <Row title="Emoji" htmlFor="m-emoji"><Choice id="m-emoji" value={settings.emoji} options={LEVELS} onChange={(v) => save({ emoji: v as MascotSettings["emoji"] })} /></Row>
        <Row title="Largo de las respuestas" htmlFor="m-length">
          <Choice id="m-length" value={settings.length} onChange={(v) => save({ length: v as MascotSettings["length"] })} options={[
            { value: "short", label: "Breve" },
            { value: "default", label: "Predeterminado" },
            { value: "detailed", label: "Detallado" },
          ]} />
        </Row>
      </Section>

      <Section title="Instrucciones personalizadas" description={`Dale a ${name} contexto que siempre tenga presente.`}>
        <div className="space-y-4 px-5 py-4">
          <div className="space-y-1.5">
            <label htmlFor="m-name" className="text-sm font-medium">Nombre</label>
            <Input id="m-name" value={texts.name} maxLength={24} onChange={(e) => setTexts((t) => ({ ...t, name: e.target.value }))} className="max-w-xs" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="m-about" className="text-sm font-medium">Sobre ti y tu negocio</label>
            <textarea id="m-about" rows={3} maxLength={1500} value={texts.aboutMe} onChange={(e) => setTexts((t) => ({ ...t, aboutMe: e.target.value }))} placeholder="Ej.: Tengo una ferretería en Valencia, abrimos de lunes a sábado, mi meta es vender $10.000 al mes." className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="m-instructions" className="text-sm font-medium">¿Cómo quieres que te hable?</label>
            <textarea id="m-instructions" rows={3} maxLength={1500} value={texts.instructions} onChange={(e) => setTexts((t) => ({ ...t, instructions: e.target.value }))} placeholder="Ej.: Avísame siempre que un producto se esté agotando. No me hables de clientes, eso lo lleva mi socio." className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
          </div>
          <div className="flex justify-end">
            <Button onClick={saveTexts} disabled={!textsChanged || savingTexts}>{savingTexts && <IconLoader2 size={16} className="animate-spin" />} Guardar</Button>
          </div>
        </div>
      </Section>

      <Section title="Memoria" description={`${name} puede recordar lo que le cuentas en sus conversaciones para ayudarte mejor.`}>
        <Row title="Habilitar memoria" description="Recuerda datos útiles que le das al responderle (no tus contraseñas ni datos de pago)." htmlFor="m-memory">
          <Switch id="m-memory" checked={settings.memory} onCheckedChange={(v) => save({ memory: v })} />
        </Row>
        <div className="px-5 py-4">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium"><IconBrain size={16} className="text-primary" /> Lo que recuerda</p>
          {memory === null ? (
            <IconLoader2 size={16} className="animate-spin text-muted-foreground" />
          ) : memory.length ? (
            <ul className="space-y-1.5">
              {memory.map((m, i) => <li key={i} className="rounded-lg bg-muted/50 px-3 py-1.5 text-sm">{m}</li>)}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Todavía nada. Respóndele a sus ideas y irá aprendiendo de tu negocio.</p>
          )}
          <div className="mt-3 flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setConfirmClear(true)} className={cn("text-destructive")}>
              <IconTrash size={15} /> Borrar memoria y conversaciones
            </Button>
          </div>
        </div>
      </Section>

      <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground"><IconSparkles size={14} /> {name} usa inteligencia artificial. Revisa las cifras importantes antes de decidir.</p>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Borrar la memoria de {name}?</AlertDialogTitle>
            <AlertDialogDescription>Olvidará lo que le contaste y sus ideas anteriores. Tus datos del negocio no se tocan.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={clearMemory}>Borrar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
