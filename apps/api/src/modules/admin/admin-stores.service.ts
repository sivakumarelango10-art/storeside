import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  PlatformRole,
  Prisma,
  StoreRole,
  StoreStatus,
  SubscriptionStatus,
  MemberStatus,
} from '@prisma/client';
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
import { decimalToNumber } from './admin-sanitizer.util';
import {
  AdminModerationReasonDto,
  AdminStoreDetailView,
  AdminStoreSummaryView,
  AdminStoresQueryDto,
} from './dto/admin.dto';

export interface StoreSummaryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  status: StoreStatus;
  defaultCurrency: string;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
  owner: {
    id: string;
    email: string;
    fullName: string | null;
    isActive: boolean;
  };
  _count: {
    members: number;
    products: number;
    orders: number;
  };
  subscriptions: Array<{
    id: string;
    status: SubscriptionStatus;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    plan: {
      id: string;
      code: string;
      name: string;
    };
  }>;
}

export const STORE_SUMMARY_INCLUDE = {
  owner: {
    select: {
      id: true,
      email: true,
      fullName: true,
      isActive: true,
    },
  },
  _count: {
    select: {
      members: true,
      products: true,
      orders: true,
    },
  },
  subscriptions: {
    take: 1,
    orderBy: { createdAt: 'desc' as const },
    select: {
      id: true,
      status: true,
      currentPeriodEnd: true,
      cancelAtPeriodEnd: true,
      plan: {
        select: {
          id: true,
          code: true,
          name: true,
        },
      },
    },
  },
} as const;

export function mapStoreSummaryView(row: StoreSummaryRow): AdminStoreSummaryView {
  const latestSub = row.subscriptions[0] ?? null;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    logoUrl: row.logoUrl,
    status: row.status,
    defaultCurrency: row.defaultCurrency,
    timezone: row.timezone,
    owner: {
      id: row.owner.id,
      email: row.owner.email,
      fullName: row.owner.fullName,
      isActive: row.owner.isActive,
    },
    memberCount: row._count.members,
    productCount: row._count.products,
    orderCount: row._count.orders,
    currentSubscription: latestSub
      ? {
          id: latestSub.id,
          status: latestSub.status,
          planId: latestSub.plan.id,
          planCode: latestSub.plan.code,
          planName: latestSub.plan.name,
          currentPeriodEnd: latestSub.currentPeriodEnd,
          cancelAtPeriodEnd: latestSub.cancelAtPeriodEnd,
        }
      : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class AdminStoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listStores(
    query: AdminStoresQueryDto,
  ): Promise<{ items: AdminStoreSummaryView[]; meta: PaginationMeta }> {
    const search = query.search?.trim();
    const where: Prisma.StoreWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
              { owner: { email: { contains: search, mode: 'insensitive' } } },
              { owner: { fullName: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const allowedSortFields = new Set(['createdAt', 'updatedAt', 'name', 'status']);
    const sortField =
      query.sortBy && allowedSortFields.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
    const skip = (query.page - 1) * query.limit;

    const [total, stores] = await Promise.all([
      this.prisma.store.count({ where }),
      this.prisma.store.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [sortField]: sortDir },
        include: STORE_SUMMARY_INCLUDE,
      }),
    ]);

    return {
      items: stores.map((store) => mapStoreSummaryView(store)),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getStoreDetail(storeId: string): Promise<AdminStoreDetailView> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: {
        owner: {
          select: { id: true, email: true, fullName: true, isActive: true },
        },
        _count: {
          select: { members: true, products: true, orders: true },
        },
        members: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            userId: true,
            role: true,
            status: true,
            joinedAt: true,
            invitedAt: true,
            user: {
              select: {
                id: true,
                email: true,
                fullName: true,
                isActive: true,
                platformRole: true,
              },
            },
          },
        },
        subscriptions: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            status: true,
            currentPeriodStart: true,
            currentPeriodEnd: true,
            cancelAtPeriodEnd: true,
            cancelledAt: true,
            createdAt: true,
            plan: {
              select: {
                id: true,
                code: true,
                name: true,
                entitlements: {
                  orderBy: { key: 'asc' },
                  select: { id: true, key: true, limitValue: true, featureEnabled: true },
                },
              },
            },
          },
        },
        orders: {
          take: 10,
          orderBy: { placedAt: 'desc' },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            paymentStatus: true,
            grandTotal: true,
            currency: true,
            placedAt: true,
          },
        },
      },
    });

    if (!store) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Store not found',
      });
    }

    const recentAuditLogs = await this.prisma.auditLog.findMany({
      where: {
        OR: [{ storeId: store.id }, { resourceType: 'store', resourceId: store.id }],
      },
      take: 25,
      orderBy: { createdAt: 'desc' },
      include: AUDIT_LOG_INCLUDE,
    });

    const summary = mapStoreSummaryView({
      ...store,
      subscriptions: store.subscriptions.slice(0, 1).map((sub) => ({
        id: sub.id,
        status: sub.status,
        currentPeriodEnd: sub.currentPeriodEnd,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        plan: {
          id: sub.plan.id,
          code: sub.plan.code,
          name: sub.plan.name,
        },
      })),
    });

    return {
      ...summary,
      members: store.members.map((member) => ({
        id: member.id,
        userId: member.userId,
        email: member.user.email,
        fullName: member.user.fullName,
        role: member.role as StoreRole,
        status: member.status as MemberStatus,
        userIsActive: member.user.isActive,
        userPlatformRole: member.user.platformRole as PlatformRole,
        joinedAt: member.joinedAt,
        invitedAt: member.invitedAt,
      })),
      subscriptions: store.subscriptions.map((sub) => ({
        id: sub.id,
        status: sub.status,
        planId: sub.plan.id,
        planCode: sub.plan.code,
        planName: sub.plan.name,
        currentPeriodStart: sub.currentPeriodStart,
        currentPeriodEnd: sub.currentPeriodEnd,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        cancelledAt: sub.cancelledAt,
        entitlements: sub.plan.entitlements,
        createdAt: sub.createdAt,
      })),
      recentOrders: store.orders.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        grandTotal: decimalToNumber(order.grandTotal),
        currency: order.currency,
        placedAt: order.placedAt,
      })),
      recentAuditLogs: recentAuditLogs.map((row) => mapAuditLogView(row)),
    };
  }

  async suspendStore(
    actorId: string,
    storeId: string,
    dto: AdminModerationReasonDto,
    auditMeta: RequestAuditMeta,
  ): Promise<AdminStoreDetailView> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.store.findUnique({ where: { id: storeId } });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Store not found',
        });
      }
      if (existing.status === StoreStatus.archived) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'Archived stores cannot be suspended',
        });
      }
      if (existing.status === StoreStatus.suspended) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'Store is already suspended',
        });
      }

      await tx.store.update({
        where: { id: storeId },
        data: { status: StoreStatus.suspended },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'admin.store.suspended',
          resourceType: 'store',
          resourceId: storeId,
          beforeData: { status: existing.status },
          afterData: {
            status: StoreStatus.suspended,
            reason: dto.reason?.trim() || null,
          },
          ...auditMeta,
        },
        tx,
      );
    });

    return this.getStoreDetail(storeId);
  }

  async reactivateStore(
    actorId: string,
    storeId: string,
    dto: AdminModerationReasonDto,
    auditMeta: RequestAuditMeta,
  ): Promise<AdminStoreDetailView> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.store.findUnique({ where: { id: storeId } });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Store not found',
        });
      }
      if (existing.status === StoreStatus.active) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'Store is already active',
        });
      }

      await tx.store.update({
        where: { id: storeId },
        data: { status: StoreStatus.active },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'admin.store.reactivated',
          resourceType: 'store',
          resourceId: storeId,
          beforeData: { status: existing.status },
          afterData: {
            status: StoreStatus.active,
            reason: dto.reason?.trim() || null,
          },
          ...auditMeta,
        },
        tx,
      );
    });

    return this.getStoreDetail(storeId);
  }
}
