const CURRENCY_LOCALES: Record<string, string> = {
  INR: "en-IN",
  USD: "en-US",
  EUR: "en-IE",
  GBP: "en-GB",
};

export function resolveLocaleForCurrency(currency: string): string {
  return CURRENCY_LOCALES[currency.toUpperCase()] ?? "en-IN";
}

export function majorToCents(amount: number): number {
  return Math.round(amount * 100);
}

/**
 * Format an integer minor-unit (paise/cents) amount into a localized currency string.
 */
export function formatCurrencyFromCents(
  amountCents: number,
  currency = "INR",
  locale?: string
): string {
  const normalizedCurrency = currency.toUpperCase();
  const wholeUnits = Math.trunc(amountCents) / 100;
  return new Intl.NumberFormat(
    locale ?? resolveLocaleForCurrency(normalizedCurrency),
    {
      style: "currency",
      currency: normalizedCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }
  ).format(wholeUnits);
}

/**
 * Format a major-unit monetary amount returned by the StoreSide backend (e.g. `1499` INR).
 */
export function formatCurrency(
  amount: number,
  currency = "INR",
  locale?: string
): string {
  return formatCurrencyFromCents(majorToCents(amount), currency, locale);
}
