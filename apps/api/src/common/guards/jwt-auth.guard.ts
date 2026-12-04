import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERROR_CODES } from '../constants/error-codes';
import { ALLOW_UNPROVISIONED_KEY } from '../decorators/allow-unprovisioned.decorator';
import { IS_OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthenticatedRequest } from '../interfaces/authenticated-user.interface';
import { PrismaService } from '../../database/prisma.service';
import { SupabaseService } from '../../modules/supabase/supabase.service';

/**
 * Verifies bearer Supabase JWTs on every route not marked `@Public()` and loads
 * authoritative user status & platform role from PostgreSQL.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly supabaseService: SupabaseService,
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

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.header('authorization');
    const isOptionalAuth = this.reflector.getAllAndOverride<boolean>(IS_OPTIONAL_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isOptionalAuth && authHeader === undefined) {
      return true;
    }

    const token = this.extractBearerToken(authHeader);
    if (!token) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Missing bearer authentication token',
      });
    }

    const claims = await this.supabaseService.verifyUserToken(token);
    req.accessToken = token;
    req.verifiedClaims = claims;

    const allowUnprovisioned = this.reflector.getAllAndOverride<boolean>(ALLOW_UNPROVISIONED_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const user = await this.prisma.user.findUnique({
      where: { id: claims.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        platformRole: true,
        isActive: true,
      },
    });

    if (!user) {
      if (allowUnprovisioned) {
        return true;
      }
      throw new ForbiddenException({
        code: ERROR_CODES.USER_NOT_PROVISIONED,
        message: 'User profile has not been synced; call POST /api/v1/auth/sync first',
      });
    }

    if (!user.isActive) {
      throw new ForbiddenException({
        code: ERROR_CODES.ACCOUNT_INACTIVE,
        message: 'User account is deactivated',
      });
    }

    req.user = user;
    return true;
  }

  private extractBearerToken(headerValue: string | undefined): string | null {
    if (!headerValue) {
      return null;
    }
    const [scheme, ...rest] = headerValue.trim().split(/\s+/);
    if (!scheme || scheme.toLowerCase() !== 'bearer' || rest.length !== 1) {
      return null;
    }
    const token = rest[0]?.trim();
    return token && token.length > 0 ? token : null;
  }
}
