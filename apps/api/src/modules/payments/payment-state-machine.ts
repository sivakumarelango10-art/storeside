import { ConflictException } from '@nestjs/common';
import { PaymentStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { normalizeMoneyAmount } from './currency-money';

export const ALLOWED_PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  [PaymentStatus.unpaid]: [PaymentStatus.pending, PaymentStatus.paid, PaymentStatus.failed],
  [PaymentStatus.pending]: [PaymentStatus.paid, PaymentStatus.failed],
  [PaymentStatus.paid]: [PaymentStatus.partially_refunded, PaymentStatus.refunded],
  [PaymentStatus.partially_refunded]: [PaymentStatus.partially_refunded, PaymentStatus.refunded],
  [PaymentStatus.refunded]: [],
  [PaymentStatus.failed]: [],
};

export type VerifiedCaptureSource = 'webhook' | 'reconciliation' | 'demo_simulated';

export function roundMoneyAmount(value: number, currency = 'INR'): number {
  return normalizeMoneyAmount(value, currency);
}

export function isValidIsoCurrency(currency: string | null | undefined): currency is string {
  return typeof currency === 'string' && /^[A-Z]{3}$/.test(currency);
}

export function assertPaymentTransitionAllowed(from: PaymentStatus, to: PaymentStatus): void {
  if (from === to) {
    return;
  }
  const allowed = ALLOWED_PAYMENT_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new ConflictException({
      code: ERROR_CODES.INVALID_PAYMENT_STATE,
      message: `Cannot transition payment from "${from}" to "${to}"`,
    });
  }
}

export function isCancellablePaymentStatus(status: PaymentStatus): boolean {
  return status === PaymentStatus.unpaid || status === PaymentStatus.pending;
}

export function isRefundablePaymentStatus(status: PaymentStatus): boolean {
  return status === PaymentStatus.paid || status === PaymentStatus.partially_refunded;
}
