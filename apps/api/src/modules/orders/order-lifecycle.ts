import { ConflictException } from '@nestjs/common';
import { OrderStatus, PaymentStatus, RefundStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { roundMoney } from '../cart/cart.service';

export const FREE_SHIPPING_THRESHOLD_INR = 2000;
export const FLAT_SHIPPING_INR = 99;
export const STANDARD_TAX_RATE = 0.05;

export interface PricedLineInput {
  unitPrice: number;
  quantity: number;
}

export interface ComputedOrderTotals {
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  grandTotal: number;
}

/**
 * Computes authoritative order subtotal, shipping, 5% GST/tax, and grand total.
 * Never trusts client-submitted totals.
 */
export function computeStoreOrderTotals(items: readonly PricedLineInput[]): ComputedOrderTotals {
  let subtotal = 0;
  for (const item of items) {
    subtotal = roundMoney(subtotal + roundMoney(item.unitPrice * item.quantity));
  }

  const discountTotal = 0;
  const shippingTotal =
    subtotal <= 0 || subtotal >= FREE_SHIPPING_THRESHOLD_INR ? 0 : FLAT_SHIPPING_INR;
  const taxTotal = roundMoney(subtotal * STANDARD_TAX_RATE);
  const grandTotal = roundMoney(subtotal - discountTotal + taxTotal + shippingTotal);

  return {
    subtotal,
    discountTotal,
    shippingTotal,
    taxTotal,
    grandTotal,
  };
}

export const CUSTOMER_CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.pending,
  OrderStatus.confirmed,
  OrderStatus.processing,
]);

export const SELLER_ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  [OrderStatus.pending]: [OrderStatus.confirmed, OrderStatus.cancelled],
  [OrderStatus.confirmed]: [OrderStatus.processing, OrderStatus.cancelled],
  [OrderStatus.processing]: [OrderStatus.shipped, OrderStatus.cancelled],
  [OrderStatus.shipped]: [OrderStatus.delivered],
  [OrderStatus.delivered]: [],
  [OrderStatus.cancelled]: [],
  [OrderStatus.refunded]: [],
};

export function assertCustomerCanCancel(status: OrderStatus): void {
  if (!CUSTOMER_CANCELLABLE_STATUSES.has(status)) {
    throw new ConflictException({
      code: ERROR_CODES.ORDER_NOT_CANCELLABLE,
      message: `Orders in "${status}" status cannot be cancelled`,
    });
  }
}

export function assertSellerTransitionAllowed(from: OrderStatus, to: OrderStatus): void {
  if (from === to) {
    throw new ConflictException({
      code: ERROR_CODES.INVALID_ORDER_TRANSITION,
      message: `Order is already in "${to}" status`,
    });
  }

  const allowed = SELLER_ALLOWED_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new ConflictException({
      code: ERROR_CODES.INVALID_ORDER_TRANSITION,
      message: `Cannot transition order from "${from}" to "${to}"`,
    });
  }
}

export type DisplayPaymentStatus =
  | 'unpaid'
  | 'pending'
  | 'successful'
  | 'failed'
  | 'refund_pending'
  | 'refunded'
  | 'partially_refunded';

export function resolveDisplayPaymentState(
  paymentStatus: PaymentStatus,
  latestRefundStatus?: RefundStatus | null,
): DisplayPaymentStatus {
  if (latestRefundStatus === RefundStatus.pending) {
    return 'refund_pending';
  }
  if (latestRefundStatus === RefundStatus.succeeded || paymentStatus === PaymentStatus.refunded) {
    return 'refunded';
  }
  if (paymentStatus === PaymentStatus.paid) {
    return 'successful';
  }
  if (paymentStatus === PaymentStatus.partially_refunded) {
    return 'partially_refunded';
  }
  if (paymentStatus === PaymentStatus.failed) {
    return 'failed';
  }
  if (paymentStatus === PaymentStatus.pending) {
    return 'pending';
  }
  return 'unpaid';
}
