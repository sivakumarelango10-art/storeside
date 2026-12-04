import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MemberStatus, PlatformRole, StoreStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { resolveEffectivePermissions } from '../../common/constants/permissions';
import { VerifiedTokenClaims } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../database/prisma.service';
import { AuthProfileDto } from './dto/auth-response.dto';
import { SyncUserDto } from './dto/sync-user.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

function readMetadataString(
  metadata: Record<string, unknown> | undefined,
  key: string,
): string | null {
  const value = metadata?.[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Manages authenticated user provisioning (`public.users`), profile updates, and store memberships.
 */
@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Idempotently provisions or refreshes a user's `public.users` row from verified JWT claims.
   * Never elevates `platformRole` or overrides `isActive` from client payloads.
   */
  async syncUser(claims: VerifiedTokenClaims, dto: SyncUserDto): Promise<AuthProfileDto> {
    const fallbackFullName =
      dto.fullName?.trim() ??
      readMetadataString(claims.userMetadata, 'full_name') ??
      readMetadataString(claims.userMetadata, 'name');
    const fallbackAvatar =
      dto.avatarUrl?.trim() ?? readMetadataString(claims.userMetadata, 'avatar_url');

    const updateData: { email: string; fullName?: string; avatarUrl?: string } = {
      email: claims.email,
    };
    if (dto.fullName !== undefined) {
      updateData.fullName = dto.fullName.trim();
    }
    if (dto.avatarUrl !== undefined) {
      updateData.avatarUrl = dto.avatarUrl.trim();
    }

    const user = await this.prisma.user.upsert({
      where: { id: claims.userId },
      create: {
        id: claims.userId,
        email: claims.email,
        fullName: fallbackFullName,
        avatarUrl: fallbackAvatar,
        platformRole: PlatformRole.user,
        isActive: true,
      },
      update: updateData,
      select: {
        id: true,
        isActive: true,
      },
    });

    if (!user.isActive) {
      throw new ForbiddenException({
        code: ERROR_CODES.ACCOUNT_INACTIVE,
        message: 'User account is deactivated',
      });
    }

    return this.getProfileWithMemberships(user.id);
  }

  /**
   * Loads the user's profile, authoritative `platformRole`, and active store memberships.
   */
  async getProfileWithMemberships(userId: string): Promise<AuthProfileDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        platformRole: true,
        isActive: true,
        storeMemberships: {
          where: {
            status: MemberStatus.active,
            store: {
              status: {
                not: StoreStatus.archived,
              },
            },
          },
          select: {
            role: true,
            permissions: true,
            store: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
              },
            },
          },
          orderBy: {
            createdAt: 'asc',
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'User profile not found',
      });
    }

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      platformRole: user.platformRole,
      isActive: user.isActive,
      memberships: user.storeMemberships.map((m) => ({
        storeId: m.store.id,
        storeName: m.store.name,
        storeSlug: m.store.slug,
        storeStatus: m.store.status,
        role: m.role,
        permissions: resolveEffectivePermissions(m.role, m.permissions),
      })),
    };
  }

  /**
   * Updates self-service profile fields (`fullName`, `avatarUrl`) for the current user.
   */
  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<AuthProfileDto> {
    const data: { fullName?: string | null; avatarUrl?: string | null } = {};
    if (dto.fullName !== undefined) {
      data.fullName = dto.fullName === null ? null : dto.fullName.trim();
    }
    if (dto.avatarUrl !== undefined) {
      data.avatarUrl = dto.avatarUrl === null ? null : dto.avatarUrl.trim();
    }

    if (Object.keys(data).length > 0) {
      await this.prisma.user.update({
        where: { id: userId },
        data,
        select: { id: true },
      });
    }

    return this.getProfileWithMemberships(userId);
  }
}
