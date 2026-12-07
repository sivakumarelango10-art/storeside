import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MemberStatus, StoreRole, StoreStatus } from '@prisma/client';
import { ERROR_CODES } from '../constants/error-codes';
import { resolveEffectivePermissions, StorePermission } from '../constants/permissions';
import { REQUIRE_PLATFORM_ADMIN_KEY } from '../decorators/platform-admin.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { REQUIRED_PERMISSIONS_KEY } from '../decorators/require-permissions.decorator';
import { REQUIRED_STORE_ROLES_KEY } from '../decorators/store-roles.decorator';
import { AuthenticatedRequest } from '../interfaces/authenticated-user.interface';
import { PrismaService } from '../../database/prisma.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Resolves and enforces active store membership on tenant-scoped (`/stores/:storeId/...`) routes.
 */
@Injectable()
export class StoreMemberGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const isPlatformAdminRoute = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_PLATFORM_ADMIN_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPlatformAdminRoute) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const storeId = req.params?.['storeId'];
    const requiresStoreContext = Boolean(
      this.reflector.getAllAndOverride<StorePermission[]>(REQUIRED_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ])?.length ||
      this.reflector.getAllAndOverride<StoreRole[]>(REQUIRED_STORE_ROLES_KEY, [
        context.getHandler(),
        context.getClass(),
      ])?.length,
    );

    if (!storeId) {
      if (requiresStoreContext) {
        throw new ForbiddenException({
          code: ERROR_CODES.FORBIDDEN,
          message: 'Store context is required for this operation',
        });
      }
      return true;
    }

    if (typeof storeId !== 'string' || !UUID_REGEX.test(storeId)) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Invalid storeId UUID format',
      });
    }

    if (!req.user) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Authenticated user required for store access',
      });
    }

    const membership = await this.prisma.storeMember.findUnique({
      where: {
        storeId_userId: {
          storeId,
          userId: req.user.id,
        },
      },
      select: {
        role: true,
        permissions: true,
        status: true,
        store: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
          },
        },
      },
    });

    if (
      !membership ||
      membership.status !== MemberStatus.active ||
      membership.store.status === StoreStatus.archived
    ) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'You do not have active membership in this store',
      });
    }

    if (
      membership.store.status === StoreStatus.suspended &&
      !SAFE_METHODS.has(req.method.toUpperCase())
    ) {
      throw new ForbiddenException({
        code: ERROR_CODES.STORE_SUSPENDED,
        message: 'Store is currently suspended and cannot perform mutations',
      });
    }

    req.storeMembership = {
      storeId: membership.store.id,
      storeName: membership.store.name,
      storeSlug: membership.store.slug,
      storeStatus: membership.store.status,
      role: membership.role,
      permissions: resolveEffectivePermissions(membership.role, membership.permissions),
    };

    return true;
  }
}
