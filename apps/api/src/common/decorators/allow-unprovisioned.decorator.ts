import { SetMetadata } from '@nestjs/common';

export const ALLOW_UNPROVISIONED_KEY = 'allowUnprovisionedUser';

/**
 * Allows a verified Supabase JWT caller whose `public.users` row is not yet created (e.g. `/auth/sync`).
 */
export const AllowUnprovisionedUser = () => SetMetadata(ALLOW_UNPROVISIONED_KEY, true);
