import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MemberStatus, Prisma, StoreRole, StoreStatus, SubscriptionStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  hasAllPermissions,
  resolveEffectivePermissions,
  STORE_PERMISSIONS,
} from '../../common/constants/permissions';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { StoreMembershipContext } from '../../common/interfaces/authenticated-user.interface';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { InviteStaffDto } from './dto/invite-staff.dto';
import { ListStaffQueryDto } from './dto/list-staff-query.dto';
import { PendingInvitationDto, StaffMemberDto } from './dto/staff-response.dto';
import { UpdateStaffMemberDto } from './dto/update-staff-member.dto';

const ALLOWED_EXPLICIT_PERMISSIONS = new Set<string>(
  Object.values(STORE_PERMISSIONS).filter((p) => p !== STORE_PERMISSIONS.ALL),
);
const ALLOWED_SORT_FIELDS = new Set(['createdAt', 'updatedAt', 'role', 'status']);

type MemberWithUser = {
  id: string;
  storeId: string;
  userId: string;
  role: StoreRole;
  permissions: Prisma.JsonValue;
  status: MemberStatus;
  invitedById: string | null;
  invitedAt: Date | null;
  joinedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  user: {
    id: string;
    email: string;
    fullName: string | null;
    avatarUrl: string | null;
  };
};

function sanitizeExplicitPermissions(role: StoreRole, permissions?: string[]): string[] {
  if (role === StoreRole.owner) {
    return [STORE_PERMISSIONS.ALL];
  }
  if (!permissions || permissions.length === 0) {
    return [];
  }

  const normalized = new Set<string>();
  for (const perm of permissions) {
    const trimmed = perm.trim();
    if (!ALLOWED_EXPLICIT_PERMISSIONS.has(trimmed)) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: 'permissions',
            issue: `Invalid or disallowed store permission: "${trimmed}"`,
          },
        ],
      });
    }
    normalized.add(trimmed);
  }

  return Array.from(normalized).sort();
}

function toStringArray(jsonVal: Prisma.JsonValue): string[] {
  if (!Array.isArray(jsonVal)) {
    return [];
  }
  return jsonVal.filter((item): item is string => typeof item === 'string');
}

function mapStaffMember(member: MemberWithUser): StaffMemberDto {
  const storedPermissions = toStringArray(member.permissions);
  return {
    id: member.id,
    storeId: member.storeId,
    userId: member.userId,
    role: member.role,
    permissions: storedPermissions,
    effectivePermissions: resolveEffectivePermissions(member.role, storedPermissions),
    status: member.status,
    invitedById: member.invitedById,
    invitedAt: member.invitedAt,
    joinedAt: member.joinedAt,
    user: member.user,
    createdAt: member.createdAt,
    updatedAt: member.updatedAt,
  };
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((val, idx) => val === sortedB[idx]);
}

/**
 * Manages store staff invitations, role/permission updates, and membership lifecycle.
 */
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Lists staff and invited members strictly scoped to the verified store.
   */
  async listStaff(
    storeId: string,
    query: ListStaffQueryDto,
  ): Promise<{ items: StaffMemberDto[]; meta: PaginationMeta }> {
    const where: Prisma.StoreMemberWhereInput = {
      storeId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(query.search
        ? {
            user: {
              OR: [
                { email: { contains: query.search, mode: 'insensitive' } },
                { fullName: { contains: query.search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };

    const sortField =
      query.sortBy && ALLOWED_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
    const skip = (query.page - 1) * query.limit;

    const [total, members] = await Promise.all([
      this.prisma.storeMember.count({ where }),
      this.prisma.storeMember.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [sortField]: sortDir },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              avatarUrl: true,
            },
          },
        },
      }),
    ]);

    return {
      items: members.map(mapStaffMember),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  /**
   * Invites an existing synced user into the store with role-escalation and plan-limit enforcement.
   */
  async inviteStaff(
    actorId: string,
    membership: StoreMembershipContext,
    dto: InviteStaffDto,
    auditMeta: RequestAuditMeta,
  ): Promise<StaffMemberDto> {
    if (membership.role !== StoreRole.owner && dto.role !== StoreRole.staff) {
      throw new ForbiddenException({
        code: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
        message: 'Only store owners can invite owners or managers',
      });
    }

    const sanitizedPermissions = sanitizeExplicitPermissions(dto.role, dto.permissions);
    if (
      membership.role !== StoreRole.owner &&
      sanitizedPermissions.length > 0 &&
      !hasAllPermissions(membership.permissions, sanitizedPermissions)
    ) {
      throw new ForbiddenException({
        code: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
        message: 'Cannot grant permissions beyond your own store permissions',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const targetUser = await tx.user.findUnique({
        where: { email: dto.email },
        select: {
          id: true,
          email: true,
          fullName: true,
          avatarUrl: true,
          isActive: true,
        },
      });

      if (!targetUser) {
        throw new NotFoundException({
          code: ERROR_CODES.USER_NOT_FOUND,
          message: 'Target user must sign up and sync their profile before being invited',
        });
      }

      if (!targetUser.isActive) {
        throw new BadRequestException({
          code: ERROR_CODES.ACCOUNT_INACTIVE,
          message: 'Cannot invite a deactivated user account',
        });
      }

      const existingMember = await tx.storeMember.findUnique({
        where: {
          storeId_userId: {
            storeId: membership.storeId,
            userId: targetUser.id,
          },
        },
        select: { id: true },
      });

      if (existingMember) {
        throw new ConflictException({
          code: ERROR_CODES.ALREADY_MEMBER,
          message: 'User is already a member or has a pending invitation for this store',
        });
      }

      await this.enforceStaffPlanLimit(tx, membership.storeId);

      const created = await tx.storeMember.create({
        data: {
          storeId: membership.storeId,
          userId: targetUser.id,
          role: dto.role,
          permissions: sanitizedPermissions as Prisma.InputJsonValue,
          status: MemberStatus.invited,
          invitedById: actorId,
          invitedAt: new Date(),
          joinedAt: null,
        },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              avatarUrl: true,
            },
          },
        },
      });

      await this.auditService.record(
        {
          storeId: membership.storeId,
          actorId,
          action: 'staff.invited',
          resourceType: 'store_member',
          resourceId: created.id,
          afterData: {
            userId: created.userId,
            email: created.user.email,
            role: created.role,
            permissions: sanitizedPermissions,
            status: created.status,
          },
          ...auditMeta,
        },
        tx,
      );

      return mapStaffMember(created);
    });
  }

  /**
   * Updates a store member's role, permissions, or status with anti-escalation and last-owner guards.
   */
  async updateStaffMember(
    actorId: string,
    membership: StoreMembershipContext,
    memberId: string,
    dto: UpdateStaffMemberDto,
    auditMeta: RequestAuditMeta,
  ): Promise<StaffMemberDto> {
    if (dto.role === undefined && dto.permissions === undefined && dto.status === undefined) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'At least one field (role, permissions, or status) must be provided',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.storeMember.findFirst({
        where: { id: memberId, storeId: membership.storeId },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              avatarUrl: true,
            },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Store member not found',
        });
      }

      const nextRole = dto.role ?? existing.role;
      const nextStatus = dto.status ?? existing.status;

      if (existing.userId === actorId) {
        if (dto.status === MemberStatus.suspended) {
          throw new BadRequestException({
            code: ERROR_CODES.CANNOT_MODIFY_SELF,
            message: 'You cannot suspend your own store membership',
          });
        }
        if (dto.role !== undefined && dto.role !== existing.role) {
          throw new BadRequestException({
            code: ERROR_CODES.CANNOT_MODIFY_SELF,
            message: 'You cannot change your own store role',
          });
        }
      }

      if (membership.role !== StoreRole.owner) {
        if (existing.role === StoreRole.owner || nextRole !== StoreRole.staff) {
          throw new ForbiddenException({
            code: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
            message: 'Only store owners can modify owners or assign manager/owner roles',
          });
        }
      }

      const existingPermissions = toStringArray(existing.permissions);
      const nextPermissions =
        dto.permissions !== undefined
          ? sanitizeExplicitPermissions(nextRole, dto.permissions)
          : nextRole === StoreRole.owner
            ? [STORE_PERMISSIONS.ALL]
            : existing.role === StoreRole.owner
              ? []
              : existingPermissions;

      if (
        membership.role !== StoreRole.owner &&
        dto.permissions !== undefined &&
        !hasAllPermissions(membership.permissions, nextPermissions)
      ) {
        throw new ForbiddenException({
          code: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
          message: 'Cannot grant permissions beyond your own store permissions',
        });
      }

      const wasActiveOwner =
        existing.role === StoreRole.owner && existing.status === MemberStatus.active;
      const remainsActiveOwner = nextRole === StoreRole.owner && nextStatus === MemberStatus.active;

      if (wasActiveOwner && !remainsActiveOwner) {
        const activeOwnersCount = await tx.storeMember.count({
          where: {
            storeId: membership.storeId,
            role: StoreRole.owner,
            status: MemberStatus.active,
          },
        });
        if (activeOwnersCount <= 1) {
          throw new BadRequestException({
            code: ERROR_CODES.LAST_OWNER_REQUIRED,
            message: 'Store must retain at least one active owner',
          });
        }
      }

      const joinedAt =
        existing.status === MemberStatus.invited && nextStatus === MemberStatus.active
          ? (existing.joinedAt ?? new Date())
          : existing.joinedAt;

      const updated = await tx.storeMember.update({
        where: { id: existing.id },
        data: {
          role: nextRole,
          permissions: nextPermissions as Prisma.InputJsonValue,
          status: nextStatus,
          joinedAt,
        },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              avatarUrl: true,
            },
          },
        },
      });

      const auditActions: string[] = [];
      if (existing.role !== updated.role) auditActions.push('staff.role_changed');
      if (!sameStringArray(existingPermissions, nextPermissions)) {
        auditActions.push('staff.permissions_updated');
      }
      if (existing.status !== updated.status) {
        auditActions.push(
          existing.status === MemberStatus.invited && updated.status === MemberStatus.active
            ? 'staff.invitation_accepted'
            : 'staff.status_changed',
        );
      }

      for (const action of auditActions) {
        await this.auditService.record(
          {
            storeId: membership.storeId,
            actorId,
            action,
            resourceType: 'store_member',
            resourceId: updated.id,
            beforeData: {
              role: existing.role,
              permissions: existingPermissions,
              status: existing.status,
            },
            afterData: {
              role: updated.role,
              permissions: nextPermissions,
              status: updated.status,
            },
            ...auditMeta,
          },
          tx,
        );
      }

      return mapStaffMember(updated);
    });
  }

  /**
   * Removes an active/suspended staff member or revokes a pending invitation.
   */
  async removeStaffMember(
    actorId: string,
    membership: StoreMembershipContext,
    memberId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ removedMemberId: string; revokedInvitation: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.storeMember.findFirst({
        where: { id: memberId, storeId: membership.storeId },
        include: {
          user: {
            select: { id: true, email: true },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Store member not found',
        });
      }

      if (existing.userId === actorId) {
        throw new BadRequestException({
          code: ERROR_CODES.CANNOT_MODIFY_SELF,
          message: 'You cannot remove your own store membership',
        });
      }

      if (membership.role !== StoreRole.owner && existing.role === StoreRole.owner) {
        throw new ForbiddenException({
          code: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
          message: 'Only store owners can remove another owner',
        });
      }

      if (existing.role === StoreRole.owner && existing.status === MemberStatus.active) {
        const activeOwnersCount = await tx.storeMember.count({
          where: {
            storeId: membership.storeId,
            role: StoreRole.owner,
            status: MemberStatus.active,
          },
        });
        if (activeOwnersCount <= 1) {
          throw new BadRequestException({
            code: ERROR_CODES.LAST_OWNER_REQUIRED,
            message: 'Store must retain at least one active owner',
          });
        }
      }

      await tx.storeMember.delete({
        where: { id: existing.id },
      });

      const revokedInvitation = existing.status === MemberStatus.invited;
      await this.auditService.record(
        {
          storeId: membership.storeId,
          actorId,
          action: revokedInvitation ? 'staff.invitation_revoked' : 'staff.removed',
          resourceType: 'store_member',
          resourceId: existing.id,
          beforeData: {
            userId: existing.userId,
            email: existing.user.email,
            role: existing.role,
            status: existing.status,
          },
          afterData: null,
          ...auditMeta,
        },
        tx,
      );

      return {
        removedMemberId: existing.id,
        revokedInvitation,
      };
    });
  }

  /**
   * Lists pending invitations addressed to the currently authenticated user.
   */
  async listMyInvitations(userId: string): Promise<PendingInvitationDto[]> {
    const invites = await this.prisma.storeMember.findMany({
      where: {
        userId,
        status: MemberStatus.invited,
        store: {
          status: { not: StoreStatus.archived },
        },
      },
      orderBy: { invitedAt: 'desc' },
      include: {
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

    return invites.map((inv) => ({
      memberId: inv.id,
      storeId: inv.store.id,
      storeName: inv.store.name,
      storeSlug: inv.store.slug,
      storeStatus: inv.store.status,
      role: inv.role,
      effectivePermissions: resolveEffectivePermissions(inv.role, inv.permissions),
      invitedAt: inv.invitedAt,
    }));
  }

  /**
   * Allows the invited user to accept their pending store invitation.
   */
  async acceptInvitation(
    userId: string,
    memberId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<StaffMemberDto> {
    return this.prisma.$transaction(async (tx) => {
      const invite = await tx.storeMember.findFirst({
        where: { id: memberId, userId, status: MemberStatus.invited },
        include: {
          store: {
            select: { id: true, status: true },
          },
        },
      });

      if (!invite || invite.store.status === StoreStatus.archived) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Pending invitation not found',
        });
      }

      if (invite.store.status === StoreStatus.suspended) {
        throw new ForbiddenException({
          code: ERROR_CODES.STORE_SUSPENDED,
          message: 'Cannot accept an invitation for a suspended store',
        });
      }

      const updated = await tx.storeMember.update({
        where: { id: invite.id },
        data: {
          status: MemberStatus.active,
          joinedAt: new Date(),
        },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              avatarUrl: true,
            },
          },
        },
      });

      await this.auditService.record(
        {
          storeId: invite.storeId,
          actorId: userId,
          action: 'staff.invitation_accepted',
          resourceType: 'store_member',
          resourceId: updated.id,
          beforeData: { status: MemberStatus.invited },
          afterData: { status: MemberStatus.active, role: updated.role },
          ...auditMeta,
        },
        tx,
      );

      return mapStaffMember(updated);
    });
  }

  /**
   * Allows the invited user to decline their own pending store invitation.
   */
  async declineInvitation(
    userId: string,
    memberId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ declinedMemberId: string }> {
    return this.prisma.$transaction(async (tx) => {
      const invite = await tx.storeMember.findFirst({
        where: { id: memberId, userId, status: MemberStatus.invited },
      });

      if (!invite) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Pending invitation not found',
        });
      }

      await tx.storeMember.delete({ where: { id: invite.id } });

      await this.auditService.record(
        {
          storeId: invite.storeId,
          actorId: userId,
          action: 'staff.invitation_declined',
          resourceType: 'store_member',
          resourceId: invite.id,
          beforeData: { status: MemberStatus.invited, role: invite.role },
          afterData: null,
          ...auditMeta,
        },
        tx,
      );

      return { declinedMemberId: invite.id };
    });
  }

  private async enforceStaffPlanLimit(
    tx: Prisma.TransactionClient,
    storeId: string,
  ): Promise<void> {
    const subscription = await tx.subscription.findFirst({
      where: {
        storeId,
        status: {
          in: [SubscriptionStatus.active, SubscriptionStatus.past_due, SubscriptionStatus.pending],
        },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        plan: {
          select: {
            entitlements: {
              where: { key: 'max_staff' },
              select: { limitValue: true, featureEnabled: true },
            },
          },
        },
      },
    });

    const entitlement = subscription?.plan.entitlements[0];
    if (!entitlement || entitlement.limitValue === null) {
      return;
    }

    const currentCount = await tx.storeMember.count({
      where: {
        storeId,
        status: { in: [MemberStatus.active, MemberStatus.invited] },
      },
    });

    if (currentCount >= entitlement.limitValue) {
      throw new ForbiddenException({
        code: ERROR_CODES.PLAN_LIMIT_EXCEEDED,
        message: `Store staff limit (${entitlement.limitValue}) reached for current subscription plan`,
      });
    }
  }
}
