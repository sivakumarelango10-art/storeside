import { SetMetadata } from '@nestjs/common';

export const REQUIRE_PLATFORM_ADMIN_KEY = 'requirePlatformAdmin';

/**
 * Restricts access strictly to active `super_admin` platform users.
 */
export const PlatformAdmin = () => SetMetadata(REQUIRE_PLATFORM_ADMIN_KEY, true);
