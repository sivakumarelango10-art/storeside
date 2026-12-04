import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PlatformRole, Prisma, StoreRole, StoreStatus, MemberStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AUDIT_LOG_INCLUDE, mapAuditLogView } from './admin-audit.service';
import {
  AdminModerationReasonDto,
  AdminUpdateUserRoleDto,
  AdminUserDetailView,
  AdminUserSummaryView,
  AdminUsersQueryDto,
} from './dto/admin.dto';

interface UserSummaryRow {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count: {
    storeMemberships: number;
    ownedStores: number;
    orders: number;
  };
}

function mapUserSummaryView(row: UserSummaryRow): AdminUserSummaryView {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    avatarUrl: row.avatarUrl,
    platformRole: row.platformRole,
    isActive: row.isActive,
    storeCount: row._count.storeMemberships,
    ownedStoreCount: row._count.ownedStores,
    orderCount: row._count.orders,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listUsers(
    query: AdminUsersQueryDto,
  ): Promise<{ items: AdminUserSummaryView[]; meta: PaginationMeta }> {
    const search = query.search?.trim();
    const where: Prisma.UserWhereInput = {
      ...(query.platformRole ? { platformRole: query.platformRole } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { fullName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const allowedSortFields = new Set(['createdAt', 'updatedAt', 'email', 'platformRole']);
    const sortField =
      query.sortBy && allowedSortFields.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
    const skip = (query.page - 1) * query.limit;

    const [total, users] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [sortField]: sortDir },
        select: {
          id: true,
          email: true,
          fullName: true,
          avatarUrl: true,
          platformRole: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          _count: {
            select: {
              storeMemberships: true,
              ownedStores: true,
              orders: true,
            },
          },
        },
      }),
    ]);

    return {
      items: users.map((user) => mapUserSummaryView(user)),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getUserDetail(userId: string): Promise<AdminUserDetailView> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        platformRole: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            storeMemberships: true,
            ownedStores: true,
            orders: true,
          },
        },
        storeMemberships: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            storeId: true,
            role: true,
            status: true,
            joinedAt: true,
            createdAt: true,
            store: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException({
        code: ERROR_CODES.USER_NOT_FOUND,
        message: 'User not found',
      });
    }

    const recentAuditLogs = await this.prisma.auditLog.findMany({
      where: {
        OR: [{ actorId: user.id }, { resourceType: 'user', resourceId: user.id }],
      },
      take: 25,
      orderBy: { createdAt: 'desc' },
      include: AUDIT_LOG_INCLUDE,
    });

    return {
      ...mapUserSummaryView(user),
      memberships: user.storeMemberships.map((membership) => ({
        id: membership.id,
        storeId: membership.storeId,
        storeName: membership.store.name,
        storeSlug: membership.store.slug,
        storeStatus: membership.store.status as StoreStatus,
        role: membership.role as StoreRole,
        status: membership.status as MemberStatus,
        joinedAt: membership.joinedAt,
        createdAt: membership.createdAt,
      })),
      recentAuditLogs: recentAuditLogs.map((row) => mapAuditLogView(row)),
    };
  }

  async suspendUser(
    actorId: string,
    userId: string,
    dto: AdminModerationReasonDto,
    auditMeta: RequestAuditMeta,
  ): Promise<AdminUserDetailView> {
    if (actorId === userId) {
      throw new ConflictException({
        code: ERROR_CODES.CANNOT_MODIFY_SELF,
        message: 'You cannot suspend your own administrator account',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id: userId } });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.USER_NOT_FOUND,
          message: 'User not found',
        });
      }
      if (!existing.isActive) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'User account is already suspended',
        });
      }

      if (existing.platformRole === PlatformRole.super_admin) {
        const remainingAdmins = await tx.user.count({
          where: {
            platformRole: PlatformRole.super_admin,
            isActive: true,
            id: { not: userId },
          },
        });
        if (remainingAdmins < 1) {
          throw new ConflictException({
            code: ERROR_CODES.CONFLICT,
            message: 'Cannot suspend the last active platform administrator',
          });
        }
      }

      await tx.user.update({
        where: { id: userId },
        data: { isActive: false },
      });

      await this.auditService.record(
        {
          actorId,
          action: 'admin.user.suspended',
          resourceType: 'user',
          resourceId: userId,
          beforeData: {
            isActive: existing.isActive,
            platformRole: existing.platformRole,
          },
          afterData: {
            isActive: false,
            platformRole: existing.platformRole,
            reason: dto.reason?.trim() || null,
          },
          ...auditMeta,
        },
        tx,
      );
    });

    return this.getUserDetail(userId);
  }

  async reactivateUser(
    actorId: string,
    userId: string,
    dto: AdminModerationReasonDto,
    auditMeta: RequestAuditMeta,
  ): Promise<AdminUserDetailView> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id: userId } });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.USER_NOT_FOUND,
          message: 'User not found',
        });
      }
      if (existing.isActive) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'User account is already active',
        });
      }

      await tx.user.update({
        where: { id: userId },
        data: { isActive: true },
      });

      await this.auditService.record(
        {
          actorId,
          action: 'admin.user.reactivated',
          resourceType: 'user',
          resourceId: userId,
          beforeData: { isActive: false },
          afterData: {
            isActive: true,
            reason: dto.reason?.trim() || null,
          },
          ...auditMeta,
        },
        tx,
      );
    });

    return this.getUserDetail(userId);
  }

  async updateUserRole(
    actorId: string,
    userId: string,
    dto: AdminUpdateUserRoleDto,
    auditMeta: RequestAuditMeta,
  ): Promise<AdminUserDetailView> {
    if (actorId === userId && dto.platformRole !== PlatformRole.super_admin) {
      throw new ConflictException({
        code: ERROR_CODES.CANNOT_MODIFY_SELF,
        message: 'You cannot demote your own platform administrator role',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id: userId } });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.USER_NOT_FOUND,
          message: 'User not found',
        });
      }
      if (existing.platformRole === dto.platformRole) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: `User already has platform role "${dto.platformRole}"`,
        });
      }
      if (!existing.isActive && dto.platformRole === PlatformRole.super_admin) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'Reactivate the user account before assigning platform administrator access',
        });
      }

      if (
        existing.platformRole === PlatformRole.super_admin &&
        dto.platformRole !== PlatformRole.super_admin &&
        existing.isActive
      ) {
        const remainingAdmins = await tx.user.count({
          where: {
            platformRole: PlatformRole.super_admin,
            isActive: true,
            id: { not: userId },
          },
        });
        if (remainingAdmins < 1) {
          throw new ConflictException({
            code: ERROR_CODES.CONFLICT,
            message: 'Cannot demote the last active platform administrator',
          });
        }
      }

      await tx.user.update({
        where: { id: userId },
        data: { platformRole: dto.platformRole },
      });

      await this.auditService.record(
        {
          actorId,
          action: 'admin.user.role_updated',
          resourceType: 'user',
          resourceId: userId,
          beforeData: { platformRole: existing.platformRole },
          afterData: {
            platformRole: dto.platformRole,
            reason: dto.reason?.trim() || null,
          },
          ...auditMeta,
        },
        tx,
      );
    });

    return this.getUserDetail(userId);
  }
}
