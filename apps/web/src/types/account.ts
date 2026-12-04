import type {
  CustomerInfo,
  DeliveryAddress,
  DemoOrderConfirmation,
} from "@/types/checkout";

export interface CustomerProfile extends CustomerInfo {
  preferredFulfillmentNote: string;
}

export interface SavedAddress extends DeliveryAddress {
  id: string;
  label: string;
  isDefault: boolean;
}

export type DemoOrderStatus =
  | "Demo Confirmed"
  | "Demo Packing"
  | "Demo Delivered";

export interface DemoOrderRecord extends DemoOrderConfirmation {
  status: DemoOrderStatus;
}

export interface LoginFormValues {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface SignupFormValues {
  fullName: string;
  email: string;
  mobileNumber: string;
  password: string;
  confirmPassword: string;
  acceptedTerms: boolean;
}

export interface ForgotPasswordFormValues {
  email: string;
}

export type ProfileValidationErrors = Partial<
  Record<keyof CustomerProfile, string>
>;

export type AddressFormValues = Omit<SavedAddress, "id">;

export type AddressValidationErrors = Partial<
  Record<keyof AddressFormValues, string>
>;
