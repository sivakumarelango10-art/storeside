import { SetMetadata } from '@nestjs/common';
import { StoreRole } from '@prisma/client';

export const REQUIRED_STORE_ROLES_KEY = 'requiredStoreRoles';

/**
 * Restricts store route access to one of the specified store roles.
 */
export const StoreRoles = (...roles: StoreRole[]) => SetMetadata(REQUIRED_STORE_ROLES_KEY, roles);
