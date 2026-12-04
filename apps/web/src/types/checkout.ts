import type { CartItem } from "@/components/providers/storefront-provider";

export type PaymentMethodId = "upi" | "cod" | "card";

export interface PaymentMethodOption {
  id: PaymentMethodId;
  label: string;
  subtitle: string;
  badge?: string;
}

export interface CustomerInfo {
  fullName: string;
  email: string;
  mobileNumber: string;
}

export interface DeliveryAddress {
  houseDetails: string;
  street: string;
  city: string;
  state: string;
  pinCode: string;
  landmark: string;
}

export interface CheckoutFormValues extends CustomerInfo, DeliveryAddress {
  paymentMethod: PaymentMethodId;
}

export type CheckoutFieldName = keyof CheckoutFormValues;

export type CheckoutValidationErrors = Partial<
  Record<CheckoutFieldName, string>
>;

export interface OrderSummaryCalculation {
  itemCount: number;
  itemSubtotalCents: number;
  shippingFeeCents: number;
  discountCents: number;
  discountLabel: string | null;
  payableTotalCents: number;
  qualifiesFreeShipping: boolean;
  remainingForFreeShippingCents: number;
  remainingForBundleDiscountCents: number;
}

export interface OrderLineItemSnapshot {
  productId: string;
  slug: string;
  name: string;
  storeName: string;
  categoryLabel: string;
  imageSrc: string;
  imageAlt: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export interface DemoOrderConfirmation {
  orderReference: string;
  createdAt: string;
  isDemoOrder: true;
  customer: CustomerInfo;
  deliveryAddress: DeliveryAddress;
  paymentMethod: PaymentMethodId;
  paymentMethodLabel: string;
  items: OrderLineItemSnapshot[];
  totals: OrderSummaryCalculation;
}

export type { CartItem };
