import { Injectable } from '@nestjs/common';
import {
  OrderStatus,
  PaymentStatus,
  PlatformRole,
  ProductStatus,
  RefundStatus,
  StoreStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AUDIT_LOG_INCLUDE, mapAuditLogView } from './admin-audit.service';
import { decimalToNumber } from './admin-sanitizer.util';
import { mapStoreSummaryView, STORE_SUMMARY_INCLUDE } from './admin-stores.service';
import { AdminDashboardView } from './dto/admin.dto';

@Injectable()
export class AdminDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboard(): Promise<AdminDashboardView> {
    const orderStatuses = Object.values(OrderStatus);
    const subscriptionStatuses = Object.values(SubscriptionStatus);

    const [
      totalUsers,
      activeUsers,
      superAdmins,
      totalStores,
      activeStores,
      suspendedStores,
      archivedStores,
      totalProducts,
      publishedProducts,
      totalOrders,
      totalPlans,
      orderStatusCounts,
      subscriptionStatusCounts,
      paidPayments,
      succeededRefunds,
      recentStores,
      recentOrders,
      recentAuditLogs,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.user.count({
        where: { platformRole: PlatformRole.super_admin, isActive: true },
      }),
      this.prisma.store.count(),
      this.prisma.store.count({ where: { status: StoreStatus.active } }),
      this.prisma.store.count({ where: { status: StoreStatus.suspended } }),
      this.prisma.store.count({ where: { status: StoreStatus.archived } }),
      this.prisma.product.count(),
      this.prisma.product.count({ where: { status: ProductStatus.active } }),
      this.prisma.order.count(),
      this.prisma.plan.count(),
      Promise.all(orderStatuses.map((status) => this.prisma.order.count({ where: { status } }))),
      Promise.all(
        subscriptionStatuses.map((status) => this.prisma.subscription.count({ where: { status } })),
      ),
      this.prisma.payment.findMany({
        where: {
          status: {
            in: [PaymentStatus.paid, PaymentStatus.partially_refunded, PaymentStatus.refunded],
          },
        },
        select: {
          provider: true,
          amount: true,
          currency: true,
          orderId: true,
        },
      }),
      this.prisma.refund.findMany({
        where: { status: RefundStatus.succeeded },
        select: {
          amount: true,
          payment: {
            select: {
              provider: true,
            },
          },
        },
      }),
      this.prisma.store.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: STORE_SUMMARY_INCLUDE,
      }),
      this.prisma.order.findMany({
        take: 8,
        orderBy: { placedAt: 'desc' },
        select: {
          id: true,
          orderNumber: true,
          storeId: true,
          status: true,
          paymentStatus: true,
          grandTotal: true,
          currency: true,
          placedAt: true,
          store: {
            select: { name: true, slug: true },
          },
          payments: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            select: { provider: true },
          },
        },
      }),
      this.prisma.auditLog.findMany({
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: AUDIT_LOG_INCLUDE,
      }),
    ]);

    const ordersByStatus = {} as Record<OrderStatus, number>;
    orderStatuses.forEach((status, index) => {
      ordersByStatus[status] = orderStatusCounts[index] ?? 0;
    });

    const subscriptionsByStatus = {} as Record<SubscriptionStatus, number>;
    subscriptionStatuses.forEach((status, index) => {
      subscriptionsByStatus[status] = subscriptionStatusCounts[index] ?? 0;
    });

    let realPaidGross = 0;
    let simulatedDemoPaidTotal = 0;
    const demoOrderIds = new Set<string>();
    const demoCurrencyTotals = new Map<string, { total: number; orderIds: Set<string> }>();

    for (const payment of paidPayments) {
      const amt = decimalToNumber(payment.amount);
      if (payment.provider === 'demo') {
        simulatedDemoPaidTotal += amt;
        if (payment.orderId) {
          demoOrderIds.add(payment.orderId);
        }
        const existingBucket = demoCurrencyTotals.get(payment.currency) ?? {
          total: 0,
          orderIds: new Set<string>(),
        };
        existingBucket.total += amt;
        if (payment.orderId) {
          existingBucket.orderIds.add(payment.orderId);
        }
        demoCurrencyTotals.set(payment.currency, existingBucket);
      } else {
        realPaidGross += amt;
      }
    }

    let realRefundedTotal = 0;
    let simulatedDemoRefundedTotal = 0;
    for (const refund of succeededRefunds) {
      const amt = decimalToNumber(refund.amount);
      if (refund.payment.provider === 'demo') {
        simulatedDemoRefundedTotal += amt;
      } else {
        realRefundedTotal += amt;
      }
    }

    const collectedRealRevenue = Math.max(
      0,
      Math.round((realPaidGross - realRefundedTotal) * 100) / 100,
    );

    const currencyBreakdown = Array.from(demoCurrencyTotals.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, bucket]) => ({
        currency,
        simulatedDemoTotal: Math.round(bucket.total * 100) / 100,
        orderCount: bucket.orderIds.size,
      }));

    return {
      metrics: {
        totalUsers,
        activeUsers,
        suspendedUsers: Math.max(0, totalUsers - activeUsers),
        superAdmins,
        totalStores,
        activeStores,
        suspendedStores,
        archivedStores,
        totalProducts,
        publishedProducts,
        totalOrders,
        activeSubscriptions: subscriptionsByStatus[SubscriptionStatus.active] ?? 0,
        totalPlans,
      },
      ordersByStatus,
      subscriptionsByStatus,
      revenueSummary: {
        collectedRealRevenue,
        simulatedDemoPaidTotal: Math.round(simulatedDemoPaidTotal * 100) / 100,
        simulatedDemoRefundedTotal: Math.round(simulatedDemoRefundedTotal * 100) / 100,
        simulatedDemoOrderCount: demoOrderIds.size,
        currencyBreakdown,
        disclaimer:
          'Simulated demo gateway volume is reported separately from live collected revenue. Live payment collection remains 0 until a real payment processor is connected.',
      },
      recentStores: recentStores.map((store) => mapStoreSummaryView(store)),
      recentOrders: recentOrders.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        storeId: order.storeId,
        storeName: order.store.name,
        storeSlug: order.store.slug,
        status: order.status,
        paymentStatus: order.paymentStatus,
        grandTotal: decimalToNumber(order.grandTotal),
        currency: order.currency,
        isSimulatedDemo:
          order.payments.length === 0 || order.payments.some((p) => p.provider === 'demo'),
        placedAt: order.placedAt,
      })),
      recentAuditLogs: recentAuditLogs.map((row) => mapAuditLogView(row)),
    };
  }
}
