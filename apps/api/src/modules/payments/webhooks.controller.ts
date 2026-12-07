import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { Public } from '../../common/decorators/public.decorator';
import { ok } from '../../common/dto/api-response.dto';
import { WebhookIngestionService } from './webhook-ingestion.service';

@ApiTags('Payment Webhooks')
@Controller('webhooks/payments')
export class WebhooksController {
  constructor(private readonly webhookIngestion: WebhookIngestionService) {}

  @Post(':provider')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Verify and idempotently ingest signed payment/refund provider webhooks',
  })
  async handleWebhook(
    @Param('provider') provider: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() req: RawBodyRequest<Request>,
  ) {
    const rawBody = this.extractRawBody(req);
    const result = await this.webhookIngestion.ingestWebhook({
      provider,
      rawBody,
      headers,
    });
    return ok(result);
  }

  private extractRawBody(req: RawBodyRequest<Request>): Buffer {
    if (req.rawBody && Buffer.isBuffer(req.rawBody) && req.rawBody.length > 0) {
      return req.rawBody;
    }
    if (Buffer.isBuffer(req.body) && req.body.length > 0) {
      return req.body;
    }
    throw new BadRequestException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Raw webhook request body is required for signature verification',
    });
  }
}
