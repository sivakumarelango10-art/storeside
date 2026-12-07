import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Optional,
  Post,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import {
  OutboxReconciliationService,
  OutboxReconciliationSummary,
} from '../background-queue/outbox-reconciliation.service';
import {
  ReservationExpiryScheduler,
  ReservationExpirySweepSummary,
} from '../inventory/reservation-expiry.scheduler';
import {
  PaymentReconciliationService,
  PaymentReconciliationSummary,
} from '../payments/payment-reconciliation.service';
import {
  DEMO_REFUND_OUTBOX_EVENT,
  ProcessRefundTaskResult,
  RefundProcessorService,
} from '../payments/refund-processor.service';
import {
  ProcessWebhookRecoverySummary,
  WebhookIngestionService,
} from '../payments/webhook-ingestion.service';
import { WorkerCaller } from './worker-caller.decorator';
import { WorkerOidcGuard } from './worker-oidc.guard';
import { ProcessRefundTaskDto } from './worker.dto';

export interface WorkerMaintenanceSummary {
  executedAt: string;
  reservations: ReservationExpirySweepSummary;
  outboxReconciliation: OutboxReconciliationSummary;
  paymentReconciliation?: PaymentReconciliationSummary;
  failedTasks?: string[];
}

/**
 * Internal Cloud Tasks & Cloud Scheduler worker HTTP endpoints (protected by WorkerOidcGuard).
 *
 * Required Cloud Scheduler cron targets (authenticated via `CLOUD_SCHEDULER_SA` OIDC):
 * - `POST /api/v1/internal/worker/maintenance`: unified periodic maintenance (reservations,
 *   demo outbox reconciliation, payment/refund reconciliation, and webhook recovery)
 * - `POST /api/v1/internal/worker/payments/reconcile`: dedicated payment/refund reconciler sweep
 * - `POST /api/v1/internal/worker/webhooks/recover`: unmatched/retry-scheduled webhook recovery sweep
 * - `POST /api/v1/internal/worker/outbox/reconcile`: delayed demo outbox task repair sweep
 * - `POST /api/v1/internal/worker/reservations/expire`: expired inventory reservation release sweep
 */
@ApiTags('Internal Worker')
@ApiBearerAuth('gcp-oidc')
@UseGuards(WorkerOidcGuard)
@Controller('internal/worker')
export class WorkerController {
  private readonly logger = new Logger(WorkerController.name);

  constructor(
    private readonly refundProcessor: RefundProcessorService,
    private readonly reservationExpiryScheduler: ReservationExpiryScheduler,
    private readonly outboxReconciliationService: OutboxReconciliationService,
    @Optional()
    private readonly paymentReconciliationService?: PaymentReconciliationService,
    @Optional()
    private readonly webhookIngestionService?: WebhookIngestionService,
  ) {}

  @Post('refunds/process')
  @HttpCode(HttpStatus.OK)
  @WorkerCaller('cloud_tasks')
  @ApiOperation({
    summary:
      'Execute a single delayed demo refund task dispatched by Cloud Tasks after outbox commit',
  })
  @ApiOkResponse({ description: 'Refund task completed or already processed idempotently' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({
    description: 'Task not yet eligible (before processAfter) or transient dependency failure',
    type: ApiErrorResponseDto,
  })
  async processRefundTask(
    @Body() dto: ProcessRefundTaskDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ data: ProcessRefundTaskResult }> {
    if (dto.eventType && dto.eventType !== DEMO_REFUND_OUTBOX_EVENT) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Unsupported worker refund event type',
      });
    }

    const result = await this.refundProcessor.processOutboxEventById(dto.outboxEventId, undefined, {
      ignoreBackoffSchedule: true,
    });

    switch (result.outcome) {
      case 'completed':
      case 'already_processed':
        return ok(result);
      case 'not_due':
        if (result.retryAfterSeconds) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
        }
        throw new ServiceUnavailableException({
          code: 'TASK_NOT_YET_ELIGIBLE',
          message: 'Demo refund eligibility window has not elapsed yet; retry after processAfter',
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        });
      case 'locked':
        if (result.retryAfterSeconds) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
        }
        throw new ServiceUnavailableException({
          code: 'WORKER_LOCK_CONTENTION',
          message:
            result.errorMessage ??
            'Demo refund outbox event is currently locked by another worker; retry shortly',
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        });
      case 'not_found':
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Demo refund outbox event was not found',
        });
      case 'failed':
        throw new ServiceUnavailableException({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message: result.errorMessage ?? 'Demo refund processing failed cleanly; retry scheduled',
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        });
    }
  }

  @Post('reservations/expire')
  @HttpCode(HttpStatus.OK)
  @WorkerCaller('cloud_scheduler')
  @ApiOperation({
    summary: 'Expire timed-out active inventory reservations (Cloud Scheduler target)',
  })
  @ApiOkResponse({ description: 'Reservation expiry sweep completed' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorResponseDto })
  async expireReservations(): Promise<{ data: ReservationExpirySweepSummary }> {
    const summary = await this.reservationExpiryScheduler.runSweep();
    if (summary.failed) {
      this.logger.error('Worker reservation expiry sweep reported a database/execution failure');
      throw new ServiceUnavailableException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Reservation expiry sweep failed cleanly',
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      });
    }
    return ok(summary);
  }

  @Post('outbox/reconcile')
  @HttpCode(HttpStatus.OK)
  @WorkerCaller('cloud_scheduler')
  @ApiOperation({
    summary:
      'Reconcile pending refund outbox events missed by queue submission failures (Cloud Scheduler target)',
  })
  @ApiOkResponse({ description: 'Outbox reconciliation sweep completed' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorResponseDto })
  async reconcileOutbox(): Promise<{ data: OutboxReconciliationSummary }> {
    const summary = await this.outboxReconciliationService.reconcilePendingOutbox();
    if (summary.failedCount > 0) {
      throw new ServiceUnavailableException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'One or more outbox events failed reconciliation and remain queued for retry',
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      });
    }
    return ok(summary);
  }

  @Post('maintenance')
  @HttpCode(HttpStatus.OK)
  @WorkerCaller('cloud_scheduler')
  @ApiOperation({
    summary:
      'Run periodic reservation expiry, outbox reconciliation, payment/refund reconciliation, and webhook recovery with fault isolation (Cloud Scheduler target)',
  })
  @ApiOkResponse({ description: 'Periodic worker maintenance completed' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorResponseDto })
  async runMaintenance(): Promise<{ data: WorkerMaintenanceSummary }> {
    const failedTasks: string[] = [];

    let reservations: ReservationExpirySweepSummary = {
      skipped: true,
      batchesProcessed: 0,
      expiredGroupCount: 0,
      expiredDetachedCheckoutCount: 0,
      failed: false,
    };
    try {
      reservations = await this.reservationExpiryScheduler.runSweep();
      if (reservations.failed) {
        failedTasks.push('reservations');
      }
    } catch (error: unknown) {
      failedTasks.push('reservations');
      this.logger.error(
        `Worker maintenance reservations task failed cleanly: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    let outboxReconciliation: OutboxReconciliationSummary = {
      scannedCount: 0,
      redispatchedCount: 0,
      processedDueCount: 0,
      recoveredStaleCount: 0,
      skippedNotDueCount: 0,
      skippedInFlightCount: 0,
      failedCount: 0,
    };
    try {
      outboxReconciliation = await this.outboxReconciliationService.reconcilePendingOutbox();
      if (outboxReconciliation.failedCount > 0) {
        failedTasks.push('outboxReconciliation');
      }
    } catch (error: unknown) {
      failedTasks.push('outboxReconciliation');
      this.logger.error(
        `Worker maintenance outboxReconciliation task failed cleanly: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    let paymentReconciliation: PaymentReconciliationSummary | undefined;
    if (this.paymentReconciliationService) {
      try {
        paymentReconciliation = await this.paymentReconciliationService.runReconciliation();
        if (paymentReconciliation.phaseErrors.length > 0) {
          failedTasks.push('paymentReconciliation');
        }
      } catch (error: unknown) {
        failedTasks.push('paymentReconciliation');
        this.logger.error(
          `Worker maintenance paymentReconciliation task failed cleanly: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (failedTasks.length > 0) {
      this.logger.error(
        `Worker maintenance finished with partial failures: ${failedTasks.join(', ')}`,
      );
      throw new ServiceUnavailableException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Worker maintenance encountered a retryable dependency error',
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      });
    }

    return ok({
      executedAt: new Date().toISOString(),
      reservations,
      outboxReconciliation,
      ...(paymentReconciliation ? { paymentReconciliation } : {}),
    });
  }

  @Post('payments/reconcile')
  @HttpCode(HttpStatus.OK)
  @WorkerCaller('cloud_scheduler')
  @ApiOperation({
    summary:
      'Reconcile stuck payments, pending refunds, and outbox queues (Cloud Scheduler target)',
  })
  @ApiOkResponse({ description: 'Payment & refund reconciliation completed' })
  async reconcilePayments(): Promise<{ data: PaymentReconciliationSummary }> {
    if (!this.paymentReconciliationService) {
      throw new ServiceUnavailableException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Payment reconciliation service is unavailable',
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      });
    }
    const summary = await this.paymentReconciliationService.runReconciliation();
    return ok(summary);
  }

  @Post('webhooks/recover')
  @HttpCode(HttpStatus.OK)
  @WorkerCaller('cloud_scheduler')
  @ApiOperation({
    summary:
      'Claim and recover eligible unmatched/retry-scheduled webhook events (Cloud Scheduler target)',
  })
  @ApiOkResponse({ description: 'Webhook recovery batch completed' })
  async recoverWebhooks(): Promise<{ data: ProcessWebhookRecoverySummary }> {
    if (!this.webhookIngestionService) {
      throw new ServiceUnavailableException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Webhook recovery service is unavailable',
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      });
    }
    const summary = await this.webhookIngestionService.processPendingWebhookRecoveries();
    return ok(summary);
  }
}
