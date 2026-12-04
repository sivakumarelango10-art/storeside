import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';

export const CATALOG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;
export const DECIMAL_MONEY_PATTERN = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/;
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const MAX_CATEGORY_TREE_DEPTH = 5;
export const MAX_CATALOG_JSON_BYTES = 16 * 1024;
export const MAX_MEDIA_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export const ALLOWED_MEDIA_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const MIME_TYPE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export function normalizeSlug(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export function normalizeCurrency(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

export function normalizeMoneyInput(value: unknown): unknown {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return value;
}

export function parseOptionalBooleanQuery(value: unknown): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return value;
}

export function parseOptionalNumberQuery(value: unknown): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    const num = Number(trimmed);
    return Number.isNaN(num) ? value : num;
  }
  return value;
}

export function parseOptionalUuidListQuery(value: unknown): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (Array.isArray(value)) {
    const items = value
      .flatMap((v) => (typeof v === 'string' ? v.split(',') : [String(v)]))
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    return items.length > 0 ? items : undefined;
  }
  if (typeof value === 'string') {
    const items = value
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    return items.length > 0 ? items : undefined;
  }
  return value;
}

/**
 * Formats a Prisma Decimal / numeric value into an exact fixed 2-decimal string without JS float math.
 */
export function formatRequiredMoney(value: Prisma.Decimal | string | number): string {
  if (typeof value === 'object' && value !== null && 'toFixed' in value) {
    return (value as Prisma.Decimal).toFixed(2);
  }
  return new Prisma.Decimal(value).toFixed(2);
}

/**
 * Formats an optional Prisma Decimal / numeric value into a fixed 2-decimal string or `null`.
 */
export function formatOptionalMoney(
  value: Prisma.Decimal | string | number | null | undefined,
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return formatRequiredMoney(value);
}

/**
 * Converts a Prisma Decimal input string directly to `Prisma.Decimal` without JS floating-point arithmetic.
 */
export function toPrismaDecimal(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

/**
 * Safely maps `BigInt | number | null` fields (such as media `sizeBytes`) for JSON serialization.
 */
export function toSafeNullableNumber(value: bigint | number | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === 'bigint' ? Number(value) : value;
}

export function assertBoundedJsonObject(
  value: Record<string, unknown> | undefined,
  fieldName: string,
): void {
  if (value === undefined) {
    return;
  }
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_CATALOG_JSON_BYTES) {
    throw new BadRequestException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Request validation failed',
      details: [
        {
          field: fieldName,
          issue: `${fieldName} exceeds maximum serialized size of ${MAX_CATALOG_JSON_BYTES} bytes`,
        },
      ],
    });
  }
}

export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2002'
  );
}

export function isForeignKeyRestrictError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2003'
  );
}

export function buildStoragePublicUrl(
  supabaseUrl: string | undefined,
  bucket: string,
  storagePath: string,
): string {
  const cleanPath = storagePath.replace(/^\/+/, '');
  if (!supabaseUrl) {
    return `/storage/v1/object/public/${bucket}/${cleanPath}`;
  }
  const base = supabaseUrl.replace(/\/+$/, '');
  return `${base}/storage/v1/object/public/${bucket}/${cleanPath}`;
}
