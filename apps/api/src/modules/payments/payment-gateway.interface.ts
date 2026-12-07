import { PaymentStatus, RefundStatus } from '@prisma/client';

export type DemoPaymentOutcome = 'successful' | 'pending' | 'failed';

export type PaymentProviderName = 'demo' | 'razorpay' | 'stripe';

export interface InitiatePaymentInput {
  orderId: string;
  storeId: string;
  orderNumber: string;
  amount: number;
  currency: string;
  idempotencyKey: string;
  outcome?: DemoPaymentOutcome;
}

export interface InitiatePaymentResult {
  provider: string;
  providerPaymentId: string;
  status: PaymentStatus;
  eventType: string;
  isSimulatedDemo: boolean;
  metadata: Record<string, unknown>;
}

export interface InitiateRefundInput {
  orderId: string;
  paymentId: string;
  storeId: string;
  amount: number;
  currency: string;
  reason?: string | null;
  idempotencyKey?: string;
}

export interface InitiateRefundResult {
  provider: string;
  initialStatus: RefundStatus;
  eventType: string;
  isSimulatedDemo: boolean;
  metadata: Record<string, unknown>;
  providerRefundId?: string | null;
  retryable?: boolean;
}

export interface CompleteRefundResult {
  providerRefundId: string;
  status: RefundStatus;
  eventType: string;
  metadata: Record<string, unknown>;
}

export interface ProviderWebhookVerifyInput {
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
  now?: Date;
}

export type CanonicalWebhookEventKind =
  | 'payment.authorized'
  | 'payment.captured'
  | 'payment.failed'
  | 'payment.cancelled'
  | 'refund.pending'
  | 'refund.succeeded'
  | 'refund.failed'
  | 'refund.cancelled'
  | 'unknown';

export interface VerifiedWebhookRefundItem {
  providerRefundId: string | null;
  providerIdempotencyKey: string | null;
  canonicalKind: 'refund.pending' | 'refund.succeeded' | 'refund.failed' | 'refund.cancelled';
  verifiedAmount: number | null;
  verifiedCurrency: string | null;
  failureReason: string | null;
  occurredAt: Date;
}

export interface VerifiedProviderWebhookEvent {
  provider: string;
  eventId: string;
  eventType: string;
  canonicalKind: CanonicalWebhookEventKind;
  verificationMethod: string;
  rawBodySha256: string;
  providerPaymentId: string | null;
  providerRefundId: string | null;
  providerIdempotencyKey: string | null;
  verifiedAmount: number | null;
  verifiedCurrency: string | null;
  occurredAt: Date;
  failureReason: string | null;
  normalizedRefunds?: VerifiedWebhookRefundItem[];
  payload: Record<string, unknown>;
}

export interface ProviderPaymentPollResult {
  providerPaymentId: string;
  state: 'pending' | 'captured' | 'failed' | 'cancelled' | 'unknown';
  verifiedAmount: number | null;
  verifiedCurrency: string | null;
  capturedAt: Date | null;
  failureReason: string | null;
}

export interface ProviderRefundPollInput {
  refundId: string;
  providerRefundId: string | null;
  idempotencyKey: string | null;
  amount: number;
  currency: string;
}

export interface ProviderRefundPollResult {
  providerRefundId: string | null;
  state: 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'unknown';
  verifiedAmount: number | null;
  verifiedCurrency: string | null;
  settledAt: Date | null;
  failureReason: string | null;
}

export const PAYMENT_GATEWAY_TOKEN = Symbol('PAYMENT_GATEWAY_PROVIDER');
export const PAYMENT_WEBHOOK_VERIFIERS_TOKEN = Symbol('PAYMENT_WEBHOOK_VERIFIERS');

/**
 * Payment gateway abstraction isolating order/refund workflows from provider-specific implementations.
 * Currently backed by DemoPaymentGatewayService; real provider webhook verifiers and adapters
 * plug into this contract cleanly.
 */
export interface PaymentGatewayProvider {
  readonly providerName: string;
  readonly isSimulatedDemo: boolean;

  initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentResult>;
  initiateRefund(input: InitiateRefundInput): Promise<InitiateRefundResult>;
  completeRefund(refundId: string): Promise<CompleteRefundResult>;
  fetchPaymentStatus?(providerPaymentId: string): Promise<ProviderPaymentPollResult>;
  fetchRefundStatus?(input: ProviderRefundPollInput): Promise<ProviderRefundPollResult>;
}

export interface PaymentWebhookVerifier {
  readonly providerName: string;
  verifyAndNormalize(input: ProviderWebhookVerifyInput): VerifiedProviderWebhookEvent;
}
