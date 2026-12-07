import {
  BadRequestException,
  Injectable,
  Optional,
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { ValidatedEnv } from '../../config/env.validation';
import {
  CanonicalWebhookEventKind,
  PaymentWebhookVerifier,
  ProviderWebhookVerifyInput,
  VerifiedProviderWebhookEvent,
  VerifiedWebhookRefundItem,
} from './payment-gateway.interface';
import { parsePositiveMinorUnitsToMajor } from './currency-money';

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== lower) continue;
    if (Array.isArray(v)) return v[0]?.trim();
    if (typeof v === 'string') return v.trim();
  }
  return undefined;
}

function timingSafeHexEquals(expectedHex: string, providedHex: string): boolean {
  const cleanProvided = providedHex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(cleanProvided) || cleanProvided.length !== expectedHex.length) {
    return false;
  }
  const a = Buffer.from(expectedHex.toLowerCase(), 'hex');
  const b = Buffer.from(cleanProvided, 'hex');
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

function toRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function parseJsonBody(rawBody: Buffer): Record<string, unknown> {
  try {
    const parsed = JSON.parse(rawBody.toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Webhook JSON body must be an object');
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new BadRequestException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Malformed JSON webhook payload',
    });
  }
}

function parsePositiveMinorAmount(rawAmount: unknown, currency: string | null): number | null {
  return parsePositiveMinorUnitsToMajor(rawAmount, currency);
}

function normalizeCurrency(rawCurrency: unknown): string | null {
  if (typeof rawCurrency !== 'string') {
    return null;
  }
  const normalized = rawCurrency.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : null;
}

/**
 * Verifies Razorpay and Stripe webhook signatures using constant-time HMAC-SHA256 digests
 * over raw request bytes and normalizes events into a strict canonical shape.
 */
@Injectable()
export class WebhookSignatureVerifierService {
  private readonly customVerifiers = new Map<string, PaymentWebhookVerifier>();

  constructor(
    @Optional()
    private readonly configService?: ConfigService<ValidatedEnv, true>,
  ) {}

  registerVerifier(verifier: PaymentWebhookVerifier): void {
    this.customVerifiers.set(verifier.providerName.trim().toLowerCase(), verifier);
  }

  verify(provider: string, input: ProviderWebhookVerifyInput): VerifiedProviderWebhookEvent {
    if (!Buffer.isBuffer(input.rawBody) || input.rawBody.length === 0) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Raw webhook request body must be a non-empty Buffer',
      });
    }

    const normalizedProvider = provider.trim().toLowerCase();
    const custom = this.customVerifiers.get(normalizedProvider);
    if (custom) {
      return custom.verifyAndNormalize(input);
    }

    if (normalizedProvider === 'razorpay') {
      return this.verifyRazorpay(input);
    }
    if (normalizedProvider === 'stripe') {
      return this.verifyStripe(input);
    }

    throw new BadRequestException({
      code: ERROR_CODES.PAYMENT_PROVIDER_UNSUPPORTED,
      message: `Unsupported webhook provider "${provider}"`,
    });
  }

  private verifyRazorpay(input: ProviderWebhookVerifyInput): VerifiedProviderWebhookEvent {
    const secret =
      this.configService?.get('RAZORPAY_WEBHOOK_SECRET', { infer: true }) ??
      process.env['RAZORPAY_WEBHOOK_SECRET'];
    if (!secret || secret.trim().length === 0) {
      throw new ServiceUnavailableException({
        code: ERROR_CODES.WEBHOOK_SECRET_NOT_CONFIGURED,
        message: 'Razorpay webhook verification secret is not configured',
      });
    }

    const signature = readHeader(input.headers, 'x-razorpay-signature');
    if (!signature) {
      throw new UnauthorizedException({
        code: ERROR_CODES.WEBHOOK_SIGNATURE_INVALID,
        message: 'Missing Razorpay webhook signature header',
      });
    }

    const expected = createHmac('sha256', secret.trim()).update(input.rawBody).digest('hex');
    if (!timingSafeHexEquals(expected, signature)) {
      throw new UnauthorizedException({
        code: ERROR_CODES.WEBHOOK_SIGNATURE_INVALID,
        message: 'Invalid Razorpay webhook signature',
      });
    }

    const rawBodySha256 = createHash('sha256').update(input.rawBody).digest('hex');
    const body = parseJsonBody(input.rawBody);
    return this.normalizeRazorpayPayload(body, rawBodySha256, input.now ?? new Date());
  }

  private normalizeRazorpayPayload(
    body: Record<string, unknown>,
    rawBodySha256: string,
    fallbackNow: Date,
  ): VerifiedProviderWebhookEvent {
    const eventType = typeof body['event'] === 'string' ? body['event'].trim() : '';
    const payload = toRecord(body['payload']);
    const paymentEntity = toRecord(toRecord(payload['payment'])['entity']);
    const refundEntity = toRecord(toRecord(payload['refund'])['entity']);

    // Security: derive Razorpay event identity strictly from the HMAC-verified raw payload.
    // Never accept unsigned `x-razorpay-event-id` headers over payload identity.
    const bodyEventId =
      typeof body['event_id'] === 'string'
        ? body['event_id'].trim()
        : typeof body['id'] === 'string'
          ? body['id'].trim()
          : '';
    const eventId = bodyEventId || `rzp_sha256_${rawBodySha256}`;
    if (!eventType) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Razorpay webhook payload missing event type',
      });
    }

    const canonicalKind = this.mapRazorpayEventKind(eventType);
    const activeEntity = canonicalKind.startsWith('refund.') ? refundEntity : paymentEntity;
    const providerPaymentId =
      typeof paymentEntity['id'] === 'string'
        ? paymentEntity['id']
        : typeof refundEntity['payment_id'] === 'string'
          ? refundEntity['payment_id']
          : null;
    const providerRefundId = typeof refundEntity['id'] === 'string' ? refundEntity['id'] : null;
    const notes = toRecord(activeEntity['notes']);
    const providerIdempotencyKey =
      typeof notes['idempotency_key'] === 'string' ? notes['idempotency_key'] : null;
    const verifiedCurrency = normalizeCurrency(activeEntity['currency']);

    const createdUnix =
      typeof body['created_at'] === 'number' && Number.isFinite(body['created_at'])
        ? body['created_at'] * 1000
        : fallbackNow.getTime();

    return {
      provider: 'razorpay',
      eventId,
      eventType,
      canonicalKind,
      verificationMethod: 'razorpay_hmac_sha256_v1',
      rawBodySha256,
      providerPaymentId,
      providerRefundId,
      providerIdempotencyKey,
      verifiedAmount: parsePositiveMinorAmount(activeEntity['amount'], verifiedCurrency),
      verifiedCurrency,
      occurredAt: new Date(createdUnix),
      failureReason:
        typeof activeEntity['error_description'] === 'string'
          ? activeEntity['error_description'].slice(0, 300)
          : null,
      payload: body,
    };
  }

  reconstructFromVerifiedRecord(
    record: {
      provider: string;
      eventId: string;
      eventType: string;
      payload: unknown;
      signatureVerified: boolean;
      verifiedAt: Date | null;
      verificationMethod: string | null;
      rawBodySha256: string | null;
      providerPaymentId: string | null;
      providerIdempotencyKey: string | null;
      verifiedAmount: unknown;
      verifiedCurrency: string | null;
    },
    fallbackNow = new Date(),
  ): VerifiedProviderWebhookEvent {
    if (
      !record.signatureVerified ||
      !record.verifiedAt ||
      !record.verificationMethod ||
      !record.rawBodySha256
    ) {
      throw new UnauthorizedException({
        code: ERROR_CODES.WEBHOOK_SIGNATURE_INVALID,
        message: 'Cannot recover or replay a webhook event without verified signature metadata',
      });
    }

    const normalizedProvider = record.provider.trim().toLowerCase();
    const body = toRecord(record.payload);

    if (normalizedProvider === 'razorpay') {
      const normalized = this.normalizeRazorpayPayload(body, record.rawBodySha256, fallbackNow);
      return {
        ...normalized,
        eventId: record.eventId,
        verificationMethod: record.verificationMethod,
      };
    }

    if (normalizedProvider === 'stripe') {
      const normalized = this.normalizeStripePayload(body, record.rawBodySha256, fallbackNow);
      return {
        ...normalized,
        eventId: record.eventId,
        verificationMethod: record.verificationMethod,
      };
    }

    const custom = this.customVerifiers.get(normalizedProvider);
    if (!custom) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_PROVIDER_UNSUPPORTED,
        message: `Unsupported webhook provider "${record.provider}"`,
      });
    }

    return {
      provider: normalizedProvider,
      eventId: record.eventId,
      eventType: record.eventType,
      canonicalKind: 'unknown',
      verificationMethod: record.verificationMethod,
      rawBodySha256: record.rawBodySha256,
      providerPaymentId: record.providerPaymentId,
      providerRefundId: null,
      providerIdempotencyKey: record.providerIdempotencyKey,
      verifiedAmount:
        record.verifiedAmount !== null && record.verifiedAmount !== undefined
          ? Number(record.verifiedAmount)
          : null,
      verifiedCurrency: normalizeCurrency(record.verifiedCurrency),
      occurredAt: record.verifiedAt,
      failureReason: null,
      payload: body,
    };
  }

  private verifyStripe(input: ProviderWebhookVerifyInput): VerifiedProviderWebhookEvent {
    const secret =
      this.configService?.get('STRIPE_WEBHOOK_SECRET', { infer: true }) ??
      process.env['STRIPE_WEBHOOK_SECRET'];
    if (!secret || secret.trim().length === 0) {
      throw new ServiceUnavailableException({
        code: ERROR_CODES.WEBHOOK_SECRET_NOT_CONFIGURED,
        message: 'Stripe webhook verification secret is not configured',
      });
    }

    const sigHeader = readHeader(input.headers, 'stripe-signature');
    if (!sigHeader) {
      throw new UnauthorizedException({
        code: ERROR_CODES.WEBHOOK_SIGNATURE_INVALID,
        message: 'Missing Stripe signature header',
      });
    }

    let timestampSec: number | null = null;
    const v1Signatures: string[] = [];
    for (const part of sigHeader.split(',')) {
      const [rawKey, rawVal] = part.split('=', 2);
      const key = rawKey?.trim();
      const val = rawVal?.trim();
      if (!key || !val) continue;
      if (key === 't' && /^\d+$/.test(val)) {
        timestampSec = Number.parseInt(val, 10);
      } else if (key === 'v1') {
        v1Signatures.push(val);
      }
    }

    if (timestampSec === null || v1Signatures.length === 0) {
      throw new UnauthorizedException({
        code: ERROR_CODES.WEBHOOK_SIGNATURE_INVALID,
        message: 'Malformed Stripe signature header',
      });
    }

    const nowSec = Math.floor((input.now ?? new Date()).getTime() / 1000);
    const toleranceSec =
      this.configService?.get('WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS', { infer: true }) ?? 300;
    if (Math.abs(nowSec - timestampSec) > toleranceSec) {
      throw new UnauthorizedException({
        code: ERROR_CODES.WEBHOOK_SIGNATURE_INVALID,
        message: 'Stripe webhook timestamp outside allowed tolerance window',
      });
    }

    const signedPayload = `${timestampSec}.${input.rawBody.toString('utf8')}`;
    const expected = createHmac('sha256', secret.trim()).update(signedPayload).digest('hex');
    const signatureValid = v1Signatures.some((sig) => timingSafeHexEquals(expected, sig));
    if (!signatureValid) {
      throw new UnauthorizedException({
        code: ERROR_CODES.WEBHOOK_SIGNATURE_INVALID,
        message: 'Invalid Stripe webhook signature',
      });
    }

    const rawBodySha256 = createHash('sha256').update(input.rawBody).digest('hex');
    const body = parseJsonBody(input.rawBody);
    return this.normalizeStripePayload(body, rawBodySha256, input.now ?? new Date());
  }

  private normalizeStripePayload(
    body: Record<string, unknown>,
    rawBodySha256: string,
    fallbackNow: Date,
  ): VerifiedProviderWebhookEvent {
    const eventId = typeof body['id'] === 'string' ? body['id'].trim() : '';
    const eventType = typeof body['type'] === 'string' ? body['type'].trim() : '';
    if (!eventId || !eventType) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Stripe webhook payload missing id or type',
      });
    }

    const dataObj = toRecord(toRecord(body['data'])['object']);
    const metadata = toRecord(dataObj['metadata']);
    const verifiedCurrency = normalizeCurrency(dataObj['currency']);
    const createdMs =
      typeof body['created'] === 'number' && Number.isFinite(body['created'])
        ? body['created'] * 1000
        : fallbackNow.getTime();

    if (eventType === 'charge.refunded') {
      return this.normalizeStripeChargeRefunded({
        eventId,
        eventType,
        rawBodySha256,
        dataObj,
        metadata,
        verifiedCurrency,
        createdMs,
        body,
      });
    }

    const canonicalKind = this.mapStripeEventKind(eventType, dataObj);

    const isRefundEvent = canonicalKind.startsWith('refund.');
    const providerPaymentId = isRefundEvent
      ? typeof dataObj['payment_intent'] === 'string'
        ? dataObj['payment_intent']
        : typeof dataObj['charge'] === 'string'
          ? dataObj['charge']
          : null
      : typeof dataObj['payment_intent'] === 'string'
        ? dataObj['payment_intent']
        : typeof dataObj['id'] === 'string'
          ? dataObj['id']
          : null;

    const providerRefundId =
      isRefundEvent && typeof dataObj['id'] === 'string' ? dataObj['id'] : null;

    const rawAmount = isRefundEvent
      ? dataObj['amount']
      : typeof dataObj['amount_received'] === 'number' && dataObj['amount_received'] > 0
        ? dataObj['amount_received']
        : dataObj['amount'];
    const providerIdempotencyKey =
      typeof metadata['idempotency_key'] === 'string' ? metadata['idempotency_key'] : null;

    const lastError = toRecord(dataObj['last_payment_error']);
    const failureReason =
      typeof lastError['message'] === 'string'
        ? lastError['message'].slice(0, 300)
        : typeof dataObj['failure_reason'] === 'string'
          ? dataObj['failure_reason'].slice(0, 300)
          : null;

    return {
      provider: 'stripe',
      eventId,
      eventType,
      canonicalKind,
      verificationMethod: 'stripe_hmac_sha256_v1',
      rawBodySha256,
      providerPaymentId,
      providerRefundId,
      providerIdempotencyKey,
      verifiedAmount: parsePositiveMinorAmount(rawAmount, verifiedCurrency),
      verifiedCurrency,
      occurredAt: new Date(createdMs),
      failureReason,
      payload: body,
    };
  }

  private normalizeStripeChargeRefunded(params: {
    eventId: string;
    eventType: string;
    rawBodySha256: string;
    dataObj: Record<string, unknown>;
    metadata: Record<string, unknown>;
    verifiedCurrency: string | null;
    createdMs: number;
    body: Record<string, unknown>;
  }): VerifiedProviderWebhookEvent {
    const {
      eventId,
      eventType,
      rawBodySha256,
      dataObj,
      metadata,
      verifiedCurrency,
      createdMs,
      body,
    } = params;

    const providerPaymentId =
      typeof dataObj['payment_intent'] === 'string'
        ? dataObj['payment_intent']
        : typeof dataObj['id'] === 'string'
          ? dataObj['id']
          : null;

    const refundsListRaw = toRecord(dataObj['refunds'])['data'];
    const refundItems: VerifiedWebhookRefundItem[] = [];

    if (Array.isArray(refundsListRaw)) {
      for (const rawItem of refundsListRaw) {
        const item = toRecord(rawItem);
        const mappedKind = this.mapStripeRefundStatus(item['status']);
        if (mappedKind === 'unknown') {
          continue;
        }
        const itemCurrency = normalizeCurrency(item['currency']) ?? verifiedCurrency;
        const itemMeta = toRecord(item['metadata']);
        const itemCreatedMs =
          typeof item['created'] === 'number' && Number.isFinite(item['created'])
            ? item['created'] * 1000
            : createdMs;

        refundItems.push({
          providerRefundId: typeof item['id'] === 'string' ? item['id'] : null,
          providerIdempotencyKey:
            typeof itemMeta['idempotency_key'] === 'string' ? itemMeta['idempotency_key'] : null,
          canonicalKind: mappedKind,
          verifiedAmount: parsePositiveMinorAmount(item['amount'], itemCurrency),
          verifiedCurrency: itemCurrency,
          failureReason:
            typeof item['failure_reason'] === 'string'
              ? item['failure_reason'].slice(0, 300)
              : null,
          occurredAt: new Date(itemCreatedMs),
        });
      }
    }

    // Order refund items with newest refund as primary summary while retaining all items
    // so multi-refund charges match individual partial refunds without charge-total confusion.
    const sortedByRecency = [...refundItems].sort(
      (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime(),
    );
    const primaryRefund = sortedByRecency[0] ?? null;

    if (primaryRefund) {
      return {
        provider: 'stripe',
        eventId,
        eventType,
        canonicalKind: primaryRefund.canonicalKind,
        verificationMethod: 'stripe_hmac_sha256_v1',
        rawBodySha256,
        providerPaymentId,
        providerRefundId: primaryRefund.providerRefundId,
        providerIdempotencyKey: primaryRefund.providerIdempotencyKey,
        verifiedAmount: primaryRefund.verifiedAmount,
        verifiedCurrency: primaryRefund.verifiedCurrency,
        occurredAt: primaryRefund.occurredAt,
        failureReason: primaryRefund.failureReason,
        normalizedRefunds: refundItems,
        payload: body,
      };
    }

    // Minimal `charge.refunded` payload without `refunds.data[]`: use `amount_refunded` (never `amount`)
    // and never treat Charge ID (`ch_...`) as `providerRefundId`.
    const rawRefundedAmount = dataObj['amount_refunded'];
    const parsedRefundedAmount = parsePositiveMinorAmount(rawRefundedAmount, verifiedCurrency);
    const fallbackKind: CanonicalWebhookEventKind =
      parsedRefundedAmount === null
        ? 'unknown'
        : dataObj['refunded'] === true ||
            (typeof rawRefundedAmount === 'number' && rawRefundedAmount > 0)
          ? 'refund.succeeded'
          : 'refund.pending';

    return {
      provider: 'stripe',
      eventId,
      eventType,
      canonicalKind: fallbackKind,
      verificationMethod: 'stripe_hmac_sha256_v1',
      rawBodySha256,
      providerPaymentId,
      providerRefundId: null,
      providerIdempotencyKey:
        typeof metadata['idempotency_key'] === 'string' ? metadata['idempotency_key'] : null,
      verifiedAmount: parsedRefundedAmount,
      verifiedCurrency,
      occurredAt: new Date(createdMs),
      failureReason: null,
      payload: body,
    };
  }

  private mapRazorpayEventKind(eventType: string): CanonicalWebhookEventKind {
    switch (eventType) {
      case 'payment.authorized':
        return 'payment.authorized';
      case 'payment.captured':
      case 'order.paid':
        return 'payment.captured';
      case 'payment.failed':
        return 'payment.failed';
      case 'refund.processed':
        return 'refund.succeeded';
      case 'refund.failed':
        return 'refund.failed';
      default:
        return 'unknown';
    }
  }

  private mapStripeRefundStatus(
    rawStatus: unknown,
  ): 'refund.pending' | 'refund.succeeded' | 'refund.failed' | 'refund.cancelled' | 'unknown' {
    if (typeof rawStatus !== 'string') {
      return 'unknown';
    }
    switch (rawStatus.trim().toLowerCase()) {
      case 'succeeded':
        return 'refund.succeeded';
      case 'failed':
        return 'refund.failed';
      case 'canceled':
      case 'cancelled':
        return 'refund.cancelled';
      case 'pending':
      case 'requires_action':
        return 'refund.pending';
      default:
        return 'unknown';
    }
  }

  private mapStripeEventKind(
    eventType: string,
    dataObj: Record<string, unknown>,
  ): CanonicalWebhookEventKind {
    switch (eventType) {
      case 'payment_intent.amount_capturable_updated':
        return 'payment.authorized';
      case 'payment_intent.succeeded':
      case 'charge.succeeded':
        return 'payment.captured';
      case 'payment_intent.payment_failed':
      case 'charge.failed':
        return 'payment.failed';
      case 'payment_intent.canceled':
        return 'payment.cancelled';
      case 'refund.created':
      case 'charge.refund.created':
      case 'refund.updated':
      case 'charge.refund.updated':
        return this.mapStripeRefundStatus(dataObj['status']);
      case 'refund.failed': {
        const mapped = this.mapStripeRefundStatus(dataObj['status']);
        return mapped === 'refund.cancelled' ? 'refund.cancelled' : 'refund.failed';
      }
      default:
        return 'unknown';
    }
  }
}
