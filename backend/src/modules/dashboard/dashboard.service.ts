import { Injectable, Inject } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { PrismaService } from '../prisma/prisma.service';
import { NON_OPEX_CATEGORIES } from '../../common/treasury';

@Injectable()
export class DashboardService {
  constructor(
    private prisma: PrismaService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
  ) {}

  /** Invalidate all dashboard cache keys for a given business */
  async invalidateDashboardCache(businessId: string) {
    try {
      const store = (this.cacheManager as any).store;
      if (store && typeof (store as any).keys === 'function') {
        const keys: string[] = await (store as any).keys();
        for (const key of keys) {
          if (key.startsWith(`dashboard:`) && key.includes(businessId)) {
            await this.cacheManager.del(key);
            console.log(`[Cache] Evicted dashboard key: ${key}`);
          }
        }
      } else {
        // Fallback: just clear all dashboard keys for the business by pattern
        await this.cacheManager.del(`dashboard:salesDates:${businessId}`);
        console.log(`[Cache] Cleared dashboard cache for business: ${businessId}`);
      }
    } catch (err: any) {
      console.error('[Cache] Error invalidating dashboard cache:', err.message);
    }
  }

  async getStats(businessId: string, branchId?: string, userId?: string, dateParam?: string) {
    // Stats are very dynamic (change with every sale), use a SHORT TTL of 30 seconds
    // so we still get a snappy UX while keeping data reasonably fresh
    const cacheKey = `dashboard:stats:${businessId}:${branchId || 'all'}:${userId || 'none'}:${dateParam || 'today'}`;
    try {
      const cached = await this.cacheManager.get<any>(cacheKey);
      if (cached) {
        console.log(`[Cache] Dashboard stats hit: ${cacheKey}`);
        return cached;
      }
    } catch (err: any) {
      console.error('[Cache] Error reading dashboard stats cache:', err.message);
    }

    const whereClause: any = {
      status: { not: 'CANCELLED' },
    };
    if (branchId) {
      whereClause.branchId = branchId;
    }
    if (businessId) {
      whereClause.branch = { businessId };
    }

    const [
      totalRevenue, 
      totalSales, 
      totalClients, 
      productsCount, 
      settings,
      expensesTotal,
      salesItemsTotal,
      totalNetRevenue
    ] = await Promise.all([
      this.prisma.sale.aggregate({
        where: whereClause,
        _sum: { total: true }
      }),
      this.prisma.sale.count({ where: whereClause }),
      this.prisma.client.count({ where: { businessId } }),
      this.prisma.product.count({
        where: {
          businessId,
          ...(branchId ? {
            variants: {
              some: {
                inventory: {
                  some: { branchId }
                }
              }
            }
          } : {})
        }
      }),
      this.prisma.setting.findFirst({ where: { businessId } }),
      this.prisma.accountingEntry.aggregate({
        where: {
          type: 'EXPENSE',
          category: { notIn: Array.from(NON_OPEX_CATEGORIES) },
          branch: { businessId },
          ...(branchId ? { branchId } : {})
        },
        _sum: { amount: true }
      }),
      this.prisma.saleItem.findMany({
        where: {
          sale: whereClause
        },
        select: {
          quantity: true,
          cost: true
        }
      }),
      this.prisma.sale.aggregate({
        where: whereClause,
        _sum: { subtotal: true }
      })
    ]);

    const revenueValue = totalRevenue._sum.total || 0;
    const netRevenueValue = totalNetRevenue._sum.subtotal || 0;
    const totalExpenses = expensesTotal._sum.amount || 0;

    let totalProductCost = 0;
    salesItemsTotal.forEach(item => {
      totalProductCost += item.quantity * (item.cost || 0);
    });

    const grossMargin = netRevenueValue - totalProductCost;
    const netProfit = grossMargin - totalExpenses;
    const netMarginPercentage = revenueValue > 0 ? (netProfit / revenueValue) * 100 : 0;

    // Get real chart data (last 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const salesInPeriod = await this.prisma.sale.findMany({
      where: { 
        ...whereClause,
        createdAt: { gte: thirtyDaysAgo } 
      },
      select: { createdAt: true, total: true },
      orderBy: { createdAt: 'asc' }
    });

    // Group by day for the chart
    const dailyData: Record<string, { date: string, revenue: number, orders: number }> = {};
    
    // Initialize last 30 days with 0
    for(let i=0; i<30; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toISOString().split('T')[0];
        dailyData[key] = { date: key, revenue: 0, orders: 0 };
    }

    salesInPeriod.forEach(sale => {
      const key = sale.createdAt.toISOString().split('T')[0];
      if (dailyData[key]) {
        dailyData[key].revenue += sale.total;
        dailyData[key].orders += 1;
      }
    });

    const chartData = Object.values(dailyData).sort((a,b) => a.date.localeCompare(b.date));

    // Parse selected date or today
    const now = dateParam ? new Date(dateParam) : new Date();
    // VET (Venezuela Time) is GMT-4. Adjust start of day to GMT-4.
    const localTime = new Date(now.getTime() - 4 * 60 * 60 * 1000);
    const startOfDay = new Date(Date.UTC(
      localTime.getUTCFullYear(),
      localTime.getUTCMonth(),
      localTime.getUTCDate(),
      4, // 04:00:00 UTC = 00:00:00 VET (GMT-4)
      0,
      0,
      0
    ));
    const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);

    // The monthly goal compares this month's sales (Venezuela time), not every sale ever made
    const startOfMonth = new Date(Date.UTC(localTime.getUTCFullYear(), localTime.getUTCMonth(), 1, 4));
    const startOfNextMonth = new Date(Date.UTC(localTime.getUTCFullYear(), localTime.getUTCMonth() + 1, 1, 4));
    const monthRevenue = await this.prisma.sale.aggregate({
      where: { ...whereClause, createdAt: { gte: startOfMonth, lt: startOfNextMonth } },
      _sum: { total: true },
    });

    // Get all sales for the selected day in this business/branch
    const daySales = await this.prisma.sale.findMany({
      where: {
        ...whereClause,
        createdAt: {
          gte: startOfDay,
          lt: endOfDay
        }
      },
      orderBy: { createdAt: 'desc' },
      include: { 
        client: true, 
        user: { select: { id: true, name: true, email: true, role: true, avatar: true } }, 
        branch: true,
        payments: true,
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
    });

    // Check if there is an active shift for this user in this branch to light the live pulsing indicator
    let hasActiveShift = false;
    if (userId) {
      const activeShift = await this.prisma.shift.findFirst({
        where: {
          userId,
          status: 'OPEN',
          ...(branchId ? { branchId } : {})
        }
      });
      if (activeShift) {
        hasActiveShift = true;
      }
    }

    const result = {
      revenue: revenueValue,
      monthRevenue: monthRevenue._sum.total || 0,
      salesCount: totalSales,
      clientsCount: totalClients, 
      productsCount,
      settings: {
        ...settings,
        salesGoal: settings?.salesGoal ?? 10000,
        showSalesGoal: settings?.showSalesGoal ?? true,
        showNetMargin: settings?.showNetMargin ?? true
      },
      netProfit,
      netMarginPercentage,
      chartData,
      hasActiveShift,
      recentSales: daySales.map(s => ({
        id: s.id,
        client: s.client?.name || "Consumidor Final",
        clientId: s.clientId,
        clientDocument: s.client?.documentId || null,
        total: s.total,
        subtotal: s.subtotal,
        taxAmount: s.taxAmount,
        igtfAmount: s.igtfAmount,
        discountAmt: s.discountAmt,
        status: s.status || "COMPLETED",
        branch: s.branch?.name || "N/A",
        date: s.createdAt,
        seller: s.user?.name || "Desconocido",
        payments: s.payments.map(p => ({
          method: p.method,
          amount: p.amount
        })),
        items: s.items.map(item => ({
          id: item.id,
          name: item.variant?.product?.name || "Producto Desconocido",
          variantName: item.variant?.name || "",
          quantity: item.quantity,
          price: item.price,
          subtotal: item.subtotal
        }))
      }))
    };

    try {
      // Cache stats for 30 seconds — frequent enough to feel live, but avoids hammering the DB
      await this.cacheManager.set(cacheKey, result, 30 * 1000);
      console.log(`[Cache] Cached dashboard stats: ${cacheKey}`);
    } catch (err: any) {
      console.error('[Cache] Error writing dashboard stats cache:', err.message);
    }

    return result;
  }

  async getSalesDates(businessId: string, branchId?: string) {
    const cacheKey = `dashboard:salesDates:${businessId}:${branchId || 'all'}`;
    try {
      const cached = await this.cacheManager.get<string[]>(cacheKey);
      if (cached) {
        console.log(`[Cache] Sales dates cache hit: ${cacheKey}`);
        return cached;
      }
    } catch (err: any) {
      console.error('[Cache] Error reading sales dates cache:', err.message);
    }

    const whereClause: any = {};
    if (branchId) {
      whereClause.branchId = branchId;
    }
    if (businessId) {
      whereClause.branch = { businessId };
    }

    const sales = await this.prisma.sale.findMany({
      where: whereClause,
      select: { createdAt: true }
    });

    const datesSet = new Set<string>();
    sales.forEach(sale => {
      const localTime = new Date(sale.createdAt.getTime() - 4 * 60 * 60 * 1000);
      const key = localTime.toISOString().split('T')[0];
      datesSet.add(key);
    });

    const dates = Array.from(datesSet);

    try {
      await this.cacheManager.set(cacheKey, dates, 5 * 60 * 1000); // 5 min TTL
      console.log(`[Cache] Cached sales dates: ${cacheKey}`);
    } catch (err: any) {
      console.error('[Cache] Error writing sales dates cache:', err.message);
    }

    return dates;
  }
}
