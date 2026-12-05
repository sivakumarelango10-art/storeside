import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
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
  DEMO_REFUND_OUTBOX_EVENT,
  ProcessRefundTaskResult,
  RefundProcessorService,
} from '../payments/refund-processor.service';
import { WorkerCaller } from './worker-caller.decorator';
import { WorkerOidcGuard } from './worker-oidc.guard';
import { ProcessRefundTaskDto } from './worker.dto';

export interface WorkerMaintenanceSummary {
  executedAt: string;
  reservations: ReservationExpirySweepSummary;
  outboxReconciliation: OutboxReconciliationSummary;
}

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

    const result = await this.refundProcessor.processOutboxEventById(dto.outboxEventId);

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
      'Run both periodic reservation expiry and pending outbox reconciliation in one Cloud Scheduler job',
  })
  @ApiOkResponse({ description: 'Periodic worker maintenance completed' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorResponseDto })
  async runMaintenance(): Promise<{ data: WorkerMaintenanceSummary }> {
    const reservations = await this.reservationExpiryScheduler.runSweep();
    const outboxReconciliation = await this.outboxReconciliationService.reconcilePendingOutbox();

    if (reservations.failed || outboxReconciliation.failedCount > 0) {
      this.logger.error(
        `Worker maintenance finished with partial failures (reservations.failed=${reservations.failed}, outboxFailed=${outboxReconciliation.failedCount})`,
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
    });
  }
}
