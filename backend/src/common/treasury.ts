import { BadRequestException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { Currency, Rates, fromUsd, isCurrency, ratesFrom, round2 } from './currency';

export type PrismaDb = PrismaClient | Prisma.TransactionClient;

/**
 * Categories written into AccountingEntry that are balance-sheet / equity / tax / shrinkage
 * movements and MUST NOT inflate Operating Expenses (OPEX) or Sales Revenue in the P&L.
 */
export const NON_OPEX_CATEGORIES = new Set<string>([
  'COMPRA_INVENTARIO',
  'PAGO_PROVEEDOR',
  'DEVOLUCION_VENTA',
  'MOV_RETIRO_DUENO',
  'MOV_APORTE_DUENO',
  'GASTO_OPERATIVO',
  'TRANSFERENCIA_INTERNA',
  'VENTA_POS',
  'MERMA_INVENTARIO',
  'EXCEDENTE_INVENTARIO',
  'DEVOLUCION_PROVEEDOR',
]);

/** Default fiscal offset (-04:00 Venezuela) so late-night operations stay on the right fiscal month. */
export function getPeriodKey(date: Date, tzOffsetHours = -4): string {
  const shifted = new Date(date.getTime() + tzOffsetHours * 3600 * 1000);
  return shifted.toISOString().slice(0, 7);
}

export async function assertPeriodOpen(db: PrismaDb, businessId: string | null | undefined, date: Date): Promise<void> {
  if (!businessId || !date || Number.isNaN(date.getTime())) return;
  const periodKey = getPeriodKey(date);
  const closed = await (db as any).accountingPeriodClose.findFirst({
    where: { businessId, periodKey, status: 'CLOSED' },
    select: { periodKey: true },
  });
  if (closed) {
    throw new BadRequestException({
      code: 'PERIOD_CLOSED',
      message: `El período contable ${periodKey} está cerrado para auditoría fiscal. Reábrelo desde Contabilidad > Centro Fiscal para modificar ese mes.`,
    });
  }
}

const DEFAULT_ACCOUNTS = [
  { name: 'Caja Gaveta (USD)', type: 'CASH_DRAWER', currency: 'USD', defaultForMethod: 'CASH', notes: 'Efectivo en dólares de la caja' },
  { name: 'Caja Gaveta (Bs)', type: 'CASH_DRAWER', currency: 'VES', defaultForMethod: null, notes: 'Efectivo en bolívares de la caja' },
  { name: 'Banco Principal (Bs)', type: 'BANK', currency: 'VES', defaultForMethod: 'TRANSFER', notes: 'Transferencias bancarias en bolívares' },
  { name: 'Punto de Venta por Liquidar (Bs)', type: 'POS_CARD', currency: 'VES', defaultForMethod: 'CARD', notes: 'Lotes de tarjeta pendientes o depositados en banco' },
  { name: 'Pago Móvil (Bs)', type: 'DIGITAL_WALLET', currency: 'VES', defaultForMethod: 'PAGO_MOVIL', notes: 'Recepción y pagos por Pago Móvil' },
  { name: 'Billetera Digital (USD)', type: 'DIGITAL_WALLET', currency: 'USD', defaultForMethod: 'BINANCE', notes: 'Zelle, Binance, Zinli o PayPal' },
];

export async function ensureDefaultTreasuryAccounts(db: PrismaDb, businessId: string): Promise<any[]> {
  const existing = await (db as any).treasuryAccount.findMany({
    where: { businessId },
    orderBy: { createdAt: 'asc' },
  });
  if (existing.length > 0) return existing;

  const created: any[] = [];
  for (const acc of DEFAULT_ACCOUNTS) {
    const row = await (db as any).treasuryAccount.create({
      data: {
        businessId,
        name: acc.name,
        type: acc.type,
        currency: acc.currency,
        openingBalance: 0,
        currentBalance: 0,
        defaultForMethod: acc.defaultForMethod,
        isActive: true,
        notes: acc.notes,
      },
    });
    created.push(row);
  }
  return created;
}

export async function resolveTreasuryAccount(
  db: PrismaDb,
  businessId: string,
  method: string,
  preferredCurrency?: string | null,
  preferredAccountId?: string | null,
): Promise<any | null> {
  const accounts = await ensureDefaultTreasuryAccounts(db, businessId);
  const active = accounts.filter((a) => a.isActive);
  if (!active.length) return null;

  if (preferredAccountId) {
    const exact = active.find((a) => a.id === preferredAccountId);
    if (exact) return exact;
  }

  const m = String(method || '').toUpperCase();
  const cur = isCurrency(preferredCurrency) ? preferredCurrency : null;

  // Non-cash-inflow POS settlement methods do NOT move treasury cash/bank directly
  if (m === 'CREDIT' || m === 'WALLET') return null;

  if (m === 'CASH' || m === 'CASH_DRAWER') {
    if (cur) {
      const byCur = active.find((a) => a.type === 'CASH_DRAWER' && a.currency === cur);
      if (byCur) return byCur;
    }
    return active.find((a) => a.defaultForMethod === 'CASH') || active.find((a) => a.type === 'CASH_DRAWER') || active[0];
  }

  if (m === 'CASH_OTHER') {
    return (
      active.find((a) => a.type !== 'CASH_DRAWER' && (!cur || a.currency === cur)) ||
      active.find((a) => a.type === 'BANK') ||
      active[0]
    );
  }

  if (m === 'ZELLE' || m === 'BINANCE' || m === 'ZINLI' || m === 'PAYPAL') {
    return (
      active.find((a) => a.defaultForMethod === m) ||
      active.find((a) => a.type === 'DIGITAL_WALLET' && a.currency === 'USD') ||
      active.find((a) => a.currency === 'USD') ||
      active[0]
    );
  }

  // CARD, TRANSFER, PAGO_MOVIL, OTHER
  const byMethodAndCur = cur
    ? active.find((a) => a.defaultForMethod === m && a.currency === cur)
    : null;
  if (byMethodAndCur) return byMethodAndCur;

  const byMethod = active.find((a) => a.defaultForMethod === m);
  if (byMethod) return byMethod;

  if (m === 'TRANSFER') {
    return active.find((a) => a.type === 'BANK' && (!cur || a.currency === cur)) || active.find((a) => a.type === 'BANK') || active[0];
  }
  if (m === 'CARD') {
    return active.find((a) => a.type === 'POS_CARD') || active.find((a) => a.type === 'BANK') || active[0];
  }
  if (m === 'PAGO_MOVIL') {
    return active.find((a) => a.currency === 'VES') || active[0];
  }

  return (cur ? active.find((a) => a.currency === cur) : null) || active[0];
}

export async function recordTreasuryTx(
  db: PrismaDb,
  params: {
    businessId: string;
    branchId?: string | null;
    accountId: string;
    type: 'IN' | 'OUT' | 'TRANSFER_IN' | 'TRANSFER_OUT' | 'OPENING' | 'ADJUSTMENT';
    amountUsd: number;
    currency?: string | null;
    amountCurrency?: number | null;
    exchangeRate?: number | null;
    source: string;
    category?: string | null;
    referenceId?: string | null;
    transferGroupId?: string | null;
    description: string;
    userId?: string | null;
    occurredAt?: Date;
    rates?: Rates;
  },
) {
  const account = await (db as any).treasuryAccount.findFirst({
    where: { id: params.accountId, businessId: params.businessId },
  });
  if (!account) return null;

  const rates =
    params.rates ||
    ratesFrom(await (db as any).setting.findFirst({ where: { businessId: params.businessId } }));

  const absUsd = round2(Math.abs(Number(params.amountUsd) || 0));
  if (absUsd <= 0) return null;

  const accCur: Currency = isCurrency(account.currency) ? account.currency : 'USD';
  const inputCur = isCurrency(params.currency) ? params.currency : 'USD';

  let nativeAmount: number;
  if (accCur === inputCur && Number(params.amountCurrency) > 0) {
    nativeAmount = round2(Math.abs(Number(params.amountCurrency)));
  } else if (accCur === 'USD') {
    nativeAmount = absUsd;
  } else {
    nativeAmount = fromUsd(absUsd, accCur, rates);
  }

  const rateUsed =
    Number(params.exchangeRate) > 0
      ? Number(params.exchangeRate)
      : rates[accCur] > 0
      ? rates[accCur]
      : 1;

  const isInflow = params.type === 'IN' || params.type === 'TRANSFER_IN' || params.type === 'OPENING';
  const delta = isInflow ? nativeAmount : -nativeAmount;

  const txRow = await (db as any).treasuryTransaction.create({
    data: {
      businessId: params.businessId,
      branchId: params.branchId ?? null,
      accountId: account.id,
      type: params.type,
      amountUsd: absUsd,
      amountCurrency: nativeAmount,
      currency: accCur,
      exchangeRate: rateUsed,
      source: params.source,
      category: params.category ?? null,
      referenceId: params.referenceId ?? null,
      transferGroupId: params.transferGroupId ?? null,
      description: params.description,
      userId: params.userId ?? null,
      occurredAt: params.occurredAt || new Date(),
    },
  });

  await (db as any).treasuryAccount.update({
    where: { id: account.id },
    data: { currentBalance: round2((account.currentBalance || 0) + delta) },
  });

  return txRow;
}
