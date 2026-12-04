import type { CartItem } from "@/components/providers/storefront-provider";
import type {
  CheckoutFormValues,
  CheckoutValidationErrors,
  DemoOrderConfirmation,
  OrderLineItemSnapshot,
  OrderSummaryCalculation,
  PaymentMethodId,
  PaymentMethodOption,
} from "@/types/checkout";

export const FREE_SHIPPING_THRESHOLD_CENTS = 7500;
export const STANDARD_SHIPPING_FEE_CENTS = 600;
export const BUNDLE_DISCOUNT_THRESHOLD_CENTS = 12000;
export const BUNDLE_DISCOUNT_PERCENT = 10;

export const INITIAL_CHECKOUT_FORM_VALUES: CheckoutFormValues = {
  fullName: "",
  email: "",
  mobileNumber: "",
  houseDetails: "",
  street: "",
  city: "",
  state: "",
  pinCode: "",
  landmark: "",
  paymentMethod: "upi",
};

export const PAYMENT_METHOD_OPTIONS: readonly PaymentMethodOption[] = [
  {
    id: "upi",
    label: "UPI",
    subtitle:
      "Select UPI as your preferred demo method. No UPI ID or PIN is collected.",
    badge: "Instant Preview",
  },
  {
    id: "cod",
    label: "Cash on Delivery",
    subtitle:
      "Pay upon doorstep delivery once live order fulfillment is connected.",
    badge: "Pay at Door",
  },
  {
    id: "card",
    label: "Card",
    subtitle:
      "Select Card as your demo method. No card number or CVV is requested or stored.",
    badge: "Gateway Pending",
  },
];

export function getPaymentMethodLabel(methodId: PaymentMethodId): string {
  return (
    PAYMENT_METHOD_OPTIONS.find((option) => option.id === methodId)?.label ??
    "UPI"
  );
}

/**
 * Computes item subtotal, shipping fee, eco-bundle discount, and final payable total
 * dynamically in integer cents from actual cart items.
 */
export function calculateOrderTotals(
  items: readonly CartItem[]
): OrderSummaryCalculation {
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const itemSubtotalCents = items.reduce(
    (sum, item) => sum + item.product.priceCents * item.quantity,
    0
  );

  const qualifiesFreeShipping =
    itemSubtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS;
  const shippingFeeCents =
    items.length === 0 || qualifiesFreeShipping
      ? 0
      : STANDARD_SHIPPING_FEE_CENTS;

  const qualifiesDiscount =
    itemSubtotalCents >= BUNDLE_DISCOUNT_THRESHOLD_CENTS;
  const discountCents = qualifiesDiscount
    ? Math.round((itemSubtotalCents * BUNDLE_DISCOUNT_PERCENT) / 100)
    : 0;

  const payableTotalCents = Math.max(
    0,
    itemSubtotalCents + shippingFeeCents - discountCents
  );

  return {
    itemCount,
    itemSubtotalCents,
    shippingFeeCents,
    discountCents,
    discountLabel: qualifiesDiscount
      ? `Studio Eco-Bundle (${BUNDLE_DISCOUNT_PERCENT}% off $120+)`
      : null,
    payableTotalCents,
    qualifiesFreeShipping,
    remainingForFreeShippingCents: Math.max(
      0,
      FREE_SHIPPING_THRESHOLD_CENTS - itemSubtotalCents
    ),
    remainingForBundleDiscountCents: Math.max(
      0,
      BUNDLE_DISCOUNT_THRESHOLD_CENTS - itemSubtotalCents
    ),
  };
}

/** Validates required customer, delivery address, PIN code, and payment method fields. */
export function validateCheckoutForm(
  values: CheckoutFormValues
): CheckoutValidationErrors {
  const errors: CheckoutValidationErrors = {};

  if (values.fullName.trim().length < 2) {
    errors.fullName = "Please enter your full name (at least 2 characters).";
  }

  const email = values.email.trim();
  if (!email) {
    errors.email = "Email address is required for demo order updates.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Please enter a valid email address.";
  }

  const digitsOnlyMobile = values.mobileNumber.replace(/[\s()-]/g, "").replace(/^\+/, "");
  if (!values.mobileNumber.trim()) {
    errors.mobileNumber = "Mobile number is required for delivery updates.";
  } else if (!/^\d{10,15}$/.test(digitsOnlyMobile)) {
    errors.mobileNumber =
      "Please enter a valid 10 to 15 digit mobile number.";
  }

  if (values.houseDetails.trim().length < 2) {
    errors.houseDetails =
      "Please enter your house, flat, or building details.";
  }

  if (values.street.trim().length < 3) {
    errors.street = "Please enter your street or locality name.";
  }

  if (values.city.trim().length < 2) {
    errors.city = "Please enter your city.";
  }

  if (values.state.trim().length < 2) {
    errors.state = "Please enter your state or region.";
  }

  const pin = values.pinCode.trim();
  if (!pin) {
    errors.pinCode = "PIN code is required.";
  } else if (!/^\d{6}$/.test(pin)) {
    errors.pinCode = "Enter a valid 6-digit PIN code (for example, 560001).";
  }

  const validMethods = new Set<PaymentMethodId>(["upi", "cod", "card"]);
  if (!validMethods.has(values.paymentMethod)) {
    errors.paymentMethod = "Please choose a payment method.";
  }

  return errors;
}

/** Generates a clearly labeled client-side demonstration order reference. */
export function generateDemoOrderReference(): string {
  const timestampPart = Date.now().toString(36).toUpperCase().slice(-5);
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  return `SS-DEMO-${timestampPart}-${randomPart}`;
}

export function buildDemoOrderConfirmation(
  values: CheckoutFormValues,
  items: readonly CartItem[]
): DemoOrderConfirmation {
  const totals = calculateOrderTotals(items);
  const snapshots: OrderLineItemSnapshot[] = items.map(
    ({ product, quantity }) => ({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      storeName: product.storeName,
      categoryLabel: product.categoryLabel,
      imageSrc: product.imageSrc,
      imageAlt: product.imageAlt,
      unitPriceCents: product.priceCents,
      quantity,
      lineTotalCents: product.priceCents * quantity,
    })
  );

  return {
    orderReference: generateDemoOrderReference(),
    createdAt: new Date().toISOString(),
    isDemoOrder: true,
    customer: {
      fullName: values.fullName.trim(),
      email: values.email.trim(),
      mobileNumber: values.mobileNumber.trim(),
    },
    deliveryAddress: {
      houseDetails: values.houseDetails.trim(),
      street: values.street.trim(),
      city: values.city.trim(),
      state: values.state.trim(),
      pinCode: values.pinCode.trim(),
      landmark: values.landmark.trim(),
    },
    paymentMethod: values.paymentMethod,
    paymentMethodLabel: getPaymentMethodLabel(values.paymentMethod),
    items: snapshots,
    totals,
  };
}
