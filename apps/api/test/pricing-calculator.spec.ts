import { CouponDiscountType, Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../src/common/constants/error-codes';
import {
  calculateCheckoutTotals,
  evaluateCouponDiscount,
  parseStoreCheckoutPricingConfig,
} from '../src/modules/checkout/pricing.calculator';

describe('Module 6: Checkout Pricing Calculator', () => {
  describe('parseStoreCheckoutPricingConfig', () => {
    it('defaults tax and shipping safely to zero when settings are absent or invalid', () => {
      for (const input of [
        null,
        undefined,
        {},
        { theme: 'dark' },
        { checkout: 'invalid' },
        {
          checkout: {
            shippingFlatRate: -10,
            freeShippingThreshold: 'abc',
            taxRatePercent: '150',
          },
        },
      ]) {
        const parsed = parseStoreCheckoutPricingConfig(input as Prisma.JsonValue);
        expect(parsed.shippingFlatRate.toFixed(2)).toBe('0.00');
        expect(parsed.freeShippingThreshold).toBeNull();
        expect(parsed.taxRatePercent.toFixed(2)).toBe('0.00');
      }
    });

    it('parses valid explicit checkout settings cleanly', () => {
      const parsed = parseStoreCheckoutPricingConfig({
        checkout: {
          shippingFlatRate: '75.50',
          freeShippingThreshold: 1000,
          taxRatePercent: '18',
        },
      });
      expect(parsed.shippingFlatRate.toFixed(2)).toBe('75.50');
      expect(parsed.freeShippingThreshold?.toFixed(2)).toBe('1000.00');
      expect(parsed.taxRatePercent.toString()).toBe('18');
    });
  });

  describe('evaluateCouponDiscount', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    const baseCoupon = {
      id: 'coupon-1',
      code: 'SAVE15',
      discountType: CouponDiscountType.percentage,
      discountValue: new Prisma.Decimal('15.00'),
      minOrderAmount: new Prisma.Decimal('100.00'),
      maxDiscountAmount: new Prisma.Decimal('200.00'),
      usageLimit: 10,
      usageCount: 3,
      startsAt: new Date('2026-12-01T00:00:00Z'),
      endsAt: new Date('2026-12-31T23:59:59Z'),
      isActive: true,
    };

    it('rejects inactive, not-yet-started, expired, exhausted, and below-minimum coupons', () => {
      expect(
        evaluateCouponDiscount(
          { ...baseCoupon, isActive: false },
          new Prisma.Decimal('500.00'),
          now,
        ),
      ).toMatchObject({ valid: false, errorCode: ERROR_CODES.INVALID_COUPON });

      expect(
        evaluateCouponDiscount(
          { ...baseCoupon, startsAt: new Date('2026-12-10T00:00:00Z') },
          new Prisma.Decimal('500.00'),
          now,
        ),
      ).toMatchObject({ valid: false, errorCode: ERROR_CODES.INVALID_COUPON });

      expect(
        evaluateCouponDiscount(
          { ...baseCoupon, endsAt: new Date('2026-12-03T00:00:00Z') },
          new Prisma.Decimal('500.00'),
          now,
        ),
      ).toMatchObject({ valid: false, errorCode: ERROR_CODES.INVALID_COUPON });

      expect(
        evaluateCouponDiscount(
          { ...baseCoupon, usageCount: 10 },
          new Prisma.Decimal('500.00'),
          now,
        ),
      ).toMatchObject({ valid: false, errorCode: ERROR_CODES.INVALID_COUPON });

      expect(evaluateCouponDiscount(baseCoupon, new Prisma.Decimal('99.99'), now)).toMatchObject({
        valid: false,
        errorCode: ERROR_CODES.INVALID_COUPON,
      });
    });

    it('applies percentage discount, max cap, fixed_amount subtotal clamp, and leaves usageCount untouched', () => {
      const snapshotBefore = baseCoupon.usageCount;
      const pctRes = evaluateCouponDiscount(baseCoupon, new Prisma.Decimal('2000.00'), now);
      expect(pctRes.valid).toBe(true);
      expect(pctRes.discountTotal.toFixed(2)).toBe('200.00');
      expect(baseCoupon.usageCount).toBe(snapshotBefore);

      const exactPct = evaluateCouponDiscount(baseCoupon, new Prisma.Decimal('199.95'), now);
      expect(exactPct.valid).toBe(true);
      expect(exactPct.discountTotal.toFixed(2)).toBe('29.99');

      const fixedCapped = evaluateCouponDiscount(
        {
          ...baseCoupon,
          discountType: CouponDiscountType.fixed_amount,
          discountValue: new Prisma.Decimal('500.00'),
          maxDiscountAmount: null,
        },
        new Prisma.Decimal('250.00'),
        now,
      );
      expect(fixedCapped.valid).toBe(true);
      expect(fixedCapped.discountTotal.toFixed(2)).toBe('250.00');
    });
  });

  describe('calculateCheckoutTotals', () => {
    it('computes exact Decimal totals with zero shipping/tax when unconfigured', () => {
      const config = parseStoreCheckoutPricingConfig({});
      const totals = calculateCheckoutTotals(
        new Prisma.Decimal('59.97'),
        new Prisma.Decimal('10.00'),
        config,
      );

      expect(totals.subtotal.toFixed(2)).toBe('59.97');
      expect(totals.discountTotal.toFixed(2)).toBe('10.00');
      expect(totals.taxTotal.toFixed(2)).toBe('0.00');
      expect(totals.shippingTotal.toFixed(2)).toBe('0.00');
      expect(totals.grandTotal.toFixed(2)).toBe('49.97');
    });

    it('applies tax and flat shipping until freeShippingThreshold is met by net subtotal', () => {
      const config = parseStoreCheckoutPricingConfig({
        checkout: {
          shippingFlatRate: '50.00',
          freeShippingThreshold: '500.00',
          taxRatePercent: '18',
        },
      });

      const belowThreshold = calculateCheckoutTotals(
        new Prisma.Decimal('500.00'),
        new Prisma.Decimal('50.00'),
        config,
      );
      expect(belowThreshold.discountTotal.toFixed(2)).toBe('50.00');
      expect(belowThreshold.taxTotal.toFixed(2)).toBe('81.00');
      expect(belowThreshold.shippingTotal.toFixed(2)).toBe('50.00');
      expect(belowThreshold.grandTotal.toFixed(2)).toBe('581.00');

      const meetsThreshold = calculateCheckoutTotals(
        new Prisma.Decimal('550.00'),
        new Prisma.Decimal('50.00'),
        config,
      );
      expect(meetsThreshold.shippingTotal.toFixed(2)).toBe('0.00');
      expect(meetsThreshold.taxTotal.toFixed(2)).toBe('90.00');
      expect(meetsThreshold.grandTotal.toFixed(2)).toBe('590.00');
    });
  });
});
