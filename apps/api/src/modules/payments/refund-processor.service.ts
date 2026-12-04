import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OrderStatus, PaymentStatus, Prisma, RefundStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PAYMENT_GATEWAY_TOKEN, PaymentGatewayProvider } from './payment-gateway.interface';

export const DEMO_REFUND_OUTBOX_EVENT = 'demo.refund.complete';
export const DEFAULT_DEMO_REFUND_DELAY_MS = 8_000;
const WORKER_POLL_INTERVAL_MS = 3_000;

interface DemoRefundOutboxPayload {
  orderId?: string;
  paymentId?: string;
  refundId?: string;
  storeId?: string;
  processAfter?: string;
}

/**
 * Reliably advances simulated demo refunds from `pending` to `succeeded` via `outbox_events`
 * after a controlled background delay, updating payment, order, status history, and audit trail.
 */
@Injectable()
export class RefundProcessorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RefundProcessorService.name);
  private timer: NodeJS.Timeout | null = null;
  private processing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Inject(PAYMENT_GATEWAY_TOKEN)
    private readonly paymentGateway: PaymentGatewayProvider,
  ) {}

  onModuleInit(): void {
    const isTestEnv = process.env['NODE_ENV'] === 'test' || Boolean(process.env['VITEST']);
    if (isTestEnv || !this.prisma.isConfigured()) {
      return;
    }

    this.timer = setInterval(() => {
      void this.processDueDemoRefunds().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Demo refund sweep skipped cycle: ${message}`);
      });
    }, WORKER_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async processDueDemoRefunds(nowOverride?: Date): Promise<number> {
    if (!this.prisma.isConfigured() || this.processing) {
      return 0;
    }

    this.processing = true;
    const now = nowOverride ?? new Date();
    let completedCount = 0;

    try {
      const pendingEvents = await this.prisma.outboxEvent.findMany({
        where: {
          aggregateType: 'refund',
          eventType: DEMO_REFUND_OUTBOX_EVENT,
          processedAt: null,
        },
        orderBy: { createdAt: 'asc' },
        take: 25,
      });

      for (const evt of pendingEvents) {
        const payload = (evt.payload ?? {}) as DemoRefundOutboxPayload;
        const processAfterMs = payload.processAfter ? Date.parse(payload.processAfter) : 0;
        if (Number.isFinite(processAfterMs) && processAfterMs > now.getTime()) {
          continue;
        }

        const refundId = payload.refundId ?? evt.aggregateId;
        try {
          const transitioned = await this.completeSingleDemoRefund(evt.id, refundId, now);
          if (transitioned) {
            completedCount += 1;
          }
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : 'Unknown refund worker error';
          await this.prisma.outboxEvent.update({
            where: { id: evt.id },
            data: {
              attempts: { increment: 1 },
              lastError: message.slice(0, 500),
            },
          });
        }
      }
    } finally {
      this.processing = false;
    }

    return completedCount;
  }

  private async completeSingleDemoRefund(
    outboxEventId: string,
    refundId: string,
    completedAt: Date,
  ): Promise<boolean> {
    const gatewayResult = await this.paymentGateway.completeRefund(refundId);

    return this.prisma.$transaction(async (tx) => {
      const refund = await tx.refund.findUnique({
        where: { id: refundId },
        include: {
          order: {
            select: {
              id: true,
              storeId: true,
              status: true,
              paymentStatus: true,
            },
          },
        },
      });

      if (!refund) {
        await tx.outboxEvent.update({
          where: { id: outboxEventId },
          data: {
            processedAt: completedAt,
            lastError: 'Associated refund record no longer exists',
          },
        });
        return false;
      }

      if (refund.status !== RefundStatus.pending) {
        await tx.outboxEvent.update({
          where: { id: outboxEventId },
          data: { processedAt: completedAt },
        });
        return false;
      }

      // Atomic status claim ensures two parallel sweepers never double-complete the same refund.
      const claimed = await tx.refund.updateMany({
        where: {
          id: refund.id,
          status: RefundStatus.pending,
        },
        data: {
          status: gatewayResult.status,
          providerRefundId: gatewayResult.providerRefundId,
          completedAt,
        },
      });

      if (claimed.count !== 1) {
        return false;
      }

      await tx.payment.update({
        where: { id: refund.paymentId },
        data: { status: PaymentStatus.refunded },
      });

      await tx.order.update({
        where: { id: refund.orderId },
        data: {
          status: OrderStatus.refunded,
          paymentStatus: PaymentStatus.refunded,
          refundedAt: completedAt,
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          storeId: refund.storeId,
          orderId: refund.orderId,
          fromStatus: refund.order.status,
          toStatus: OrderStatus.refunded,
          actorId: null,
          actorType: 'system',
          reason: 'Simulated demo refund completed after processing window',
        },
      });

      await tx.paymentEvent.create({
        data: {
          storeId: refund.storeId,
          paymentId: refund.paymentId,
          providerEventId: gatewayResult.providerRefundId,
          eventType: gatewayResult.eventType,
          payload: gatewayResult.metadata as Prisma.InputJsonValue,
        },
      });

      await tx.outboxEvent.update({
        where: { id: outboxEventId },
        data: { processedAt: completedAt },
      });

      await this.auditService.record(
        {
          storeId: refund.storeId,
          actorId: null,
          action: 'order.demo_refund_completed',
          resourceType: 'refund',
          resourceId: refund.id,
          beforeData: { status: RefundStatus.pending, orderStatus: refund.order.status },
          afterData: {
            status: RefundStatus.succeeded,
            orderStatus: OrderStatus.refunded,
            providerRefundId: gatewayResult.providerRefundId,
          },
        },
        tx,
      );

      return true;
    });
  }
}
