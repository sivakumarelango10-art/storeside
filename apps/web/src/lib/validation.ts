/** Shared client-side form validation helpers across Checkout, Auth, Profile, and Addresses. */

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidMobileNumber(mobile: string): boolean {
  const digitsOnly = mobile.replace(/[\s()-]/g, "").replace(/^\+/, "");
  return /^\d{10,15}$/.test(digitsOnly);
}

export function isValidPinCode(pinCode: string): boolean {
  return /^\d{6}$/.test(pinCode.trim());
}
