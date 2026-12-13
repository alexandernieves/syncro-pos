import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SyncroAdminService, BUSINESS_STATUSES, PLANS } from './syncro-admin.service';
import { BusinessModulesService, type ModuleAction } from '../business-modules/business-modules.service';
import { ModuleRequestsService } from '../business-modules/module-requests.service';
import { FinanceNubiAi, type AiCallUsage } from './finance-nubi-ai';
import { FinanceGoogleCalendarService } from './finance-google-calendar.service';
import { renderCardImagePng, renderExecutivePdf, renderSvgImagePng } from './finance-nubi-media';
import { ChatGateway } from '../chat/chat.gateway';
import { StorefrontService } from '../storefront/storefront.service';

export type PendingTelegramMedia = {
  kind: 'photo' | 'document';
  buffer: Buffer;
  filename: string;
  mimeType: string;
  caption?: string;
};

export type NubiReminder = {
  id: string;
  title: string;
  dueAt: string; // ISO UTC
  dueLabel: string; // e.g. 2026-12-13 15:30 VET
  repeat: 'none' | 'daily' | 'weekly';
  escalateVoice: boolean;
  escalateMinutes: number;
  status: 'pending' | 'notified' | 'escalated' | 'done';
  notifiedAt?: string | null;
  escalatedAt?: string | null;
  createdAt: string;
};

export function caracasToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function formatCaracasLabel(dateStr: string, timeStr: string): string {
  return `${dateStr} ${timeStr} VET`;
}

export function caracasIsoFromParts(dateInput?: string, timeInput?: string): { dueAt: string; dueLabel: string; date: string; time: string } {
  const date = typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())
    ? dateInput.trim()
    : caracasToday();
  const timeMatch = typeof timeInput === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(timeInput.trim()) : null;
  if (!timeMatch) throw new BadRequestException('Indica la hora en formato HH:mm (ej. 15:30).');
  const hh = Number(timeMatch[1]);
  const mm = Number(timeMatch[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) throw new BadRequestException('Hora inválida.');
  const time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const iso = new Date(`${date}T${time}:00-04:00`).toISOString();
  return { dueAt: iso, dueLabel: formatCaracasLabel(date, time), date, time };
}

export function shiftReminderDateTime(isoUtc: string, addDays: number): { dueAt: string; dueLabel: string } {
  const nextMs = Date.parse(isoUtc) + addDays * 86_400_000;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(nextMs));
  const p = (t: string) => parts.find(x => x.type === t)?.value ?? '00';
  const date = `${p('year')}-${p('month')}-${p('day')}`;
  const time = `${p('hour')}:${p('minute')}`;
  return { dueAt: new Date(nextMs).toISOString(), dueLabel: formatCaracasLabel(date, time) };
}

export type SyncroOpsAction =
  | { kind: 'suspend_business'; businessId: string; businessName: string; reason: string }
  | { kind: 'activate_business'; businessId: string; businessName: string }
  | { kind: 'trial_business'; businessId: string; businessName: string }
  | {
      kind: 'register_subscription_payment';
      businessId: string;
      businessName: string;
      amountUsd: number;
      months: number;
      method?: string;
      reference?: string;
      note?: string;
    }
  | {
      kind: 'update_business_subscription';
      businessId: string;
      businessName: string;
      subscription?: 'BASIC' | 'PRO' | 'ENTERPRISE';
      monthlyFee?: number | null;
      subscriptionEndsAt?: string | null;
      adminNotes?: string | null;
    }
  | {
      kind: 'apply_business_module';
      businessId: string;
      businessName: string;
      moduleCode: string;
      action: ModuleAction;
      days?: number;
      message?: string;
    }
  | {
      kind: 'reply_support_chat';
      businessId: string;
      businessName: string;
      message: string;
    }
  | {
      kind: 'update_shop_order';
      orderId: string;
      orderCode: string;
      businessId: string;
      businessName: string;
      action: 'APPROVE' | 'REJECT' | 'EN_CAMINO' | 'ENTREGADO' | 'CANCEL';
      paymentMethod?: string;
      reason?: string;
    };

const VALID_MODULE_ACTIONS = new Set<ModuleAction>(['ACTIVATE', 'TRIAL', 'EXTEND_TRIAL', 'PAUSE', 'REMOVE']);
const VALID_SHOP_ACTIONS = new Set(['APPROVE', 'REJECT', 'EN_CAMINO', 'ENTREGADO', 'CANCEL']);

function assertPublicHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new BadRequestException('URL inválida');
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new BadRequestException('URL mal formada');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException('Solo se permiten URLs http/https');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host === '0.0.0.0' ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    host === '::1'
  ) {
    throw new BadRequestException('URL privada o local no permitida');
  }
  return parsed.toString();
}

export function validateOpsActions(raw: unknown): SyncroOpsAction[] {
  if (!Array.isArray(raw)) return [];
  const out: SyncroOpsAction[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, any>;
    const businessId = typeof a.businessId === 'string' ? a.businessId.trim() : '';
    const businessName = typeof a.businessName === 'string' && a.businessName.trim() ? a.businessName.trim().slice(0, 100) : businessId;
    if (!businessId) throw new BadRequestException('Falta el ID del negocio en la acción operativa');

    switch (a.kind) {
      case 'suspend_business':
        out.push({
          kind: 'suspend_business',
          businessId,
          businessName,
          reason: typeof a.reason === 'string' && a.reason.trim() ? a.reason.trim().slice(0, 160) : 'Suscripción pendiente',
        });
        break;
      case 'activate_business':
        out.push({ kind: 'activate_business', businessId, businessName });
        break;
      case 'trial_business':
        out.push({ kind: 'trial_business', businessId, businessName });
        break;
      case 'register_subscription_payment': {
        const amountUsd = Number(a.amountUsd);
        const months = Math.max(1, Math.min(36, Math.round(Number(a.months) || 1)));
        if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
          throw new BadRequestException('El monto del pago debe ser mayor a 0 USD');
        }
        out.push({
          kind: 'register_subscription_payment',
          businessId,
          businessName,
          amountUsd,
          months,
          ...(typeof a.method === 'string' && a.method.trim() ? { method: a.method.trim().slice(0, 60) } : {}),
          ...(typeof a.reference === 'string' && a.reference.trim() ? { reference: a.reference.trim().slice(0, 80) } : {}),
          ...(typeof a.note === 'string' && a.note.trim() ? { note: a.note.trim().slice(0, 160) } : {}),
        });
        break;
      }
      case 'update_business_subscription': {
        const sub = typeof a.subscription === 'string' ? a.subscription.toUpperCase() : undefined;
        if (sub && !PLANS.includes(sub as any)) throw new BadRequestException(`Plan inválido: ${sub}`);
        out.push({
          kind: 'update_business_subscription',
          businessId,
          businessName,
          ...(sub ? { subscription: sub as 'BASIC' | 'PRO' | 'ENTERPRISE' } : {}),
          ...(a.monthlyFee !== undefined ? { monthlyFee: a.monthlyFee === null ? null : Number(a.monthlyFee) } : {}),
          ...(a.subscriptionEndsAt !== undefined ? { subscriptionEndsAt: a.subscriptionEndsAt ? String(a.subscriptionEndsAt) : null } : {}),
          ...(a.adminNotes !== undefined ? { adminNotes: a.adminNotes ? String(a.adminNotes).slice(0, 500) : null } : {}),
        });
        break;
      }
      case 'apply_business_module': {
        const action = String(a.action ?? '').toUpperCase() as ModuleAction;
        const moduleCode = typeof a.moduleCode === 'string' ? a.moduleCode.trim() : '';
        if (!moduleCode || !VALID_MODULE_ACTIONS.has(action)) {
          throw new BadRequestException('Módulo o acción inválida');
        }
        out.push({
          kind: 'apply_business_module',
          businessId,
          businessName,
          moduleCode,
          action,
          ...(a.days ? { days: Number(a.days) } : {}),
          ...(typeof a.message === 'string' && a.message.trim() ? { message: a.message.trim().slice(0, 250) } : {}),
        });
        break;
      }
      case 'reply_support_chat': {
        const message = typeof a.message === 'string' ? a.message.trim().slice(0, 2000) : '';
        if (!message) throw new BadRequestException('Escribe el mensaje que quieres responder en Soporte.');
        out.push({ kind: 'reply_support_chat', businessId, businessName, message });
        break;
      }
      case 'update_shop_order': {
        const orderId = typeof a.orderId === 'string' ? a.orderId.trim() : '';
        const orderCode = typeof a.orderCode === 'string' && a.orderCode.trim() ? a.orderCode.trim().slice(0, 40) : orderId.slice(0, 8);
        const action = String(a.action ?? '').toUpperCase() as 'APPROVE' | 'REJECT' | 'EN_CAMINO' | 'ENTREGADO' | 'CANCEL';
        if (!orderId || !VALID_SHOP_ACTIONS.has(action)) {
          throw new BadRequestException('Pedido o acción de Syncro Shop inválida.');
        }
        out.push({
          kind: 'update_shop_order',
          orderId,
          orderCode,
          businessId,
          businessName,
          action,
          ...(typeof a.paymentMethod === 'string' && a.paymentMethod.trim() ? { paymentMethod: a.paymentMethod.trim().toUpperCase() } : {}),
          ...(typeof a.reason === 'string' && a.reason.trim() ? { reason: a.reason.trim().slice(0, 300) } : {}),
        });
        break;
      }
      default:
        throw new BadRequestException(`Acción operativa no reconocida: ${String(a.kind)}`);
    }
  }
  return out;
}

export function describeOpsAction(a: SyncroOpsAction): string {
  switch (a.kind) {
    case 'suspend_business':
      return `⛔ Suspender negocio *${a.businessName}* (Motivo: ${a.reason})`;
    case 'activate_business':
      return `✅ Activar negocio *${a.businessName}*`;
    case 'trial_business':
      return `🕒 Pasar *${a.businessName}* a período de prueba`;
    case 'register_subscription_payment':
      return `💳 Registrar pago de suscripción a *${a.businessName}*: $${a.amountUsd.toFixed(2)} USD (${a.months} ${a.months === 1 ? 'mes' : 'meses'}${a.method ? ` · ${a.method}` : ''})`;
    case 'update_business_subscription':
      return `📝 Actualizar suscripción de *${a.businessName}*${a.subscription ? ` · Plan ${a.subscription}` : ''}${a.monthlyFee != null ? ` · $${a.monthlyFee}/mes` : ''}`;
    case 'apply_business_module':
      return `🧩 Módulo *${a.moduleCode}* en *${a.businessName}*: ${a.action}${a.days ? ` (${a.days} días)` : ''}`;
    case 'reply_support_chat':
      return `💬 Responder en Soporte a *${a.businessName}*: "${a.message.slice(0, 120)}${a.message.length > 120 ? '…' : ''}"`;
    case 'update_shop_order':
      return `🛒 Pedido Shop *#${a.orderCode}* (${a.businessName}): ${a.action}${a.paymentMethod ? ` · ${a.paymentMethod}` : ''}${a.reason ? ` (${a.reason})` : ''}`;
  }
}

@Injectable()
export class FinanceNubiOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admin: SyncroAdminService,
    private readonly modules: BusinessModulesService,
    private readonly requests: ModuleRequestsService,
    private readonly ai: FinanceNubiAi,
    private readonly gcal: FinanceGoogleCalendarService,
    private readonly chatGateway: ChatGateway,
    private readonly storefront: StorefrontService,
  ) {}

  async getAnomaliesReport(): Promise<string[]> {
    const now = Date.now();
    const twoHoursAgo = new Date(now - 2 * 3_600_000);
    const dayAgo = new Date(now - 24 * 3_600_000);
    const twoDaysAgo = new Date(now - 48 * 3_600_000);
    const d7 = new Date(now - 7 * 86_400_000);
    const d28 = new Date(now - 28 * 86_400_000);

    const [staleSupport, paidStillSuspended, recentSales] = await Promise.all([
      this.prisma.message.findMany({
        where: {
          isRead: false,
          createdAt: { lt: twoHoursAgo, gt: dayAgo },
          sender: { role: { not: 'syncropos' } },
        },
        take: 6,
        orderBy: { createdAt: 'asc' },
        select: {
          text: true,
          conversation: { select: { business: { select: { name: true } } } },
        },
      }).catch(() => []),
      this.prisma.subscriptionPayment.findMany({
        where: {
          createdAt: { gte: twoDaysAgo },
          business: { status: 'SUSPENDED' },
        },
        take: 5,
        select: {
          amount: true,
          business: { select: { name: true } },
        },
      }).catch(() => []),
      this.prisma.sale.findMany({
        where: { createdAt: { gte: d28 }, branch: { business: { status: 'ACTIVE' } } },
        select: {
          total: true,
          createdAt: true,
          branch: { select: { businessId: true, business: { select: { name: true } } } },
        },
      }).catch(() => []),
    ]);

    const lines: string[] = [];
    if (staleSupport.length) {
      const names = Array.from(new Set(staleSupport.map(s => s.conversation?.business?.name || 'Cliente'))).slice(0, 4);
      lines.push(`• *Soporte sin atender (>2h):* ${staleSupport.length} mensaje(s) de ${names.join(', ')}`);
    }
    if (paidStillSuspended.length) {
      const names = paidStillSuspended.map(p => `${p.business.name} ($${Number(p.amount).toFixed(2)})`).join(', ');
      lines.push(`• *Pagó hace <48h pero sigue SUSPENDIDO:* ${names}`);
    }

    const statsByBiz = new Map<string, { name: string; last7: number; prev21: number }>();
    for (const s of recentSales) {
      const bizId = s.branch?.businessId;
      if (!bizId) continue;
      let rec = statsByBiz.get(bizId);
      if (!rec) {
        rec = { name: s.branch.business?.name || 'Negocio', last7: 0, prev21: 0 };
        statsByBiz.set(bizId, rec);
      }
      if (s.createdAt >= d7) rec.last7 += Number(s.total || 0);
      else rec.prev21 += Number(s.total || 0);
    }
    const drops: string[] = [];
    for (const rec of statsByBiz.values()) {
      const weeklyBaseline = rec.prev21 / 3;
      if (weeklyBaseline >= 100 && rec.last7 < weeklyBaseline * 0.35) {
        const pctDrop = Math.round((1 - rec.last7 / weeklyBaseline) * 100);
        drops.push(`${rec.name} (-${pctDrop}%)`);
      }
    }
    if (drops.length) {
      lines.push(`• *Caída fuerte de ventas (7d vs promedio):* ${drops.slice(0, 4).join(', ')}`);
    }

    return lines;
  }

  async getMorningOpsBriefing(): Promise<string[]> {
    const [allBusinesses, unreadCount, pendingReqs] = await Promise.all([
      this.admin.getAllBusinesses().catch(() => [] as Awaited<ReturnType<SyncroAdminService['getAllBusinesses']>>),
      this.prisma.message.count({ where: { isRead: false, sender: { role: { not: 'syncropos' } } } }).catch(() => 0),
      this.requests.all('REQUESTED').catch(() => []),
    ]);
    const now = Date.now();
    const soon = now + 3 * 86_400_000;
    const inactiveLimit = now - 7 * 86_400_000;

    const overdue = allBusinesses.filter(
      b => b.status !== 'SUSPENDED' && b.subscriptionEndsAt && new Date(b.subscriptionEndsAt).getTime() < now,
    );
    const expiringSoon = allBusinesses.filter(
      b => b.status === 'ACTIVE' && b.subscriptionEndsAt && new Date(b.subscriptionEndsAt).getTime() >= now && new Date(b.subscriptionEndsAt).getTime() <= soon,
    );
    const inactive = allBusinesses.filter(
      b => b.status === 'ACTIVE' && (!b.lastActivityAt || new Date(b.lastActivityAt).getTime() < inactiveLimit),
    );

    const lines: string[] = [];
    if (overdue.length) {
      lines.push(`• *Suscripciones vencidas (${overdue.length}):* ${overdue.slice(0, 4).map(b => b.name).join(', ')}`);
    }
    if (expiringSoon.length) {
      lines.push(`• *Por vencer en ≤3 días (${expiringSoon.length}):* ${expiringSoon.slice(0, 4).map(b => b.name).join(', ')}`);
    }
    if (inactive.length) {
      lines.push(`• *Activos sin ventas 7d (${inactive.length}):* ${inactive.slice(0, 3).map(b => b.name).join(', ')}`);
    }
    if (unreadCount > 0) {
      lines.push(`• *Soporte sin leer:* ${unreadCount} ${unreadCount === 1 ? 'mensaje pendiente' : 'mensajes pendientes'}`);
    }
    const reqCount = Array.isArray(pendingReqs) ? pendingReqs.length : 0;
    if (reqCount > 0) {
      lines.push(`• *Solicitudes de módulos:* ${reqCount} pendientes`);
    }
    return lines;
  }

  async executeOpsAction(a: SyncroOpsAction, adminId: string): Promise<string> {
    switch (a.kind) {
      case 'suspend_business':
        await this.admin.updateBusinessStatus(a.businessId, 'SUSPENDED', a.reason, adminId);
        return `${a.businessName} suspendido (${a.reason})`;
      case 'activate_business':
        await this.admin.updateBusinessStatus(a.businessId, 'ACTIVE', undefined, adminId);
        return `${a.businessName} activado`;
      case 'trial_business':
        await this.admin.updateBusinessStatus(a.businessId, 'TRIAL', undefined, adminId);
        return `${a.businessName} pasado a prueba`;
      case 'register_subscription_payment':
        await this.admin.registerPayment(
          a.businessId,
          { amount: a.amountUsd, months: a.months, method: a.method, reference: a.reference, note: a.note },
          adminId,
        );
        return `Pago de $${a.amountUsd.toFixed(2)} (${a.months}m) registrado para ${a.businessName}`;
      case 'update_business_subscription':
        await this.admin.updateBusiness(
          a.businessId,
          {
            subscription: a.subscription,
            monthlyFee: a.monthlyFee,
            subscriptionEndsAt: a.subscriptionEndsAt,
            adminNotes: a.adminNotes,
          },
          adminId,
        );
        return `Suscripción actualizada para ${a.businessName}`;
      case 'apply_business_module':
        await this.modules.apply(
          a.businessId,
          a.moduleCode,
          a.action,
          { days: a.days, notify: true, message: a.message },
          adminId,
        );
        return `Módulo ${a.moduleCode} (${a.action}) aplicado en ${a.businessName}`;
      case 'reply_support_chat':
        await this.chatGateway.notifyBusiness(a.businessId, adminId, a.message);
        return `Respuesta enviada al chat de soporte de ${a.businessName}`;
      case 'update_shop_order':
        if (a.action === 'APPROVE') {
          await this.storefront.approveOrder(a.businessId, a.orderId, adminId, a.paymentMethod || 'TRANSFER');
          return `Pedido Shop #${a.orderCode} aprobado (venta registrada)`;
        }
        if (a.action === 'REJECT') {
          await this.storefront.rejectOrder(a.businessId, a.orderId, adminId, a.reason || 'Pedido rechazado desde administración');
          return `Pedido Shop #${a.orderCode} rechazado`;
        }
        if (a.action === 'CANCEL') {
          await this.storefront.cancelOrder(a.businessId, a.orderId, adminId, a.reason || 'Cancelado desde Syncro Central');
          return `Pedido Shop #${a.orderCode} cancelado`;
        }
        await this.storefront.advanceOrder(a.businessId, a.orderId, adminId, a.action);
        return `Pedido Shop #${a.orderCode} actualizado a ${a.action}`;
    }
  }

  async runTool(
    name: string,
    args: Record<string, any>,
    ctx: { scope: string; userId: string; allowOps: boolean; mediaQueue?: PendingTelegramMedia[] },
  ): Promise<{ result: unknown; usage?: AiCallUsage }> {
    if (name === 'web_search') {
      const query = typeof args?.query === 'string' ? args.query.trim() : '';
      if (!query) return { result: { error: 'Falta la consulta de búsqueda (query).' } };
      const res = await this.ai.webSearch(query);
      return { result: { answer: res.answer, sources: res.sources }, usage: res.usage };
    }

    if (name === 'read_webpage') {
      const safeUrl = assertPublicHttpUrl(args?.url);
      const res = await this.ai.readWebpage(safeUrl);
      return { result: { url: safeUrl, content: res.content }, usage: res.usage };
    }

    if (name === 'gmail_search') {
      const query = typeof args?.query === 'string' ? args.query.trim() : '';
      const limit = Math.max(1, Math.min(20, Number(args?.limit) || 8));
      const emails = await this.gcal.searchEmails(ctx.userId, query, limit);
      return { result: { count: emails.length, emails } };
    }

    if (name === 'gmail_read') {
      const messageId = typeof args?.messageId === 'string' ? args.messageId.trim() : '';
      if (!messageId) return { result: { error: 'Falta el messageId del correo.' } };
      const detail = await this.gcal.readEmail(ctx.userId, messageId);
      return { result: detail };
    }

    if (name === 'gmail_read_attachment') {
      const messageId = typeof args?.messageId === 'string' ? args.messageId.trim() : '';
      const attachmentId = typeof args?.attachmentId === 'string' ? args.attachmentId.trim() : '';
      if (!messageId || !attachmentId) return { result: { error: 'Faltan messageId y attachmentId.' } };
      const mimeType = typeof args?.mimeType === 'string' && args.mimeType.trim() ? args.mimeType.trim() : 'application/pdf';
      const instruction = typeof args?.instruction === 'string' ? args.instruction : undefined;
      const att = await this.gcal.getEmailAttachment(ctx.userId, messageId, attachmentId);
      if (att.base64.length > 7_000_000) {
        return { result: { error: 'El adjunto supera ~5 MB; no se pudo procesar.' } };
      }
      const analyzed = await this.ai.analyzeAttachment(att.base64, mimeType, instruction);
      return { result: { messageId, attachmentId, mimeType, analysis: analyzed.analysis }, usage: analyzed.usage };
    }

    if (name === 'gsheets_create') {
      const title = typeof args?.title === 'string' ? args.title.trim() : 'Reporte Syncro';
      const sheetTitle = typeof args?.sheetTitle === 'string' ? args.sheetTitle.trim() : 'Datos';
      const headers = Array.isArray(args?.headers) ? args.headers.map((h: any) => String(h ?? '')) : [];
      const rows = Array.isArray(args?.rows)
        ? args.rows.map((r: any) => (Array.isArray(r) ? r.map((c: any) => (typeof c === 'number' || typeof c === 'boolean' ? c : String(c ?? ''))) : [String(r ?? '')]))
        : [];
      const created = await this.gcal.createSpreadsheet(ctx.userId, { title, sheetTitle, headers, rows });
      return { result: created };
    }

    if (name === 'gsheets_read') {
      const spreadsheetId = typeof args?.spreadsheetId === 'string' ? args.spreadsheetId.trim() : '';
      const range = typeof args?.range === 'string' && args.range.trim() ? args.range.trim() : 'A1:Z50';
      const data = await this.gcal.readSpreadsheet(ctx.userId, spreadsheetId, range);
      return { result: data };
    }

    if (name === 'gsheets_append') {
      const spreadsheetId = typeof args?.spreadsheetId === 'string' ? args.spreadsheetId.trim() : '';
      const range = typeof args?.range === 'string' && args.range.trim() ? args.range.trim() : 'A1';
      const rows = Array.isArray(args?.rows)
        ? args.rows.map((r: any) => (Array.isArray(r) ? r.map((c: any) => (typeof c === 'number' || typeof c === 'boolean' ? c : String(c ?? ''))) : [String(r ?? '')]))
        : [];
      const res = await this.gcal.appendSpreadsheetRows(ctx.userId, spreadsheetId, rows, range);
      return { result: res };
    }

    if (name === 'nubi_render_image') {
      const caption = typeof args?.caption === 'string' ? args.caption.trim().slice(0, 900) : undefined;
      const svgRaw = typeof args?.svg === 'string' && args.svg.trim().includes('<svg') ? args.svg.trim() : '';
      const pngBuffer = svgRaw
        ? await renderSvgImagePng(svgRaw)
        : await renderCardImagePng({
            title: String(args?.title || 'Resumen Syncro'),
            subtitle: typeof args?.subtitle === 'string' ? args.subtitle : undefined,
            theme: args?.theme === 'orange' || args?.theme === 'emerald' ? args.theme : 'dark',
            metrics: Array.isArray(args?.metrics) ? args.metrics : undefined,
            bars: Array.isArray(args?.bars) ? args.bars : undefined,
            highlights: Array.isArray(args?.highlights) ? args.highlights : undefined,
            footer: typeof args?.footer === 'string' ? args.footer : undefined,
          });
      if (ctx.mediaQueue && ctx.mediaQueue.length < 4) {
        ctx.mediaQueue.push({ kind: 'photo', buffer: pngBuffer, filename: 'nubi-visual.png', mimeType: 'image/png', caption });
      }
      return { result: { rendered: true, queuedForDelivery: Boolean(ctx.mediaQueue), bytes: pngBuffer.length } };
    }

    if (name === 'nubi_generate_ai_image') {
      const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) return { result: { error: 'Falta el prompt visual para generar la imagen.' } };
      const caption = typeof args?.caption === 'string' ? args.caption.trim().slice(0, 900) : undefined;
      const generated = await this.ai.generateAiImage(prompt);
      if (ctx.mediaQueue && ctx.mediaQueue.length < 4) {
        ctx.mediaQueue.push({
          kind: 'photo',
          buffer: generated.buffer,
          filename: 'nubi-imagen.png',
          mimeType: generated.mimeType,
          caption: caption || generated.textNote,
        });
      }
      return { result: { generated: true, queuedForDelivery: Boolean(ctx.mediaQueue), textNote: generated.textNote }, usage: generated.usage };
    }

    if (name === 'nubi_generate_pdf') {
      const rawName = typeof args?.filename === 'string' && args.filename.trim() ? args.filename.trim() : 'documento-syncro.pdf';
      const safeName = `${rawName.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/\.pdf$/i, '')}.pdf`;
      const caption = typeof args?.caption === 'string' ? args.caption.trim().slice(0, 900) : undefined;
      const pdfBuf = renderExecutivePdf({
        docType: args?.docType === 'collection_notice' || args?.docType === 'statement' ? args.docType : 'executive_report',
        title: String(args?.title || 'Documento Syncro'),
        subtitle: typeof args?.subtitle === 'string' ? args.subtitle : undefined,
        recipientName: typeof args?.recipientName === 'string' ? args.recipientName : undefined,
        recipientInfo: typeof args?.recipientInfo === 'string' ? args.recipientInfo : undefined,
        date: typeof args?.date === 'string' ? args.date : caracasToday(),
        summaryMetrics: Array.isArray(args?.summaryMetrics) ? args.summaryMetrics : undefined,
        columns: Array.isArray(args?.columns) ? args.columns.map((c: any) => String(c ?? '')) : undefined,
        rows: Array.isArray(args?.rows) ? args.rows.map((r: any) => (Array.isArray(r) ? r.map((c: any) => String(c ?? '')) : [String(r ?? '')])) : undefined,
        totalLabel: typeof args?.totalLabel === 'string' ? args.totalLabel : undefined,
        totalValue: typeof args?.totalValue === 'string' ? args.totalValue : undefined,
        notes: typeof args?.notes === 'string' ? args.notes : undefined,
      });
      if (ctx.mediaQueue && ctx.mediaQueue.length < 4) {
        ctx.mediaQueue.push({ kind: 'document', buffer: pdfBuf, filename: safeName, mimeType: 'application/pdf', caption });
      }
      return { result: { generated: true, filename: safeName, queuedForDelivery: Boolean(ctx.mediaQueue), bytes: pdfBuf.length } };
    }

    if (name === 'nubi_create_reminder') {
      const title = typeof args?.title === 'string' ? args.title.trim().slice(0, 180) : '';
      if (!title) return { result: { error: 'Falta el título del recordatorio.' } };
      const { dueAt, dueLabel } = caracasIsoFromParts(args?.date, args?.time);
      const repeat: NubiReminder['repeat'] = args?.repeat === 'daily' || args?.repeat === 'weekly' ? args.repeat : 'none';
      const escalateVoice = args?.escalateVoice !== false;
      const escalateMinutes = Math.max(1, Math.min(60, Math.round(Number(args?.escalateMinutes) || 10)));
      const reminder: NubiReminder = {
        id: randomUUID().slice(0, 8),
        title,
        dueAt,
        dueLabel,
        repeat,
        escalateVoice,
        escalateMinutes,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      const personalScope = `personal:${ctx.userId}`;
      const existing = await this.prisma.centralFinancePlan.findUnique({ where: { scope: personalScope } });
      const data = (existing?.data ?? { income: 0, grocery: 0, dining: 0, reserve: 0, payday1: 15, payday2: 31, obligations: [], debts: [] }) as Record<string, any>;
      const list = Array.isArray(data.nubiReminders) ? [...(data.nubiReminders as NubiReminder[])] : [];
      list.push(reminder);
      await this.prisma.centralFinancePlan.upsert({
        where: { scope: personalScope },
        create: { scope: personalScope, data: { ...data, nubiReminders: list.slice(-50) } as Prisma.InputJsonObject },
        update: { data: { ...data, nubiReminders: list.slice(-50) } as Prisma.InputJsonObject },
      });
      return { result: { created: true, reminder } };
    }

    if (name === 'nubi_list_reminders') {
      const personalScope = `personal:${ctx.userId}`;
      const existing = await this.prisma.centralFinancePlan.findUnique({ where: { scope: personalScope } });
      const raw = (existing?.data as Record<string, any> | null)?.nubiReminders;
      const reminders = Array.isArray(raw) ? (raw as NubiReminder[]) : [];
      return { result: { reminders } };
    }

    if (name === 'nubi_update_reminder') {
      const id = typeof args?.id === 'string' ? args.id.trim() : '';
      const action = typeof args?.action === 'string' ? args.action.trim().toLowerCase() : 'done';
      const personalScope = `personal:${ctx.userId}`;
      const existing = await this.prisma.centralFinancePlan.findUnique({ where: { scope: personalScope } });
      const data = (existing?.data ?? {}) as Record<string, any>;
      const list: NubiReminder[] = Array.isArray(data.nubiReminders) ? [...(data.nubiReminders as NubiReminder[])] : [];
      const idx = list.findIndex(r => r.id === id || r.title.toLowerCase().includes(id.toLowerCase()));
      if (idx < 0) return { result: { error: 'No encontré ese recordatorio.' } };
      if (action === 'delete') {
        const [removed] = list.splice(idx, 1);
        await this.prisma.centralFinancePlan.update({
          where: { scope: personalScope },
          data: { data: { ...data, nubiReminders: list } as Prisma.InputJsonObject },
        });
        return { result: { deleted: true, title: removed.title } };
      }
      if (action === 'snooze') {
        const mins = Math.max(5, Math.min(240, Math.round(Number(args?.snoozeMinutes) || 15)));
        const nextMs = Date.now() + mins * 60_000;
        const shifted = shiftReminderDateTime(new Date(nextMs).toISOString(), 0);
        list[idx] = { ...list[idx], dueAt: shifted.dueAt, dueLabel: shifted.dueLabel, status: 'pending', notifiedAt: null, escalatedAt: null };
      } else {
        const cur = list[idx];
        if (cur.repeat === 'daily' || cur.repeat === 'weekly') {
          const next = shiftReminderDateTime(cur.dueAt, cur.repeat === 'daily' ? 1 : 7);
          list[idx] = { ...cur, dueAt: next.dueAt, dueLabel: next.dueLabel, status: 'pending', notifiedAt: null, escalatedAt: null };
        } else {
          list[idx] = { ...cur, status: 'done' };
        }
      }
      await this.prisma.centralFinancePlan.update({
        where: { scope: personalScope },
        data: { data: { ...data, nubiReminders: list } as Prisma.InputJsonObject },
      });
      return { result: { updated: true, reminder: list[idx] } };
    }

    if (name === 'syncro_finance_ledger') {
      const search = typeof args?.search === 'string' ? args.search.trim() : '';
      const limit = Math.max(5, Math.min(60, Number(args?.limit) || 25));
      const admins = (process.env.SYNCRO_FINANCE_ADMIN_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean);
      const canSeeCompany = ctx.scope === 'company' || admins.includes(ctx.userId);
      const requestedScope = typeof args?.workspace === 'string' ? args.workspace.toLowerCase() : '';
      const targetScopes =
        requestedScope === 'company' && canSeeCompany
          ? ['company']
          : requestedScope === 'personal'
            ? [`personal:${ctx.userId}`]
            : canSeeCompany
              ? [`personal:${ctx.userId}`, 'company']
              : [ctx.scope];

      const rows = await this.prisma.centralFinanceEntry.findMany({
        where: {
          scope: { in: targetScopes },
          ...(search
            ? {
                OR: [
                  { description: { contains: search, mode: 'insensitive' } },
                  { debit: { contains: search, mode: 'insensitive' } },
                  { credit: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        take: limit,
        select: {
          scope: true,
          id: true,
          date: true,
          description: true,
          debit: true,
          credit: true,
          cents: true,
          currency: true,
          nativeCents: true,
          toCurrency: true,
          toCents: true,
          smallSpend: true,
          createdAt: true,
        },
      });
      return { result: { scopesChecked: targetScopes, count: rows.length, entries: rows } };
    }

    if (!ctx.allowOps) {
      return { result: { error: 'Las herramientas de administración de Syncro Central solo están disponibles en el espacio Empresa Syncro (company).' } };
    }

    if (name === 'syncro_company_overview') {
      const [stats, subs, openRequests] = await Promise.all([
        this.admin.getGlobalStats(),
        this.admin.getSubscriptions(),
        this.requests.all('REQUESTED').catch(() => []),
      ]);
      return {
        result: {
          stats,
          subscriptionsSummary: subs.summary,
          openModuleRequestsCount: Array.isArray(openRequests) ? openRequests.length : 0,
        },
      };
    }

    if (name === 'syncro_shop_overview') {
      const businessId = typeof args?.businessId === 'string' && args.businessId.trim() ? args.businessId.trim() : undefined;
      const status = typeof args?.status === 'string' && args.status.trim() ? args.status.trim().toUpperCase() : undefined;
      const days = Math.max(1, Math.min(90, Math.round(Number(args?.days) || 30)));
      const limit = Math.max(1, Math.min(40, Math.round(Number(args?.limit) || 15)));
      const since = new Date(Date.now() - days * 86_400_000);

      const [orders, publishedCount, featuredCount, recentProducts] = await Promise.all([
        this.prisma.shopOrder.findMany({
          where: {
            createdAt: { gte: since },
            ...(businessId ? { businessId } : {}),
            ...(status ? { status } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: {
            id: true,
            code: true,
            status: true,
            customerName: true,
            customerPhone: true,
            total: true,
            deliveryMethod: true,
            paymentMethod: true,
            createdAt: true,
            business: { select: { id: true, name: true } },
            items: { select: { productName: true, quantity: true, subtotal: true } },
          },
        }),
        this.prisma.product.count({
          where: { isPublishedOnSyncroShop: true, ...(businessId ? { businessId } : {}) },
        }),
        this.prisma.product.count({
          where: { isPublishedOnSyncroShop: true, isFeaturedOnSyncroShop: true, ...(businessId ? { businessId } : {}) },
        }),
        this.prisma.product.findMany({
          where: { isPublishedOnSyncroShop: true, ...(businessId ? { businessId } : {}) },
          orderBy: { updatedAt: 'desc' },
          take: 15,
          select: {
            id: true,
            name: true,
            isFeaturedOnSyncroShop: true,
            business: { select: { id: true, name: true } },
            variants: { select: { price: true, promoPrice: true }, take: 1 },
          },
        }),
      ]);

      const byStatus: Record<string, { count: number; totalUsd: number }> = {};
      let revenueUsd = 0;
      for (const o of orders) {
        revenueUsd += Number(o.total || 0);
        const st = o.status || 'PENDIENTE';
        if (!byStatus[st]) byStatus[st] = { count: 0, totalUsd: 0 };
        byStatus[st].count += 1;
        byStatus[st].totalUsd = Number((byStatus[st].totalUsd + Number(o.total || 0)).toFixed(2));
      }

      return {
        result: {
          windowDays: days,
          totalOrders: orders.length,
          totalRevenueUsd: Number(revenueUsd.toFixed(2)),
          ordersByStatus: byStatus,
          publishedProductsCount: publishedCount,
          featuredProductsCount: featuredCount,
          recentOrders: orders.slice(0, limit),
          recentPublishedProducts: recentProducts,
        },
      };
    }

    if (name === 'syncro_search_businesses') {
      const query = typeof args?.query === 'string' ? args.query.trim().toLowerCase() : '';
      const status = typeof args?.status === 'string' && BUSINESS_STATUSES.includes(args.status.toUpperCase() as any)
        ? args.status.toUpperCase()
        : undefined;
      const dueFilter = typeof args?.dueFilter === 'string' ? args.dueFilter.toLowerCase() : 'all';
      const limit = Math.max(1, Math.min(50, Number(args?.limit) || 25));

      const all = await this.admin.getAllBusinesses();
      const now = Date.now();
      let filtered = all;

      if (status) {
        filtered = filtered.filter((b) => b.status === status);
      }

      if (query) {
        // Also search across all users belonging to each business (e.g. cashiers/staff emails)
        const matchingUsers = await this.prisma.user.findMany({
          where: {
            businessId: { not: null },
            OR: [
              { email: { contains: query, mode: 'insensitive' } },
              { name: { contains: query, mode: 'insensitive' } },
            ],
          },
          select: { businessId: true },
          take: 50,
        });
        const matchedBusinessIds = new Set(matchingUsers.map((u) => u.businessId!));

        filtered = filtered.filter((b) =>
          matchedBusinessIds.has(b.id) ||
          b.name.toLowerCase().includes(query) ||
          (b.email || '').toLowerCase().includes(query) ||
          (b.ruc || '').toLowerCase().includes(query) ||
          (b.phone || '').toLowerCase().includes(query) ||
          (b.owner?.email || '').toLowerCase().includes(query) ||
          (b.owner?.name || '').toLowerCase().includes(query),
        );
      }

      if (dueFilter === 'overdue') {
        filtered = filtered.filter((b) => b.subscriptionEndsAt && new Date(b.subscriptionEndsAt).getTime() < now);
      } else if (dueFilter === 'expiring_soon') {
        const soon = now + 7 * 86_400_000;
        filtered = filtered.filter((b) => b.subscriptionEndsAt && new Date(b.subscriptionEndsAt).getTime() >= now && new Date(b.subscriptionEndsAt).getTime() <= soon);
      } else if (dueFilter === 'inactive_14d') {
        const d14 = now - 14 * 86_400_000;
        filtered = filtered.filter((b) => !b.lastActivityAt || new Date(b.lastActivityAt).getTime() < d14);
      }

      return {
        result: {
          totalMatched: filtered.length,
          businesses: filtered.slice(0, limit).map((b) => ({
            id: b.id,
            name: b.name,
            status: b.status,
            suspendedReason: b.suspendedReason,
            plan: b.subscription,
            monthlyFeeUsd: b.monthlyFee,
            subscriptionEndsAt: b.subscriptionEndsAt,
            daysLeft: b.subscriptionEndsAt ? Math.ceil((new Date(b.subscriptionEndsAt).getTime() - now) / 86_400_000) : null,
            owner: b.owner,
            email: b.email,
            phone: b.phone,
            lastActivityAt: b.lastActivityAt,
            revenue30d: b.revenue30d,
            counts: b._count,
            modules: b.modules,
          })),
        },
      };
    }

    if (name === 'syncro_business_detail') {
      let businessId = typeof args?.businessId === 'string' ? args.businessId.trim() : '';
      const query = typeof args?.query === 'string' ? args.query.trim() : '';

      if (!businessId && query) {
        const byUser = await this.prisma.user.findFirst({
          where: {
            businessId: { not: null },
            OR: [
              { email: { equals: query, mode: 'insensitive' } },
              { email: { contains: query, mode: 'insensitive' } },
              { name: { contains: query, mode: 'insensitive' } },
            ],
          },
          select: { businessId: true },
        });
        if (byUser?.businessId) {
          businessId = byUser.businessId;
        } else {
          const byBiz = await this.prisma.business.findFirst({
            where: {
              OR: [
                { name: { contains: query, mode: 'insensitive' } },
                { email: { contains: query, mode: 'insensitive' } },
                { ruc: { contains: query, mode: 'insensitive' } },
              ],
            },
            select: { id: true },
          });
          if (byBiz) businessId = byBiz.id;
        }
      }

      if (!businessId) return { result: { error: 'No encontré ningún negocio con ese ID o búsqueda.' } };
      const [detail, modules] = await Promise.all([
        this.admin.getBusiness(businessId),
        this.modules.forBusiness(businessId).catch(() => []),
      ]);
      return { result: { ...detail, catalogModules: modules } };
    }

    if (name === 'syncro_support_inbox') {
      const limit = Math.max(1, Math.min(30, Number(args?.limit) || 15));
      const [unreadMessages, moduleRequests] = await Promise.all([
        this.prisma.message.findMany({
          where: { isRead: false, sender: { role: { not: 'syncropos' } } },
          orderBy: { createdAt: 'desc' },
          take: limit,
          select: {
            id: true,
            text: true,
            type: true,
            createdAt: true,
            sender: { select: { id: true, name: true, email: true, role: true } },
            conversation: {
              select: {
                id: true,
                business: { select: { id: true, name: true, status: true } },
              },
            },
          },
        }),
        this.requests.all(undefined).catch(() => []),
      ]);
      return {
        result: {
          unreadSupportCount: unreadMessages.length,
          unreadMessages,
          moduleRequests: Array.isArray(moduleRequests) ? moduleRequests.slice(0, 15) : [],
        },
      };
    }

    if (name === 'syncro_recent_audit') {
      const res = await this.admin.getAudit({
        businessId: typeof args?.businessId === 'string' ? args.businessId : undefined,
        search: typeof args?.search === 'string' ? args.search : undefined,
        action: typeof args?.action === 'string' ? args.action : undefined,
        pageSize: String(Math.max(5, Math.min(40, Number(args?.limit) || 20))),
      });
      return { result: res };
    }

    return { result: { error: `Herramienta desconocida: ${name}` } };
  }
}
