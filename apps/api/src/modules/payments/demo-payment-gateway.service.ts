import { BadRequestException, Injectable } from '@nestjs/common';
import { PaymentStatus, RefundStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  CompleteRefundResult,
  InitiatePaymentInput,
  InitiatePaymentResult,
  InitiateRefundInput,
  InitiateRefundResult,
  PaymentGatewayProvider,
} from './payment-gateway.interface';

export const DEMO_PAYMENT_PROVIDER_NAME = 'demo';

/**
 * Simulated payment gateway adapter for Phase 4 demonstrations.
 * Explicitly marks all payments and refunds as simulated demo activity (no real monetary charges).
 */
@Injectable()
export class DemoPaymentGatewayService implements PaymentGatewayProvider {
  readonly providerName = DEMO_PAYMENT_PROVIDER_NAME;
  readonly isSimulatedDemo = true;

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    const outcome = input.outcome ?? 'successful';
    if (outcome === 'failed') {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_FAILED,
        message: 'Simulated demo payment failed. No order was placed and stock was not deducted.',
      });
    }

    const suffix = randomUUID().replace(/-/g, '').slice(0, 14);
    const providerPaymentId = `demo_pay_${suffix}`;
    const isPending = outcome === 'pending';

    return {
      provider: this.providerName,
      providerPaymentId,
      status: isPending ? PaymentStatus.pending : PaymentStatus.paid,
      eventType: isPending ? 'demo.payment.pending' : 'demo.payment.succeeded',
      isSimulatedDemo: true,
      metadata: {
        simulatedDemo: true,
        disclaimer: 'Simulated demo payment only — no real bank or card charge occurred.',
        outcome,
        orderNumber: input.orderNumber,
      },
    };
  }

  async initiateRefund(input: InitiateRefundInput): Promise<InitiateRefundResult> {
    return {
      provider: this.providerName,
      initialStatus: RefundStatus.pending,
      eventType: 'demo.refund.initiated',
      isSimulatedDemo: true,
      metadata: {
        simulatedDemo: true,
        disclaimer: 'Simulated demo refund only — no real bank or card refund is being issued.',
        orderId: input.orderId,
        paymentId: input.paymentId,
        amount: input.amount,
        currency: input.currency,
        reason: input.reason ?? null,
      },
    };
  }

  async completeRefund(refundId: string): Promise<CompleteRefundResult> {
    const providerRefundId = `demo_rfd_${refundId.replace(/-/g, '').slice(0, 14)}`;
    return {
      providerRefundId,
      status: RefundStatus.succeeded,
      eventType: 'demo.refund.succeeded',
      metadata: {
        simulatedDemo: true,
        disclaimer: 'Simulated demo refund completed cleanly in demo mode.',
        refundId,
      },
    };
  }
}
