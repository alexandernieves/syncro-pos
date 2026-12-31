import { Prisma } from '@prisma/client';
import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { recordTreasuryTx, resolveTreasuryAccount } from '../../common/treasury';
import { isCurrency, ratesFrom } from '../../common/currency';

@Injectable()
export class ClientsService {
  private readonly logger = new Logger(ClientsService.name);

  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    private whatsappService: WhatsAppService,
  ) {}

  private sanitizeClient(client: any) {
    if (!client) return client;
    const { password, ...sanitized } = client;
    
    let surchargeAmount = 0;
    if (client.currentDebt > 0 && client.surchargeType && client.surchargeValue > 0) {
      if (client.surchargeType === 'PERCENT') {
        surchargeAmount = client.currentDebt * (client.surchargeValue / 100);
      } else if (client.surchargeType === 'FIXED') {
        surchargeAmount = client.surchargeValue;
      }
    }

    return {
      ...sanitized,
      hasAccount: !!password,
      baseDebt: client.currentDebt,
      surchargeAmount,
      currentDebt: client.currentDebt + surchargeAmount,
    };
  }

  async create(data: any) {
    // No credit by default: a limit is only given when SyncroCredit is activated
    const client = await this.prisma.client.create({ data });
    return this.sanitizeClient(client);
  }

  async findAll(businessId?: string) {
    const where: any = {};
    if (businessId) {
      where.businessId = businessId;
    }
    const clients = await this.prisma.client.findMany({
      where,
      include: { 
        sales: true,
        creditTransactions: {
          orderBy: { createdAt: 'desc' },
          take: 5
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    // When each client was last given fiado (Cuentas por cobrar sorts by it)
    const ids = clients.filter((c) => c.currentDebt > 0).map((c) => c.id);
    const lastDebts = ids.length
      ? await this.prisma.creditTransaction.groupBy({ by: ['clientId'], where: { clientId: { in: ids }, type: 'DEBT' }, _max: { createdAt: true } })
      : [];
    const lastDebtAt = new Map(lastDebts.map((d) => [d.clientId, d._max.createdAt]));
    return clients.map(c => ({ ...this.sanitizeClient(c), lastDebtAt: lastDebtAt.get(c.id) ?? null }));
  }

  /**
   * Paginated client directory for the POS picker: search by name, document,
   * phone or email (every word must match), filters and sorting, with purchase
   * stats for the page only. Scales to tens of thousands of clients.
   */
  async directory(
    businessId: string | undefined,
    params: { q?: string; filter?: string; sort?: string; page?: string; pageSize?: string },
  ) {
    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(100, Math.max(5, Number(params.pageSize) || 20));
    let terms = (params.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 6);
    // "0412 555 1234" is one phone number, not three words
    if (terms.length > 1 && terms.every((t) => /^[\d+()-]+$/.test(t))) terms = [terms.join('')];

    const and: any[] = [];
    if (terms.length) {
      // Accent- and case-insensitive: "maria rodriguez" finds "María Rodríguez".
      // Phones and documents also match by their digits ("0414-555" → "04145551234").
      const fold = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const conditions = terms.map((term) => {
        // Local format 0414… also matches the stored international +58 414…
        const digits = term.replace(/\D/g, '').replace(/^0(?=\d{3})/, '');
        const text = Prisma.sql`translate(lower(coalesce(c."name", '') || ' ' || coalesce(c."documentId", '') || ' ' || coalesce(c."email", '')), 'áéíóúüñàèìòù', 'aeiouunaeiou') LIKE ${'%' + fold(term) + '%'}`;
        return digits.length >= 3
          ? Prisma.sql`(${text} OR regexp_replace(coalesce(c."phone", '') || ' ' || coalesce(c."documentId", ''), '[^0-9]', '', 'g') LIKE ${'%' + digits + '%'})`
          : text;
      });
      const matches = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT c."id" FROM "Client" c
        WHERE ${businessId ? Prisma.sql`c."businessId" = ${businessId}` : Prisma.sql`TRUE`}
          AND ${Prisma.join(conditions, ' AND ')}`;
      and.push({ id: { in: matches.map((m) => m.id) } });
    }
    const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    switch (params.filter) {
      case 'debt': and.push({ currentDebt: { gt: 0 } }); break;
      case 'credit': and.push({ creditLimit: { gt: 0 } }); break;
      case 'wallet': and.push({ walletBalance: { gt: 0 } }); break;
      case 'account': and.push({ password: { not: null } }); break;
      case 'recent': and.push({ sales: { some: { createdAt: { gte: since30 } } } }); break;
      case 'inactive': and.push({ sales: { none: { createdAt: { gte: since30 } } } }); break;
      case 'whatsapp': and.push({ phone: { not: null } }, { NOT: { phone: '' } }); break;
    }
    const where: any = { ...(businessId ? { businessId } : {}), ...(and.length ? { AND: and } : {}) };
    const orderBy: any =
      params.sort === 'newest' ? { createdAt: 'desc' }
      : params.sort === 'debt' ? { currentDebt: 'desc' }
      : { name: 'asc' };

    const [total, rows] = await Promise.all([
      this.prisma.client.count({ where }),
      this.prisma.client.findMany({ where, orderBy, skip: (page - 1) * pageSize, take: pageSize, include: { _count: { select: { sales: true } } } }),
    ]);

    // Purchase stats only for the clients on this page
    const ids = rows.map((r) => r.id);
    const stats = ids.length
      ? await this.prisma.sale.groupBy({ by: ['clientId'], where: { clientId: { in: ids } }, _max: { createdAt: true }, _sum: { total: true } })
      : [];
    const byId = new Map(stats.map((s) => [s.clientId, s]));

    return {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      items: rows.map(({ _count, ...client }) => ({
        ...this.sanitizeClient(client),
        purchasesCount: _count.sales,
        lastPurchaseAt: byId.get(client.id)?._max.createdAt ?? null,
        totalSpent: Math.round((byId.get(client.id)?._sum.total ?? 0) * 100) / 100,
      })),
    };
  }

  async searchByDocument(q: string, businessId?: string) {
    const where: any = {
      OR: [
        { documentId: { contains: q, mode: 'insensitive' } },
        { name: { contains: q, mode: 'insensitive' } },
      ]
    };
    if (businessId) {
      where.businessId = businessId;
    }
    const clients = await this.prisma.client.findMany({
      where,
      take: 10,
    });
    return clients.map(c => this.sanitizeClient(c));
  }

  async findOne(id: string, businessId?: string) {
    const where: any = { id };
    if (businessId) {
      where.businessId = businessId;
    }
    const client = await this.prisma.client.findFirst({
      where,
      include: { 
        sales: {
          orderBy: { createdAt: 'desc' },
          include: {
            payments: true,
            branch: true,
            user: { select: { id: true, name: true, email: true, role: true, avatar: true } },
            items: {
              include: {
                variant: {
                  include: {
                    product: true
                  }
                }
              }
            }
          }
        },
        creditTransactions: {
          orderBy: { createdAt: 'desc' }
        }
      }
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    return this.sanitizeClient(client);
  }

  /** The owner can change credit limits; anyone else needs the supervisor PIN. */
  private async assertSupervisor(businessId: string | undefined, role?: string, pin?: string, knownPin?: string | null) {
    if (['ownerpos', 'owner', 'admin', 'superadmin'].includes(String(role || '').toLowerCase())) return;
    const configuredPin = knownPin !== undefined ? knownPin : (await this.prisma.setting.findFirst({ where: { businessId }, select: { discountPin: true } }))?.discountPin;
    if (!configuredPin) throw new BadRequestException('Configura un PIN de supervisor para cambiar límites de crédito');
    if (String(pin || '') !== String(configuredPin)) throw new BadRequestException('PIN de supervisor incorrecto');
  }

  async update(id: string, rawData: any, businessId?: string, role?: string) {
    const { supervisorPin, ...data } = rawData || {};
    const client = await this.findOne(id, businessId);
    if (data.creditLimit !== undefined && Number(data.creditLimit) !== Number(client.creditLimit)) {
      await this.assertSupervisor(businessId, role, supervisorPin);
    }
    if (data.creditLimit !== undefined && data.creditLimit > 0) {
      if (data.creditLimit < client.currentDebt) {
        throw new BadRequestException(`El límite de crédito ($${data.creditLimit} USD) no puede ser menor a la de deuda actual del cliente ($${client.currentDebt.toFixed(2)} USD)`);
      }
    }
    const updatedClient = await this.prisma.client.update({
      where: { id },
      data
    });
    return this.sanitizeClient(updatedClient);
  }

  async registerPayment(clientId: string, data: { amount: number; notes?: string; paidCurrency?: string; paidAmount?: number; exchangeRate?: number; method?: string; treasuryAccountId?: string; branchId?: string }, businessId?: string) {
    await this.findOne(clientId, businessId);

    // Deduplication check: check if identical payment was registered for client in last 5 seconds
    if (data.amount && data.amount > 0) {
      const recentTx = await this.prisma.creditTransaction.findFirst({
        where: {
          clientId,
          amount: -data.amount,
          type: 'PAYMENT',
          createdAt: { gte: new Date(Date.now() - 5000) }
        }
      });
      if (recentTx) {
        this.logger.warn(`Deduplicated payment registration of $${data.amount} for client ${clientId}`);
        const existingClient = await this.prisma.client.findUnique({ where: { id: clientId } });
        return this.sanitizeClient(existingClient);
      }
    }

    const updatedClient = await this.prisma.$transaction(async (tx) => {
      const client = await tx.client.findUnique({ where: { id: clientId } });
      if (!client) throw new NotFoundException("Cliente no encontrado");

      const now = new Date();
      const isLate = client.nextPaymentDate && now > client.nextPaymentDate;
      
      // 1. Calculate Score Update
      let scoreChange = isLate ? -10 : 5;
      let newScore = Math.min(100, Math.max(0, client.creditScore + scoreChange));

      // 2. Automatic Incentives (Credit Policy)
      let newDownPayment = client.downPaymentPercentage;
      let newLimit = client.creditLimit;

      if (client.creditLimit > 0) {
        if (newScore >= 95) newDownPayment = 20; // Super VIP
        else if (newScore >= 85) newDownPayment = 30;
        else if (newScore >= 70) newDownPayment = 40;
        else newDownPayment = 50; // Standard
      }

      // Calculate remaining base debt (adjusting for surcharge type)
      let basePaymentAmount = data.amount;
      if (client.currentDebt > 0 && client.surchargeType && client.surchargeValue > 0) {
        if (client.surchargeType === 'PERCENT') {
          basePaymentAmount = data.amount / (1 + client.surchargeValue / 100);
        }
      }
      const remainingDebt = Math.max(0, client.currentDebt - basePaymentAmount);

      // Limit grows by the owner's step each time a SyncroCredit client clears their debt on time
      if (client.password && client.creditLimit > 0 && !isLate && client.currentDebt > 0.01 && remainingDebt <= 0.01) {
        const policy = await tx.setting.findFirst({
          where: { businessId: client.businessId ?? undefined },
          select: { syncroCreditMaxLimit: true, syncroCreditLimitStep: true },
        });
        const max = policy?.syncroCreditMaxLimit ?? 200;
        const step = policy?.syncroCreditLimitStep ?? 10;
        if (client.creditLimit < max) newLimit = Math.min(max, client.creditLimit + step);
      }

      // Points gained (1 point per USD on time)
      const pointsGained = !isLate ? Math.floor(data.amount) : 0;

      // Construct notes
      let notes = data.notes || (isLate ? 'Abono realizado con retraso' : 'Abono realizado a tiempo');
      if (data.paidCurrency && data.paidAmount) {
        const rateText = data.exchangeRate ? ` a tasa ${data.exchangeRate.toLocaleString()}` : '';
        notes = `${notes} [Pago en ${data.paidCurrency}: ${data.paidAmount.toLocaleString()}${rateText}]`;
      }

      // 2.5 Apply payment to loan installments sequentially
      const pendingInstallments = await tx.loanInstallment.findMany({
        where: {
          loan: { clientId },
          status: 'PENDING'
        },
        include: { loan: true },
        orderBy: { dueDate: 'asc' }
      });

      let remainingPayment = data.amount;
      for (const inst of pendingInstallments) {
        if (remainingPayment <= 0.001) break;

        const needed = inst.amount - inst.paidAmount;
        if (needed <= 0.001) continue;

        const toApply = Math.min(remainingPayment, needed);
        const newPaidAmount = inst.paidAmount + toApply;
        const isPaid = (inst.amount - newPaidAmount) <= 0.01;

        await tx.loanInstallment.update({
          where: { id: inst.id },
          data: {
            paidAmount: newPaidAmount,
            status: isPaid ? 'PAID' : 'PENDING',
            paidAt: isPaid ? new Date() : undefined
          }
        });

        const loanRemaining = Math.max(0, inst.loan.remainingBalance - toApply);
        const isLoanPaid = loanRemaining <= 0.01;

        await tx.loan.update({
          where: { id: inst.loanId },
          data: {
            remainingBalance: loanRemaining,
            status: isLoanPaid ? 'PAID' : 'PENDING'
          }
        });

        if (isLoanPaid) {
          await tx.loanInstallment.updateMany({
            where: {
              loanId: inst.loanId,
              status: 'PENDING',
              id: { not: inst.id }
            },
            data: {
              status: 'PAID',
              paidAmount: 0,
              paidAt: new Date()
            }
          });
        }

        remainingPayment -= toApply;
      }

      // 3. Update Client
      const updatedClientVal = await tx.client.update({
        where: { id: clientId },
        data: { 
          currentDebt: remainingDebt,
          creditScore: newScore,
          downPaymentPercentage: newDownPayment,
          creditLimit: newLimit,
          totalPaymentsCount: { increment: 1 },
          latePaymentsCount: isLate ? { increment: 1 } : undefined,
          lastPaymentDate: now,
          nextPaymentDate: remainingDebt <= 0.01 ? null : client.nextPaymentDate,
          accumulatedPoints: { increment: pointsGained },
          isSuspended: remainingDebt <= 0.01 ? false : client.isSuspended
        }
      });

      // 4. Create Transaction record
      await tx.creditTransaction.create({
        data: {
          clientId,
          amount: -data.amount,
          type: 'PAYMENT',
          notes: notes
        }
      });

      // 5. Register Treasury inflow (CxC collected increases real cash/bank balance without touching sales revenue)
      const bizId = updatedClientVal.businessId || businessId;
      if (bizId && data.amount > 0) {
        const payMethod = data.method || 'CASH';
        const cur = isCurrency(data.paidCurrency) ? data.paidCurrency : 'USD';
        const account = await resolveTreasuryAccount(tx, bizId, payMethod, cur, data.treasuryAccountId);
        if (account) {
          const settings = await tx.setting.findFirst({ where: { businessId: bizId } });
          const rates = ratesFrom(settings);
          await recordTreasuryTx(tx, {
            businessId: bizId,
            branchId: data.branchId ?? null,
            accountId: account.id,
            type: 'IN',
            amountUsd: Number(data.amount),
            currency: cur,
            amountCurrency: data.paidAmount ? Number(data.paidAmount) : null,
            exchangeRate: data.exchangeRate ? Number(data.exchangeRate) : null,
            source: 'CLIENT_PAYMENT',
            category: 'COBRO_CXC',
            referenceId: clientId,
            description: `Cobro deuda cliente ${updatedClientVal.name}`,
            rates,
          });
        }
      }

      return updatedClientVal;
    });

    // The owner hears about the payment (bell, and WhatsApp if turned on)
    try {
      const branch = updatedClient.businessId
        ? (await this.prisma.branch.findFirst({ where: { businessId: updatedClient.businessId, isMain: true } })) ?? (await this.prisma.branch.findFirst({ where: { businessId: updatedClient.businessId } }))
        : null;
      if (branch) {
        const left = updatedClient.currentDebt;
        await this.notificationsService.create({
          type: 'CREDIT_PAYMENT',
          title: 'Abono recibido',
          message: `${updatedClient.name} abonó $${Number(data.amount).toFixed(2)}${data.paidCurrency && data.paidCurrency !== 'USD' && data.paidAmount ? ` (${Number(data.paidAmount).toLocaleString('es-VE')} ${data.paidCurrency})` : ''}. ${left > 0.01 ? `Le quedan $${left.toFixed(2)}.` : 'Ya no debe nada.'}`,
          branchId: branch.id,
          data: { amount: Number(data.amount), client: updatedClient.name, debt: left },
        });
      }
    } catch (e) {
      this.logger.error('Error creating payment notification', e);
    }
    return this.sanitizeClient(updatedClient);
  }

  async registerCharge(clientId: string, data: { amount: number; notes?: string }, businessId?: string) {
    await this.findOne(clientId, businessId);
    const updatedClient = await this.prisma.$transaction(async (tx) => {
      const client = await tx.client.findUnique({ where: { id: clientId } });
      if (!client) throw new NotFoundException("Cliente no encontrado");

      const now = new Date();
      
      // Update Client
      const updatedClientVal = await tx.client.update({
        where: { id: clientId },
        data: { 
          currentDebt: { increment: data.amount },
          nextPaymentDate: client.nextPaymentDate || new Date(now.getTime() + client.paymentCycleDays * 24 * 60 * 60 * 1000)
        }
      });

      // Create Transaction record
      await tx.creditTransaction.create({
        data: {
          clientId,
          amount: data.amount,
          type: 'DEBT',
          notes: data.notes || 'Cargo manual de deuda'
        }
      });

      return updatedClientVal;
    });
    return this.sanitizeClient(updatedClient);
  }

  async remove(id: string, businessId?: string) {
    await this.findOne(id, businessId);
    return this.prisma.client.delete({ where: { id } });
  }

  async massSurcharge(clientIds: string[], surchargeType: string, surchargeValue: number, businessId?: string) {
    const where: any = {
      id: { in: clientIds }
    };
    if (businessId) {
      where.businessId = businessId;
    }
    
    await this.prisma.client.updateMany({
      where,
      data: {
        surchargeType: surchargeType === 'NONE' ? null : surchargeType,
        surchargeValue: surchargeType === 'NONE' ? 0 : surchargeValue,
      }
    });

    const updatedClients = await this.prisma.client.findMany({
      where
    });
    return updatedClients.map(c => this.sanitizeClient(c));
  }

  // --- LOANS SECTION ---

  async createLoan(
    clientId: string,
    data: { amount: number; interestRate: number; installmentsCount: number; period: 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY' },
    businessId?: string,
  ) {
    await this.findOne(clientId, businessId);
    return this.prisma.$transaction(async (tx) => {
      const client = await tx.client.findUnique({ where: { id: clientId } });
      if (!client) throw new NotFoundException('Cliente no encontrado');

      const interest = data.amount * (data.interestRate / 100);
      const totalToPay = data.amount + interest;
      const installmentAmount = parseFloat((totalToPay / data.installmentsCount).toFixed(2));

      // Create Loan
      const loan = await tx.loan.create({
        data: {
          clientId,
          amount: data.amount,
          interestRate: data.interestRate,
          totalToPay,
          remainingBalance: totalToPay,
          installmentsCount: data.installmentsCount,
          status: 'PENDING',
        },
      });

      // Create Installments
      const now = new Date();
      const intervalDays = data.period === 'WEEKLY' ? 7 : data.period === 'BIWEEKLY' ? 15 : 30;

      for (let i = 1; i <= data.installmentsCount; i++) {
        const dueDate = new Date(now.getTime() + i * intervalDays * 24 * 60 * 60 * 1000);
        await tx.loanInstallment.create({
          data: {
            loanId: loan.id,
            installmentNumber: i,
            dueDate,
            amount: i === data.installmentsCount 
              ? parseFloat((totalToPay - (installmentAmount * (data.installmentsCount - 1))).toFixed(2)) 
              : installmentAmount,
            paidAmount: 0,
            status: 'PENDING',
          },
        });
      }

      // Update Client Debt
      await tx.client.update({
        where: { id: clientId },
        data: {
          currentDebt: { increment: totalToPay },
          nextPaymentDate: client.nextPaymentDate || new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000),
        },
      });

      // Create Debt transaction
      await tx.creditTransaction.create({
        data: {
          clientId,
          amount: totalToPay,
          type: 'DEBT',
          notes: `Préstamo de efectivo aprobado: $${data.amount} USD + $${interest} USD de intereses (${data.interestRate}%)`,
        },
      });

      return loan;
    });
  }

  async getLoans(clientId: string, businessId?: string) {
    await this.findOne(clientId, businessId);
    return this.prisma.loan.findMany({
      where: { clientId },
      include: {
        installments: {
          orderBy: { installmentNumber: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Returns a unified debt summary for the client portal PWA.
   * Each entry represents one credit purchase (loan) with its installments,
   * linked to the original sale via creditTransactions.
   * Also synthesizes virtual loan records for legacy credit transactions lacking real Loan entries.
   */
  /**
   * Syncro Credit level of a client, by the money paid on time: the installments paid on or before
   * the day they were due. Everyone starts at 4 · Chispa; $200 → 3 · Cometa; $500 → 2 · Órbita;
   * $1500 → 1 · Galaxia.
   * Only this client's own loans count (a client belongs to one business: golden rule).
   */
  async changePortalPassword(user: any, current: string, next: string) {
    if (next.length < 6) throw new BadRequestException('La nueva contraseña debe tener al menos 6 caracteres');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const bcrypt = require('bcrypt');
    if (user?.cu) {
      const cu = await this.prisma.creditUser.findUnique({ where: { id: user.cu } });
      if (!cu) throw new BadRequestException('Cuenta no encontrada');
      if (!(await bcrypt.compare(current, cu.password))) throw new BadRequestException('La contraseña actual no es correcta');
      await this.prisma.creditUser.update({ where: { id: cu.id }, data: { password: await bcrypt.hash(next, 10) } });
      return { ok: true };
    }
    const clientId = user?.id;
    const client = clientId ? await this.prisma.client.findUnique({ where: { id: clientId }, select: { password: true } }) : null;
    if (!client?.password) throw new BadRequestException('Tu cuenta no tiene contraseña');
    if (!(await bcrypt.compare(current, client.password))) throw new BadRequestException('La contraseña actual no es correcta');
    await this.prisma.client.update({ where: { id: clientId }, data: { password: await bcrypt.hash(next, 10) } });
    return { ok: true };
  }

  // ── Syncro Credit account (one per person, across businesses) ─────────────
  /** Every business client row of the signed-in person (only theirs: their own account) */
  async portalClientIds(user: any): Promise<string[]> {
    if (user?.cu) {
      const rows = await this.prisma.client.findMany({ where: { creditUserId: user.cu }, select: { id: true } });
      const ids = rows.map((r) => r.id);
      if (user.id && !ids.includes(user.id)) ids.push(user.id);
      return ids;
    }
    return user?.id ? [user.id] : [];
  }

  /** The profile: the main business's client (credit card numbers), the person's account data and
   *  the history of every business */
  async portalProfile(user: any) {
    const cu = user?.cu ? await this.prisma.creditUser.findUnique({ where: { id: user.cu } }) : null;
    const ids = await this.portalClientIds(user);
    // the app's history: cash loans only (received, installments paid, late charges)
    const txs = await this.portalLoanHistory(ids);
    // The main business client: the session's, or (an account that got its first loan after logging
    // in) the person's client with the highest limit
    let mainId: string | null = user?.id ?? null;
    let mainBiz: string | null = user?.businessId ?? null;
    if (!mainId && ids.length) {
      const top = await this.prisma.client.findFirst({ where: { id: { in: ids }, isSuspended: false }, orderBy: [{ creditLimit: 'desc' }, { updatedAt: 'desc' }], select: { id: true, businessId: true } });
      if (top) { mainId = top.id; mainBiz = top.businessId; }
    }
    const base: any = mainId && mainBiz
      ? await this.findOne(mainId, mainBiz)
      : {
          id: null, name: cu?.name ?? '', documentId: cu?.documentId ?? null, phone: cu?.phone ?? null, email: cu?.email ?? null,
          address: null, birthDate: null, creditLimit: 0, currentDebt: 0, creditScore: 50, isSuspended: false,
          totalPaymentsCount: 0, latePaymentsCount: 0, createdAt: cu?.createdAt ?? new Date(),
        };
    return {
      ...base,
      name: cu?.name || base.name,
      phone: base.phone || cu?.phone || null,
      email: base.email || cu?.email || null,
      creditTransactions: txs,
      account: cu ? { id: cu.id, phoneVerified: !!cu.phoneVerifiedAt, since: cu.createdAt } : null,
      hasCredit: ids.length ? (await this.prisma.loan.count({ where: { clientId: { in: ids }, kind: 'CASH', disbursedAt: { not: null } } })) > 0 : false,
    };
  }

  async updateCreditAccount(user: any, data: { name?: string; email?: string; phone?: string }) {
    if (!user?.cu) return;
    const patch: any = {};
    if (data.name && String(data.name).trim().length >= 3) patch.name = String(data.name).trim().slice(0, 80);
    if (data.email !== undefined) patch.email = data.email ? String(data.email).trim().slice(0, 120) : null;
    if (data.phone) patch.phone = String(data.phone).replace(/\D/g, '').slice(0, 15);
    if (patch.phone) {
      // a new number isn't verified: it can't be used to join business clients
      const cu = await this.prisma.creditUser.findUnique({ where: { id: user.cu }, select: { phone: true } });
      if (String(cu?.phone || '').replace(/\D/g, '').slice(-10) !== patch.phone.slice(-10)) patch.phoneVerifiedAt = null;
      else delete patch.phone;
    }
    if (Object.keys(patch).length) await this.prisma.creditUser.update({ where: { id: user.cu }, data: patch });
  }

  /** Every purchase and loan the person owes, with every business */
  /** Syncro Credit is the cash-loans app: only those (store credit is paid at the shop) */
  async getPortalDebtsAll(user: any) {
    const ids = await this.portalClientIds(user);
    const lists = await Promise.all(ids.map((id) => this.getPortalDebts(id)));
    return lists.flat().filter((d: any) => d.kind === 'CASH').sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  /** What the person still owes shops on store credit ("fiado"): only to tell them it's paid at the shop */
  async portalStoreCredit(user: any) {
    const ids = await this.portalClientIds(user);
    const lists = await Promise.all(ids.map((id) => this.getPortalDebts(id)));
    const byShop = new Map<string, { businessId: string | null; storeName: string; storeLogo: string | null; owed: number }>();
    for (const d of lists.flat() as any[]) {
      if (d.kind === 'CASH' || !(Number(d.remainingBalance) > 0.004)) continue;
      const k = d.businessId || d.storeName || '?';
      const cur = byShop.get(k) ?? { businessId: d.businessId ?? null, storeName: d.storeName || 'Tienda', storeLogo: d.storeLogo ?? null, owed: 0 };
      cur.owed = Math.round((cur.owed + Number(d.remainingBalance)) * 100) / 100;
      byShop.set(k, cur);
    }
    return [...byShop.values()];
  }

  /** The person's history in the app: their cash loans (received, installments paid, late charges) */
  private async portalLoanHistory(ids: string[]) {
    if (!ids.length) return [];
    const loans = await this.prisma.loan.findMany({
      where: { clientId: { in: ids }, kind: 'CASH', disbursedAt: { not: null } },
      include: { installments: { include: { charges: true } } },
    });
    const biz = await this.prisma.business.findMany({ where: { id: { in: [...new Set(loans.map((l) => l.businessId!).filter(Boolean))] } }, select: { id: true, name: true } });
    const nameOf = new Map(biz.map((b) => [b.id, b.name]));
    const out: any[] = [];
    for (const l of loans) {
      const shop = nameOf.get(l.businessId!) ?? 'Comercio';
      out.push({ id: `loan-${l.id}`, type: 'DEBT', amount: l.amount, notes: `Préstamo recibido · ${shop}`, createdAt: l.disbursedAt, loanId: l.id });
      for (const i of l.installments) {
        for (const c of i.charges) out.push({ id: `fee-${c.id}`, type: 'DEBT', amount: c.amount, notes: `${c.name} · cuota ${i.installmentNumber} · ${shop}`, createdAt: c.createdAt, loanId: l.id });
        if (i.paidAmount > 0.004) {
          out.push({ id: `pay-${i.id}`, type: 'PAYMENT', amount: i.paidAmount, notes: `Cuota ${i.installmentNumber} de ${l.installmentsCount}${i.status === 'PAID' ? '' : ' (abono)'} · ${shop}`, createdAt: i.paidAt ?? l.updatedAt, loanId: l.id });
        }
      }
    }
    return out.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  /** Which of the person's clients (and business) a loan belongs to */
  async portalDebtOwner(user: any, loanOrDebtId: string) {
    const ids = await this.portalClientIds(user);
    if (!ids.length) throw new BadRequestException('No tienes deudas con ningún comercio');
    const loan = loanOrDebtId && !String(loanOrDebtId).startsWith('legacy-')
      ? await this.prisma.loan.findFirst({ where: { id: loanOrDebtId, clientId: { in: ids } }, select: { clientId: true } })
      : null;
    const clientId = loan?.clientId ?? user.id ?? ids[0];
    const client = await this.prisma.client.findUnique({ where: { id: clientId }, select: { businessId: true } });
    if (!client?.businessId) throw new BadRequestException('Comercio no encontrado');
    return { clientId, businessId: client.businessId };
  }

  async getClientSubmissionsAll(clientIds: string[]) {
    if (!clientIds.length) return [];
    // only receipts of cash loans (store credit is paid at the shop)
    const cash = await this.prisma.loan.findMany({ where: { clientId: { in: clientIds }, kind: 'CASH' }, select: { id: true } });
    if (!cash.length) return [];
    return this.prisma.paymentSubmission.findMany({ where: { clientId: { in: clientIds }, loanId: { in: cash.map((l) => l.id) } }, orderBy: { createdAt: 'desc' } });
  }

  async getPortalLevel(clientIdOrIds: string | string[]) {
    const clientIds = Array.isArray(clientIdOrIds) ? clientIdOrIds : [clientIdOrIds];
    const LEVELS = [
      { level: 4, name: 'Chispa', from: 0 },
      { level: 3, name: 'Cometa', from: 200 },
      { level: 2, name: 'Órbita', from: 500 },
      { level: 1, name: 'Galaxia', from: 1500 },
    ];
    const paid = await this.prisma.loanInstallment.findMany({
      where: { status: 'PAID', paidAt: { not: null }, loan: { clientId: { in: clientIds }, kind: 'CASH' } },
      select: { amount: true, paidAmount: true, paidAt: true, dueDate: true },
    });
    const endOfDay = (d: Date) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x.getTime(); };
    const paidOnTime = Math.round(paid
      .filter((i) => i.paidAt && i.paidAt.getTime() <= endOfDay(i.dueDate))
      .reduce((sum, i) => sum + (i.paidAmount || i.amount || 0), 0) * 100) / 100;
    const current = [...LEVELS].reverse().find((l) => paidOnTime >= l.from) ?? LEVELS[0];
    const next = LEVELS.find((l) => l.level === current.level - 1) ?? null;
    return {
      level: current.level,
      name: current.name,
      paidOnTime,
      next: next ? { level: next.level, name: next.name, at: next.from, missing: Math.max(0, Math.round((next.from - paidOnTime) * 100) / 100) } : null,
      levels: LEVELS,
    };
  }

  async getPortalDebts(clientId: string) {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
    });
    if (!client) {
      return [];
    }
    // the business the client buys from: its name and logo show next to each purchase
    const ownBusiness = client.businessId
      ? await this.prisma.business.findUnique({ where: { id: client.businessId }, select: { name: true, logo: true } })
      : null;

    // 1. Get all PENDING loans with installments
    const loans = await this.prisma.loan.findMany({
      where: {
        clientId,
        status: 'PENDING',
      },
      include: {
        // every installment (paid ones too): the PWA shows the whole plan and how many are paid
        installments: {
          orderBy: { dueDate: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // 2. Get credit transactions of type DEBT to find sale descriptions
    const debtTxs = await this.prisma.creditTransaction.findMany({
      where: {
        clientId,
        type: 'DEBT',
      },
      orderBy: { createdAt: 'desc' },
    });

    // 3. Build a map of amount+date to saleId/notes (best-effort matching)
    const txMap = new Map<string, { id: string; saleId: string | null; notes: string | null; createdAt: Date; amount: number }>();
    for (const tx of debtTxs) {
      txMap.set(`${tx.amount.toFixed(2)}_${tx.createdAt.toISOString().slice(0, 10)}`, {
        id: tx.id,
        saleId: tx.saleId ?? null,
        notes: tx.notes ?? null,
        createdAt: tx.createdAt,
        amount: tx.amount,
      });
    }

    // Keep track of which credit transactions matched a loan
    const matchedTxIds = new Set<string>();

    // 4. Fetch sale item details for matched/unmatched saleIds
    const uniqueSaleIds = [...new Set(debtTxs.map(t => t.saleId).filter(Boolean))] as string[];
    const sales = uniqueSaleIds.length > 0
      ? await this.prisma.sale.findMany({
          where: { id: { in: uniqueSaleIds } },
          include: {
            business: { select: { name: true, logo: true } },
            branch: { select: { name: true } },
            items: {
              include: {
                variant: {
                  include: { product: true },
                },
              },
            },
          },
        })
      : [];

    const saleMap = new Map(sales.map(s => [s.id, s]));

    // 5. Build loan debt entries
    const loanDebts = loans.map(loan => {
      const dateKey = loan.createdAt.toISOString().slice(0, 10);
      const txInfo = txMap.get(`${loan.amount.toFixed(2)}_${dateKey}`);
      if (txInfo) {
        matchedTxIds.add(txInfo.id);
      }
      const sale = txInfo?.saleId ? saleMap.get(txInfo.saleId) : undefined;

      const itemsSummary = sale?.items?.map((si: any) => ({
        name: si.variant?.product?.name || si.variant?.name || 'Artículo',
        quantity: si.quantity,
        price: si.price,
        subtotal: si.subtotal,
      })) || [];

      const nextInstallment = loan.installments.find((i) => i.status === 'PENDING');

      return {
        loanId: loan.id,
        saleId: txInfo?.saleId ?? null,
        description: (loan as any).kind === 'CASH' ? `Préstamo en efectivo · $${loan.amount.toFixed(2)}` : txInfo?.notes ?? `Compra a crédito`,
        kind: (loan as any).kind ?? 'PURCHASE',
        amount: loan.amount,
        totalToPay: loan.totalToPay,
        remainingBalance: loan.remainingBalance,
        nextPaymentDate: nextInstallment?.dueDate ?? null,
        nextPaymentAmount: nextInstallment?.amount ?? null,
        createdAt: loan.createdAt,
        storeName: (sale as any)?.business?.name || (sale as any)?.branch?.name || ownBusiness?.name || null,
        storeLogo: (sale as any)?.business?.logo || ownBusiness?.logo || null,
        businessId: (sale as any)?.businessId || client.businessId || null,
        installmentsCount: loan.installmentsCount,
        items: itemsSummary,
        installments: loan.installments.map(inst => ({
          id: inst.id,
          number: inst.installmentNumber,
          dueDate: inst.dueDate,
          amount: inst.amount,
          paidAmount: inst.paidAmount,
          remaining: inst.amount - inst.paidAmount,
          status: inst.status,
          lateCharges: (inst as any).lateCharges ?? 0,
        })),
      };
    });

    // 6. Find unmatched DEBT transactions
    const unmatchedTxs = debtTxs.filter(tx => !matchedTxIds.has(tx.id));

    // 7. Apportion remaining balance from client.currentDebt
    const totalLoanRemaining = loans.reduce((sum, l) => sum + l.remainingBalance, 0);
    let legacyDebtToAllocate = Math.max(0, (client.currentDebt || 0) - totalLoanRemaining);

    const legacyDebts = [];
    for (const tx of unmatchedTxs) {
      const allocatedRemaining = Math.min(tx.amount, legacyDebtToAllocate);
      legacyDebtToAllocate -= allocatedRemaining;

      // Only return legacy debts that are still active (allocatedRemaining > 0)
      if (allocatedRemaining > 0) {
        const sale = tx.saleId ? saleMap.get(tx.saleId) : undefined;
        const itemsSummary = sale?.items?.map((si: any) => ({
          name: si.variant?.product?.name || si.variant?.name || 'Artículo',
          quantity: si.quantity,
          price: si.price,
          subtotal: si.subtotal,
        })) || [];

        // Fallback due date
        const fallbackDueDate = client.nextPaymentDate 
          ? new Date(client.nextPaymentDate)
          : new Date(tx.createdAt.getTime() + (client.paymentCycleDays || 15) * 24 * 60 * 60 * 1000);

        legacyDebts.push({
          loanId: `legacy-${tx.id}`,
          saleId: tx.saleId ?? null,
          description: tx.notes ?? `Compra a crédito`,
          amount: tx.amount,
          totalToPay: tx.amount,
          remainingBalance: allocatedRemaining,
          nextPaymentDate: fallbackDueDate,
          nextPaymentAmount: allocatedRemaining,
          createdAt: tx.createdAt,
          storeName: (sale as any)?.business?.name || (sale as any)?.branch?.name || ownBusiness?.name || null,
        storeLogo: (sale as any)?.business?.logo || ownBusiness?.logo || null,
          businessId: (sale as any)?.businessId || client.businessId || null,
          installmentsCount: 1,
          items: itemsSummary,
          installments: [
            {
              id: `legacy-inst-${tx.id}`,
              number: 1,
              dueDate: fallbackDueDate,
              amount: tx.amount,
              paidAmount: tx.amount - allocatedRemaining,
              remaining: allocatedRemaining,
              status: 'PENDING',
            }
          ],
        });
      }
    }

    // 8. Return combined results, sorted by createdAt desc
    return [...loanDebts, ...legacyDebts].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async payInstallment(installmentId: string, paidAmount: number, businessId?: string) {
    return this.prisma.$transaction(async (tx) => {
      // Only an installment of a loan from this business
      const installment = await tx.loanInstallment.findFirst({
        where: { id: installmentId, ...(businessId ? { loan: { client: { businessId } } } : {}) },
        include: { loan: true },
      });

      if (!installment) throw new NotFoundException('Cuota no encontrada');

      const updatedInstallment = await tx.loanInstallment.update({
        where: { id: installmentId },
        data: {
          paidAmount: { increment: paidAmount },
          status: 'PAID',
          paidAt: new Date(),
        },
      });

      // Update Loan Balance
      const remaining = Math.max(0, installment.loan.remainingBalance - paidAmount);
      const isLoanPaid = remaining <= 0.01;

      await tx.loan.update({
        where: { id: installment.loanId },
        data: {
          remainingBalance: remaining,
          status: isLoanPaid ? 'PAID' : 'PENDING',
        },
      });

      // Redistribute remaining balance to other PENDING installments of this loan
      if (!isLoanPaid) {
        const remainingInstallments = await tx.loanInstallment.findMany({
          where: {
            loanId: installment.loanId,
            status: 'PENDING',
            id: { not: installmentId }
          },
          orderBy: { installmentNumber: 'asc' }
        });

        if (remainingInstallments.length > 0) {
          const baseAmt = parseFloat((remaining / remainingInstallments.length).toFixed(2));
          for (let i = 0; i < remainingInstallments.length; i++) {
            const inst = remainingInstallments[i];
            const isLast = i === remainingInstallments.length - 1;
            const newAmt = isLast
              ? parseFloat((remaining - (baseAmt * (remainingInstallments.length - 1))).toFixed(2))
              : baseAmt;

            await tx.loanInstallment.update({
              where: { id: inst.id },
              data: { amount: newAmt }
            });
          }
        }
      } else {
        // If loan is fully paid, mark all other pending installments as paid
        await tx.loanInstallment.updateMany({
          where: {
            loanId: installment.loanId,
            status: 'PENDING',
            id: { not: installmentId }
          },
          data: {
            status: 'PAID',
            paidAmount: 0,
            paidAt: new Date()
          }
        });
      }

      // Register payment in credit book
      await tx.client.update({
        where: { id: installment.loan.clientId },
        data: {
          currentDebt: { decrement: paidAmount },
        },
      });

      await tx.creditTransaction.create({
        data: {
          clientId: installment.loan.clientId,
          amount: -paidAmount,
          type: 'PAYMENT',
          notes: `Pago a cuota #${installment.installmentNumber} de préstamo`,
        },
      });

      return updatedInstallment;
    });
  }

  // --- REWARDS SECTION ---

  async createReward(businessId: string, data: { name: string; description?: string; pointsCost: number; stock?: number; image?: string }) {
    return this.prisma.reward.create({
      data: {
        businessId,
        name: data.name,
        description: data.description,
        pointsCost: data.pointsCost,
        stock: data.stock ?? 0,
        image: data.image,
      },
    });
  }

  async getRewards(businessId: string) {
    return this.prisma.reward.findMany({
      where: { businessId },
      orderBy: { pointsCost: 'asc' },
    });
  }


  /** Businesses that turned off their presence in Syncro Credit (Configuración → Syncro Credit). */
  private async hiddenPortalBusinessIds(): Promise<Set<string>> {
    const rows = await this.prisma.setting.findMany({ where: { syncroCreditVisible: false, businessId: { not: null } }, select: { businessId: true } });
    return new Set(rows.map((r) => r.businessId as string));
  }

  async getPortalBusinesses() {
    // Main branches (stores) of the businesses present in the app, with their own card for "Para ti"
    const hidden = await this.hiddenPortalBusinessIds();
    const branches = await this.prisma.branch.findMany({
      where: {
        businessId: { not: null },
        isMain: true,
      },
      include: {
        business: {
          select: {
            id: true,
            name: true,
            logo: true,
          }
        }
      },
      orderBy: { name: 'asc' }
    });
    const visible = branches.filter((b) => !hidden.has(b.businessId as string));
    const promos = await this.prisma.setting.findMany({
      where: { businessId: { in: [...new Set(visible.map((b) => b.businessId as string))] } },
      select: { businessId: true, syncroCreditPromoTitle: true, syncroCreditPromoText: true },
    });
    const promoOf = new Map(promos.map((p) => [p.businessId, p]));
    return visible.map((b) => {
      const p = promoOf.get(b.businessId);
      return { ...b, promo: p?.syncroCreditPromoTitle ? { title: p.syncroCreditPromoTitle, text: p.syncroCreditPromoText || null } : null };
    });
  }

  async getPortalBusinessBranches(businessId: string) {
    if (!businessId) {
      throw new BadRequestException('El ID del negocio es requerido');
    }
    if ((await this.hiddenPortalBusinessIds()).has(businessId)) {
      throw new NotFoundException('Este comercio no está disponible en Syncro Credit');
    }
    return this.prisma.branch.findMany({
      where: { businessId },
      orderBy: [{ isMain: 'desc' }, { name: 'asc' }]
    });
  }


  async getPortalProducts(branchId: string) {
    if (!branchId) {
      throw new BadRequestException('El ID de la sucursal es requerido');
    }

    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId }
    });

    if (!branch) {
      throw new NotFoundException('Sucursal no encontrada');
    }

    const businessId = branch.businessId;
    if (!businessId) {
      throw new BadRequestException('La sucursal no está asociada a ningún negocio');
    }
    if ((await this.hiddenPortalBusinessIds()).has(businessId)) {
      throw new NotFoundException('Este comercio no está disponible en Syncro Credit');
    }

    const products = await this.prisma.product.findMany({
      where: { businessId },
      include: {
        category: true,
        variants: {
          include: {
            inventory: {
              where: { branchId }
            }
          }
        }
      },
      orderBy: { name: 'asc' }
    });

    return products.map(p => {
      const mappedVariants = p.variants.map(v => {
        const branchInventory = v.inventory.find(inv => inv.branchId === branchId);
        const stock = branchInventory ? branchInventory.quantity : 0;
        return {
          id: v.id,
          name: v.name,
          sku: v.sku,
          barcode: v.barcode,
          price: v.price,
          promoPrice: v.promoPrice,
          bulkPrice: v.bulkPrice,
          stock,
        };
      });

      const totalStock = mappedVariants.reduce((acc, v) => acc + v.stock, 0);

      return {
        id: p.id,
        name: p.name,
        description: p.description,
        image: p.image,
        category: p.category ? { id: p.category.id, name: p.category.name } : null,
        variants: mappedVariants,
        totalStock
      };
    });
  }

  async redeemReward(clientId: string, rewardId: string, businessId?: string) {
    await this.findOne(clientId, businessId);
    const result = await this.prisma.$transaction(async (tx) => {
      const client = await tx.client.findUnique({ where: { id: clientId } });
      const reward = await tx.reward.findFirst({ where: { id: rewardId, ...(businessId ? { businessId } : {}) } });

      if (!client) throw new NotFoundException('Cliente no encontrado');
      if (!reward) throw new NotFoundException('Premio no encontrado');
      if (client.accumulatedPoints < reward.pointsCost) {
        throw new Error('Puntos insuficientes para canjear este premio');
      }
      if (reward.stock <= 0) {
        throw new Error('Este premio se encuentra agotado temporalmente');
      }

      // Deduct points from client
      const updatedClient = await tx.client.update({
        where: { id: clientId },
        data: {
          accumulatedPoints: { decrement: reward.pointsCost },
        },
      });

      // Deduct stock from reward
      await tx.reward.update({
        where: { id: rewardId },
        data: {
          stock: { decrement: 1 },
        },
      });

      // Create RedeemedReward log
      const redemption = await tx.redeemedReward.create({
        data: {
          clientId,
          rewardId,
          pointsSpent: reward.pointsCost,
        },
      });

      // Create a record in credit transactions to document point redemption
      await tx.creditTransaction.create({
        data: {
          clientId,
          amount: 0,
          type: 'PAYMENT',
          notes: `Canje de Premio: ${reward.name} (-${reward.pointsCost} pts)`,
        },
      });

      return { redemption, updatedClient };
    });
    return {
      redemption: result.redemption,
      updatedClient: this.sanitizeClient(result.updatedClient),
    };
  }

  /** What the customer portal may know about a business: never the supervisor PIN or the bot's phones. */
  async getSettings(businessId: string) {
    // Golden rule: without a business there is nothing to show (an undefined filter would match
    // ANY business and hand out someone else's payment details)
    if (!businessId) return {};
    const settings = await this.prisma.setting.findFirst({
      where: { businessId }
    });
    if (!settings) return {};
    const { discountPin, pinPermissions, whatsappAuthorizedPhones, whatsappBotEnabled, financeSettings, ...safe } = settings as any;
    return safe;
  }

  /**
   * Creates the SyncroCredit activation code and sends it to the client's WhatsApp, so the
   * cashier never sees it. Only when WhatsApp can't be used is the code returned to the POS.
   */
  async generateActivationCode(
    clientId: string,
    businessId: string,
    customLimit?: number,
    purpose: 'activation' | 'reset' | 'gym' = 'activation',
    supervisorPin?: string,
    role?: string,
  ) {
    const activationCode = Math.floor(100000 + Math.random() * 900000).toString();
    const activationCodeExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const client = await this.findOne(clientId, businessId);
    const policy = await this.prisma.setting.findFirst({
      where: { businessId },
      select: { syncroCreditInitialLimit: true, syncroCreditMaxLimit: true, discountPin: true },
    });

    // The limit comes from the owner's policy; the cashier can only change it with the supervisor PIN
    let creditLimit: number | undefined;
    if (purpose === 'activation') {
      if (customLimit !== undefined && customLimit !== null && Number(customLimit) > 0) {
        await this.assertSupervisor(businessId, role, supervisorPin, policy?.discountPin);
        creditLimit = Number(customLimit);
      } else if (!(client.creditLimit > 0)) {
        creditLimit = policy?.syncroCreditInitialLimit ?? 30;
      }
      if (creditLimit !== undefined && creditLimit < client.currentDebt) {
        throw new BadRequestException(`El límite de crédito ($${creditLimit} USD) no puede ser menor a la de deuda actual del cliente ($${client.currentDebt.toFixed(2)} USD)`);
      }
    }
    await this.prisma.client.update({
      where: { id: clientId },
      data: {
        activationCode,
        activationCodeExpires,
        ...(creditLimit !== undefined && creditLimit > 0 ? { creditLimit } : {}),
      },
    });

    const phone = (client.phone || '').replace(/\D/g, '');
    if (phone.length < 8) {
      return { activationCode, sent: false, reason: 'El cliente no tiene WhatsApp registrado' };
    }
    const status = await this.whatsappService.getStatus(businessId);
    if (!status.connected) {
      return { activationCode, sent: false, reason: 'El WhatsApp del negocio no está conectado' };
    }

    const settings = await this.prisma.setting.findFirst({ where: { businessId }, select: { businessName: true } });
    const businessName = settings?.businessName || 'tu tienda';
    const appBase = (process.env.API_URL || '').replace(/\/api\/?$/, '');
    const portalUrl = process.env.PORTAL_URL || (appBase ? `${appBase}/portal` : '');
    const firstName = (client.name || '').trim().split(/\s+/)[0];
    const intro = purpose === 'reset'
      ? `Hola ${firstName}, este es tu código para restablecer tu contraseña de *SyncroCredit* en *${businessName}*:`
      : purpose === 'gym'
        ? `Hola ${firstName}, ya puedes usar la app de *${businessName}*: tu plan, tus reservas de clases y tu rutina.\n\nTu código para crear tu contraseña es:`
        : `Hola ${firstName}, *${businessName}* te dio acceso a *SyncroCredit* con un límite de *$${Number(creditLimit ?? client.creditLimit).toFixed(0)}*.\n\nTu código de activación es:`;
    const text = [
      intro,
      '',
      `*${activationCode}*`,
      '',
      portalUrl ? `${purpose === 'reset' ? 'Ingresa aquí' : 'Actívalo aquí'} con tu cédula: ${portalUrl}` : purpose === 'gym' ? 'Entra a la app con tu cédula.' : 'Ingresa al portal de SyncroCredit con tu cédula.',
      'Vence en 24 horas. No lo compartas con nadie, ni con el personal de la tienda.',
    ].join('\n');
    const masked = text.replace(activationCode, '••••••');

    try {
      await this.whatsappService.sendTextMessage(phone, text, businessId, undefined, undefined, masked);
      return { sent: true, sentTo: `+${phone}` };
    } catch (e) {
      return { activationCode, sent: false, reason: 'No se pudo enviar por WhatsApp' };
    }
  }

  async requestLoan(clientId: string, amount: number, businessId: string) {
    if (![20, 30, 40, 50].includes(amount)) {
      throw new BadRequestException('Monto de préstamo inválido para el Nivel 1. Debe ser 20, 30, 40 o 50 USD.');
    }

    const client = await this.prisma.client.findFirst({
      where: { id: clientId, businessId },
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');

    const activeLoans = await this.prisma.loan.findMany({
      where: {
        clientId,
        status: { in: ['REQUESTED' as any, 'APPROVED_PENDING_DISBURSEMENT' as any, 'PENDING' as any, 'OVERDUE' as any] },
      },
    });
    if (activeLoans.length > 0) {
      throw new BadRequestException('Ya tienes una solicitud de préstamo activa o un préstamo pendiente de pago.');
    }

    const interest = amount * 0.20;
    const totalToPay = amount + interest;

    return this.prisma.loan.create({
      data: {
        clientId,
        amount,
        interestRate: 20,
        totalToPay,
        remainingBalance: totalToPay,
        installmentsCount: 4, // Default, updated on disbursement
        status: 'REQUESTED' as any,
      },
    });
  }

  async getPendingRequests(businessId: string) {
    const loans = await this.prisma.loan.findMany({
      where: {
        status: { in: ['REQUESTED' as any, 'APPROVED_PENDING_DISBURSEMENT' as any] },
        client: { businessId },
      },
      include: {
        client: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return loans.map((loan) => ({
      ...loan,
      client: this.sanitizeClient(loan.client),
    }));
  }

  async approveLoan(loanId: string, businessId: string) {
    const loan = await this.prisma.loan.findFirst({
      where: { id: loanId, client: { businessId } },
    });
    if (!loan) throw new NotFoundException('Préstamo no encontrado');
    if (loan.status !== 'REQUESTED') {
      throw new BadRequestException('El préstamo no se encuentra en estado solicitado');
    }
    return this.prisma.loan.update({
      where: { id: loanId },
      data: { status: 'APPROVED_PENDING_DISBURSEMENT' as any },
    });
  }

  async disburseLoan(loanId: string, installmentsCount: number, period: 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY', businessId: string) {
    const loan = await this.prisma.loan.findFirst({
      where: { id: loanId, client: { businessId } },
      include: { client: true },
    });
    if (!loan) throw new NotFoundException('Préstamo no encontrado');
    if (loan.status !== ('APPROVED_PENDING_DISBURSEMENT' as any)) {
      throw new BadRequestException('El préstamo no está aprobado para desembolso');
    }

    return this.prisma.$transaction(async (tx) => {
      // Update Loan status and installmentsCount
      const updatedLoan = await tx.loan.update({
        where: { id: loanId },
        data: {
          status: 'PENDING',
          installmentsCount,
        },
      });

      const totalToPay = loan.totalToPay;
      const installmentAmount = parseFloat((totalToPay / installmentsCount).toFixed(2));
      const now = new Date();
      const intervalDays = period === 'WEEKLY' ? 7 : period === 'BIWEEKLY' ? 15 : 30;
      let firstDueDate: Date | null = null;

      // Create Installments
      for (let i = 1; i <= installmentsCount; i++) {
        const dueDate = new Date(now.getTime() + i * intervalDays * 24 * 60 * 60 * 1000);
        if (i === 1) firstDueDate = dueDate;

        await tx.loanInstallment.create({
          data: {
            loanId: loan.id,
            installmentNumber: i,
            dueDate,
            amount: i === installmentsCount
              ? parseFloat((totalToPay - (installmentAmount * (installmentsCount - 1))).toFixed(2))
              : installmentAmount,
            paidAmount: 0,
            status: 'PENDING',
          },
        });
      }

      // Update Client currentDebt and nextPaymentDate
      await tx.client.update({
        where: { id: loan.clientId },
        data: {
          currentDebt: { increment: totalToPay },
          nextPaymentDate: loan.client.nextPaymentDate || firstDueDate || new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000),
        },
      });

      // Create CreditTransaction record
      const interest = totalToPay - loan.amount;
      await tx.creditTransaction.create({
        data: {
          clientId: loan.clientId,
          amount: totalToPay,
          type: 'DEBT',
          notes: `Préstamo de efectivo desembolsado: $${loan.amount} USD + $${interest.toFixed(2)} USD de intereses (20% semanal)`,
        },
      });

      return updatedLoan;
    });
  }

  async toggleSuspension(clientId: string, businessId: string) {
    const client = await this.prisma.client.findFirst({
      where: { id: clientId, businessId }
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');

    const updated = await this.prisma.client.update({
      where: { id: clientId },
      data: { isSuspended: !client.isSuspended }
    });

    return this.sanitizeClient(updated);
  }

  async deleteAccount(clientId: string, securityPin: string, businessId: string) {
    const settings = await this.prisma.setting.findFirst({
      where: { businessId }
    });
    if (!settings?.discountPin || settings.discountPin !== securityPin) {
      throw new BadRequestException('PIN de seguridad incorrecto');
    }

    const client = await this.prisma.client.findFirst({
      where: { id: clientId, businessId }
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');

    await this.prisma.$transaction(async (tx) => {
      // Clear credentials, suspension, credit limit, and current debt
      await tx.client.update({
        where: { id: clientId },
        data: {
          password: null,
          activationCode: null,
          activationCodeExpires: null,
          currentDebt: 0,
          nextPaymentDate: null,
          creditLimit: 0,
          isSuspended: false,
        }
      });

      // Delete all loans (this will cascade delete installments)
      await tx.loan.deleteMany({
        where: { clientId }
      });

      // Delete all credit transactions
      await tx.creditTransaction.deleteMany({
        where: { clientId }
      });
    });

    return { success: true };
  }

  async submitPayment(
    clientId: string,
    businessId: string,
    data: { debtId: string; loanId?: string; amount: number; receiptUrl: string; referenceNumber?: string },
  ) {
    const { debtId, loanId, amount, receiptUrl, referenceNumber } = data;

    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');

    const submission = await this.prisma.paymentSubmission.create({
      data: {
        clientId,
        businessId,
        loanId: loanId || null,
        debtId,
        amount,
        receiptUrl,
        referenceNumber: referenceNumber || null,
        status: 'PENDING',
      },
      include: {
        client: true,
      },
    });

    // Notify business via WebSocket and DB Notification
    try {
      const branch = await this.prisma.branch.findFirst({
        where: { businessId, isMain: true },
      }) || await this.prisma.branch.findFirst({
        where: { businessId },
      });

      if (branch) {
        await this.notificationsService.create({
          type: 'ALERT',
          title: 'Nuevo Abono Recibido',
          message: `El cliente ${client.name} ha reportado un pago de $${amount.toFixed(2)} USD vía Pago Móvil.`,
          branchId: branch.id,
        });
      }
    } catch (err) {
      console.error('Error creating notification for payment submission', err);
    }

    return submission;
  }

  async getClientSubmissions(clientId: string) {
    return this.prisma.paymentSubmission.findMany({
      where: { clientId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPendingSubmissions(businessId: string) {
    return this.prisma.paymentSubmission.findMany({
      where: { businessId },
      include: {
        client: {
          select: { id: true, name: true, documentId: true, phone: true, currentDebt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async approveSubmission(submissionId: string, businessId: string) {
    const submission = await this.prisma.paymentSubmission.findFirst({
      where: { id: submissionId, businessId, status: 'PENDING' },
    });
    if (!submission) throw new NotFoundException('Solicitud de abono no encontrada o ya procesada');

    // Update submission status
    await this.prisma.paymentSubmission.update({
      where: { id: submissionId },
      data: { status: 'APPROVED' },
    });

    // Call existing registerPayment to update debt and log transaction
    await this.registerPayment(
      submission.clientId,
      {
        amount: submission.amount,
        notes: `Abono PWA Pago Móvil validado [Ref: ${submission.id.substring(0, 8)}]`,
      },
      businessId,
    );

    return { success: true };
  }

  async rejectSubmission(submissionId: string, businessId: string) {
    const submission = await this.prisma.paymentSubmission.findFirst({
      where: { id: submissionId, businessId, status: 'PENDING' },
    });
    if (!submission) throw new NotFoundException('Solicitud de abono no encontrada o ya procesada');

    // Update status to REJECTED
    await this.prisma.paymentSubmission.update({
      where: { id: submissionId },
      data: { status: 'REJECTED' },
    });

    return { success: true };
  }

  // --- DELIVERY FLOW METHODS ---

  async createDeliveryOrder(clientId: string, businessId: string, data: any) {
    const { products, total, lat, lng, address, phone } = data;

    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');

    const order = await this.prisma.deliveryOrder.create({
      data: {
        clientId,
        businessId,
        products: products || [],
        total: parseFloat(String(total)),
        lat: parseFloat(String(lat)),
        lng: parseFloat(String(lng)),
        address: address || null,
        phone: phone || client.phone,
        clientName: client.name,
        status: 'PENDING',
      },
    });

    // Notify business via DB Notification
    try {
      const branch = await this.prisma.branch.findFirst({
        where: { businessId, isMain: true },
      }) || await this.prisma.branch.findFirst({
        where: { businessId },
      });

      if (branch) {
        await this.notificationsService.create({
          type: 'ALERT',
          title: 'Nuevo Pedido Delivery',
          message: `El cliente ${client.name} ha solicitado un delivery por $${total.toFixed(2)} USD.`,
          branchId: branch.id,
        });
      }
    } catch (err) {
      console.error('Error creating notification for delivery order', err);
    }

    return order;
  }

  async getPortalDeliveryOrders(clientId: string) {
    return this.prisma.deliveryOrder.findMany({
      where: { clientId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getActiveDeliveryOrder(clientId: string) {
    return this.prisma.deliveryOrder.findFirst({
      where: {
        clientId,
        status: { in: ['PENDING', 'APPROVED', 'SHIPPED', 'ON_THE_WAY'] },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getDeliveryOrders(businessId: string) {
    return this.prisma.deliveryOrder.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateDeliveryOrderStatus(id: string, status: string, businessId: string) {
    const order = await this.prisma.deliveryOrder.findFirst({
      where: { id, businessId },
    });
    if (!order) throw new NotFoundException('Pedido de delivery no encontrado');

    return this.prisma.deliveryOrder.update({
      where: { id },
      data: { status },
    });
  }

  async cancelDeliveryOrder(id: string, clientId: string) {
    const order = await this.prisma.deliveryOrder.findFirst({
      where: { id, clientId },
    });
    if (!order) throw new NotFoundException('Pedido de delivery no encontrado');

    if (order.status !== 'PENDING' && order.status !== 'APPROVED') {
      throw new BadRequestException('No se puede cancelar el pedido en este estado');
    }

    return this.prisma.deliveryOrder.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
  }

  async deleteDeliveryOrder(id: string, businessId: string) {
    const order = await this.prisma.deliveryOrder.findFirst({
      where: { id, businessId },
    });
    if (!order) throw new NotFoundException('Pedido de delivery no encontrado');

    return this.prisma.deliveryOrder.delete({
      where: { id },
    });
  }
}
