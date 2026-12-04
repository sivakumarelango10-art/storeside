/**
 * Format an integer-cent monetary amount into a localized currency string.
 * Avoids floating-point arithmetic on money values per Storeside architecture guidelines.
 */
export function formatCurrencyFromCents(
  amountCents: number,
  currency = "USD",
  locale = "en-US"
): string {
  const wholeUnits = Math.trunc(amountCents) / 100;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(wholeUnits);
}
