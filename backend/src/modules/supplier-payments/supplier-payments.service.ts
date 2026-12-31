import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { InvoiceStatus, PaymentMethod } from '@prisma/client';
import { assertPeriodOpen, recordTreasuryTx, resolveTreasuryAccount } from '../../common/treasury';
import { isCurrency, ratesFrom, round2, toUsd } from '../../common/currency';

@Injectable()
export class SupplierPaymentsService {
  constructor(private prisma: PrismaService) {}

  async getSupplierAccount(supplierId: string) {
    // Validate supplier exists
    const supplier = await this.prisma.supplier.findUnique({
      where: { id: supplierId }
    });

    if (!supplier) {
      throw new NotFoundException('Proveedor no encontrado');
    }

    // Get all invoices
    const invoices = await this.prisma.supplierInvoice.findMany({
      where: { supplierId },
      include: {
        purchaseOrder: {
          include: {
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
        invoicePayments: {
          include: {
            payment: true
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    // Get all payments
    const payments = await this.prisma.supplierPayment.findMany({
      where: { supplierId },
      include: {
        invoicePayments: {
          include: {
            invoice: true
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    // Calculate totals
    const totalInvoiced = invoices.reduce((sum, inv) => sum + inv.total, 0);
    const totalPaid = payments.reduce((sum, pay) => sum + pay.amount, 0);
    const totalBalance = totalInvoiced - totalPaid;

    // Separate pending invoices
    const pendingInvoices = invoices.filter(inv => inv.status !== InvoiceStatus.PAID);
    const overdueInvoices = pendingInvoices.filter(inv => 
      inv.status !== InvoiceStatus.PAID && new Date(inv.dueDate) < new Date()
    );

    return {
      supplier,
      summary: {
        totalInvoiced,
        totalPaid,
        totalBalance,
        pendingInvoicesCount: pendingInvoices.length,
        overdueInvoicesCount: overdueInvoices.length
      },
      invoices,
      payments,
      pendingInvoices,
      overdueInvoices
    };
  }

  async createPayment(data: {
    supplierId: string;
    amount: number;
    method: PaymentMethod;
    reference?: string;
    invoiceIds?: string[];
    treasuryAccountId?: string;
    branchId?: string;
    currency?: string;
    amountCurrency?: number;
    exchangeRate?: number;
    userId: string;
  }) {
    const { supplierId, amount, method, reference, invoiceIds, treasuryAccountId, branchId, currency, amountCurrency, exchangeRate, userId } = data;

    // Validate supplier exists
    const supplier = await this.prisma.supplier.findUnique({
      where: { id: supplierId }
    });

    if (!supplier) {
      throw new NotFoundException('Proveedor no encontrado');
    }

    if (supplier.businessId) {
      await assertPeriodOpen(this.prisma, supplier.businessId, new Date());
    }

    // Get supplier's pending invoices if specific invoices not provided
    let targetInvoices;
    if (invoiceIds && invoiceIds.length > 0) {
      targetInvoices = await this.prisma.supplierInvoice.findMany({
        where: {
          id: { in: invoiceIds },
          supplierId,
          status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIAL] }
        }
      });
    } else {
      targetInvoices = await this.prisma.supplierInvoice.findMany({
        where: {
          supplierId,
          status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIAL] }
        },
        orderBy: {
          dueDate: 'asc'
        }
      });
    }

    if (targetInvoices.length === 0) {
      throw new BadRequestException('No hay facturas pendientes para este proveedor');
    }

    // Process payment (transaction)
    const result = await this.prisma.$transaction(async (tx) => {
      const bizId = supplier.businessId;
      const setting = bizId ? await tx.setting.findFirst({ where: { businessId: bizId } }) : null;
      const rates = ratesFrom(setting);
      const cur = isCurrency(currency) ? currency : 'USD';
      const customRates =
        cur !== 'USD' && Number(exchangeRate) > 0
          ? { ...rates, [cur]: Number(exchangeRate) }
          : rates;
      const normalizedUsd =
        Number(amountCurrency) > 0 && cur !== 'USD' && !(Number(amount) > 0)
          ? round2(toUsd(Number(amountCurrency), cur, customRates))
          : round2(Number(amount));

      const account = bizId
        ? await resolveTreasuryAccount(tx, bizId, method, cur, treasuryAccountId)
        : null;

      // Create payment
      const payment = await (tx.supplierPayment as any).create({
        data: {
          supplierId,
          amount: normalizedUsd,
          method,
          reference,
          treasuryAccountId: account?.id ?? null,
          branchId: branchId ?? null,
          currency: cur,
          amountCurrency: Number(amountCurrency) > 0 ? round2(Number(amountCurrency)) : normalizedUsd,
          exchangeRate: Number(exchangeRate) > 0 ? Number(exchangeRate) : customRates[cur] || 1,
        }
      });

      // Create accounting entry tagged as DEBT_PAYMENT (never double-counted as P&L OPEX)
      await (tx.accountingEntry as any).create({
        data: {
          description: `Pago a proveedor - ${supplier.name} (Ref: ${reference || 'S/N'})`,
          type: 'EXPENSE',
          amount: normalizedUsd,
          category: 'PAGO_PROVEEDOR',
          nature: 'DEBT_PAYMENT',
          businessId: bizId ?? undefined,
          branchId: branchId ?? undefined,
          currency: cur,
          amountCurrency: Number(amountCurrency) > 0 ? round2(Number(amountCurrency)) : normalizedUsd,
          exchangeRate: Number(exchangeRate) > 0 ? Number(exchangeRate) : customRates[cur] || 1,
          userId
        }
      });

      if (bizId && account) {
        await recordTreasuryTx(tx, {
          businessId: bizId,
          branchId: branchId ?? null,
          accountId: account.id,
          type: 'OUT',
          amountUsd: normalizedUsd,
          currency: cur,
          amountCurrency: Number(amountCurrency) > 0 ? Number(amountCurrency) : null,
          exchangeRate: Number(exchangeRate) > 0 ? Number(exchangeRate) : null,
          source: 'SUPPLIER_PAYMENT',
          category: 'PAGO_PROVEEDOR',
          referenceId: payment.id,
          description: `Pago a proveedor ${supplier.name}${reference ? ` (Ref: ${reference})` : ''}`,
          userId,
          rates: customRates,
        });
      }

      let remainingAmount = normalizedUsd;
      const paymentAllocations = [];

      // Allocate payment to invoices (FIFO - oldest due dates first)
      for (const invoice of targetInvoices) {
        if (remainingAmount <= 0) break;

        const allocationAmount = Math.min(remainingAmount, invoice.balance);
        
        // Create invoice-payment relationship
        await tx.supplierInvoicePayment.create({
          data: {
            supplierInvoiceId: invoice.id,
            supplierPaymentId: payment.id,
            amount: allocationAmount
          }
        });

        // Update invoice balance and status
        const newBalance = invoice.balance - allocationAmount;
        let newStatus = invoice.status;

        if (newBalance <= 0) {
          newStatus = InvoiceStatus.PAID;
        } else if (invoice.status === InvoiceStatus.PENDING) {
          newStatus = InvoiceStatus.PARTIAL;
        }

        await tx.supplierInvoice.update({
          where: { id: invoice.id },
          data: {
            balance: Math.max(0, newBalance),
            status: newStatus
          }
        });

        paymentAllocations.push({
          invoiceId: invoice.id,
          allocationAmount,
          remainingBalance: Math.max(0, newBalance)
        });

        remainingAmount -= allocationAmount;
      }

      return {
        payment,
        allocations: paymentAllocations,
        remainingAmount
      };
    });

    return result;
  }

  async findAll(supplierId?: string, scope: object = {}) {
    const where = { ...(supplierId ? { supplierId } : {}), ...scope };
    
    return this.prisma.supplierPayment.findMany({
      where,
      include: {
        supplier: true,
        invoicePayments: {
          include: {
            invoice: true
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });
  }

  async findOne(id: string) {
    const payment = await this.prisma.supplierPayment.findUnique({
      where: { id },
      include: {
        supplier: true,
        invoicePayments: {
          include: {
            invoice: {
              include: {
                purchaseOrder: true
              }
            }
          }
        }
      }
    });

    if (!payment) {
      throw new NotFoundException('Pago no encontrado');
    }

    return payment;
  }
}
