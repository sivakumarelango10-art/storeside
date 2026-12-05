import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  DemoRefundDispatchMetadata,
  DemoRefundOutboxPayload,
} from '../payments/refund-processor.service';
import {
  BACKGROUND_QUEUE_PROVIDER_TOKEN,
  BackgroundQueueProvider,
  buildDeterministicRefundTaskId,
  mergeOutboxDispatchPayload,
  sanitizeQueueError,
} from './background-queue.types';

export interface DispatchDemoRefundResult {
  dispatched: boolean;
  deduplicated: boolean;
  taskName: string;
  error?: string;
}

/**
 * Coordinates durable outbox-to-queue handoff after PostgreSQL transaction commits.
 * Queue submission failures never roll back already-committed cancellations and leave the
 * outbox row recoverable for scheduled reconciliation.
 */
@Injectable()
export class BackgroundQueueService {
  private readonly logger = new Logger(BackgroundQueueService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(BACKGROUND_QUEUE_PROVIDER_TOKEN)
    private readonly queueProvider: BackgroundQueueProvider,
  ) {}

  async dispatchDemoRefundAfterCommit(params: {
    outboxEventId: string;
    payload: DemoRefundOutboxPayload;
  }): Promise<DispatchDemoRefundResult> {
    const processAfter = params.payload.processAfter ?? new Date().toISOString();
    const prevAttempts = params.payload.dispatch?.attempts ?? 0;
    const deterministicTaskId = buildDeterministicRefundTaskId(params.outboxEventId);

    try {
      const enqueueResult = await this.queueProvider.enqueueDemoRefundTask({
        outboxEventId: params.outboxEventId,
        processAfter,
      });

      const nextDispatch: DemoRefundDispatchMetadata = {
        status: 'dispatched',
        taskName: enqueueResult.taskName,
        dispatchedAt: new Date().toISOString(),
        attempts: prevAttempts + 1,
        lastError: null,
      };

      await this.updatePendingOutboxDispatchPayload(
        params.outboxEventId,
        mergeOutboxDispatchPayload(params.payload, nextDispatch),
      );

      return {
        dispatched: true,
        deduplicated: enqueueResult.deduplicated,
        taskName: enqueueResult.taskName,
      };
    } catch (error: unknown) {
      const sanitizedError = sanitizeQueueError(error);
      this.logger.error(
        `Failed to enqueue demo refund task for outbox event ${params.outboxEventId} via ${this.queueProvider.mode}: ${sanitizedError}`,
      );

      const failedDispatch: DemoRefundDispatchMetadata = {
        status: 'dispatch_failed',
        taskName: deterministicTaskId,
        dispatchedAt: params.payload.dispatch?.dispatchedAt ?? null,
        attempts: prevAttempts + 1,
        lastError: sanitizedError,
      };

      await this.updatePendingOutboxDispatchPayload(
        params.outboxEventId,
        mergeOutboxDispatchPayload(params.payload, failedDispatch),
      );

      return {
        dispatched: false,
        deduplicated: false,
        taskName: deterministicTaskId,
        error: sanitizedError,
      };
    }
  }

  private async updatePendingOutboxDispatchPayload(
    outboxEventId: string,
    updatedPayload: DemoRefundOutboxPayload,
  ): Promise<void> {
    if (!this.prisma.isConfigured()) {
      return;
    }

    try {
      const outboxClient = this.prisma.outboxEvent as unknown as {
        updateMany?: (args: {
          where: Record<string, unknown>;
          data: { payload: Prisma.InputJsonValue };
        }) => Promise<{ count: number }>;
        update: (args: {
          where: { id: string };
          data: { payload: Prisma.InputJsonValue };
        }) => Promise<unknown>;
      };

      const jsonPayload = updatedPayload as unknown as Prisma.InputJsonValue;
      if (typeof outboxClient.updateMany === 'function') {
        await outboxClient.updateMany({
          where: {
            id: outboxEventId,
            processedAt: null,
          },
          data: {
            payload: jsonPayload,
          },
        });
        return;
      }

      await outboxClient.update({
        where: { id: outboxEventId },
        data: {
          payload: jsonPayload,
        },
      });
    } catch (updateError: unknown) {
      const message = sanitizeQueueError(updateError);
      this.logger.warn(
        `Unable to persist dispatch metadata on outbox event ${outboxEventId}: ${message}`,
      );
    }
  }
}
