import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SyncroAdminService, BUSINESS_STATUSES, PLANS } from './syncro-admin.service';
import { BusinessModulesService, type ModuleAction } from '../business-modules/business-modules.service';
import { ModuleRequestsService } from '../business-modules/module-requests.service';
import { FinanceNubiAi, type AiCallUsage } from './finance-nubi-ai';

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
    };

const VALID_MODULE_ACTIONS = new Set<ModuleAction>(['ACTIVATE', 'TRIAL', 'EXTEND_TRIAL', 'PAUSE', 'REMOVE']);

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
  ) {}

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
    }
  }

  async runTool(
    name: string,
    args: Record<string, any>,
    ctx: { scope: string; userId: string; allowOps: boolean },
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
