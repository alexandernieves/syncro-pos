import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { HistoryService } from '../history/history.service';
import { BcvService } from '../settings/bcv.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { AiAgentService } from './ai-agent.service';

type CrmDraft = {
  clientId: string;
  clientName: string;
  phone: string;
  debtUsd: number;
  message: string;
  createdAt: string;
};

type WorkerState = {
  lastRunAt?: string;
  lastAuditDay?: string;
  lastCheckDay?: string;
  lastSummary?: string;
  reconciledTotal?: number;
  crmSentTotal?: number;
  bcvSyncedTotal?: number;
  checksTotal?: number;
  clientCooldowns?: Record<string, string>;
  pendingDrafts?: CrmDraft[];
};

const COOLDOWN_DAYS_MS = 7 * 24 * 3600_000;

function caracasNowParts() {
  const now = new Date();
  const vet = new Date(now.getTime() - 4 * 3600_000);
  return {
    day: vet.toISOString().slice(0, 10),
    hour: vet.getUTCHours(),
    dow: vet.getUTCDay(), // 0 Sun .. 6 Sat
  };
}

/**
 * Autonomous Back-Office Digital Employee ("Nubi Trabajador Digital"):
 * Operates quietly in the background without ever interrupting cashiers at /pos:
 * 1) Keeps accounting reconciled (backfills any COMPLETED sales missing AccountingEntry + fresh BCV + daily audit).
 * 2) Manages overdue client CRM follow-ups via WhatsApp (auto-sends when bot is connected, or queues safe drafts).
 */
@Injectable()
export class NubiDigitalWorkerService {
  private readonly logger = new Logger('NubiDigitalWorker');
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly historyService: HistoryService,
    private readonly bcvService: BcvService,
    @Inject(forwardRef(() => WhatsAppService)) private readonly whatsappService: WhatsAppService,
    @Inject(forwardRef(() => AiAgentService)) private readonly aiAgentService: AiAgentService,
  ) {}

  @Cron('0 */15 * * * *', { timeZone: 'America/Caracas' })
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const businesses = await this.prisma.business.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, name: true },
      });
      for (const biz of businesses) {
        await this.runForBusiness(biz.id, false, biz.name).catch((e) =>
          this.logger.warn(`Worker error on business ${biz.id}: ${e?.message || e}`),
        );
      }
    } finally {
      this.running = false;
    }
  }

  private async loadWorkerState(businessId: string): Promise<WorkerState> {
    const row = await this.prisma.centralFinancePlan
      .findUnique({ where: { scope: `nubi-crm-state:${businessId}` } })
      .catch(() => null);
    return ((row?.data ?? {}) as WorkerState) || {};
  }

  private async saveWorkerState(businessId: string, state: WorkerState) {
    const scope = `nubi-crm-state:${businessId}`;
    await this.prisma.centralFinancePlan
      .upsert({
        where: { scope },
        create: { scope, data: state as unknown as Prisma.InputJsonObject },
        update: { data: state as unknown as Prisma.InputJsonObject },
      })
      .catch(() => undefined);
  }

  async getWorkerSummary(businessId: string) {
    const state = await this.loadWorkerState(businessId);
    return {
      lastRunAt: state.lastRunAt || null,
      lastSummary: state.lastSummary || null,
      reconciledTotal: Number(state.reconciledTotal) || 0,
      crmSentTotal: Number(state.crmSentTotal) || 0,
      bcvSyncedTotal: Number(state.bcvSyncedTotal) || 0,
      checksTotal: Number(state.checksTotal) || 0,
      pendingDrafts: Array.isArray(state.pendingDrafts) ? state.pendingDrafts.slice(0, 8) : [],
    };
  }

  async resolveDraft(
    businessId: string,
    userId: string,
    clientId: string,
    outcome: 'sent' | 'dismissed' = 'sent',
  ) {
    const state = await this.loadWorkerState(businessId);
    const current = Array.isArray(state.pendingDrafts) ? state.pendingDrafts : [];
    const target = current.find((d) => d.clientId === clientId);
    state.pendingDrafts = current.filter((d) => d.clientId !== clientId);
    state.clientCooldowns = {
      ...(state.clientCooldowns || {}),
      [clientId]: new Date().toISOString(),
    };
    if (outcome === 'sent') {
      state.crmSentTotal = (Number(state.crmSentTotal) || 0) + 1;
      await this.historyService
        .logAction({
          userId,
          businessId,
          action: 'NUBI_WHATSAPP_CRM',
          entity: 'CLIENT',
          entityId: clientId,
          ipAddress: 'Nubi-Worker',
          details: {
            actorType: 'NUBI_ARM',
            executionSource: 'AUTONOMOUS_WORKER',
            label: target
              ? `Cobro WhatsApp enviado a ${target.clientName} ($${Number(target.debtUsd || 0).toFixed(2)})`
              : 'Cobro WhatsApp enviado',
          },
        })
        .catch(() => undefined);
    }
    await this.saveWorkerState(businessId, state);
    return this.getWorkerSummary(businessId);
  }

  async runForBusiness(
    businessId: string,
    force: boolean = false,
    knownBusinessName?: string,
  ): Promise<{
    reconciledSales: number;
    bcvSynced: boolean;
    crmSent: number;
    crmDrafts: number;
    auditAlerts: number;
    summary: string;
  }> {
    const bizUsers = await this.prisma.user
      .findMany({
        where: { businessId },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: 5,
      })
      .catch(() => []);
    const ownerProfile = bizUsers.length
      ? await this.prisma.mascotProfile
          .findFirst({
            where: { userId: { in: bizUsers.map((u) => u.id) } },
            select: { userId: true, settings: true },
          })
          .catch(() => null)
      : null;

    const mascotCfg = ((ownerProfile?.settings ?? {}) as Record<string, any>) || {};
    const actorUserId = ownerProfile?.userId || bizUsers[0]?.id;
    if (mascotCfg.armEnabled === false) {
      return { reconciledSales: 0, bcvSynced: false, crmSent: 0, crmDrafts: 0, auditAlerts: 0, summary: '' };
    }

    const doAccounting = mascotCfg.armAutoAccounting !== false;
    const doWhatsappCrm = mascotCfg.armAutoWhatsappCrm !== false;
    const { day, hour, dow } = caracasNowParts();
    const state = await this.loadWorkerState(businessId);

    const [biz, setting] = await Promise.all([
      knownBusinessName
        ? Promise.resolve({ id: businessId, name: knownBusinessName })
        : this.prisma.business.findUnique({ where: { id: businessId }, select: { id: true, name: true } }),
      this.prisma.setting.findFirst({
        where: { businessId },
        select: { exchangeRate: true, bcvUpdateDate: true, updatedAt: true, businessName: true },
      }),
    ]);
    const businessLabel = setting?.businessName || biz?.name || 'tu negocio';

    let reconciledSales = 0;
    let bcvSynced = false;
    let crmSent = 0;
    let auditAlerts = 0;

    // ── 1. Contabilidad al día en segundo plano ─────────────────────────────
    if (doAccounting) {
      const lookback = new Date(Date.now() - 48 * 3600_000);
      const missingSales = await this.prisma.sale.findMany({
        where: {
          businessId,
          status: 'COMPLETED',
          createdAt: { gte: lookback },
          accountingEntry: { is: null },
        },
        select: {
          id: true,
          total: true,
          branchId: true,
          userId: true,
          client: { select: { name: true } },
        },
        take: 25,
      });

      for (const s of missingSales) {
        try {
          await this.prisma.accountingEntry.create({
            data: {
              description: `Venta POS conciliada (${s.client?.name || 'Cliente general'})`,
              type: 'INCOME',
              amount: s.total,
              category: 'VENTA_POS',
              saleId: s.id,
              branchId: s.branchId,
              userId: s.userId,
            },
          });
          reconciledSales += 1;
          await this.historyService.logAction({
            userId: s.userId,
            businessId,
            action: 'NUBI_ACCOUNTING_RECONCILE',
            entity: 'SALE',
            entityId: s.id,
            ipAddress: 'Nubi-Worker',
            details: {
              actorType: 'NUBI_ARM',
              executionSource: 'AUTONOMOUS_WORKER',
              label: `Asiento contable conciliado ($${s.total.toFixed(2)})`,
            },
          });
        } catch {
          /* unique constraint or transient skip */
        }
      }

      // Keep BCV exchange rate fresh on business hours without touching POS UI
      const lastBcvAgeMs = setting?.updatedAt ? Date.now() - new Date(setting.updatedAt).getTime() : Infinity;
      if (force || (dow >= 1 && dow <= 5 && hour >= 8 && hour <= 18 && lastBcvAgeMs > 4 * 3600_000)) {
        try {
          await this.bcvService.syncRate(businessId, 'dashboard');
          bcvSynced = true;
        } catch {
          /* network issue */
        }
      }

      // Daily silent audit (stock / prolonged shift / expense spike)
      if (force || state.lastAuditDay !== day) {
        const auditRes = await this.aiAgentService.runProactiveAudit(businessId).catch(() => ({ success: false, alertsFound: 0 }));
        auditAlerts = auditRes.alertsFound || 0;
        state.lastAuditDay = day;
      }
    }

    // ── 2. Administración de clientes y cobranza WhatsApp ───────────────────
    const cooldowns: Record<string, string> = { ...(state.clientCooldowns || {}) };
    const nextDrafts: CrmDraft[] = [];

    if (doWhatsappCrm && (force || (hour >= 8 && hour < 20))) {
      const overdueClients = await this.prisma.client.findMany({
        where: {
          businessId,
          isActive: true,
          currentDebt: { gt: 0.5 },
          phone: { not: null },
        },
        orderBy: { currentDebt: 'desc' },
        take: 12,
        select: {
          id: true,
          name: true,
          phone: true,
          currentDebt: true,
          lastPaymentDate: true,
          nextPaymentDate: true,
        },
      });

      const rate = Number(setting?.exchangeRate || 0);
      const bot = await this.whatsappService.botConnection(businessId).catch(() => ({ connected: false, phone: null }));
      const nowMs = Date.now();
      const sevenDaysAgo = nowMs - COOLDOWN_DAYS_MS;

      for (const c of overdueClients) {
        const cleanPhone = String(c.phone || '').replace(/\D/g, '');
        if (cleanPhone.length < 7) continue;

        const lastSentIso = cooldowns[c.id];
        if (!force && lastSentIso && nowMs - new Date(lastSentIso).getTime() < COOLDOWN_DAYS_MS) {
          continue;
        }
        const dueByDate = c.nextPaymentDate && new Date(c.nextPaymentDate).getTime() <= nowMs;
        const stalePayment = !c.lastPaymentDate || new Date(c.lastPaymentDate).getTime() <= sevenDaysAgo;
        if (!dueByDate && !stalePayment) continue;

        const bsPart = rate > 0 ? ` (aprox. ${(c.currentDebt * rate).toFixed(2)} Bs a tasa BCV)` : '';
        const text = `Hola ${c.name}, te saluda Nubi de ${businessLabel}. Te recordamos amablemente tu saldo pendiente de $${c.currentDebt.toFixed(2)}${bsPart}. Cuando gustes podemos coordinar tu abono por aquí. ¡Feliz día!`;

        if (bot.connected && crmSent < 3) {
          const sent = await this.whatsappService.sendBotTextMessage(cleanPhone, text, businessId);
          if (sent.success) {
            crmSent += 1;
            cooldowns[c.id] = new Date().toISOString();
            if (actorUserId) {
              await this.historyService
                .logAction({
                  userId: actorUserId,
                  businessId,
                  action: 'NUBI_WHATSAPP_CRM',
                  entity: 'CLIENT',
                  entityId: c.id,
                  ipAddress: 'Nubi-Worker',
                  details: {
                    actorType: 'NUBI_ARM',
                    executionSource: 'AUTONOMOUS_WORKER',
                    label: `Recordatorio WhatsApp enviado a ${c.name} ($${c.currentDebt.toFixed(2)})`,
                  },
                })
                .catch(() => undefined);
            }
            await new Promise((r) => setTimeout(r, 1200));
          }
        } else if (nextDrafts.length < 5) {
          nextDrafts.push({
            clientId: c.id,
            clientName: c.name,
            phone: cleanPhone,
            debtUsd: Number(c.currentDebt.toFixed(2)),
            message: text,
            createdAt: new Date().toISOString(),
          });
        }
      }
    }

    const vetDayStart = new Date(`${day}T00:00:00-04:00`);
    const [todaySalesAgg, todayEntriesCount, debtorsCount] = await Promise.all([
      this.prisma.sale.aggregate({
        where: { businessId, status: 'COMPLETED', createdAt: { gte: vetDayStart } },
        _count: { _all: true },
        _sum: { total: true },
      }),
      this.prisma.accountingEntry.count({
        where: { branch: { businessId }, createdAt: { gte: vetDayStart } },
      }),
      this.prisma.client.count({
        where: { businessId, isActive: true, currentDebt: { gt: 0.5 } },
      }),
    ]);

    const salesCount = todaySalesAgg._count._all || 0;
    const salesTotal = Number(todaySalesAgg._sum.total || 0);
    const rate = Number(setting?.exchangeRate || 0);
    const summaryParts: string[] = [
      salesCount > 0
        ? `${salesCount} venta(s) hoy ($${salesTotal.toFixed(2)}) · ${todayEntriesCount} asientos al día`
        : `Contabilidad verificada (${todayEntriesCount} asientos hoy)`,
    ];
    if (reconciledSales > 0) summaryParts.push(`${reconciledSales} conciliada(s)`);
    if (rate > 1) summaryParts.push(`BCV Bs ${rate.toFixed(2)}`);
    if (crmSent > 0) summaryParts.push(`${crmSent} cobro(s) WhatsApp enviados`);
    else if (nextDrafts.length > 0) summaryParts.push(`${nextDrafts.length} cobro(s) WhatsApp listos`);
    else if (debtorsCount > 0) summaryParts.push(`${debtorsCount} deuda(s) activas`);
    if (auditAlerts > 0) summaryParts.push(`${auditAlerts} alerta(s)`);
    const summary = summaryParts.join(' · ');

    let checkLogged = false;
    if ((force || state.lastCheckDay !== day) && actorUserId) {
      await this.historyService
        .logAction({
          userId: actorUserId,
          businessId,
          action: 'NUBI_DAILY_CHECK',
          entity: 'BUSINESS',
          entityId: businessId,
          ipAddress: 'Nubi-Worker',
          details: {
            actorType: 'NUBI_ARM',
            executionSource: 'AUTONOMOUS_WORKER',
            label: summary,
          },
        })
        .catch(() => undefined);
      state.lastCheckDay = day;
      checkLogged = true;
    }

    state.lastRunAt = new Date().toISOString();
    state.lastSummary = summary;
    state.reconciledTotal = (Number(state.reconciledTotal) || 0) + reconciledSales;
    state.crmSentTotal = (Number(state.crmSentTotal) || 0) + crmSent;
    state.bcvSyncedTotal = (Number(state.bcvSyncedTotal) || 0) + (bcvSynced ? 1 : 0);
    state.checksTotal = (Number(state.checksTotal) || 0) + (checkLogged ? 1 : 0);
    state.clientCooldowns = cooldowns;
    state.pendingDrafts = nextDrafts;
    await this.saveWorkerState(businessId, state);

    return {
      reconciledSales,
      bcvSynced,
      crmSent,
      crmDrafts: nextDrafts.length,
      auditAlerts,
      summary,
    };
  }
}
