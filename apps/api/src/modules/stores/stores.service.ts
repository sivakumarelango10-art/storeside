import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MemberStatus, Prisma, StoreRole, StoreStatus, SubscriptionStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { resolveEffectivePermissions, STORE_PERMISSIONS } from '../../common/constants/permissions';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { StoreMembershipContext } from '../../common/interfaces/authenticated-user.interface';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateStoreDto, RESERVED_STORE_SLUGS } from './dto/create-store.dto';
import { ListStoresQueryDto } from './dto/list-stores-query.dto';
import { StoreSubscriptionSummaryDto, StoreSummaryDto } from './dto/store-response.dto';
import { UpdateStoreDto } from './dto/update-store.dto';

const DEFAULT_PLAN_CODE = 'starter';
const ALLOWED_SORT_FIELDS = new Set(['createdAt', 'updatedAt', 'name']);

function assertValidTimezone(timezone: string): void {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
  } catch {
    throw new BadRequestException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Request validation failed',
      details: [{ field: 'timezone', issue: `Invalid IANA timezone: ${timezone}` }],
    });
  }
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2002'
  );
}

function mapSubscriptionSummary(
  subscription: {
    id: string;
    status: SubscriptionStatus;
    plan: {
      code: string;
      name: string;
      entitlements: Array<{ key: string; limitValue: number | null; featureEnabled: boolean }>;
    };
  } | null,
): StoreSubscriptionSummaryDto | null {
  if (!subscription) {
    return null;
  }

  return {
    id: subscription.id,
    status: subscription.status,
    planCode: subscription.plan.code,
    planName: subscription.plan.name,
    entitlements: subscription.plan.entitlements.map((e) => ({
      key: e.key,
      limitValue: e.limitValue,
      featureEnabled: e.featureEnabled,
    })),
  };
}

/**
 * Manages multi-tenant seller stores, atomic onboarding, and store metadata updates.
 */
@Injectable()
export class StoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Atomically creates a store, assigns the authenticated creator as active `owner`,
   * provisions the default Starter subscription, and writes an audit log entry.
   */
  async createStore(
    actorId: string,
    dto: CreateStoreDto,
    auditMeta: RequestAuditMeta,
  ): Promise<StoreSummaryDto> {
    if (RESERVED_STORE_SLUGS.has(dto.slug)) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [{ field: 'slug', issue: `The slug "${dto.slug}" is reserved` }],
      });
    }

    const timezone = dto.timezone ?? 'UTC';
    assertValidTimezone(timezone);
    const defaultCurrency = dto.defaultCurrency ?? 'INR';

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existingSlug = await tx.store.findUnique({
          where: { slug: dto.slug },
          select: { id: true },
        });
        if (existingSlug) {
          throw new ConflictException({
            code: ERROR_CODES.SLUG_TAKEN,
            message: 'Store slug is already in use',
          });
        }

        const starterPlan = await tx.plan.findFirst({
          where: { code: DEFAULT_PLAN_CODE, isActive: true },
          include: {
            entitlements: {
              select: { key: true, limitValue: true, featureEnabled: true },
              orderBy: { key: 'asc' },
            },
          },
        });

        if (!starterPlan) {
          throw new ServiceUnavailableException({
            code: ERROR_CODES.SERVICE_UNAVAILABLE,
            message: 'Default Starter plan is not configured in the database',
          });
        }

        const now = new Date();
        const store = await tx.store.create({
          data: {
            ownerId: actorId,
            name: dto.name,
            slug: dto.slug,
            description: dto.description ?? null,
            logoUrl: dto.logoUrl ?? null,
            status: StoreStatus.active,
            defaultCurrency,
            timezone,
            settings: (dto.settings ?? {}) as Prisma.InputJsonValue,
          },
        });

        await tx.storeMember.create({
          data: {
            storeId: store.id,
            userId: actorId,
            role: StoreRole.owner,
            permissions: [STORE_PERMISSIONS.ALL] as Prisma.InputJsonValue,
            status: MemberStatus.active,
            joinedAt: now,
          },
        });

        const subscription = await tx.subscription.create({
          data: {
            storeId: store.id,
            planId: starterPlan.id,
            status: SubscriptionStatus.active,
            currentPeriodStart: now,
          },
        });

        await this.auditService.record(
          {
            storeId: store.id,
            actorId,
            action: 'store.created',
            resourceType: 'store',
            resourceId: store.id,
            afterData: {
              name: store.name,
              slug: store.slug,
              status: store.status,
              defaultCurrency: store.defaultCurrency,
              timezone: store.timezone,
              planCode: starterPlan.code,
            },
            ...auditMeta,
          },
          tx,
        );

        return {
          id: store.id,
          ownerId: store.ownerId,
          name: store.name,
          slug: store.slug,
          description: store.description,
          logoUrl: store.logoUrl,
          status: store.status,
          defaultCurrency: store.defaultCurrency,
          timezone: store.timezone,
          settings: (store.settings ?? {}) as Record<string, unknown>,
          myRole: StoreRole.owner,
          myPermissions: [STORE_PERMISSIONS.ALL],
          subscription: mapSubscriptionSummary({
            id: subscription.id,
            status: subscription.status,
            plan: {
              code: starterPlan.code,
              name: starterPlan.name,
              entitlements: starterPlan.entitlements,
            },
          }),
          createdAt: store.createdAt,
          updatedAt: store.updatedAt,
        };
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SLUG_TAKEN,
          message: 'Store slug is already in use',
        });
      }
      throw error;
    }
  }

  /**
   * Lists non-archived stores where the authenticated user holds an active membership.
   */
  async listUserStores(
    actorId: string,
    query: ListStoresQueryDto,
  ): Promise<{ items: StoreSummaryDto[]; meta: PaginationMeta }> {
    const memberFilter: Prisma.StoreMemberWhereInput = {
      userId: actorId,
      status: MemberStatus.active,
      ...(query.role ? { role: query.role } : {}),
    };

    const where: Prisma.StoreWhereInput = {
      status: query.status ? query.status : { not: StoreStatus.archived },
      members: { some: memberFilter },
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const sortField =
      query.sortBy && ALLOWED_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
    const skip = (query.page - 1) * query.limit;

    const [total, stores] = await Promise.all([
      this.prisma.store.count({ where }),
      this.prisma.store.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [sortField]: sortDir },
        include: {
          members: {
            where: { userId: actorId, status: MemberStatus.active },
            take: 1,
            select: { role: true, permissions: true },
          },
          subscriptions: {
            where: {
              status: {
                in: [
                  SubscriptionStatus.active,
                  SubscriptionStatus.past_due,
                  SubscriptionStatus.pending,
                ],
              },
            },
            take: 1,
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              status: true,
              plan: {
                select: {
                  code: true,
                  name: true,
                  entitlements: {
                    select: { key: true, limitValue: true, featureEnabled: true },
                    orderBy: { key: 'asc' },
                  },
                },
              },
            },
          },
        },
      }),
    ]);

    const items: StoreSummaryDto[] = stores.map((store) => {
      const membership = store.members[0];
      const role = membership?.role ?? StoreRole.staff;
      return {
        id: store.id,
        ownerId: store.ownerId,
        name: store.name,
        slug: store.slug,
        description: store.description,
        logoUrl: store.logoUrl,
        status: store.status,
        defaultCurrency: store.defaultCurrency,
        timezone: store.timezone,
        settings: (store.settings ?? {}) as Record<string, unknown>,
        myRole: role,
        myPermissions: resolveEffectivePermissions(role, membership?.permissions),
        subscription: mapSubscriptionSummary(store.subscriptions[0] ?? null),
        createdAt: store.createdAt,
        updatedAt: store.updatedAt,
      };
    });

    return {
      items,
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  /**
   * Returns a single store scoped to the caller's verified `StoreMembershipContext`.
   */
  async getStore(membership: StoreMembershipContext): Promise<StoreSummaryDto> {
    const store = await this.prisma.store.findUnique({
      where: { id: membership.storeId },
      include: {
        subscriptions: {
          where: {
            status: {
              in: [
                SubscriptionStatus.active,
                SubscriptionStatus.past_due,
                SubscriptionStatus.pending,
              ],
            },
          },
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            status: true,
            plan: {
              select: {
                code: true,
                name: true,
                entitlements: {
                  select: { key: true, limitValue: true, featureEnabled: true },
                  orderBy: { key: 'asc' },
                },
              },
            },
          },
        },
      },
    });

    if (!store || store.status === StoreStatus.archived) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Store not found',
      });
    }

    return {
      id: store.id,
      ownerId: store.ownerId,
      name: store.name,
      slug: store.slug,
      description: store.description,
      logoUrl: store.logoUrl,
      status: store.status,
      defaultCurrency: store.defaultCurrency,
      timezone: store.timezone,
      settings: (store.settings ?? {}) as Record<string, unknown>,
      myRole: membership.role,
      myPermissions: membership.permissions,
      subscription: mapSubscriptionSummary(store.subscriptions[0] ?? null),
      createdAt: store.createdAt,
      updatedAt: store.updatedAt,
    };
  }

  /**
   * Updates mutable store settings inside a transaction and records an immutable audit log.
   */
  async updateStore(
    actorId: string,
    membership: StoreMembershipContext,
    dto: UpdateStoreDto,
    auditMeta: RequestAuditMeta,
  ): Promise<StoreSummaryDto> {
    if (dto.timezone !== undefined) {
      assertValidTimezone(dto.timezone);
    }

    const updatedId = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.store.findUnique({
        where: { id: membership.storeId },
      });
      if (!existing || existing.status === StoreStatus.archived) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Store not found',
        });
      }

      const data: Prisma.StoreUpdateInput = {};
      if (dto.name !== undefined) data.name = dto.name;
      if (dto.description !== undefined) data.description = dto.description;
      if (dto.logoUrl !== undefined) data.logoUrl = dto.logoUrl;
      if (dto.defaultCurrency !== undefined) data.defaultCurrency = dto.defaultCurrency;
      if (dto.timezone !== undefined) data.timezone = dto.timezone;
      if (dto.settings !== undefined) data.settings = dto.settings as Prisma.InputJsonValue;

      if (Object.keys(data).length > 0) {
        const updated = await tx.store.update({
          where: { id: membership.storeId },
          data,
        });

        await this.auditService.record(
          {
            storeId: updated.id,
            actorId,
            action: 'store.updated',
            resourceType: 'store',
            resourceId: updated.id,
            beforeData: {
              name: existing.name,
              description: existing.description,
              logoUrl: existing.logoUrl,
              defaultCurrency: existing.defaultCurrency,
              timezone: existing.timezone,
              settings: existing.settings,
            },
            afterData: {
              name: updated.name,
              description: updated.description,
              logoUrl: updated.logoUrl,
              defaultCurrency: updated.defaultCurrency,
              timezone: updated.timezone,
              settings: updated.settings,
            },
            ...auditMeta,
          },
          tx,
        );
      }

      return existing.id;
    });

    return this.getStore({ ...membership, storeId: updatedId });
  }
}
