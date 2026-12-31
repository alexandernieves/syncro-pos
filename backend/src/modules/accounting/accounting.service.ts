import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  NON_OPEX_CATEGORIES,
  assertPeriodOpen,
  ensureDefaultTreasuryAccounts,
  recordTreasuryTx,
} from '../../common/treasury';
import { Currency, fromUsd, isCurrency, ratesFrom, round2, toUsd } from '../../common/currency';
import { isManager } from '../movements/movements.service';
import { randomUUID } from 'crypto';

const MANAGER_ROLES_SET = new Set(['ownerpos', 'owner', 'admin', 'superadmin']);
const checkManager = (role?: string) => MANAGER_ROLES_SET.has(String(role || '').toLowerCase()) || isManager(role);

@Injectable()
export class AccountingService {
  constructor(private prisma: PrismaService) {}

  async create(data: any) {
    const { amount, businessId, occurredAt, ...rest } = data;
    const when = occurredAt ? new Date(occurredAt) : new Date();
    if (businessId) {
      await assertPeriodOpen(this.prisma, businessId, when);
    }
    return (this.prisma.accountingEntry as any).create({
      data: {
        ...rest,
        businessId: businessId ?? undefined,
        nature: rest.nature || 'OPERATING',
        amount: Number(amount),
        createdAt: when,
      },
    });
  }

  async findAll(businessId: string) {
    return (this.prisma.accountingEntry as any).findMany({
      where: {
        OR: [{ branch: { businessId } }, { businessId }],
      },
      include: {
        user: { select: { id: true, name: true, email: true, role: true, avatar: true } },
        sale: true,
        branch: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  async getAdvancedStats(businessId: string, branchId?: string, startDate?: string, endDate?: string) {
    const queryWhere: any = {
      branch: { businessId },
      status: { not: 'CANCELLED' },
    };
    if (branchId) queryWhere.branchId = branchId;
    if (startDate || endDate) {
      queryWhere.createdAt = {};
      if (startDate) queryWhere.createdAt.gte = new Date(startDate);
      if (endDate) queryWhere.createdAt.lte = new Date(endDate);
    }

    const sales = await this.prisma.sale.findMany({
      where: queryWhere,
      include: {
        items: { include: { variant: true } },
        payments: true,
      },
    });

    const totalSales = round2(sales.reduce((acc, s) => acc + s.total, 0));
    const totalNetSales = round2(sales.reduce((acc, s) => acc + s.subtotal, 0));
    const totalTickets = sales.length;

    let totalCogs = 0;
    let totalUnits = 0;
    sales.forEach((s) => {
      s.items.forEach((item: any) => {
        totalCogs += (item.cost || 0) * item.quantity;
        totalUnits += item.quantity;
      });
    });
    totalCogs = round2(totalCogs);

    const grossMargin = round2(totalNetSales - totalCogs);
    const grossMarginPercentage = totalNetSales > 0 ? round2((grossMargin / totalNetSales) * 100) : 0;

    const ticketPromedio = totalTickets > 0 ? round2(totalSales / totalTickets) : 0;
    const upt = totalTickets > 0 ? round2(totalUnits / totalTickets) : 0;

    const paymentMethods: Record<string, number> = {};
    sales.forEach((s) => {
      s.payments.forEach((p) => {
        paymentMethods[p.method] = round2((paymentMethods[p.method] || 0) + p.amount);
      });
    });

    const dateFilter = queryWhere.createdAt ? { createdAt: queryWhere.createdAt } : {};

    // True Operating Expenses: exclude inventory purchases, supplier payments, owner draws, returns & legacy GASTO_OPERATIVO
    const [ledgerExpenses, branchExpenses] = await Promise.all([
      this.prisma.accountingEntry.findMany({
        where: {
          OR: [{ branch: { businessId } }, { businessId }],
          ...(branchId ? { branchId } : {}),
          ...dateFilter,
          type: 'EXPENSE',
          category: { notIn: Array.from(NON_OPEX_CATEGORIES) },
        },
      }),
      this.prisma.expense.findMany({
        where: {
          branch: { businessId },
          ...(branchId ? { branchId } : {}),
          ...dateFilter,
        },
      }),
    ]);

    const operatingExpenses = round2(
      ledgerExpenses.reduce((acc, e) => acc + e.amount, 0) +
        branchExpenses.reduce((acc, e) => acc + e.amount, 0),
    );

    const netProfit = round2(grossMargin - operatingExpenses);

    const inventoryFilter: any = { branch: { businessId } };
    if (branchId) inventoryFilter.branchId = branchId;
    const inventory = await this.prisma.inventory.findMany({
      where: inventoryFilter,
      include: { variant: true },
    });
    const totalInventoryValue = round2(
      inventory.reduce((acc, i) => acc + (i.variant.cost || 0) * i.quantity, 0),
    );

    const trendDays = 7;
    const trend = [];
    for (let i = trendDays - 1; i >= 0; i--) {
      const base = new Date();
      base.setDate(base.getDate() - i);
      const dayStart = new Date(base);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(base);
      dayEnd.setHours(23, 59, 59, 999);
      const daySales = sales.filter((s) => s.createdAt >= dayStart && s.createdAt <= dayEnd);
      trend.push({
        date: dayStart.toISOString().split('T')[0],
        revenue: round2(daySales.reduce((acc, s) => acc + s.total, 0)),
        orders: daySales.length,
      });
    }

    return {
      revenue: {
        totalSales,
        totalNetSales,
        totalTickets,
        ticketPromedio,
        upt,
      },
      profitability: {
        cogs: totalCogs,
        grossMargin,
        grossMarginPercentage,
        operatingExpenses,
        netProfit,
        netMarginPercentage: totalSales > 0 ? round2((netProfit / totalSales) * 100) : 0,
      },
      inventory: {
        totalValue: totalInventoryValue,
      },
      payments: paymentMethods,
      trend,
      topProducts: Object.entries(
        sales.flatMap((s) => s.items).reduce((acc: any, item: any) => {
          const name = item.variant?.name || 'Desconocido';
          const profit = (item.price - (item.cost || 0)) * item.quantity;
          if (!acc[name]) acc[name] = { name, profit: 0, quantity: 0 };
          acc[name].profit = round2(acc[name].profit + profit);
          acc[name].quantity += item.quantity;
          return acc;
        }, {}),
      )
        .map(([_, val]) => val)
        .sort((a: any, b: any) => b.profit - a.profit)
        .slice(0, 5),
    };
  }

  async getStats(businessId: string) {
    const [incomeAggregate, expenseAggregate] = await Promise.all([
      this.prisma.accountingEntry.aggregate({
        where: {
          OR: [{ branch: { businessId } }, { businessId }],
          type: 'INCOME',
          category: { notIn: ['MOV_APORTE_DUENO', 'EXCEDENTE_INVENTARIO'] },
        },
        _sum: { amount: true },
      }),
      this.prisma.accountingEntry.aggregate({
        where: {
          OR: [{ branch: { businessId } }, { businessId }],
          type: 'EXPENSE',
          category: { notIn: Array.from(NON_OPEX_CATEGORIES) },
        },
        _sum: { amount: true },
      }),
    ]);

    const totalIncome = round2(incomeAggregate._sum?.amount || 0);
    const totalExpense = round2(expenseAggregate._sum?.amount || 0);
    return {
      totalIncome,
      totalExpense,
      balance: round2(totalIncome - totalExpense),
    };
  }

  async getInvestmentBySupplier(businessId: string) {
    const invoices = await this.prisma.supplierInvoice.findMany({
      where: { supplier: { businessId } },
      include: { supplier: { select: { name: true } } },
    });

    if (invoices.length > 0) {
      const map: Record<string, number> = {};
      for (const inv of invoices) {
        const name = inv.supplier?.name || 'Otros';
        map[name] = round2((map[name] || 0) + inv.total);
      }
      return Object.entries(map)
        .map(([name, total]) => ({ name, total }))
        .sort((a, b) => b.total - a.total);
    }

    const entries = await this.prisma.accountingEntry.findMany({
      where: {
        OR: [{ branch: { businessId } }, { businessId }],
        category: 'COMPRA_INVENTARIO',
      },
    });
    const investment = entries.reduce((acc: Record<string, number>, entry: any) => {
      const match = entry.description.split('Proveedor: ')[1]?.split(' (')[0];
      const supplierName = match || entry.description.split('(')[1]?.replace(')', '') || 'Otros';
      acc[supplierName] = round2((acc[supplierName] || 0) + entry.amount);
      return acc;
    }, {});
    return Object.entries(investment).map(([name, total]) => ({ name, total }));
  }

  // ═════════════════════════════════════════════════════════════════════════════
  // 1. FINANCIAL STATEMENTS (P&L + REAL CASH FLOW + UNFORCED BALANCE SHEET)
  // ═════════════════════════════════════════════════════════════════════════════

  async getFinancialStatements(
    businessId: string,
    branchId?: string,
    startDate?: string,
    endDate?: string,
  ) {
    const now = new Date();
    const from = startDate
      ? new Date(startDate)
      : new Date(now.getFullYear(), now.getMonth(), 1);
    const to = endDate
      ? new Date(endDate)
      : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    const dateFilter = { gte: from, lte: to };

    const saleWhere: any = {
      branch: { businessId },
      createdAt: dateFilter,
      status: { not: 'CANCELLED' },
    };
    if (branchId) saleWhere.branchId = branchId;

    const invWhere: any = { branch: { businessId } };
    if (branchId) invWhere.branchId = branchId;

    const setting = await this.prisma.setting.findFirst({ where: { businessId } });
    const rates = ratesFrom(setting);

    // 1. Sales & Returns
    const [sales, returns] = await Promise.all([
      this.prisma.sale.findMany({
        where: saleWhere,
        include: {
          items: { include: { variant: true } },
          payments: true,
        },
      }),
      this.prisma.saleReturn.findMany({
        where: {
          sale: {
            branch: { businessId },
            ...(branchId ? { branchId } : {}),
          },
          createdAt: dateFilter,
        },
        include: { items: true },
      }),
    ]);

    const rawGrossRevenue = round2(sales.reduce((s, r) => s + r.total, 0));
    const returnsTotal = round2(returns.reduce((s, r) => s + r.total, 0));
    const returnsSubtotal = round2(returns.reduce((s, r) => s + r.subtotal, 0));
    const returnsTax = round2(returns.reduce((s, r) => s + r.taxAmount, 0));

    const grossRevenue = round2(Math.max(0, rawGrossRevenue - returnsTotal));
    const salesTax = round2(
      Math.max(0, sales.reduce((s, r) => s + (r.taxAmount || 0) + (r.igtfAmount || 0), 0) - returnsTax),
    );
    const netRevenue = round2(Math.max(0, sales.reduce((s, r) => s + r.subtotal, 0) - returnsSubtotal));

    let cogs = 0;
    let totalUnits = 0;
    sales.forEach((sale) => {
      sale.items.forEach((item: any) => {
        cogs += (item.cost || 0) * item.quantity;
        totalUnits += item.quantity;
      });
    });
    cogs = round2(cogs);

    const grossProfit = round2(netRevenue - cogs);
    const grossMarginPct = netRevenue > 0 ? round2((grossProfit / netRevenue) * 100) : 0;

    // 2. Clean Operating Expenses, Shrinkage, Other Income & Owner Equity
    const [entriesInPeriod, branchExpenses] = await Promise.all([
      this.prisma.accountingEntry.findMany({
        where: {
          OR: [{ branch: { businessId } }, { businessId }],
          ...(branchId ? { branchId } : {}),
          createdAt: dateFilter,
        },
      }),
      this.prisma.expense.findMany({
        where: {
          branch: { businessId },
          ...(branchId ? { branchId } : {}),
          createdAt: dateFilter,
        },
      }),
    ]);

    const byCategory: Record<string, number> = {};
    let totalOpex = 0;
    let shrinkageLoss = 0;
    let shrinkageGain = 0;
    let otherIncome = 0;
    let ownerWithdrawals = 0;
    let ownerContributions = 0;
    let inventoryPurchasedInPeriod = 0;

    for (const e of entriesInPeriod) {
      const cat = e.category || 'OTROS';
      if (e.type === 'EXPENSE') {
        if (cat === 'COMPRA_INVENTARIO') {
          inventoryPurchasedInPeriod += e.amount;
          continue;
        }
        if (cat === 'MERMA_INVENTARIO') {
          shrinkageLoss += e.amount;
          continue;
        }
        if (cat === 'MOV_RETIRO_DUENO') {
          ownerWithdrawals += e.amount;
          continue;
        }
        if (NON_OPEX_CATEGORIES.has(cat)) continue;

        byCategory[cat] = round2((byCategory[cat] || 0) + e.amount);
        totalOpex += e.amount;
      } else if (e.type === 'INCOME') {
        if (cat === 'VENTA_POS') continue;
        if (cat === 'MOV_APORTE_DUENO') {
          ownerContributions += e.amount;
          continue;
        }
        if (cat === 'EXCEDENTE_INVENTARIO') {
          shrinkageGain += e.amount;
          continue;
        }
        if (cat === 'DEVOLUCION_PROVEEDOR' || (e as any).nature === 'INVENTORY_ASSET') {
          continue;
        }
        if (cat.startsWith('MOV_') || cat !== 'VENTA_POS') {
          otherIncome += e.amount;
        }
      }
    }

    for (const ex of branchExpenses) {
      const cat = ex.category || 'OTROS';
      byCategory[cat] = round2((byCategory[cat] || 0) + ex.amount);
      totalOpex += ex.amount;
    }

    const totalOperatingExpenses = round2(totalOpex);
    const netShrinkage = round2(shrinkageLoss - shrinkageGain);
    otherIncome = round2(otherIncome);

    // 4. REAL TREASURY BALANCES + EXPLICIT FX GAIN / LOSS
    const treasuryAccounts = await ensureDefaultTreasuryAccounts(this.prisma, businessId);
    const activeAccounts = treasuryAccounts.filter((a) => a.isActive && (!branchId || !a.branchId || a.branchId === branchId));

    const cashAccounts = activeAccounts.map((acc) => {
      const cur: Currency = isCurrency(acc.currency) ? acc.currency : 'USD';
      const balanceUsd = cur === 'USD' ? round2(acc.currentBalance) : round2(toUsd(acc.currentBalance, cur, rates));
      return {
        id: acc.id,
        name: acc.name,
        type: acc.type,
        currency: acc.currency,
        balanceNative: round2(acc.currentBalance),
        balanceUsd,
      };
    });

    const cashAndBanks = round2(cashAccounts.reduce((s, a) => s + a.balanceUsd, 0));

    // Calculate FX gain/loss on non-USD treasury movements up to period end
    const nonUsdAccounts = activeAccounts.filter((a) => isCurrency(a.currency) && a.currency !== 'USD');
    let exchangeGainLoss = 0;
    if (nonUsdAccounts.length > 0) {
      const nonUsdTxs = await (this.prisma as any).treasuryTransaction.findMany({
        where: {
          businessId,
          accountId: { in: nonUsdAccounts.map((a) => a.id) },
          occurredAt: { lte: to },
        },
        select: { accountId: true, type: true, amountUsd: true, amountCurrency: true },
      });
      for (const acc of nonUsdAccounts) {
        const cur = acc.currency as Currency;
        const accTxs = nonUsdTxs.filter((t: any) => t.accountId === acc.id);
        if (accTxs.length === 0) continue;
        let trackedUsd = 0;
        let trackedNative = 0;
        for (const t of accTxs) {
          const isIn = t.type === 'IN' || t.type === 'TRANSFER_IN' || t.type === 'OPENING';
          trackedUsd += isIn ? Number(t.amountUsd || 0) : -Number(t.amountUsd || 0);
          trackedNative += isIn ? Number(t.amountCurrency || 0) : -Number(t.amountCurrency || 0);
        }
        const currentTrackedUsd = toUsd(trackedNative, cur, rates);
        exchangeGainLoss += currentTrackedUsd - trackedUsd;
      }
    }
    exchangeGainLoss = round2(exchangeGainLoss);

    const operatingProfit = round2(grossProfit + otherIncome - netShrinkage - totalOperatingExpenses);
    const netProfit = round2(operatingProfit + exchangeGainLoss);
    const netMarginPct = grossRevenue > 0 ? round2((netProfit / grossRevenue) * 100) : 0;

    // 3. REAL CASH FLOW (Flujo de Efectivo del período)
    const [creditCollectedAgg, supplierPaymentsAgg] = await Promise.all([
      this.prisma.creditTransaction.aggregate({
        where: {
          client: { businessId },
          type: 'PAYMENT',
          createdAt: dateFilter,
        },
        _sum: { amount: true },
      }),
      this.prisma.supplierPayment.aggregate({
        where: {
          supplier: { businessId },
          createdAt: dateFilter,
        },
        _sum: { amount: true },
      }),
    ]);

    // POS payments actually collected (exclude CREDIT / WALLET and deduct cash change)
    let salesCashCollected = 0;
    for (const s of sales) {
      const nonCredit = s.payments
        .filter((p) => p.method !== 'CREDIT' && p.method !== 'WALLET')
        .reduce((acc, p) => acc + p.amount, 0);
      const netCollected = Math.max(0, nonCredit - (s.changeUsd || 0));
      salesCashCollected += netCollected;
    }
    salesCashCollected = round2(salesCashCollected);

    const creditPaymentsCollected = round2(Math.abs(creditCollectedAgg._sum?.amount || 0));
    const supplierPaymentsPaid = round2(supplierPaymentsAgg._sum?.amount || 0);
    ownerContributions = round2(ownerContributions);
    ownerWithdrawals = round2(ownerWithdrawals);

    const totalCashInflows = round2(salesCashCollected + creditPaymentsCollected + otherIncome + ownerContributions);
    const totalCashOutflows = round2(totalOperatingExpenses + supplierPaymentsPaid + returnsTotal + ownerWithdrawals);
    const netCashFlow = round2(totalCashInflows - totalCashOutflows);

    const [clientsWithDebt, clientsWithWallet, activeLoans, inventory, pendingInvoices, allEquityEntries] =
      await Promise.all([
        this.prisma.client.findMany({
          where: { businessId, currentDebt: { gt: 0 } },
          select: { currentDebt: true },
        }),
        this.prisma.client.findMany({
          where: { businessId, walletBalance: { gt: 0 } },
          select: { walletBalance: true },
        }),
        this.prisma.loan.findMany({
          where: {
            client: { businessId },
            status: { in: ['PENDING', 'OVERDUE', 'APPROVED_PENDING_DISBURSEMENT'] },
            remainingBalance: { gt: 0 },
          },
          select: { remainingBalance: true },
        }),
        this.prisma.inventory.findMany({
          where: invWhere,
          include: { variant: true },
        }),
        this.prisma.supplierInvoice.findMany({
          where: {
            supplier: { businessId },
            status: { in: ['PENDING', 'PARTIAL'] },
          },
          select: { balance: true },
        }),
        this.prisma.accountingEntry.findMany({
          where: {
            OR: [{ branch: { businessId } }, { businessId }],
            category: { in: ['MOV_APORTE_DUENO', 'MOV_RETIRO_DUENO'] },
          },
          select: { category: true, amount: true },
        }),
      ]);

    const accountsReceivable = round2(clientsWithDebt.reduce((s, c) => s + c.currentDebt, 0));
    const loansReceivable = round2(activeLoans.reduce((s, l) => s + l.remainingBalance, 0));
    const inventoryValue = round2(inventory.reduce((s, i) => s + (i.variant.cost || 0) * i.quantity, 0));

    const totalCurrentAssets = round2(cashAndBanks + accountsReceivable + loansReceivable + inventoryValue);
    const totalNonCurrentAssets = 0;
    const totalAssets = round2(totalCurrentAssets + totalNonCurrentAssets);

    const accountsPayable = round2(pendingInvoices.reduce((s, i) => s + i.balance, 0));
    const clientWallets = round2(clientsWithWallet.reduce((s, c) => s + (c.walletBalance || 0), 0));
    const taxesPayable = salesTax; // Referential VAT + IGTF collected during selected period

    const totalCurrentLiabilities = round2(accountsPayable + clientWallets);
    const totalLiabilities = totalCurrentLiabilities;

    const cumulativeContributions = round2(
      allEquityEntries.filter((e) => e.category === 'MOV_APORTE_DUENO').reduce((s, e) => s + e.amount, 0),
    );
    const cumulativeWithdrawals = round2(
      allEquityEntries.filter((e) => e.category === 'MOV_RETIRO_DUENO').reduce((s, e) => s + e.amount, 0),
    );

    const netEquity = round2(totalAssets - totalLiabilities);
    const priorCapitalAndRetained = round2(netEquity - netProfit - (cumulativeContributions - cumulativeWithdrawals));
    const totalEquity = netEquity;
    const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
    const discrepancy = round2(totalAssets - totalLiabilitiesAndEquity);
    const isBalanced = Math.abs(discrepancy) < 0.01;

    let branchName: string | null = null;
    if (branchId) {
      const branch = await this.prisma.branch.findUnique({ where: { id: branchId }, select: { name: true } });
      branchName = branch?.name || null;
    }

    return {
      incomeStatement: {
        grossRevenue,
        rawGrossRevenue,
        returnsTotal,
        salesTax,
        netRevenue,
        cogs,
        grossProfit,
        grossMarginPct,
        otherIncome,
        shrinkageLoss: netShrinkage,
        exchangeGainLoss,
        inventoryPurchasedInPeriod: round2(inventoryPurchasedInPeriod),
        operatingExpenses: {
          total: totalOperatingExpenses,
          byCategory: Object.entries(byCategory)
            .map(([category, amount]) => ({ category, amount }))
            .sort((a, b) => b.amount - a.amount),
        },
        operatingProfit,
        netProfit,
        netMarginPct,
        totalTickets: sales.length,
        totalUnits,
      },
      cashFlow: {
        salesCashCollected,
        creditPaymentsCollected,
        otherInflows: otherIncome,
        ownerContributions,
        totalCashInflows,
        operatingExpensesPaid: totalOperatingExpenses,
        supplierPaymentsPaid,
        refundsPaid: returnsTotal,
        ownerWithdrawals,
        totalCashOutflows,
        netCashFlow,
      },
      balanceSheet: {
        assets: {
          current: {
            cash: cashAndBanks,
            cashAndBanks,
            cashAccounts,
            accountsReceivable,
            loansReceivable,
            inventory: inventoryValue,
            totalCurrent: totalCurrentAssets,
          },
          nonCurrent: { totalNonCurrent: totalNonCurrentAssets },
          totalAssets,
        },
        liabilities: {
          current: {
            accountsPayable,
            clientWallets,
            taxesPayableReference: taxesPayable,
            totalCurrent: totalCurrentLiabilities,
          },
          totalLiabilities,
        },
        equity: {
          retainedEarnings: priorCapitalAndRetained,
          periodNetProfit: netProfit,
          ownerContributions: cumulativeContributions,
          ownerWithdrawals: cumulativeWithdrawals,
          totalEquity,
        },
        totalLiabilitiesAndEquity,
        discrepancy,
        isBalanced,
      },
      period: {
        from: from.toISOString().split('T')[0],
        to: to.toISOString().split('T')[0],
      },
      branchName,
      branchId: branchId || null,
    };
  }

  // ═════════════════════════════════════════════════════════════════════════════
  // 2. TREASURY ACCOUNTS & INTERNAL TRANSFERS
  // ═════════════════════════════════════════════════════════════════════════════

  async getTreasuryDashboard(businessId: string, branchId?: string) {
    const [accounts, setting, recentTx] = await Promise.all([
      ensureDefaultTreasuryAccounts(this.prisma, businessId),
      this.prisma.setting.findFirst({ where: { businessId } }),
      (this.prisma as any).treasuryTransaction.findMany({
        where: {
          businessId,
          ...(branchId ? { OR: [{ branchId }, { branchId: null }] } : {}),
        },
        include: { account: { select: { name: true, currency: true, type: true } } },
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
        take: 80,
      }),
    ]);

    const rates = ratesFrom(setting);
    const enriched = accounts
      .filter((a) => !branchId || !a.branchId || a.branchId === branchId)
      .map((a) => {
        const cur: Currency = isCurrency(a.currency) ? a.currency : 'USD';
        const balanceUsd = cur === 'USD' ? round2(a.currentBalance) : round2(toUsd(a.currentBalance, cur, rates));
        return {
          ...a,
          currentBalance: round2(a.currentBalance),
          openingBalance: round2(a.openingBalance),
          balanceUsd,
        };
      });

    const totalCashUsd = round2(
      enriched.filter((a) => a.isActive).reduce((s, a) => s + a.balanceUsd, 0),
    );

    return {
      accounts: enriched,
      transactions: recentTx,
      totalCashUsd,
      rates,
    };
  }

  async createAccount(
    businessId: string,
    data: {
      name: string;
      type?: string;
      currency?: string;
      openingBalance?: number;
      defaultForMethod?: string | null;
      branchId?: string | null;
      notes?: string;
    },
    userId?: string,
  ) {
    const name = String(data.name || '').trim().slice(0, 60);
    if (name.length < 2) throw new BadRequestException('Escribe el nombre de la cuenta o caja');
    const currency = isCurrency(data.currency) ? data.currency : 'USD';
    const opening = round2(Number(data.openingBalance) || 0);
    const allowedTypes = ['CASH_DRAWER', 'BANK', 'POS_CARD', 'DIGITAL_WALLET', 'OTHER'];
    const type = allowedTypes.includes(String(data.type)) ? String(data.type) : 'BANK';

    const setting = await this.prisma.setting.findFirst({ where: { businessId } });
    const rates = ratesFrom(setting);

    return this.prisma.$transaction(async (tx) => {
      const account = await (tx as any).treasuryAccount.create({
        data: {
          businessId,
          branchId: data.branchId || null,
          name,
          type,
          currency,
          openingBalance: opening,
          currentBalance: opening,
          defaultForMethod: data.defaultForMethod || null,
          isActive: true,
          notes: data.notes ? String(data.notes).trim().slice(0, 200) : null,
        },
      });

      if (opening !== 0) {
        const usdAmt = currency === 'USD' ? Math.abs(opening) : toUsd(Math.abs(opening), currency, rates);
        await (tx as any).treasuryTransaction.create({
          data: {
            businessId,
            branchId: data.branchId || null,
            accountId: account.id,
            type: 'OPENING',
            amountUsd: round2(usdAmt),
            amountCurrency: opening,
            currency,
            exchangeRate: rates[currency] || 1,
            source: 'OPENING',
            category: 'SALDO_INICIAL',
            description: `Saldo inicial de ${name}`,
            userId: userId ?? null,
          },
        });
      }
      return account;
    });
  }

  async updateAccount(
    businessId: string,
    id: string,
    data: {
      name?: string;
      type?: string;
      currency?: string;
      openingBalance?: number;
      defaultForMethod?: string | null;
      isActive?: boolean;
      notes?: string;
    },
  ) {
    const existing = await (this.prisma as any).treasuryAccount.findFirst({
      where: { id, businessId },
    });
    if (!existing) throw new NotFoundException('Cuenta no encontrada');

    const patch: any = {};
    if (data.name !== undefined) {
      const n = String(data.name).trim().slice(0, 60);
      if (n.length < 2) throw new BadRequestException('Nombre demasiado corto');
      patch.name = n;
    }
    if (data.type !== undefined) patch.type = data.type;
    if (data.currency !== undefined && isCurrency(data.currency)) patch.currency = data.currency;
    if (data.defaultForMethod !== undefined) patch.defaultForMethod = data.defaultForMethod || null;
    if (data.isActive !== undefined) patch.isActive = Boolean(data.isActive);
    if (data.notes !== undefined) patch.notes = data.notes ? String(data.notes).trim().slice(0, 200) : null;

    if (data.openingBalance !== undefined && Number.isFinite(Number(data.openingBalance))) {
      const nextOpening = round2(Number(data.openingBalance));
      const delta = round2(nextOpening - (existing.openingBalance || 0));
      patch.openingBalance = nextOpening;
      patch.currentBalance = round2((existing.currentBalance || 0) + delta);
    }

    return (this.prisma as any).treasuryAccount.update({
      where: { id },
      data: patch,
    });
  }

  async getAccountTransactions(businessId: string, accountId: string) {
    const acc = await (this.prisma as any).treasuryAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!acc) throw new NotFoundException('Cuenta no encontrada');

    const transactions = await (this.prisma as any).treasuryTransaction.findMany({
      where: { accountId, businessId },
      orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
      take: 250,
    });

    return { account: acc, transactions };
  }

  async createTransfer(
    businessId: string,
    user: { id: string; name?: string },
    data: {
      fromAccountId: string;
      toAccountId: string;
      amount: number;
      feeAmount?: number;
      exchangeRate?: number;
      description?: string;
      occurredAt?: string;
      branchId?: string | null;
    },
  ) {
    if (!data.fromAccountId || !data.toAccountId) {
      throw new BadRequestException('Selecciona cuenta origen y cuenta destino');
    }
    if (data.fromAccountId === data.toAccountId) {
      throw new BadRequestException('La cuenta origen y destino no pueden ser la misma');
    }
    const amount = round2(Number(data.amount));
    if (!(amount > 0)) throw new BadRequestException('El monto debe ser mayor a cero');

    const feeAmount = round2(Math.max(0, Number(data.feeAmount) || 0));
    if (feeAmount >= amount) {
      throw new BadRequestException('La comisión bancaria no puede ser mayor o igual al monto transferido');
    }

    const occurredAt = data.occurredAt ? new Date(data.occurredAt) : new Date();
    if (Number.isNaN(occurredAt.getTime())) throw new BadRequestException('Fecha inválida');
    await assertPeriodOpen(this.prisma, businessId, occurredAt);

    const [fromAcc, toAcc, setting] = await Promise.all([
      (this.prisma as any).treasuryAccount.findFirst({ where: { id: data.fromAccountId, businessId } }),
      (this.prisma as any).treasuryAccount.findFirst({ where: { id: data.toAccountId, businessId } }),
      this.prisma.setting.findFirst({ where: { businessId } }),
    ]);

    if (!fromAcc || !toAcc) throw new NotFoundException('Cuenta de tesorería no encontrada');

    const baseRates = ratesFrom(setting);
    const customRates =
      Number(data.exchangeRate) > 0
        ? { ...baseRates, VES: Number(data.exchangeRate) }
        : baseRates;

    const fromCur: Currency = isCurrency(fromAcc.currency) ? fromAcc.currency : 'USD';
    const amountUsd = fromCur === 'USD' ? amount : round2(toUsd(amount, fromCur, customRates));
    if (!(amountUsd > 0)) throw new BadRequestException('Falta tasa válida para convertir la transferencia');

    const feeUsd = feeAmount > 0 ? (fromCur === 'USD' ? feeAmount : round2(toUsd(feeAmount, fromCur, customRates))) : 0;
    const netToDestUsd = round2(Math.max(0, amountUsd - feeUsd));

    const transferGroupId = randomUUID();
    const desc =
      String(data.description || '').trim().slice(0, 200) ||
      `Transferencia interna: ${fromAcc.name} → ${toAcc.name}`;

    return this.prisma.$transaction(async (tx) => {
      const outTx = await recordTreasuryTx(tx, {
        businessId,
        branchId: data.branchId ?? fromAcc.branchId ?? null,
        accountId: fromAcc.id,
        type: 'TRANSFER_OUT',
        amountUsd,
        currency: fromCur,
        amountCurrency: amount,
        exchangeRate: customRates[fromCur] || 1,
        source: 'TRANSFER',
        category: 'TRANSFERENCIA_INTERNA',
        transferGroupId,
        description: `${desc} (Salida hacia ${toAcc.name}${feeAmount > 0 ? ` · Comisión ${feeAmount} ${fromCur}` : ''})`,
        userId: user.id,
        occurredAt,
        rates: customRates,
      });

      if (outTx && feeAmount > 0) {
        await (tx as any).treasuryTransaction.update({
          where: { id: outTx.id },
          data: { feeAmount, feeUsd },
        });
      }

      const toCur: Currency = isCurrency(toAcc.currency) ? toAcc.currency : 'USD';
      const netSourceNative = round2(amount - feeAmount);
      const destNative =
        toCur === fromCur
          ? netSourceNative
          : toCur === 'USD'
          ? netToDestUsd
          : fromUsd(netToDestUsd, toCur, customRates);

      const inTx = await recordTreasuryTx(tx, {
        businessId,
        branchId: data.branchId ?? toAcc.branchId ?? null,
        accountId: toAcc.id,
        type: 'TRANSFER_IN',
        amountUsd: netToDestUsd,
        currency: toCur,
        amountCurrency: destNative,
        exchangeRate: customRates[toCur] || 1,
        source: 'TRANSFER',
        category: 'TRANSFERENCIA_INTERNA',
        transferGroupId,
        description: `${desc} (Entrada desde ${fromAcc.name})`,
        userId: user.id,
        occurredAt,
        rates: customRates,
      });

      if (feeUsd > 0) {
        await (tx.accountingEntry as any).create({
          data: {
            description: `Comisión bancaria por traslado: ${fromAcc.name} → ${toAcc.name}`,
            type: 'EXPENSE',
            amount: feeUsd,
            category: 'COMISION_BANCARIA',
            nature: 'OPERATING',
            businessId,
            branchId: data.branchId ?? fromAcc.branchId ?? undefined,
            currency: fromCur,
            amountCurrency: feeAmount,
            exchangeRate: customRates[fromCur] || 1,
            userId: user.id,
            createdAt: occurredAt,
          },
        });
      }

      return { transferGroupId, outTx, inTx, feeUsd };
    });
  }

  async reconcileTransaction(
    businessId: string,
    txId: string,
    user: { id: string; name?: string },
    reconciled: boolean,
  ) {
    const row = await (this.prisma as any).treasuryTransaction.findFirst({
      where: { id: txId, businessId },
    });
    if (!row) throw new NotFoundException('Movimiento de tesorería no encontrado');
    return (this.prisma as any).treasuryTransaction.update({
      where: { id: txId },
      data: {
        reconciledAt: reconciled ? new Date() : null,
        reconciledBy: reconciled ? user.name || 'Usuario' : null,
      },
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════
  // 3. PAYABLES & RECEIVABLES HUB (CxP + CxC)
  // ═════════════════════════════════════════════════════════════════════════════

  async getPayablesAndReceivables(businessId: string) {
    const now = Date.now();
    const dayMs = 86400 * 1000;

    const [invoices, clients, activeLoans, accounts] = await Promise.all([
      this.prisma.supplierInvoice.findMany({
        where: {
          supplier: { businessId },
          status: { in: ['PENDING', 'PARTIAL'] },
          balance: { gt: 0 },
        },
        include: {
          supplier: { select: { id: true, name: true, phone: true, taxId: true } },
          purchaseOrder: { select: { id: true, number: true, createdAt: true } },
        },
        orderBy: { dueDate: 'asc' },
      }),
      this.prisma.client.findMany({
        where: { businessId, currentDebt: { gt: 0 } },
        select: {
          id: true,
          name: true,
          documentId: true,
          phone: true,
          currentDebt: true,
          creditLimit: true,
          nextPaymentDate: true,
          lastPaymentDate: true,
        },
        orderBy: { currentDebt: 'desc' },
      }),
      this.prisma.loan.findMany({
        where: {
          client: { businessId },
          status: { in: ['PENDING', 'OVERDUE', 'APPROVED_PENDING_DISBURSEMENT'] },
          remainingBalance: { gt: 0 },
        },
        select: { id: true, clientId: true, remainingBalance: true, status: true },
      }),
      ensureDefaultTreasuryAccounts(this.prisma, businessId),
    ]);

    const payables = invoices.map((inv: any) => {
      const overdueDays = Math.floor((now - new Date(inv.dueDate).getTime()) / dayMs);
      return {
        ...inv,
        overdueDays: overdueDays > 0 ? overdueDays : 0,
        isOverdue: overdueDays > 0,
      };
    });

    const receivables = clients.map((c) => {
      const overdueDays = c.nextPaymentDate
        ? Math.floor((now - new Date(c.nextPaymentDate).getTime()) / dayMs)
        : 0;
      return {
        ...c,
        overdueDays: overdueDays > 0 ? overdueDays : 0,
        isOverdue: overdueDays > 0,
      };
    });

    return {
      payables,
      receivables,
      accounts: accounts.filter((a) => a.isActive),
      summary: {
        totalPayable: round2(payables.reduce((s, p) => s + p.balance, 0)),
        overduePayable: round2(payables.filter((p) => p.isOverdue).reduce((s, p) => s + p.balance, 0)),
        payablesCount: payables.length,
        totalReceivable: round2(receivables.reduce((s, r) => s + r.currentDebt, 0)),
        overdueReceivable: round2(receivables.filter((r) => r.isOverdue).reduce((s, r) => s + r.currentDebt, 0)),
        receivablesCount: receivables.length,
        activeLoansTotal: round2(activeLoans.reduce((s, l) => s + l.remainingBalance, 0)),
      },
    };
  }

  // ═════════════════════════════════════════════════════════════════════════════
  // 4. MONTHLY ACCOUNTING CLOSE (LOCK / REOPEN)
  // ═════════════════════════════════════════════════════════════════════════════

  async listPeriods(businessId: string) {
    const closes = await (this.prisma as any).accountingPeriodClose.findMany({
      where: { businessId },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
    });

    const closeMap = new Map<string, any>(closes.map((c: any) => [c.periodKey, c]));
    const now = new Date();
    const months: any[] = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const year = d.getFullYear();
      const month = d.getMonth() + 1;
      const periodKey = `${year}-${String(month).padStart(2, '0')}`;
      const record = closeMap.get(periodKey);
      months.push({
        periodKey,
        year,
        month,
        status: record?.status || 'OPEN',
        closedAt: record?.closedAt || null,
        closedByName: record?.closedByName || null,
        notes: record?.notes || null,
        reopenReason: record?.reopenReason || null,
        snapshot: record?.snapshot || null,
      });
    }
    return months;
  }

  async closePeriod(
    businessId: string,
    user: { id: string; name?: string; role?: string },
    data: { year: number; month: number; notes?: string },
  ) {
    if (!checkManager(user.role)) {
      throw new ForbiddenException('Solo un dueño o administrador puede cerrar un período contable');
    }
    const year = Number(data.year);
    const month = Number(data.month);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException('Año o mes inválido');
    }
    const periodKey = `${year}-${String(month).padStart(2, '0')}`;
    const start = new Date(Date.UTC(year, month - 1, 1, 4, 0, 0)).toISOString();
    const end = new Date(Date.UTC(year, month, 1, 3, 59, 59, 999)).toISOString();

    const snapshot = await this.getFinancialStatements(businessId, undefined, start, end);

    return (this.prisma as any).accountingPeriodClose.upsert({
      where: { businessId_periodKey: { businessId, periodKey } },
      update: {
        status: 'CLOSED',
        closedById: user.id,
        closedByName: user.name || 'Administrador',
        notes: data.notes ? String(data.notes).trim().slice(0, 300) : null,
        snapshot,
        closedAt: new Date(),
      },
      create: {
        businessId,
        year,
        month,
        periodKey,
        status: 'CLOSED',
        closedById: user.id,
        closedByName: user.name || 'Administrador',
        notes: data.notes ? String(data.notes).trim().slice(0, 300) : null,
        snapshot,
      },
    });
  }

  async reopenPeriod(
    businessId: string,
    user: { id: string; name?: string; role?: string },
    data: { year: number; month: number; reason?: string },
  ) {
    if (!checkManager(user.role)) {
      throw new ForbiddenException('Solo un dueño o administrador puede reabrir un período cerrado');
    }
    const year = Number(data.year);
    const month = Number(data.month);
    const periodKey = `${year}-${String(month).padStart(2, '0')}`;
    const reason = String(data.reason || '').trim();
    if (!reason) throw new BadRequestException('Escribe el motivo por el cual reabres este mes');

    const existing = await (this.prisma as any).accountingPeriodClose.findFirst({
      where: { businessId, periodKey },
    });
    if (!existing) throw new NotFoundException('Ese período no está registrado como cerrado');

    return (this.prisma as any).accountingPeriodClose.update({
      where: { id: existing.id },
      data: {
        status: 'REOPENED',
        reopenedBy: user.name || 'Administrador',
        reopenReason: reason.slice(0, 300),
        reopenedAt: new Date(),
      },
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════
  // 5. FISCAL ACCOUNTANT EXPORT (LIBRO VENTAS / COMPRAS / TESORERÍA)
  // ═════════════════════════════════════════════════════════════════════════════

  async getFiscalExport(
    businessId: string,
    branchId?: string,
    startDate?: string,
    endDate?: string,
  ) {
    const now = new Date();
    const from = startDate
      ? new Date(startDate)
      : new Date(now.getFullYear(), now.getMonth(), 1);
    const to = endDate
      ? new Date(endDate)
      : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    const dateFilter = { gte: from, lte: to };

    const [business, setting, sales, purchases, movements, expenses, shifts, statements] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, name: true, ruc: true, address: true, phone: true, email: true },
      }),
      this.prisma.setting.findFirst({ where: { businessId } }),
      this.prisma.sale.findMany({
        where: {
          branch: { businessId },
          ...(branchId ? { branchId } : {}),
          createdAt: dateFilter,
          status: { not: 'CANCELLED' },
        },
        include: {
          client: { select: { name: true, documentId: true } },
          payments: true,
          branch: { select: { name: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.purchaseOrder.findMany({
        where: {
          branch: { businessId },
          ...(branchId ? { branchId } : {}),
          status: { in: ['PARTIAL', 'RECEIVED'] },
          updatedAt: dateFilter,
        },
        include: {
          supplier: { select: { name: true, taxId: true } },
          invoices: { select: { total: true, balance: true, status: true, invoiceNumber: true, controlNumber: true, receiptUrl: true } },
        },
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.financeMovement.findMany({
        where: {
          businessId,
          ...(branchId ? { branchId } : {}),
          status: 'ACTIVE',
          type: 'OUT',
          occurredAt: dateFilter,
        },
        include: { branch: { select: { name: true } } },
        orderBy: { occurredAt: 'asc' },
      }),
      this.prisma.expense.findMany({
        where: {
          branch: { businessId },
          ...(branchId ? { branchId } : {}),
          createdAt: dateFilter,
        },
        include: { branch: { select: { name: true } }, user: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.shift.findMany({
        where: {
          branch: { businessId },
          ...(branchId ? { branchId } : {}),
          status: 'CLOSED',
          closedAt: dateFilter,
        },
        include: { user: { select: { name: true } }, branch: { select: { name: true } } },
        orderBy: { closedAt: 'desc' },
      }),
      this.getFinancialStatements(businessId, branchId, from.toISOString(), to.toISOString()),
    ]);

    const rates = ratesFrom(setting);
    const currentBcvUsd = Number(setting?.exchangeRate) > 0 ? Number(setting!.exchangeRate) : 1;

    const libroVentas = sales.map((s) => {
      const rateFromPayment = s.payments.find((p) => Number(p.exchangeRate) > 1)?.exchangeRate;
      const bcvRate = Number(rateFromPayment) > 0 ? Number(rateFromPayment) : currentBcvUsd;
      const subtotalBs = round2(s.subtotal * bcvRate);
      const ivaBs = round2((s.taxAmount || 0) * bcvRate);
      const igtfBs = round2((s.igtfAmount || 0) * bcvRate);
      const totalBs = round2(s.total * bcvRate);
      return {
        id: s.id,
        ticket: `#${s.id.slice(-6).toUpperCase()}`,
        date: s.createdAt.toISOString(),
        branch: s.branch?.name || 'Principal',
        clientName: s.client?.name || 'Consumidor Final',
        clientDocument: s.client?.documentId || 'V-00000000',
        subtotalUsd: round2(s.subtotal),
        taxUsd: round2(s.taxAmount || 0),
        igtfUsd: round2(s.igtfAmount || 0),
        totalUsd: round2(s.total),
        bcvRate: round2(bcvRate),
        subtotalBs,
        taxBs: ivaBs,
        igtfBs,
        totalBs,
        methods: [...new Set(s.payments.map((p) => p.method))].join(', '),
        references: s.payments.map((p) => p.reference).filter(Boolean).join(', '),
      };
    });

    const libroComprasGastos = [
      ...purchases.map((po: any) => ({
        date: po.updatedAt.toISOString(),
        kind: 'COMPRA_MERCANCIA',
        documentNumber: po.invoices?.[0]?.invoiceNumber || po.number || po.id.slice(-6).toUpperCase(),
        controlNumber: po.invoices?.[0]?.controlNumber || '',
        thirdParty: po.supplier?.name || 'Proveedor',
        thirdPartyTaxId: po.supplier?.taxId || '',
        category: 'Inventario / Compras',
        description: `Orden ${po.number || ''}`.trim(),
        amountUsd: round2(po.total || po.subtotal || 0),
        currency: 'USD',
        amountCurrency: round2(po.total || po.subtotal || 0),
        receiptUrl: po.invoices?.[0]?.receiptUrl || null,
      })),
      ...movements.map((m: any) => ({
        date: m.occurredAt.toISOString(),
        kind: m.category === 'RETIRO_DUENO' ? 'RETIRO_DUENO' : 'GASTO_MOVIMIENTO',
        documentNumber: m.invoiceNumber || m.id.slice(-6).toUpperCase(),
        controlNumber: m.controlNumber || '',
        thirdParty: m.userName || 'Caja / Administración',
        thirdPartyTaxId: '',
        category: m.categoryLabel || m.category,
        description: m.description || '',
        amountUsd: round2(m.amount),
        currency: m.currency,
        amountCurrency: round2(m.amountCurrency),
        receiptUrl: m.receiptUrl || null,
      })),
      ...expenses.map((ex) => ({
        date: ex.createdAt.toISOString(),
        kind: 'GASTO_MANUAL',
        documentNumber: ex.id.slice(-6).toUpperCase(),
        controlNumber: '',
        thirdParty: ex.user?.name || 'Administración',
        thirdPartyTaxId: '',
        category: ex.category,
        description: ex.description || '',
        amountUsd: round2(ex.amount),
        currency: 'USD',
        amountCurrency: round2(ex.amount),
        receiptUrl: null,
      })),
    ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const resumenTurnos = shifts.map((sh) => ({
      id: sh.id,
      cashier: sh.user?.name || 'Cajero',
      branch: sh.branch?.name || 'Principal',
      openedAt: sh.openedAt.toISOString(),
      closedAt: sh.closedAt?.toISOString() || '',
      openingUsd: round2(sh.openingBalance),
      expectedUsd: round2(sh.expectedBalance || 0),
      countedUsd: round2(sh.closingBalance || 0),
      differenceUsd: round2(sh.difference || 0),
    }));

    return {
      business,
      period: {
        from: from.toISOString().split('T')[0],
        to: to.toISOString().split('T')[0],
      },
      currentRates: rates,
      statements,
      libroVentas,
      libroComprasGastos,
      resumenTurnos,
    };
  }
}
