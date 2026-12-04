import { StoreRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  hasAllPermissions,
  resolveEffectivePermissions,
  STORE_PERMISSIONS,
} from '../src/common/constants/permissions';

describe('RBAC Permissions Helpers', () => {
  it('grants wildcard permission to store owners', () => {
    expect(resolveEffectivePermissions(StoreRole.owner, [])).toEqual([STORE_PERMISSIONS.ALL]);
  });

  it('prevents staff or manager overrides from injecting wildcard permission', () => {
    const perms = resolveEffectivePermissions(StoreRole.staff, [
      STORE_PERMISSIONS.ALL,
      STORE_PERMISSIONS.ANALYTICS_READ,
    ]);

    expect(perms).not.toContain(STORE_PERMISSIONS.ALL);
    expect(perms).toContain(STORE_PERMISSIONS.CATALOG_READ);
    expect(perms).toContain(STORE_PERMISSIONS.ANALYTICS_READ);
  });

  it('evaluates hasAllPermissions for wildcard and explicit grants', () => {
    expect(hasAllPermissions([STORE_PERMISSIONS.ALL], [STORE_PERMISSIONS.STAFF_WRITE])).toBe(true);
    expect(
      hasAllPermissions(
        [STORE_PERMISSIONS.CATALOG_READ, STORE_PERMISSIONS.CATALOG_WRITE],
        [STORE_PERMISSIONS.CATALOG_READ, STORE_PERMISSIONS.CATALOG_WRITE],
      ),
    ).toBe(true);
    expect(
      hasAllPermissions(
        [STORE_PERMISSIONS.CATALOG_READ],
        [STORE_PERMISSIONS.CATALOG_READ, STORE_PERMISSIONS.STAFF_WRITE],
      ),
    ).toBe(false);
  });
});
