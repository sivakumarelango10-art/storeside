import { SetMetadata } from '@nestjs/common';

export const IS_OPTIONAL_AUTH_KEY = 'isOptionalAuth';

/**
 * Allows anonymous requests when no Authorization header is supplied, while still strictly
 * verifying bearer JWTs and loading `req.user` whenever an Authorization header is present.
 */
export const OptionalAuth = () => SetMetadata(IS_OPTIONAL_AUTH_KEY, true);
