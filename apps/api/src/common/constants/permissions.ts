import { StoreRole } from '@prisma/client';

/**
 * Granular store-level authorization permissions used by RBAC guards.
 */
export const STORE_PERMISSIONS = {
  ALL: '*',
  STORE_READ: 'store:read',
  STORE_WRITE: 'store:write',
  STAFF_READ: 'staff:read',
  STAFF_WRITE: 'staff:write',
  CATALOG_READ: 'catalog:read',
  CATALOG_WRITE: 'catalog:write',
  INVENTORY_READ: 'inventory:read',
  INVENTORY_WRITE: 'inventory:write',
  ORDERS_READ: 'orders:read',
  ORDERS_WRITE: 'orders:write',
  ANALYTICS_READ: 'analytics:read',
  REPORTS_EXPORT: 'reports:export',
  COUPONS_READ: 'coupons:read',
  COUPONS_WRITE: 'coupons:write',
  BILLING_READ: 'billing:read',
  BILLING_WRITE: 'billing:write',
} as const;

export type StorePermission = (typeof STORE_PERMISSIONS)[keyof typeof STORE_PERMISSIONS];

export const DEFAULT_ROLE_PERMISSIONS: Record<StoreRole, readonly StorePermission[]> = {
  owner: [STORE_PERMISSIONS.ALL],
  manager: [
    STORE_PERMISSIONS.STORE_READ,
    STORE_PERMISSIONS.STORE_WRITE,
    STORE_PERMISSIONS.STAFF_READ,
    STORE_PERMISSIONS.CATALOG_READ,
    STORE_PERMISSIONS.CATALOG_WRITE,
    STORE_PERMISSIONS.INVENTORY_READ,
    STORE_PERMISSIONS.INVENTORY_WRITE,
    STORE_PERMISSIONS.ORDERS_READ,
    STORE_PERMISSIONS.ORDERS_WRITE,
    STORE_PERMISSIONS.ANALYTICS_READ,
    STORE_PERMISSIONS.REPORTS_EXPORT,
    STORE_PERMISSIONS.COUPONS_READ,
    STORE_PERMISSIONS.COUPONS_WRITE,
    STORE_PERMISSIONS.BILLING_READ,
  ],
  staff: [
    STORE_PERMISSIONS.STORE_READ,
    STORE_PERMISSIONS.CATALOG_READ,
    STORE_PERMISSIONS.CATALOG_WRITE,
    STORE_PERMISSIONS.INVENTORY_READ,
    STORE_PERMISSIONS.INVENTORY_WRITE,
    STORE_PERMISSIONS.ORDERS_READ,
    STORE_PERMISSIONS.ORDERS_WRITE,
  ],
};

/**
 * Resolves effective permissions from a member's database role and explicit permission overrides.
 */
export function resolveEffectivePermissions(
  role: StoreRole,
  explicitPermissions: unknown,
): string[] {
  if (role === StoreRole.owner) {
    return [STORE_PERMISSIONS.ALL];
  }

  const resolved = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] ?? []);
  if (Array.isArray(explicitPermissions)) {
    for (const item of explicitPermissions) {
      if (typeof item === 'string' && item.trim().length > 0 && item !== STORE_PERMISSIONS.ALL) {
        resolved.add(item.trim());
      }
    }
  }

  return Array.from(resolved);
}

/**
 * Checks whether a resolved permission list satisfies all required permissions.
 */
export function hasAllPermissions(
  granted: readonly string[],
  required: readonly string[],
): boolean {
  if (granted.includes(STORE_PERMISSIONS.ALL)) {
    return true;
  }

  const grantedSet = new Set(granted);
  return required.every((perm) => grantedSet.has(perm));
}
