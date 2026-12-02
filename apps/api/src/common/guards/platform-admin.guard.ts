import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformRole } from '@prisma/client';
import { ERROR_CODES } from '../constants/error-codes';
import { REQUIRE_PLATFORM_ADMIN_KEY } from '../decorators/platform-admin.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthenticatedRequest } from '../interfaces/authenticated-user.interface';

/**
 * Enforces `platform_role === 'super_admin'` on routes decorated with `@PlatformAdmin()`.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requireAdmin = this.reflector.getAllAndOverride<boolean>(REQUIRE_PLATFORM_ADMIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requireAdmin) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.user || !req.user.isActive || req.user.platformRole !== PlatformRole.super_admin) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Platform administrator access required',
      });
    }

    return true;
  }
}
