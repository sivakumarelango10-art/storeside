import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  buildStoragePublicUrl,
  formatOptionalMoney,
  formatRequiredMoney,
  normalizeMoneyInput,
  parseOptionalBooleanQuery,
  parseOptionalNumberQuery,
  parseOptionalUuidListQuery,
  toSafeNullableNumber,
} from '../src/modules/catalog/catalog.utils';
import { buildCategoryTree } from '../src/modules/categories/categories.service';
import { CategoryDto } from '../src/modules/categories/dto/category-response.dto';
import { assertValidProductMediaPath } from '../src/modules/products/media.service';

describe('Catalog utilities and category hierarchy', () => {
  it('formats Prisma Decimal money values as exact two-decimal strings', () => {
    expect(formatRequiredMoney(new Prisma.Decimal('499'))).toBe('499.00');
    expect(formatRequiredMoney(new Prisma.Decimal('1299.5'))).toBe('1299.50');
    expect(formatRequiredMoney('0.1')).toBe('0.10');
    expect(formatOptionalMoney(null)).toBeNull();
    expect(formatOptionalMoney(undefined)).toBeNull();
    expect(formatOptionalMoney(new Prisma.Decimal('750.25'))).toBe('750.25');
  });

  it('normalizes money inputs cleanly without truncating 3-decimal invalid numbers', () => {
    expect(normalizeMoneyInput(' 499.00 ')).toBe('499.00');
    expect(normalizeMoneyInput('')).toBeUndefined();
    expect(normalizeMoneyInput(499)).toBe('499');
    expect(normalizeMoneyInput(12.345)).toBe('12.345');
  });

  it('parses strict query filter transforms explicitly', () => {
    expect(parseOptionalBooleanQuery('true')).toBe(true);
    expect(parseOptionalBooleanQuery('FALSE')).toBe(false);
    expect(parseOptionalBooleanQuery('')).toBeUndefined();
    expect(parseOptionalBooleanQuery('invalid')).toBe('invalid');

    expect(parseOptionalNumberQuery('150.5')).toBe(150.5);
    expect(parseOptionalNumberQuery('')).toBeUndefined();
    expect(parseOptionalNumberQuery('abc')).toBe('abc');

    const u1 = '50000000-0000-4000-8000-000000000001';
    const u2 = '50000000-0000-4000-8000-000000000002';
    expect(parseOptionalUuidListQuery(`${u1}, ${u2}`)).toEqual([u1, u2]);
    expect(parseOptionalUuidListQuery([u1, u2])).toEqual([u1, u2]);
    expect(parseOptionalUuidListQuery('')).toBeUndefined();
  });

  it('converts BigInt media size safely and builds canonical public URLs', () => {
    expect(toSafeNullableNumber(BigInt(204800))).toBe(204800);
    expect(toSafeNullableNumber(null)).toBeNull();
    expect(
      buildStoragePublicUrl(
        'https://rappwdbklagqnnadytav.supabase.co/',
        'product-media',
        'stores/s1/products/p1/img.webp',
      ),
    ).toBe(
      'https://rappwdbklagqnnadytav.supabase.co/storage/v1/object/public/product-media/stores/s1/products/p1/img.webp',
    );
  });

  it('builds nested category trees while keeping orphan nodes at root', () => {
    const now = new Date();
    const flat: CategoryDto[] = [
      {
        id: 'c1',
        storeId: 's1',
        parentId: null,
        name: 'Homeware',
        slug: 'homeware',
        description: null,
        sortOrder: 0,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'c2',
        storeId: 's1',
        parentId: 'c1',
        name: 'Mugs',
        slug: 'mugs',
        description: null,
        sortOrder: 1,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'c3',
        storeId: 's1',
        parentId: 'missing-inactive-parent',
        name: 'Standalone',
        slug: 'standalone',
        description: null,
        sortOrder: 2,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ];

    const tree = buildCategoryTree(flat);
    expect(tree).toHaveLength(2);
    expect(tree[0]!.id).toBe('c1');
    expect(tree[0]!.children).toHaveLength(1);
    expect(tree[0]!.children![0]!.id).toBe('c2');
    expect(tree[1]!.id).toBe('c3');
  });

  it('accepts tenant-scoped media storage paths and rejects traversal or foreign store paths', () => {
    const storeId = '40000000-0000-4000-8000-000000000001';
    const otherStoreId = '40000000-0000-4000-8000-000000000002';
    const productId = '60000000-0000-4000-8000-000000000001';

    expect(() =>
      assertValidProductMediaPath(
        storeId,
        productId,
        `stores/${storeId}/products/${productId}/hero.webp`,
      ),
    ).not.toThrow();

    expect(() =>
      assertValidProductMediaPath(
        storeId,
        productId,
        `stores/${otherStoreId}/products/${productId}/hero.webp`,
      ),
    ).toThrow();

    expect(() =>
      assertValidProductMediaPath(
        storeId,
        productId,
        `stores/${storeId}/products/${productId}/../secret/hero.webp`,
      ),
    ).toThrow();

    expect(() =>
      assertValidProductMediaPath(
        storeId,
        productId,
        `stores/${storeId}/products/${productId}/script.svg`,
      ),
    ).toThrow();

    expect(() =>
      assertValidProductMediaPath(
        'not-a-uuid',
        productId,
        `stores/${storeId}/products/${productId}/hero.webp`,
      ),
    ).toThrow();
  });
});
