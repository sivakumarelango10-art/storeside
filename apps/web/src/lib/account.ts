import {
  isValidEmail,
  isValidMobileNumber,
  isValidPinCode,
} from "@/lib/validation";
import type {
  AddressFormValues,
  AddressValidationErrors,
  CustomerProfile,
  ForgotPasswordFormValues,
  LoginFormValues,
  ProfileValidationErrors,
  SignupFormValues,
} from "@/types/account";

export function validateLoginForm(
  values: LoginFormValues
): Partial<Record<keyof LoginFormValues, string>> {
  const errors: Partial<Record<keyof LoginFormValues, string>> = {};
  if (!values.email.trim()) {
    errors.email = "Email address is required.";
  } else if (!isValidEmail(values.email)) {
    errors.email = "Please enter a valid email address.";
  }

  if (!values.password) {
    errors.password = "Password is required.";
  } else if (values.password.length < 8) {
    errors.password = "Password must be at least 8 characters.";
  }

  return errors;
}

export function validateSignupForm(
  values: SignupFormValues
): Partial<Record<keyof SignupFormValues, string>> {
  const errors: Partial<Record<keyof SignupFormValues, string>> = {};

  if (values.fullName.trim().length < 2) {
    errors.fullName = "Please enter your full name (at least 2 characters).";
  }

  if (!values.email.trim()) {
    errors.email = "Email address is required.";
  } else if (!isValidEmail(values.email)) {
    errors.email = "Please enter a valid email address.";
  }

  if (!values.mobileNumber.trim()) {
    errors.mobileNumber = "Mobile number is required.";
  } else if (!isValidMobileNumber(values.mobileNumber)) {
    errors.mobileNumber = "Please enter a valid 10 to 15 digit mobile number.";
  }

  if (!values.password) {
    errors.password = "Password is required.";
  } else if (values.password.length < 8) {
    errors.password = "Password must be at least 8 characters.";
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = "Please confirm your password.";
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = "Passwords do not match.";
  }

  if (!values.acceptedTerms) {
    errors.acceptedTerms = "Please accept the terms & conditions to preview.";
  }

  return errors;
}

export function validateForgotPasswordForm(
  values: ForgotPasswordFormValues
): Partial<Record<keyof ForgotPasswordFormValues, string>> {
  const errors: Partial<Record<keyof ForgotPasswordFormValues, string>> = {};
  if (!values.email.trim()) {
    errors.email = "Please enter your account email address.";
  } else if (!isValidEmail(values.email)) {
    errors.email = "Please enter a valid email address.";
  }
  return errors;
}

export function validateProfileForm(
  values: CustomerProfile
): ProfileValidationErrors {
  const errors: ProfileValidationErrors = {};
  if (values.fullName.trim().length < 2) {
    errors.fullName = "Full name must be at least 2 characters.";
  }
  if (!values.email.trim()) {
    errors.email = "Email address is required.";
  } else if (!isValidEmail(values.email)) {
    errors.email = "Please enter a valid email address.";
  }
  if (!values.mobileNumber.trim()) {
    errors.mobileNumber = "Mobile number is required.";
  } else if (!isValidMobileNumber(values.mobileNumber)) {
    errors.mobileNumber = "Please enter a valid 10 to 15 digit mobile number.";
  }
  return errors;
}

export function validateAddressForm(
  values: AddressFormValues
): AddressValidationErrors {
  const errors: AddressValidationErrors = {};
  if (values.label.trim().length < 2) {
    errors.label = "Please add a short label (e.g., Home, Work).";
  }
  if (values.houseDetails.trim().length < 2) {
    errors.houseDetails =
      "Please enter house, flat, or building details.";
  }
  if (values.street.trim().length < 3) {
    errors.street = "Please enter street or locality details.";
  }
  if (values.city.trim().length < 2) {
    errors.city = "Please enter your city.";
  }
  if (values.state.trim().length < 2) {
    errors.state = "Please enter your state or region.";
  }
  if (!values.pinCode.trim()) {
    errors.pinCode = "PIN code is required.";
  } else if (!isValidPinCode(values.pinCode)) {
    errors.pinCode = "Enter a valid 6-digit PIN code (e.g., 560038).";
  }
  return errors;
}
