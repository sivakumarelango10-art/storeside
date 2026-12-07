import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { OutboxService } from '../outbox/outbox.service';
import { PaymentReconciliationService } from '../payments/payment-reconciliation.service';
import { WebhookEventStatus, WebhookIngestionService } from '../payments/webhook-ingestion.service';

@ApiTags('Platform Admin — Payments & Outbox')
@ApiBearerAuth('supabase-jwt')
@PlatformAdmin()
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(
    private readonly reconciliationService: PaymentReconciliationService,
    private readonly outboxService: OutboxService,
    private readonly webhookIngestion: WebhookIngestionService,
  ) {}

  @Get('observability')
  @ApiOperation({
    summary: 'Inspect stuck payments, pending/dead-lettered outbox leases, and telemetry counters',
  })
  @ApiOkResponse({ description: 'Payment & outbox operational snapshot' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async getObservability() {
    const snapshot = await this.reconciliationService.getObservabilitySnapshot();
    return ok(snapshot);
  }

  @Post('reconcile')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Trigger manual reconciliation across stuck payments, refunds, and outbox queues',
  })
  @ApiOkResponse({ description: 'Reconciliation run summary' })
  async runReconciliation() {
    const summary = await this.reconciliationService.runReconciliation();
    return ok(summary);
  }

  @Post('outbox/:outboxEventId/requeue')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Requeue a dead-lettered outbox event for retry' })
  @ApiOkResponse({ description: 'Dead-letter event requeued' })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async requeueDeadLetter(@Param('outboxEventId', new ParseUUIDPipe()) outboxEventId: string) {
    const res = await this.outboxService.requeueDeadLetter(outboxEventId);
    return ok({ requeued: true, id: res.id });
  }

  @Get('webhooks/issues')
  @ApiOperation({
    summary: 'List unmatched, retry-scheduled, rejected, and dead-lettered webhook events',
  })
  @ApiOkResponse({ description: 'Redacted webhook issue summaries' })
  async listWebhookIssues(@Query('status') status?: string, @Query('limit') limitRaw?: string) {
    const parsedLimit = limitRaw ? Number(limitRaw) : undefined;
    const validStatus: WebhookEventStatus | 'all_issues' =
      status === 'unmatched_pending' ||
      status === 'retry_scheduled' ||
      status === 'rejected' ||
      status === 'dead_lettered'
        ? status
        : 'all_issues';
    const issues = await this.webhookIngestion.listWebhookIssues({
      status: validStatus,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    });
    return ok({ issues });
  }

  @Get('webhooks/dead-letters')
  @ApiOperation({ summary: 'List dead-lettered webhook events awaiting administrative replay' })
  @ApiOkResponse({ description: 'Dead-lettered webhook event summaries' })
  async listDeadLetterWebhooks(@Query('limit') limitRaw?: string) {
    const parsedLimit = limitRaw ? Number(limitRaw) : undefined;
    const items = await this.webhookIngestion.listWebhookIssues({
      status: 'dead_lettered',
      limit: Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    });
    return ok({ items });
  }

  @Post('webhooks/:webhookEventId/replay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Safely replay a dead-lettered (or stuck unmatched) verified webhook event',
  })
  @ApiOkResponse({ description: 'Webhook recovery replay outcome' })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async replayDeadLetterWebhook(
    @Param('webhookEventId', new ParseUUIDPipe()) webhookEventId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const res = await this.webhookIngestion.replayDeadLetterWebhook(webhookEventId, user?.id);
    return ok(res);
  }
}
