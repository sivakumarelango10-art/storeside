import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, StoreStatus, SubscriptionStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { decimalToNumber } from './admin-sanitizer.util';
import {
  AdminCreatePlanDto,
  AdminCreateSubscriptionDto,
  AdminEntitlementInputDto,
  AdminPlanView,
  AdminSubscriptionView,
  AdminSubscriptionsQueryDto,
  AdminUpdatePlanDto,
  AdminUpdateSubscriptionDto,
} from './dto/admin.dto';

const DEFAULT_PROTECTED_PLAN_CODE = 'starter';
const LIVE_SUBSCRIPTION_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.pending,
  SubscriptionStatus.active,
  SubscriptionStatus.past_due,
];

interface PlanWithRelations {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceMonthly: unknown;
  priceYearly: unknown | null;
  currency: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  entitlements: Array<{
    id: string;
    key: string;
    limitValue: number | null;
    featureEnabled: boolean;
  }>;
  _count?: {
    subscriptions: number;
  };
}

interface SubscriptionWithRelations {
  id: string;
  storeId: string;
  planId: string;
  status: SubscriptionStatus;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  store: {
    id: string;
    name: string;
    slug: string;
    status: StoreStatus;
  };
  plan: {
    id: string;
    code: string;
    name: string;
    currency: string;
    priceMonthly: unknown;
    entitlements: Array<{
      id: string;
      key: string;
      limitValue: number | null;
      featureEnabled: boolean;
    }>;
  };
}

function assertUniqueEntitlementKeys(entitlements: AdminEntitlementInputDto[] | undefined): void {
  if (!entitlements) {
    return;
  }
  const seen = new Set<string>();
  for (const entry of entitlements) {
    const normalized = entry.key.trim().toLowerCase();
    if (seen.has(normalized)) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: `Duplicate entitlement key "${normalized}" in request`,
      });
    }
    seen.add(normalized);
  }
}

function mapPlanView(plan: PlanWithRelations, activeSubscriptionCount: number): AdminPlanView {
  return {
    id: plan.id,
    code: plan.code,
    name: plan.name,
    description: plan.description,
    priceMonthly: decimalToNumber(plan.priceMonthly),
    priceYearly:
      plan.priceYearly !== null && plan.priceYearly !== undefined
        ? decimalToNumber(plan.priceYearly)
        : null,
    currency: plan.currency,
    isActive: plan.isActive,
    activeSubscriptionCount,
    totalSubscriptionCount: plan._count?.subscriptions ?? activeSubscriptionCount,
    entitlements: [...plan.entitlements].sort((a, b) => a.key.localeCompare(b.key)),
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
  };
}

function mapSubscriptionView(sub: SubscriptionWithRelations): AdminSubscriptionView {
  return {
    id: sub.id,
    storeId: sub.storeId,
    storeName: sub.store.name,
    storeSlug: sub.store.slug,
    storeStatus: sub.store.status,
    planId: sub.planId,
    planCode: sub.plan.code,
    planName: sub.plan.name,
    planCurrency: sub.plan.currency,
    planPriceMonthly: decimalToNumber(sub.plan.priceMonthly),
    status: sub.status,
    currentPeriodStart: sub.currentPeriodStart,
    currentPeriodEnd: sub.currentPeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    cancelledAt: sub.cancelledAt,
    entitlements: [...sub.plan.entitlements].sort((a, b) => a.key.localeCompare(b.key)),
    createdAt: sub.createdAt,
    updatedAt: sub.updatedAt,
  };
}

const SUBSCRIPTION_INCLUDE = {
  store: {
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
    },
  },
  plan: {
    select: {
      id: true,
      code: true,
      name: true,
      currency: true,
      priceMonthly: true,
      entitlements: {
        orderBy: { key: 'asc' as const },
        select: {
          id: true,
          key: true,
          limitValue: true,
          featureEnabled: true,
        },
      },
    },
  },
} as const;

@Injectable()
export class AdminBillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listPlans(): Promise<AdminPlanView[]> {
    const plans = await this.prisma.plan.findMany({
      orderBy: [{ priceMonthly: 'asc' }, { createdAt: 'asc' }],
      include: {
        entitlements: {
          orderBy: { key: 'asc' },
          select: { id: true, key: true, limitValue: true, featureEnabled: true },
        },
        _count: {
          select: { subscriptions: true },
        },
      },
    });

    const activeCounts = await Promise.all(
      plans.map((plan) =>
        this.prisma.subscription.count({
          where: { planId: plan.id, status: SubscriptionStatus.active },
        }),
      ),
    );

    return plans.map((plan, idx) => mapPlanView(plan, activeCounts[idx] ?? 0));
  }

  async getPlanDetail(planId: string): Promise<AdminPlanView> {
    const plan = await this.prisma.plan.findUnique({
      where: { id: planId },
      include: {
        entitlements: {
          orderBy: { key: 'asc' },
          select: { id: true, key: true, limitValue: true, featureEnabled: true },
        },
        _count: {
          select: { subscriptions: true },
        },
      },
    });

    if (!plan) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Plan not found',
      });
    }

    const activeCount = await this.prisma.subscription.count({
      where: { planId: plan.id, status: SubscriptionStatus.active },
    });

    return mapPlanView(plan, activeCount);
  }

  async createPlan(
    actorId: string,
    dto: AdminCreatePlanDto,
    auditMeta: RequestAuditMeta,
  ): Promise<AdminPlanView> {
    assertUniqueEntitlementKeys(dto.entitlements);
    const normalizedCode = dto.code.trim().toLowerCase();

    const createdId = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.plan.findUnique({ where: { code: normalizedCode } });
      if (existing) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: `Plan code "${normalizedCode}" already exists`,
        });
      }

      const plan = await tx.plan.create({
        data: {
          code: normalizedCode,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          priceMonthly: dto.priceMonthly,
          priceYearly: dto.priceYearly ?? null,
          currency: (dto.currency || 'INR').toUpperCase(),
          isActive: dto.isActive ?? true,
        },
      });

      if (dto.entitlements && dto.entitlements.length > 0) {
        for (const ent of dto.entitlements) {
          await tx.entitlement.create({
            data: {
              planId: plan.id,
              key: ent.key.trim().toLowerCase(),
              limitValue: ent.limitValue ?? null,
              featureEnabled: ent.featureEnabled,
            },
          });
        }
      }

      await this.auditService.record(
        {
          actorId,
          action: 'admin.plan.created',
          resourceType: 'plan',
          resourceId: plan.id,
          beforeData: null,
          afterData: {
            code: plan.code,
            name: plan.name,
            priceMonthly: decimalToNumber(plan.priceMonthly),
            priceYearly: plan.priceYearly !== null ? decimalToNumber(plan.priceYearly) : null,
            currency: plan.currency,
            isActive: plan.isActive,
            entitlements: dto.entitlements ?? [],
          },
          ...auditMeta,
        },
        tx,
      );

      return plan.id;
    });

    return this.getPlanDetail(createdId);
  }

  async updatePlan(
    actorId: string,
    planId: string,
    dto: AdminUpdatePlanDto,
    auditMeta: RequestAuditMeta,
  ): Promise<AdminPlanView> {
    assertUniqueEntitlementKeys(dto.entitlements);

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.plan.findUnique({
        where: { id: planId },
        include: {
          entitlements: {
            orderBy: { key: 'asc' },
            select: { id: true, key: true, limitValue: true, featureEnabled: true },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Plan not found',
        });
      }

      if (existing.code === DEFAULT_PROTECTED_PLAN_CODE && dto.isActive === false) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'The default starter plan cannot be deactivated',
        });
      }

      const updateData: Prisma.PlanUpdateInput = {};
      if (dto.name !== undefined) updateData.name = dto.name.trim();
      if (dto.description !== undefined) {
        updateData.description = dto.description === null ? null : dto.description.trim() || null;
      }
      if (dto.priceMonthly !== undefined) updateData.priceMonthly = dto.priceMonthly;
      if (dto.priceYearly !== undefined) updateData.priceYearly = dto.priceYearly;
      if (dto.currency !== undefined) updateData.currency = dto.currency.toUpperCase();
      if (dto.isActive !== undefined) updateData.isActive = dto.isActive;

      const updated =
        Object.keys(updateData).length > 0
          ? await tx.plan.update({ where: { id: planId }, data: updateData })
          : existing;

      if (dto.entitlements !== undefined) {
        const incomingKeys = new Set(dto.entitlements.map((e) => e.key.trim().toLowerCase()));
        await tx.entitlement.deleteMany({
          where: {
            planId,
            ...(incomingKeys.size > 0 ? { key: { notIn: [...incomingKeys] } } : {}),
          },
        });

        const existingByKey = new Map(existing.entitlements.map((e) => [e.key, e]));
        for (const ent of dto.entitlements) {
          const normalizedKey = ent.key.trim().toLowerCase();
          const current = existingByKey.get(normalizedKey);
          if (current) {
            await tx.entitlement.update({
              where: { id: current.id },
              data: {
                limitValue: ent.limitValue ?? null,
                featureEnabled: ent.featureEnabled,
              },
            });
          } else {
            await tx.entitlement.create({
              data: {
                planId,
                key: normalizedKey,
                limitValue: ent.limitValue ?? null,
                featureEnabled: ent.featureEnabled,
              },
            });
          }
        }
      }

      await this.auditService.record(
        {
          actorId,
          action: 'admin.plan.updated',
          resourceType: 'plan',
          resourceId: planId,
          beforeData: {
            name: existing.name,
            priceMonthly: decimalToNumber(existing.priceMonthly),
            priceYearly:
              existing.priceYearly !== null ? decimalToNumber(existing.priceYearly) : null,
            currency: existing.currency,
            isActive: existing.isActive,
            entitlements: existing.entitlements,
          },
          afterData: {
            name: updated.name,
            priceMonthly: decimalToNumber(updated.priceMonthly),
            priceYearly: updated.priceYearly !== null ? decimalToNumber(updated.priceYearly) : null,
            currency: updated.currency,
            isActive: updated.isActive,
            entitlements: dto.entitlements ?? existing.entitlements,
          },
          ...auditMeta,
        },
        tx,
      );
    });

    return this.getPlanDetail(planId);
  }

  async listSubscriptions(
    query: AdminSubscriptionsQueryDto,
  ): Promise<{ items: AdminSubscriptionView[]; meta: PaginationMeta }> {
    const search = query.search?.trim();
    const where: Prisma.SubscriptionWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.planId ? { planId: query.planId } : {}),
      ...(search
        ? {
            OR: [
              { store: { name: { contains: search, mode: 'insensitive' } } },
              { store: { slug: { contains: search, mode: 'insensitive' } } },
              { plan: { name: { contains: search, mode: 'insensitive' } } },
              { plan: { code: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const allowedSortFields = new Set(['createdAt', 'updatedAt', 'currentPeriodEnd', 'status']);
    const sortField =
      query.sortBy && allowedSortFields.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
    const skip = (query.page - 1) * query.limit;

    const [total, subscriptions] = await Promise.all([
      this.prisma.subscription.count({ where }),
      this.prisma.subscription.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [sortField]: sortDir },
        include: SUBSCRIPTION_INCLUDE,
      }),
    ]);

    return {
      items: subscriptions.map((sub) => mapSubscriptionView(sub)),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getSubscriptionDetail(subscriptionId: string): Promise<AdminSubscriptionView> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
      include: SUBSCRIPTION_INCLUDE,
    });

    if (!subscription) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Subscription not found',
      });
    }

    return mapSubscriptionView(subscription);
  }

  async createSubscription(
    actorId: string,
    dto: AdminCreateSubscriptionDto,
    auditMeta: RequestAuditMeta,
  ): Promise<AdminSubscriptionView> {
    const periodStart = dto.currentPeriodStart ? new Date(dto.currentPeriodStart) : new Date();
    const periodEnd = dto.currentPeriodEnd ? new Date(dto.currentPeriodEnd) : null;
    if (periodEnd && periodEnd.getTime() < periodStart.getTime()) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Subscription period end must not be earlier than period start',
      });
    }

    const createdId = await this.prisma.$transaction(async (tx) => {
      const store = await tx.store.findUnique({ where: { id: dto.storeId } });
      if (!store || store.status === StoreStatus.archived) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Target store not found or is archived',
        });
      }

      const plan = await tx.plan.findUnique({ where: { id: dto.planId } });
      if (!plan) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Target plan not found',
        });
      }
      if (!plan.isActive) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'Cannot assign an inactive plan to a subscription',
        });
      }

      if (LIVE_SUBSCRIPTION_STATUSES.includes(dto.status)) {
        const existingLive = await tx.subscription.findFirst({
          where: {
            storeId: dto.storeId,
            status: { in: LIVE_SUBSCRIPTION_STATUSES },
          },
        });
        if (existingLive) {
          throw new ConflictException({
            code: ERROR_CODES.CONFLICT,
            message:
              'Store already has an active or live subscription; update that subscription instead',
          });
        }
      }

      const created = await tx.subscription.create({
        data: {
          storeId: dto.storeId,
          planId: dto.planId,
          status: dto.status,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: dto.cancelAtPeriodEnd ?? false,
          cancelledAt: dto.status === SubscriptionStatus.cancelled ? new Date() : null,
        },
      });

      await this.auditService.record(
        {
          storeId: dto.storeId,
          actorId,
          action: 'admin.subscription.created',
          resourceType: 'subscription',
          resourceId: created.id,
          beforeData: null,
          afterData: {
            planId: plan.id,
            planCode: plan.code,
            status: created.status,
            currentPeriodStart: created.currentPeriodStart?.toISOString() ?? null,
            currentPeriodEnd: created.currentPeriodEnd?.toISOString() ?? null,
            cancelAtPeriodEnd: created.cancelAtPeriodEnd,
            reason: dto.reason?.trim() || null,
          },
          ...auditMeta,
        },
        tx,
      );

      return created.id;
    });

    return this.getSubscriptionDetail(createdId);
  }

  async updateSubscription(
    actorId: string,
    subscriptionId: string,
    dto: AdminUpdateSubscriptionDto,
    auditMeta: RequestAuditMeta,
  ): Promise<AdminSubscriptionView> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.subscription.findUnique({
        where: { id: subscriptionId },
        include: { plan: { select: { id: true, code: true, name: true } } },
      });

      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Subscription not found',
        });
      }

      let nextPlanCode = existing.plan.code;
      if (dto.planId && dto.planId !== existing.planId) {
        const plan = await tx.plan.findUnique({ where: { id: dto.planId } });
        if (!plan) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Target plan not found',
          });
        }
        if (!plan.isActive) {
          throw new ConflictException({
            code: ERROR_CODES.CONFLICT,
            message: 'Cannot assign an inactive plan to a subscription',
          });
        }
        nextPlanCode = plan.code;
      }

      const nextStatus = dto.status ?? existing.status;
      if (LIVE_SUBSCRIPTION_STATUSES.includes(nextStatus)) {
        const conflictingLive = await tx.subscription.findFirst({
          where: {
            storeId: existing.storeId,
            id: { not: subscriptionId },
            status: { in: LIVE_SUBSCRIPTION_STATUSES },
          },
        });
        if (conflictingLive) {
          throw new ConflictException({
            code: ERROR_CODES.CONFLICT,
            message: 'Another live subscription already exists for this store',
          });
        }
      }

      const nextStart =
        dto.currentPeriodStart !== undefined
          ? dto.currentPeriodStart
            ? new Date(dto.currentPeriodStart)
            : null
          : existing.currentPeriodStart;
      const nextEnd =
        dto.currentPeriodEnd !== undefined
          ? dto.currentPeriodEnd
            ? new Date(dto.currentPeriodEnd)
            : null
          : existing.currentPeriodEnd;

      if (nextStart && nextEnd && nextEnd.getTime() < nextStart.getTime()) {
        throw new BadRequestException({
          code: ERROR_CODES.BAD_REQUEST,
          message: 'Subscription period end must not be earlier than period start',
        });
      }

      let nextCancelledAt = existing.cancelledAt;
      if (
        nextStatus === SubscriptionStatus.cancelled &&
        existing.status !== SubscriptionStatus.cancelled
      ) {
        nextCancelledAt = new Date();
      } else if (
        nextStatus === SubscriptionStatus.active ||
        nextStatus === SubscriptionStatus.pending
      ) {
        nextCancelledAt = null;
      }

      const nextCancelAtPeriodEnd =
        dto.cancelAtPeriodEnd !== undefined ? dto.cancelAtPeriodEnd : existing.cancelAtPeriodEnd;

      const updated = await tx.subscription.update({
        where: { id: subscriptionId },
        data: {
          planId: dto.planId ?? existing.planId,
          status: nextStatus,
          currentPeriodStart: nextStart,
          currentPeriodEnd: nextEnd,
          cancelAtPeriodEnd: nextCancelAtPeriodEnd,
          cancelledAt: nextCancelledAt,
        },
      });

      await this.auditService.record(
        {
          storeId: existing.storeId,
          actorId,
          action: 'admin.subscription.updated',
          resourceType: 'subscription',
          resourceId: subscriptionId,
          beforeData: {
            planId: existing.planId,
            planCode: existing.plan.code,
            status: existing.status,
            currentPeriodStart: existing.currentPeriodStart?.toISOString() ?? null,
            currentPeriodEnd: existing.currentPeriodEnd?.toISOString() ?? null,
            cancelAtPeriodEnd: existing.cancelAtPeriodEnd,
          },
          afterData: {
            planId: updated.planId,
            planCode: nextPlanCode,
            status: updated.status,
            currentPeriodStart: updated.currentPeriodStart?.toISOString() ?? null,
            currentPeriodEnd: updated.currentPeriodEnd?.toISOString() ?? null,
            cancelAtPeriodEnd: updated.cancelAtPeriodEnd,
            reason: dto.reason?.trim() || null,
          },
          ...auditMeta,
        },
        tx,
      );
    });

    return this.getSubscriptionDetail(subscriptionId);
  }
}
