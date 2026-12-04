import { OrderStatus, PaymentStatus, RefundStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { DemoPaymentGatewayService } from '../src/modules/payments/demo-payment-gateway.service';
import {
  assertCustomerCanCancel,
  assertSellerTransitionAllowed,
  computeStoreOrderTotals,
  resolveDisplayPaymentState,
} from '../src/modules/orders/order-lifecycle';

describe('Phase 4 Orders & Payments Unit Logic', () => {
  it('computes authoritative INR totals with ₹2,000 free shipping threshold and 5% tax', () => {
    const belowThreshold = computeStoreOrderTotals([
      { unitPrice: 450, quantity: 2 }, // 900
    ]);
    expect(belowThreshold).toEqual({
      subtotal: 900,
      discountTotal: 0,
      shippingTotal: 99,
      taxTotal: 45,
      grandTotal: 1044,
    });

    const atThreshold = computeStoreOrderTotals([
      { unitPrice: 1000, quantity: 2 }, // 2000
    ]);
    expect(atThreshold).toEqual({
      subtotal: 2000,
      discountTotal: 0,
      shippingTotal: 0,
      taxTotal: 100,
      grandTotal: 2100,
    });

    const fractionalTax = computeStoreOrderTotals([{ unitPrice: 123.45, quantity: 3 }]);
    expect(fractionalTax.subtotal).toBe(370.35);
    expect(fractionalTax.taxTotal).toBe(18.52);
    expect(fractionalTax.shippingTotal).toBe(99);
    expect(fractionalTax.grandTotal).toBe(487.87);
  });

  it('enforces permitted customer cancellation states', () => {
    expect(() => assertCustomerCanCancel(OrderStatus.pending)).not.toThrow();
    expect(() => assertCustomerCanCancel(OrderStatus.confirmed)).not.toThrow();
    expect(() => assertCustomerCanCancel(OrderStatus.processing)).not.toThrow();

    expect(() => assertCustomerCanCancel(OrderStatus.shipped)).toThrow();
    expect(() => assertCustomerCanCancel(OrderStatus.delivered)).toThrow();
    expect(() => assertCustomerCanCancel(OrderStatus.cancelled)).toThrow();
    expect(() => assertCustomerCanCancel(OrderStatus.refunded)).toThrow();
  });

  it('enforces valid seller order lifecycle transitions and rejects invalid jumps', () => {
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.pending, OrderStatus.confirmed),
    ).not.toThrow();
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.confirmed, OrderStatus.processing),
    ).not.toThrow();
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.processing, OrderStatus.shipped),
    ).not.toThrow();
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.shipped, OrderStatus.delivered),
    ).not.toThrow();
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.confirmed, OrderStatus.cancelled),
    ).not.toThrow();

    // Forbidden direct jumps / post-shipment cancellation / arbitrary refunds
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.pending, OrderStatus.delivered),
    ).toThrow();
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.confirmed, OrderStatus.shipped),
    ).toThrow();
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.shipped, OrderStatus.cancelled),
    ).toThrow();
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.cancelled, OrderStatus.refunded),
    ).toThrow();
    expect(() =>
      assertSellerTransitionAllowed(OrderStatus.delivered, OrderStatus.cancelled),
    ).toThrow();
  });

  it('maps display payment state accurately for paid, refund_pending, and refunded orders', () => {
    expect(resolveDisplayPaymentState(PaymentStatus.paid, null)).toBe('successful');
    expect(resolveDisplayPaymentState(PaymentStatus.paid, RefundStatus.pending)).toBe(
      'refund_pending',
    );
    expect(resolveDisplayPaymentState(PaymentStatus.paid, RefundStatus.succeeded)).toBe('refunded');
    expect(resolveDisplayPaymentState(PaymentStatus.refunded, RefundStatus.succeeded)).toBe(
      'refunded',
    );
    expect(resolveDisplayPaymentState(PaymentStatus.failed, null)).toBe('failed');
  });

  it('simulates demo gateway payment and pending-first refund lifecycle cleanly', async () => {
    const gateway = new DemoPaymentGatewayService();

    const paid = await gateway.initiatePayment({
      orderId: 'o1',
      storeId: 's1',
      orderNumber: 'SS-TEST-1',
      amount: 1044,
      currency: 'INR',
      idempotencyKey: 'idem-1',
    });
    expect(paid.provider).toBe('demo');
    expect(paid.status).toBe(PaymentStatus.paid);
    expect(paid.isSimulatedDemo).toBe(true);

    await expect(
      gateway.initiatePayment({
        orderId: 'o2',
        storeId: 's1',
        orderNumber: 'SS-TEST-2',
        amount: 500,
        currency: 'INR',
        idempotencyKey: 'idem-2',
        outcome: 'failed',
      }),
    ).rejects.toThrow();

    const refundInit = await gateway.initiateRefund({
      orderId: 'o1',
      paymentId: 'p1',
      storeId: 's1',
      amount: 1044,
      currency: 'INR',
      reason: 'Customer cancelled',
    });
    expect(refundInit.initialStatus).toBe(RefundStatus.pending);
    expect(refundInit.isSimulatedDemo).toBe(true);

    const completed = await gateway.completeRefund('11111111-1111-4111-8111-111111111111');
    expect(completed.status).toBe(RefundStatus.succeeded);
    expect(completed.providerRefundId).toMatch(/^demo_rfd_/);
  });
});
