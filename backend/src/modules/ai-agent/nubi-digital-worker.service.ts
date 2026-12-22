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
  reconciledTotal?: number;
  crmSentTotal?: number;
  bcvSyncedTotal?: number;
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
      reconciledTotal: Number(state.reconciledTotal) || 0,
      crmSentTotal: Number(state.crmSentTotal) || 0,
      bcvSyncedTotal: Number(state.bcvSyncedTotal) || 0,
      pendingDrafts: Array.isArray(state.pendingDrafts) ? state.pendingDrafts.slice(0, 5) : [],
    };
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
    if (mascotCfg.armEnabled === false) {
      return { reconciledSales: 0, bcvSynced: false, crmSent: 0, crmDrafts: 0, auditAlerts: 0 };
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
            if (ownerProfile?.userId) {
              await this.historyService
                .logAction({
                  userId: ownerProfile.userId,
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

    state.lastRunAt = new Date().toISOString();
    state.reconciledTotal = (Number(state.reconciledTotal) || 0) + reconciledSales;
    state.crmSentTotal = (Number(state.crmSentTotal) || 0) + crmSent;
    state.bcvSyncedTotal = (Number(state.bcvSyncedTotal) || 0) + (bcvSynced ? 1 : 0);
    state.clientCooldowns = cooldowns;
    state.pendingDrafts = nextDrafts;
    await this.saveWorkerState(businessId, state);

    return {
      reconciledSales,
      bcvSynced,
      crmSent,
      crmDrafts: nextDrafts.length,
      auditAlerts,
    };
  }
}
