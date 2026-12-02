import { SetMetadata } from '@nestjs/common';
import { StorePermission } from '../constants/permissions';

export const REQUIRED_PERMISSIONS_KEY = 'requiredPermissions';

/**
 * Requires all specified store-scoped permissions on the active store membership.
 */
export const RequirePermissions = (...permissions: StorePermission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);
