import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StoreRole } from '@prisma/client';
import { ERROR_CODES } from '../constants/error-codes';
import { hasAllPermissions, StorePermission } from '../constants/permissions';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { REQUIRED_PERMISSIONS_KEY } from '../decorators/require-permissions.decorator';
import { REQUIRED_STORE_ROLES_KEY } from '../decorators/store-roles.decorator';
import { AuthenticatedRequest } from '../interfaces/authenticated-user.interface';

/**
 * Enforces `@StoreRoles(...)` and `@RequirePermissions(...)` against the resolved store membership.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredRoles = this.reflector.getAllAndOverride<StoreRole[]>(REQUIRED_STORE_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPermissions = this.reflector.getAllAndOverride<StorePermission[]>(
      REQUIRED_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (
      (!requiredRoles || requiredRoles.length === 0) &&
      (!requiredPermissions || requiredPermissions.length === 0)
    ) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const membership = req.storeMembership;
    if (!membership) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Store membership context is missing',
      });
    }

    if (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(membership.role)) {
      throw new ForbiddenException({
        code: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
        message: 'Your store role is not permitted to perform this action',
      });
    }

    if (
      requiredPermissions &&
      requiredPermissions.length > 0 &&
      !hasAllPermissions(membership.permissions, requiredPermissions)
    ) {
      throw new ForbiddenException({
        code: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
        message: 'Insufficient store permissions for this action',
      });
    }

    return true;
  }
}
