import { PaymentStatus, RefundStatus } from '@prisma/client';

export type DemoPaymentOutcome = 'successful' | 'pending' | 'failed';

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
}

export interface InitiateRefundResult {
  provider: string;
  initialStatus: RefundStatus;
  eventType: string;
  isSimulatedDemo: boolean;
  metadata: Record<string, unknown>;
}

export interface CompleteRefundResult {
  providerRefundId: string;
  status: RefundStatus;
  eventType: string;
  metadata: Record<string, unknown>;
}

export const PAYMENT_GATEWAY_TOKEN = Symbol('PAYMENT_GATEWAY_PROVIDER');

/**
 * Payment gateway abstraction isolating order/refund workflows from provider-specific implementations.
 * Currently backed by DemoPaymentGatewayService; future Razorpay/Stripe adapters implement this contract.
 */
export interface PaymentGatewayProvider {
  readonly providerName: string;
  readonly isSimulatedDemo: boolean;

  initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentResult>;
  initiateRefund(input: InitiateRefundInput): Promise<InitiateRefundResult>;
  completeRefund(refundId: string): Promise<CompleteRefundResult>;
}
