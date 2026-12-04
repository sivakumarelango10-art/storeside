import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { IS_OPTIONAL_AUTH_KEY } from '../src/common/decorators/optional-auth.decorator';
import { IS_PUBLIC_KEY } from '../src/common/decorators/public.decorator';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PrismaService } from '../src/database/prisma.service';
import { SupabaseService } from '../src/modules/supabase/supabase.service';

function createMockExecutionContext(authorizationHeader?: string): {
  ctx: ExecutionContext;
  req: Record<string, unknown>;
} {
  const req: Record<string, unknown> = {
    header: (name: string) =>
      name.toLowerCase() === 'authorization' ? authorizationHeader : undefined,
  };
  const ctx = {
    getHandler: () => () => undefined,
    getClass: () => class Dummy {},
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

describe('JwtAuthGuard + @OptionalAuth()', () => {
  function createReflector(flags: { isPublic?: boolean; isOptional?: boolean }): Reflector {
    return {
      getAllAndOverride: (key: string) => {
        if (key === IS_PUBLIC_KEY) return Boolean(flags.isPublic);
        if (key === IS_OPTIONAL_AUTH_KEY) return Boolean(flags.isOptional);
        return undefined;
      },
    } as unknown as Reflector;
  }

  it('allows unauthenticated requests on @OptionalAuth routes with req.user unset', async () => {
    const supabaseService = { verifyUserToken: vi.fn() } as unknown as SupabaseService;
    const prisma = { user: { findUnique: vi.fn() } } as unknown as PrismaService;
    const guard = new JwtAuthGuard(createReflector({ isOptional: true }), supabaseService, prisma);
    const { ctx, req } = createMockExecutionContext(undefined);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req['user']).toBeUndefined();
  });

  it('still rejects invalid Bearer tokens on @OptionalAuth routes', async () => {
    const supabaseService = {
      verifyUserToken: vi.fn().mockRejectedValue(new UnauthorizedException('Invalid JWT')),
    } as unknown as SupabaseService;
    const prisma = { user: { findUnique: vi.fn() } } as unknown as PrismaService;
    const guard = new JwtAuthGuard(createReflector({ isOptional: true }), supabaseService, prisma);
    const { ctx } = createMockExecutionContext('Bearer bad-token');

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('hydrates req.user on @OptionalAuth routes when a valid Bearer token is provided', async () => {
    const supabaseService = {
      verifyUserToken: vi.fn().mockResolvedValue({
        userId: 'user-1',
        email: 'shopper@example.com',
      }),
    } as unknown as SupabaseService;
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'user-1',
          email: 'shopper@example.com',
          fullName: 'Shopper One',
          avatarUrl: null,
          platformRole: PlatformRole.user,
          isActive: true,
        }),
      },
    } as unknown as PrismaService;
    const guard = new JwtAuthGuard(createReflector({ isOptional: true }), supabaseService, prisma);
    const { ctx, req } = createMockExecutionContext('Bearer valid-token');

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req['user']).toMatchObject({
      id: 'user-1',
      email: 'shopper@example.com',
    });
  });

  it('rejects explicitly empty or malformed Authorization headers on @OptionalAuth routes', async () => {
    const supabaseService = { verifyUserToken: vi.fn() } as unknown as SupabaseService;
    const prisma = { user: { findUnique: vi.fn() } } as unknown as PrismaService;
    const guard = new JwtAuthGuard(createReflector({ isOptional: true }), supabaseService, prisma);

    await expect(guard.canActivate(createMockExecutionContext('').ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(guard.canActivate(createMockExecutionContext('   ').ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      guard.canActivate(createMockExecutionContext('Basic abc123').ctx),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects unauthenticated requests when neither @Public nor @OptionalAuth is set', async () => {
    const supabaseService = { verifyUserToken: vi.fn() } as unknown as SupabaseService;
    const prisma = { user: { findUnique: vi.fn() } } as unknown as PrismaService;
    const guard = new JwtAuthGuard(createReflector({}), supabaseService, prisma);
    const { ctx } = createMockExecutionContext(undefined);

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
