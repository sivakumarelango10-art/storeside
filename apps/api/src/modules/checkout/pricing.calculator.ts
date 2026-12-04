import { CouponDiscountType, Prisma } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';

export interface StoreCheckoutPricingConfig {
  shippingFlatRate: Prisma.Decimal;
  freeShippingThreshold: Prisma.Decimal | null;
  taxRatePercent: Prisma.Decimal;
}

export interface EvaluableCoupon {
  id: string;
  code: string;
  discountType: CouponDiscountType;
  discountValue: Prisma.Decimal;
  minOrderAmount: Prisma.Decimal | null;
  maxDiscountAmount: Prisma.Decimal | null;
  usageLimit: number | null;
  usageCount: number;
  startsAt: Date | null;
  endsAt: Date | null;
  isActive: boolean;
}

export interface CouponEvaluationResult {
  valid: boolean;
  discountTotal: Prisma.Decimal;
  errorCode?: string;
  errorMessage?: string;
}

export interface CheckoutTotalsBreakdown {
  subtotal: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  taxTotal: Prisma.Decimal;
  shippingTotal: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
}

const VALID_NON_NEGATIVE_DECIMAL = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,4})?$/;
const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

function parseNonNegativeConfigDecimal(value: unknown): Prisma.Decimal | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      return null;
    }
    const str = String(value);
    return VALID_NON_NEGATIVE_DECIMAL.test(str) ? new Prisma.Decimal(str) : null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!VALID_NON_NEGATIVE_DECIMAL.test(trimmed)) {
      return null;
    }
    return new Prisma.Decimal(trimmed);
  }

  return null;
}

/**
 * Extracts explicitly validated checkout shipping/tax settings from `store.settings.checkout`.
 * Defaults missing or invalid configuration values safely to `0.00`.
 */
export function parseStoreCheckoutPricingConfig(
  settings: Prisma.JsonValue | null | undefined,
): StoreCheckoutPricingConfig {
  const defaults: StoreCheckoutPricingConfig = {
    shippingFlatRate: ZERO,
    freeShippingThreshold: null,
    taxRatePercent: ZERO,
  };

  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return defaults;
  }

  const root = settings as Record<string, unknown>;
  const checkoutSettings = root.checkout;
  if (
    !checkoutSettings ||
    typeof checkoutSettings !== 'object' ||
    Array.isArray(checkoutSettings)
  ) {
    return defaults;
  }

  const cfg = checkoutSettings as Record<string, unknown>;
  const parsedShipping = parseNonNegativeConfigDecimal(cfg.shippingFlatRate);
  const parsedThreshold = parseNonNegativeConfigDecimal(cfg.freeShippingThreshold);
  const parsedTaxRate = parseNonNegativeConfigDecimal(cfg.taxRatePercent);

  const shippingFlatRate =
    parsedShipping !== null
      ? parsedShipping.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : ZERO;
  const freeShippingThreshold =
    parsedThreshold !== null
      ? parsedThreshold.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : null;
  const taxRatePercent =
    parsedTaxRate !== null && parsedTaxRate.lte(HUNDRED) ? parsedTaxRate : ZERO;

  return {
    shippingFlatRate,
    freeShippingThreshold,
    taxRatePercent,
  };
}

/**
 * Validates coupon eligibility against subtotal, schedule, and usage limit and computes exact discount
 * without incrementing `usageCount` or recording redemptions.
 */
export function evaluateCouponDiscount(
  coupon: EvaluableCoupon,
  subtotal: Prisma.Decimal,
  now: Date = new Date(),
): CouponEvaluationResult {
  if (!coupon.isActive) {
    return {
      valid: false,
      discountTotal: ZERO,
      errorCode: ERROR_CODES.INVALID_COUPON,
      errorMessage: 'Coupon is not active',
    };
  }

  if (coupon.startsAt && coupon.startsAt > now) {
    return {
      valid: false,
      discountTotal: ZERO,
      errorCode: ERROR_CODES.INVALID_COUPON,
      errorMessage: 'Coupon is not valid yet',
    };
  }

  if (coupon.endsAt && coupon.endsAt < now) {
    return {
      valid: false,
      discountTotal: ZERO,
      errorCode: ERROR_CODES.INVALID_COUPON,
      errorMessage: 'Coupon has expired',
    };
  }

  if (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) {
    return {
      valid: false,
      discountTotal: ZERO,
      errorCode: ERROR_CODES.INVALID_COUPON,
      errorMessage: 'Coupon usage limit has been reached',
    };
  }

  if (coupon.minOrderAmount !== null) {
    const minOrder = new Prisma.Decimal(coupon.minOrderAmount);
    if (subtotal.lt(minOrder)) {
      return {
        valid: false,
        discountTotal: ZERO,
        errorCode: ERROR_CODES.INVALID_COUPON,
        errorMessage: `Coupon requires a minimum order subtotal of ${minOrder.toFixed(2)}`,
      };
    }
  }

  let rawDiscount: Prisma.Decimal;
  if (coupon.discountType === CouponDiscountType.percentage) {
    rawDiscount = subtotal
      .mul(new Prisma.Decimal(coupon.discountValue))
      .div(HUNDRED)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  } else {
    rawDiscount = new Prisma.Decimal(coupon.discountValue).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
  }

  let boundedDiscount = rawDiscount;
  if (coupon.maxDiscountAmount !== null) {
    const cap = new Prisma.Decimal(coupon.maxDiscountAmount).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    if (boundedDiscount.gt(cap)) {
      boundedDiscount = cap;
    }
  }

  if (boundedDiscount.gt(subtotal)) {
    boundedDiscount = subtotal.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  }

  if (boundedDiscount.lt(ZERO)) {
    boundedDiscount = ZERO;
  }

  return {
    valid: true,
    discountTotal: boundedDiscount,
  };
}

/**
 * Computes deterministic 2-decimal checkout totals strictly server-side using `Prisma.Decimal`.
 */
export function calculateCheckoutTotals(
  subtotalInput: Prisma.Decimal,
  discountInput: Prisma.Decimal,
  pricingConfig: StoreCheckoutPricingConfig,
): CheckoutTotalsBreakdown {
  const subtotal = subtotalInput.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const discountTotal = Prisma.Decimal.min(
    subtotal,
    Prisma.Decimal.max(ZERO, discountInput.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)),
  );
  const netSubtotal = Prisma.Decimal.max(ZERO, subtotal.minus(discountTotal));

  const shippingTotal =
    subtotal.lte(ZERO) ||
    (pricingConfig.freeShippingThreshold !== null &&
      netSubtotal.gte(pricingConfig.freeShippingThreshold))
      ? ZERO.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : pricingConfig.shippingFlatRate.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const taxTotal =
    netSubtotal.gt(ZERO) && pricingConfig.taxRatePercent.gt(ZERO)
      ? netSubtotal
          .mul(pricingConfig.taxRatePercent)
          .div(HUNDRED)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : ZERO.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const grandTotal = netSubtotal
    .plus(taxTotal)
    .plus(shippingTotal)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  return {
    subtotal,
    discountTotal,
    taxTotal,
    shippingTotal,
    grandTotal,
  };
}
