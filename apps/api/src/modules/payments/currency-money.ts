const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);

export type SupportedCurrencyExponent = 0 | 2 | 3;

export type MoneyAmountInput = number | string | { toString(): string };

/**
 * Returns the ISO-4217 minor-unit exponent used by Stripe and Razorpay for a currency code.
 * Defaults to 2 decimal places for standard currencies (INR, USD, EUR, etc.).
 */
export function getCurrencyExponent(currency: string): SupportedCurrencyExponent {
  const normalized = currency.trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(normalized)) {
    return 0;
  }
  if (THREE_DECIMAL_CURRENCIES.has(normalized)) {
    return 3;
  }
  return 2;
}

/**
 * Normalizes a non-scientific decimal string (expanding `1e-5`/`1.23e+4` purely via character
 * shifting without floating-point arithmetic).
 */
function expandDecimalString(raw: string): string | null {
  const trimmed = raw.trim();
  const match = /^([+-])?(\d+(?:\.\d+)?|\.\d+)(?:[eE]([+-]?\d+))?$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const sign = match[1] === '-' ? '-' : '';
  const mantissa = match[2]!;
  const expShift = match[3] ? Number.parseInt(match[3], 10) : 0;
  if (!Number.isSafeInteger(expShift)) {
    return null;
  }

  const dotIdx = mantissa.indexOf('.');
  const digitsRaw =
    dotIdx === -1 ? mantissa : `${mantissa.slice(0, dotIdx)}${mantissa.slice(dotIdx + 1)}`;
  const fracLen = dotIdx === -1 ? 0 : mantissa.length - dotIdx - 1;
  const decimalPos = digitsRaw.length - fracLen + expShift;

  let expanded: string;
  if (decimalPos <= 0) {
    expanded = `0.${'0'.repeat(-decimalPos)}${digitsRaw}`;
  } else if (decimalPos >= digitsRaw.length) {
    expanded = `${digitsRaw}${'0'.repeat(decimalPos - digitsRaw.length)}`;
  } else {
    expanded = `${digitsRaw.slice(0, decimalPos)}.${digitsRaw.slice(decimalPos)}`;
  }

  return `${sign}${expanded}`;
}

/**
 * Converts a major currency value (`number`, numeric `string`, or `Prisma.Decimal`-like) into
 * exact integer minor units (`bigint`) using string parsing (zero floating-point math).
 * Returns `null` when invalid or when precision exceeds the currency exponent.
 */
export function tryMajorToMinorUnitsBigInt(
  value: MoneyAmountInput,
  currency: string,
): bigint | null {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return null;
  }
  const raw = typeof value === 'string' ? value : value.toString();
  const expanded = expandDecimalString(raw);
  if (!expanded) {
    return null;
  }

  const sign = expanded.startsWith('-') ? -1n : 1n;
  const unsigned = expanded.startsWith('-') ? expanded.slice(1) : expanded;
  const [intPart = '0', rawFracPart = ''] = unsigned.split('.');
  const trimmedFrac = rawFracPart.replace(/0+$/, '');
  const exp = getCurrencyExponent(currency);

  if (trimmedFrac.length > exp) {
    return null;
  }

  const paddedFrac = trimmedFrac.padEnd(exp, '0');
  const combined = `${intPart}${paddedFrac}`.replace(/^0+(?=\d)/, '') || '0';
  return sign * BigInt(combined);
}

/**
 * Parses a positive minor-unit integer (e.g., paise, cents, yen, fils) into a normalized
 * major decimal number using BigInt + string formatting without floating-point division.
 */
export function parsePositiveMinorUnitsToMajor(
  rawMinorAmount: unknown,
  currency: string | null | undefined,
): number | null {
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/i.test(currency.trim())) {
    return null;
  }

  let minor: bigint;
  if (typeof rawMinorAmount === 'bigint') {
    minor = rawMinorAmount;
  } else if (
    typeof rawMinorAmount === 'number' &&
    Number.isInteger(rawMinorAmount) &&
    Number.isSafeInteger(rawMinorAmount)
  ) {
    minor = BigInt(rawMinorAmount);
  } else {
    return null;
  }

  if (minor <= 0n) {
    return null;
  }

  return minorUnitsBigIntToMajorNumber(minor, currency);
}

/**
 * Formats integer minor units (`bigint`) back into a normalized JS number via pure decimal
 * string insertion (zero floating-point division).
 */
export function minorUnitsBigIntToMajorNumber(minor: bigint, currency: string): number {
  const exp = getCurrencyExponent(currency);
  if (exp === 0) {
    return Number(minor.toString());
  }

  const negative = minor < 0n;
  const absMinor = negative ? -minor : minor;
  const digits = absMinor.toString().padStart(exp + 1, '0');
  const splitIdx = digits.length - exp;
  const intPart = digits.slice(0, splitIdx);
  const fracPart = digits.slice(splitIdx).replace(/0+$/, '');
  const formatted = fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
  return Number(negative ? `-${formatted}` : formatted);
}

/**
 * Normalizes a monetary value using exact integer minor units for the given currency.
 */
export function normalizeMoneyAmount(value: MoneyAmountInput, currency = 'INR'): number {
  const minor = tryMajorToMinorUnitsBigInt(value, currency);
  if (minor !== null) {
    return minorUnitsBigIntToMajorNumber(minor, currency);
  }

  // Fallback exact half-up rounding in string form if arbitrary excess precision is supplied.
  const raw =
    typeof value === 'number'
      ? Number.isFinite(value)
        ? value.toString()
        : 'NaN'
      : value.toString();
  const expanded = expandDecimalString(raw);
  if (!expanded) {
    return Number.NaN;
  }
  const exp = getCurrencyExponent(currency);
  const negative = expanded.startsWith('-');
  const unsigned = negative ? expanded.slice(1) : expanded;
  const [intPart = '0', rawFrac = ''] = unsigned.split('.');
  const padded = rawFrac.padEnd(exp + 1, '0');
  let scaled = BigInt(`${intPart}${padded.slice(0, exp)}`);
  const nextDigit = Number.parseInt(padded.charAt(exp) || '0', 10);
  if (nextDigit >= 5) {
    scaled += 1n;
  }
  return minorUnitsBigIntToMajorNumber(negative ? -scaled : scaled, currency);
}

export function compareCurrencyAmounts(
  a: MoneyAmountInput,
  b: MoneyAmountInput,
  currency: string,
): -1 | 0 | 1 | null {
  const aMinor = tryMajorToMinorUnitsBigInt(a, currency);
  const bMinor = tryMajorToMinorUnitsBigInt(b, currency);
  if (aMinor === null || bMinor === null) {
    return null;
  }
  if (aMinor < bMinor) return -1;
  if (aMinor > bMinor) return 1;
  return 0;
}

export function amountsEqualForCurrency(
  a: MoneyAmountInput,
  b: MoneyAmountInput,
  currency: string,
): boolean {
  return compareCurrencyAmounts(a, b, currency) === 0;
}

export function sumCurrencyAmounts(
  values: ReadonlyArray<MoneyAmountInput>,
  currency: string,
): number {
  let totalMinor = 0n;
  for (const val of values) {
    const minor = tryMajorToMinorUnitsBigInt(val, currency);
    if (minor === null) {
      return Number.NaN;
    }
    totalMinor += minor;
  }
  return minorUnitsBigIntToMajorNumber(totalMinor, currency);
}

export function subtractCurrencyAmounts(
  a: MoneyAmountInput,
  b: MoneyAmountInput,
  currency: string,
): number {
  const aMinor = tryMajorToMinorUnitsBigInt(a, currency);
  const bMinor = tryMajorToMinorUnitsBigInt(b, currency);
  if (aMinor === null || bMinor === null) {
    return Number.NaN;
  }
  return minorUnitsBigIntToMajorNumber(aMinor - bMinor, currency);
}
