import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InventoryMovementReason, Prisma, StockReservationStatus } from '@prisma/client';
import { createHash } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { isUniqueViolation } from '../catalog/catalog.utils';
import {
  CreateReservationGroupDto,
  CreateReservationItemDto,
  ExpireReservationsDto,
} from './dto/create-reservation-group.dto';
import {
  ExpireReservationsResultDto,
  StockReservationGroupDto,
} from './dto/inventory-response.dto';
import { ListReservationGroupsQueryDto } from './dto/list-reservation-groups-query.dto';
import {
  acquireReservationIdempotencyLock,
  lockInventoryItemsForUpdate,
  lockReservationGroupForUpdate,
  mapReservationGroup,
  RESERVATION_GROUP_INCLUDE,
} from './inventory.mapper';

const DEFAULT_RESERVATION_TTL_SECONDS = 900;
const ALLOWED_GROUP_SORT_FIELDS = new Set(['createdAt', 'updatedAt', 'expiresAt', 'status']);

interface ResolvedReservationItem {
  inventoryItemId: string;
  quantity: number;
}

/**
 * Manages atomic multi-item stock reservation groups, idempotency fingerprinting,
 * pessimistic row locking, and confirmation/release/expiry lifecycle transitions.
 */
@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async createReservationGroup(
    actorId: string,
    storeId: string,
    dto: CreateReservationGroupDto,
    headerIdempotencyKey: string | undefined,
    auditMeta: RequestAuditMeta,
  ): Promise<StockReservationGroupDto> {
    const idempotencyKey = this.resolveIdempotencyKey(dto.idempotencyKey, headerIdempotencyKey);
    const { expiresAt, ttlSpec } = this.resolveExpiry(dto.ttlSeconds, dto.expiresAt);
    if (dto.referenceId && !dto.referenceType) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'referenceType is required when referenceId is specified',
      });
    }
    this.validateRequestedItemsShape(dto.items);

    try {
      return await this.prisma.$transaction(async (tx) => {
        await acquireReservationIdempotencyLock(tx, storeId, idempotencyKey);

        const existingGroup = await tx.stockReservationGroup.findUnique({
          where: { storeId_idempotencyKey: { storeId, idempotencyKey } },
          include: RESERVATION_GROUP_INCLUDE,
        });

        const resolvedItems = await this.resolveRequestedItems(
          tx,
          storeId,
          dto.items,
          Boolean(existingGroup),
        );
        const sortedItems = resolvedItems
          .slice()
          .sort((a, b) => a.inventoryItemId.localeCompare(b.inventoryItemId));

        const requestFingerprint = this.buildRequestFingerprint({
          storeId,
          checkoutSessionId: dto.checkoutSessionId ?? null,
          referenceType: dto.referenceType ?? null,
          referenceId: dto.referenceId ?? null,
          ttlSpec,
          items: sortedItems,
        });

        if (existingGroup) {
          if (existingGroup.requestFingerprint !== requestFingerprint) {
            throw new ConflictException({
              code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
              message: 'Idempotency key has already been used with a different reservation payload',
            });
          }
          return mapReservationGroup(existingGroup);
        }

        if (dto.checkoutSessionId) {
          await this.assertCheckoutSessionAvailable(tx, storeId, dto.checkoutSessionId);
        }

        await lockInventoryItemsForUpdate(
          tx,
          storeId,
          sortedItems.map((item) => item.inventoryItemId),
        );

        // Re-check idempotency after acquiring row locks so concurrent same-key callers that
        // waited on row locks replay or conflict rather than misreporting INSUFFICIENT_STOCK.
        const postLockExistingGroup = await tx.stockReservationGroup.findUnique({
          where: { storeId_idempotencyKey: { storeId, idempotencyKey } },
          include: RESERVATION_GROUP_INCLUDE,
        });
        if (postLockExistingGroup) {
          if (postLockExistingGroup.requestFingerprint !== requestFingerprint) {
            throw new ConflictException({
              code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
              message: 'Idempotency key has already been used with a different reservation payload',
            });
          }
          return mapReservationGroup(postLockExistingGroup);
        }

        const inventoryRows = await tx.inventoryItem.findMany({
          where: {
            storeId,
            id: { in: sortedItems.map((item) => item.inventoryItemId) },
          },
        });
        const inventoryMap = new Map(inventoryRows.map((row) => [row.id, row]));

        for (const requested of sortedItems) {
          const item = inventoryMap.get(requested.inventoryItemId);
          if (!item) {
            throw new NotFoundException({
              code: ERROR_CODES.NOT_FOUND,
              message: 'Inventory item not found in this store',
            });
          }

          if (item.available < requested.quantity) {
            throw new ConflictException({
              code: ERROR_CODES.INSUFFICIENT_STOCK,
              message: `Insufficient available stock for inventory item ${item.id}: requested ${requested.quantity}, available ${item.available}`,
            });
          }
        }

        const createdGroup = await tx.stockReservationGroup.create({
          data: {
            storeId,
            checkoutSessionId: dto.checkoutSessionId ?? null,
            idempotencyKey,
            requestFingerprint,
            referenceType: dto.referenceType ?? null,
            referenceId: dto.referenceId ?? null,
            status: StockReservationStatus.active,
            expiresAt,
          },
        });

        for (const requested of sortedItems) {
          await tx.stockReservation.create({
            data: {
              storeId,
              groupId: createdGroup.id,
              inventoryItemId: requested.inventoryItemId,
              checkoutSessionId: dto.checkoutSessionId ?? null,
              quantity: requested.quantity,
              status: StockReservationStatus.active,
              expiresAt,
            },
          });

          // `available` is intentionally omitted so DB `BEFORE UPDATE` trigger maintains `on_hand - reserved`.
          await tx.inventoryItem.update({
            where: { id: requested.inventoryItemId },
            data: {
              reserved: { increment: requested.quantity },
            },
          });
        }

        const loadedGroup = await tx.stockReservationGroup.findFirst({
          where: { id: createdGroup.id, storeId },
          include: RESERVATION_GROUP_INCLUDE,
        });
        if (!loadedGroup) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Reservation group could not be loaded after creation',
          });
        }

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'inventory_reservation.created',
            resourceType: 'stock_reservation_group',
            resourceId: loadedGroup.id,
            beforeData: null,
            afterData: {
              id: loadedGroup.id,
              status: loadedGroup.status,
              idempotencyKey: loadedGroup.idempotencyKey,
              checkoutSessionId: loadedGroup.checkoutSessionId,
              expiresAt: loadedGroup.expiresAt.toISOString(),
              itemCount: loadedGroup.items.length,
              items: sortedItems,
            },
            ...auditMeta,
          },
          tx,
        );

        return mapReservationGroup(loadedGroup);
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        const replayed = await this.tryHandleUniqueConflict(storeId, idempotencyKey, dto, ttlSpec);
        if (replayed) {
          return replayed;
        }
        throw new ConflictException({
          code: ERROR_CODES.RESOURCE_IN_USE,
          message: 'Checkout session already has an active reservation group',
        });
      }
      throw error;
    }
  }

  async listReservationGroups(
    storeId: string,
    query: ListReservationGroupsQueryDto,
  ): Promise<{ items: StockReservationGroupDto[]; meta: PaginationMeta }> {
    const sortBy =
      query.sortBy && ALLOWED_GROUP_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortOrder = query.sortOrder ?? SortOrder.DESC;

    const where: Prisma.StockReservationGroupWhereInput = {
      storeId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.checkoutSessionId ? { checkoutSessionId: query.checkoutSessionId } : {}),
      ...(query.referenceType ? { referenceType: query.referenceType } : {}),
      ...(query.referenceId ? { referenceId: query.referenceId } : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const [total, rows] = await Promise.all([
      this.prisma.stockReservationGroup.count({ where }),
      this.prisma.stockReservationGroup.findMany({
        where,
        include: RESERVATION_GROUP_INCLUDE,
        orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
        skip,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map(mapReservationGroup),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getReservationGroup(storeId: string, groupId: string): Promise<StockReservationGroupDto> {
    const group = await this.prisma.stockReservationGroup.findFirst({
      where: { id: groupId, storeId },
      include: RESERVATION_GROUP_INCLUDE,
    });
    if (!group) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Reservation group not found in this store',
      });
    }

    return mapReservationGroup(group);
  }

  async confirmReservationGroup(
    actorId: string,
    storeId: string,
    groupId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<StockReservationGroupDto> {
    return this.prisma.$transaction(async (tx) => {
      await lockReservationGroupForUpdate(tx, storeId, groupId);

      const group = await tx.stockReservationGroup.findFirst({
        where: { id: groupId, storeId },
        include: RESERVATION_GROUP_INCLUDE,
      });
      if (!group) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Reservation group not found in this store',
        });
      }

      if (group.status === StockReservationStatus.confirmed) {
        return mapReservationGroup(group);
      }
      if (group.status === StockReservationStatus.released) {
        throw new ConflictException({
          code: ERROR_CODES.INVALID_RESERVATION_STATE,
          message: 'Released reservation group cannot be confirmed',
        });
      }
      if (group.status === StockReservationStatus.expired) {
        throw new ConflictException({
          code: ERROR_CODES.RESERVATION_EXPIRED,
          message: 'Expired reservation group cannot be confirmed',
        });
      }

      const now = new Date();
      if (group.expiresAt.getTime() <= now.getTime()) {
        throw new ConflictException({
          code: ERROR_CODES.RESERVATION_EXPIRED,
          message: 'Reservation group has expired and cannot be confirmed',
        });
      }

      const activeItems = group.items
        .filter((line) => line.status === StockReservationStatus.active)
        .sort((a, b) => a.inventoryItemId.localeCompare(b.inventoryItemId));

      await lockInventoryItemsForUpdate(
        tx,
        storeId,
        activeItems.map((line) => line.inventoryItemId),
      );

      const inventoryRows = await tx.inventoryItem.findMany({
        where: {
          storeId,
          id: { in: activeItems.map((line) => line.inventoryItemId) },
        },
      });
      const inventoryMap = new Map(inventoryRows.map((row) => [row.id, row]));

      for (const line of activeItems) {
        const item = inventoryMap.get(line.inventoryItemId);
        if (!item || item.reserved < line.quantity || item.onHand < line.quantity) {
          throw new ConflictException({
            code: ERROR_CODES.INSUFFICIENT_STOCK,
            message: `Inventory item ${line.inventoryItemId} lacks reserved stock for confirmation`,
          });
        }

        // Decrementing both `onHand` and `reserved` keeps `available = on_hand - reserved` unchanged.
        await tx.inventoryItem.update({
          where: { id: line.inventoryItemId },
          data: {
            onHand: { decrement: line.quantity },
            reserved: { decrement: line.quantity },
          },
        });

        const movementRef = this.resolveConfirmationMovementReference(group);

        await tx.inventoryMovement.create({
          data: {
            storeId,
            inventoryItemId: line.inventoryItemId,
            delta: -line.quantity,
            reason: InventoryMovementReason.sale,
            referenceType: movementRef.referenceType,
            referenceId: movementRef.referenceId,
            note: 'Stock reservation confirmed',
            actorId,
          },
        });
      }

      await tx.stockReservation.updateMany({
        where: { groupId: group.id, status: StockReservationStatus.active },
        data: {
          status: StockReservationStatus.confirmed,
          confirmedAt: now,
        },
      });

      const updatedGroup = await tx.stockReservationGroup.update({
        where: { id: group.id },
        data: {
          status: StockReservationStatus.confirmed,
          confirmedAt: now,
        },
        include: RESERVATION_GROUP_INCLUDE,
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'inventory_reservation.confirmed',
          resourceType: 'stock_reservation_group',
          resourceId: group.id,
          beforeData: { status: group.status },
          afterData: {
            status: updatedGroup.status,
            confirmedAt: now.toISOString(),
            itemCount: activeItems.length,
          },
          ...auditMeta,
        },
        tx,
      );

      return mapReservationGroup(updatedGroup);
    });
  }

  async releaseReservationGroup(
    actorId: string,
    storeId: string,
    groupId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<StockReservationGroupDto> {
    return this.prisma.$transaction(async (tx) => {
      await lockReservationGroupForUpdate(tx, storeId, groupId);

      const group = await tx.stockReservationGroup.findFirst({
        where: { id: groupId, storeId },
        include: RESERVATION_GROUP_INCLUDE,
      });
      if (!group) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Reservation group not found in this store',
        });
      }

      if (group.status === StockReservationStatus.released) {
        return mapReservationGroup(group);
      }
      if (group.status === StockReservationStatus.confirmed) {
        throw new ConflictException({
          code: ERROR_CODES.INVALID_RESERVATION_STATE,
          message: 'Confirmed reservation group cannot be released',
        });
      }
      if (group.status === StockReservationStatus.expired) {
        throw new ConflictException({
          code: ERROR_CODES.INVALID_RESERVATION_STATE,
          message: 'Expired reservation group cannot be released',
        });
      }

      const activeItems = group.items
        .filter((line) => line.status === StockReservationStatus.active)
        .sort((a, b) => a.inventoryItemId.localeCompare(b.inventoryItemId));

      await lockInventoryItemsForUpdate(
        tx,
        storeId,
        activeItems.map((line) => line.inventoryItemId),
      );

      for (const line of activeItems) {
        await tx.inventoryItem.update({
          where: { id: line.inventoryItemId },
          data: {
            reserved: { decrement: line.quantity },
          },
        });
      }

      const now = new Date();
      await tx.stockReservation.updateMany({
        where: { groupId: group.id, status: StockReservationStatus.active },
        data: {
          status: StockReservationStatus.released,
          releasedAt: now,
        },
      });

      const updatedGroup = await tx.stockReservationGroup.update({
        where: { id: group.id },
        data: {
          status: StockReservationStatus.released,
          releasedAt: now,
        },
        include: RESERVATION_GROUP_INCLUDE,
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'inventory_reservation.released',
          resourceType: 'stock_reservation_group',
          resourceId: group.id,
          beforeData: { status: group.status },
          afterData: {
            status: updatedGroup.status,
            releasedAt: now.toISOString(),
            itemCount: activeItems.length,
          },
          ...auditMeta,
        },
        tx,
      );

      return mapReservationGroup(updatedGroup);
    });
  }

  async expireEligibleReservationGroups(
    actorId: string,
    storeId: string,
    dto: ExpireReservationsDto,
    auditMeta: RequestAuditMeta,
  ): Promise<ExpireReservationsResultDto> {
    const limit = dto.limit ?? 50;
    const requestedGroupIds = dto.groupIds ? Array.from(new Set(dto.groupIds)) : undefined;
    return this.executeExpiryBatch(actorId, storeId, limit, requestedGroupIds, auditMeta);
  }

  /**
   * Expires a bounded batch of overdue active reservation groups across all stores.
   * Safe for multi-instance execution via PostgreSQL `FOR UPDATE SKIP LOCKED`.
   */
  async expireExpiredReservationGroupsBatch(
    batchSize: number,
  ): Promise<ExpireReservationsResultDto> {
    const safeBatchSize = Math.max(1, Math.min(500, Math.floor(batchSize)));
    return this.executeExpiryBatch(null, null, safeBatchSize, undefined, {
      ipAddress: null,
      userAgent: 'reservation-expiry-scheduler',
    });
  }

  private async executeExpiryBatch(
    actorId: string | null,
    storeId: string | null,
    limit: number,
    requestedGroupIds: string[] | undefined,
    auditMeta: RequestAuditMeta,
  ): Promise<ExpireReservationsResultDto> {
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const eligibleIds = await this.findAndLockExpirableGroupIds(
        tx,
        storeId,
        now,
        limit,
        requestedGroupIds,
      );

      if (eligibleIds.length === 0) {
        return {
          expiredGroupCount: 0,
          expiredGroupIds: [],
          groups: [],
        };
      }

      const groups = await tx.stockReservationGroup.findMany({
        where: {
          ...(storeId ? { storeId } : {}),
          id: { in: eligibleIds },
          status: StockReservationStatus.active,
          expiresAt: { lte: now },
        },
        include: RESERVATION_GROUP_INCLUDE,
        orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
      });

      if (groups.length === 0) {
        return {
          expiredGroupCount: 0,
          expiredGroupIds: [],
          groups: [],
        };
      }

      const releaseByItem = new Map<string, number>();
      for (const group of groups) {
        for (const line of group.items) {
          if (line.status === StockReservationStatus.active) {
            releaseByItem.set(
              line.inventoryItemId,
              (releaseByItem.get(line.inventoryItemId) ?? 0) + line.quantity,
            );
          }
        }
      }

      const sortedItemIds = Array.from(releaseByItem.keys()).sort();
      await lockInventoryItemsForUpdate(tx, storeId, sortedItemIds);

      for (const itemId of sortedItemIds) {
        const releaseQty = releaseByItem.get(itemId) ?? 0;
        if (releaseQty > 0) {
          await tx.inventoryItem.update({
            where: { id: itemId },
            data: {
              reserved: { decrement: releaseQty },
            },
          });
        }
      }

      const groupIdsToExpire = groups.map((group) => group.id);
      await tx.stockReservation.updateMany({
        where: {
          groupId: { in: groupIdsToExpire },
          status: StockReservationStatus.active,
        },
        data: { status: StockReservationStatus.expired },
      });

      await tx.stockReservationGroup.updateMany({
        where: {
          id: { in: groupIdsToExpire },
          status: StockReservationStatus.active,
        },
        data: { status: StockReservationStatus.expired },
      });

      const updatedGroups = await tx.stockReservationGroup.findMany({
        where: {
          ...(storeId ? { storeId } : {}),
          id: { in: groupIdsToExpire },
        },
        include: RESERVATION_GROUP_INCLUDE,
        orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
      });

      for (const expired of updatedGroups) {
        await this.auditService.record(
          {
            storeId: expired.storeId,
            actorId,
            action: 'inventory_reservation.expired',
            resourceType: 'stock_reservation_group',
            resourceId: expired.id,
            beforeData: { status: StockReservationStatus.active },
            afterData: {
              status: StockReservationStatus.expired,
              expiresAt: expired.expiresAt.toISOString(),
              automated: actorId === null,
            },
            ...auditMeta,
          },
          tx,
        );
      }

      return {
        expiredGroupCount: updatedGroups.length,
        expiredGroupIds: updatedGroups.map((g) => g.id),
        groups: updatedGroups.map(mapReservationGroup),
      };
    });
  }

  private resolveConfirmationMovementReference(group: {
    id: string;
    checkoutSessionId: string | null;
    referenceType: string | null;
    referenceId: string | null;
  }): { referenceType: string; referenceId: string } {
    if (group.referenceType && group.referenceId) {
      return { referenceType: group.referenceType, referenceId: group.referenceId };
    }
    if (group.checkoutSessionId) {
      return { referenceType: 'checkout_session', referenceId: group.checkoutSessionId };
    }
    return { referenceType: 'stock_reservation_group', referenceId: group.id };
  }

  private resolveIdempotencyKey(bodyKey?: string, headerKey?: string): string {
    const trimmedBody = bodyKey?.trim() ?? '';
    const trimmedHeader = headerKey?.trim() ?? '';

    if (trimmedBody && trimmedHeader && trimmedBody !== trimmedHeader) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Idempotency-Key header does not match body idempotencyKey',
      });
    }

    const resolved = trimmedBody || trimmedHeader;
    if (!resolved) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'idempotencyKey is required via body or Idempotency-Key header',
      });
    }
    if (resolved.length > 128) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'idempotencyKey must not exceed 128 characters',
      });
    }

    return resolved;
  }

  private resolveExpiry(
    ttlSeconds?: number,
    explicitExpiresAt?: string,
  ): { expiresAt: Date; ttlSpec: string } {
    if (ttlSeconds !== undefined && explicitExpiresAt !== undefined) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Provide either ttlSeconds or expiresAt, not both',
      });
    }

    const now = Date.now();
    if (explicitExpiresAt !== undefined) {
      const parsed = new Date(explicitExpiresAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= now) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'expiresAt must be a valid future ISO-8601 timestamp',
        });
      }
      return { expiresAt: parsed, ttlSpec: `at:${parsed.toISOString()}` };
    }

    const ttl = ttlSeconds ?? DEFAULT_RESERVATION_TTL_SECONDS;
    return {
      expiresAt: new Date(now + ttl * 1000),
      ttlSpec: `ttl:${ttl}`,
    };
  }

  private validateRequestedItemsShape(items: CreateReservationItemDto[]): void {
    const seenInventoryIds = new Set<string>();
    const seenVariantIds = new Set<string>();

    for (const item of items) {
      if (!item.inventoryItemId && !item.variantId) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Each reservation item must specify either inventoryItemId or variantId',
        });
      }
      if (item.inventoryItemId) {
        if (seenInventoryIds.has(item.inventoryItemId)) {
          throw new BadRequestException({
            code: ERROR_CODES.VALIDATION_ERROR,
            message: `Duplicate inventoryItemId "${item.inventoryItemId}" in reservation request`,
          });
        }
        seenInventoryIds.add(item.inventoryItemId);
      }
      if (item.variantId) {
        if (seenVariantIds.has(item.variantId)) {
          throw new BadRequestException({
            code: ERROR_CODES.VALIDATION_ERROR,
            message: `Duplicate variantId "${item.variantId}" in reservation request`,
          });
        }
        seenVariantIds.add(item.variantId);
      }
    }
  }

  private async resolveRequestedItems(
    tx: Prisma.TransactionClient,
    storeId: string,
    items: CreateReservationItemDto[],
    existingGroupFound: boolean,
  ): Promise<ResolvedReservationItem[]> {
    const requestedInventoryIds = items
      .map((i) => i.inventoryItemId)
      .filter((id): id is string => Boolean(id));
    const requestedVariantIds = items
      .map((i) => i.variantId)
      .filter((id): id is string => Boolean(id));

    const candidates = await tx.inventoryItem.findMany({
      where: {
        storeId,
        OR: [
          ...(requestedInventoryIds.length > 0 ? [{ id: { in: requestedInventoryIds } }] : []),
          ...(requestedVariantIds.length > 0 ? [{ variantId: { in: requestedVariantIds } }] : []),
        ],
      },
      select: { id: true, variantId: true },
    });

    const byId = new Map(candidates.map((row) => [row.id, row]));
    const byVariantId = new Map(candidates.map((row) => [row.variantId, row]));

    const resolved: ResolvedReservationItem[] = [];
    const seenResolvedIds = new Set<string>();

    for (const reqItem of items) {
      const fromId = reqItem.inventoryItemId ? byId.get(reqItem.inventoryItemId) : undefined;
      const fromVariant = reqItem.variantId ? byVariantId.get(reqItem.variantId) : undefined;

      if (reqItem.inventoryItemId && reqItem.variantId) {
        if (!fromId || !fromVariant || fromId.id !== fromVariant.id) {
          if (existingGroupFound) {
            throw new ConflictException({
              code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
              message: 'Idempotency key has already been used with a different reservation payload',
            });
          }
          throw new BadRequestException({
            code: ERROR_CODES.VALIDATION_ERROR,
            message: 'inventoryItemId and variantId do not refer to the same store inventory item',
          });
        }
      }

      const target = fromId ?? fromVariant;
      if (!target) {
        if (existingGroupFound) {
          throw new ConflictException({
            code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
            message: 'Idempotency key has already been used with a different reservation payload',
          });
        }
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'One or more requested inventory items or variants were not found in this store',
        });
      }

      if (seenResolvedIds.has(target.id)) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Reservation request contains duplicate references to the same inventory item',
        });
      }
      seenResolvedIds.add(target.id);

      resolved.push({
        inventoryItemId: target.id,
        quantity: reqItem.quantity,
      });
    }

    return resolved;
  }

  private buildRequestFingerprint(payload: {
    storeId: string;
    checkoutSessionId: string | null;
    referenceType: string | null;
    referenceId: string | null;
    ttlSpec: string;
    items: ResolvedReservationItem[];
  }): string {
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  private async assertCheckoutSessionAvailable(
    tx: Prisma.TransactionClient,
    storeId: string,
    checkoutSessionId: string,
  ): Promise<void> {
    const session = await tx.checkoutSession.findFirst({
      where: { id: checkoutSessionId, storeId },
      select: { id: true },
    });
    if (!session) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Checkout session not found in this store',
      });
    }

    const activeForCheckout = await tx.stockReservationGroup.findFirst({
      where: {
        checkoutSessionId,
        status: StockReservationStatus.active,
      },
      select: { id: true },
    });
    if (activeForCheckout) {
      throw new ConflictException({
        code: ERROR_CODES.RESOURCE_IN_USE,
        message: 'Checkout session already has an active reservation group',
      });
    }
  }

  private async tryHandleUniqueConflict(
    storeId: string,
    idempotencyKey: string,
    dto: CreateReservationGroupDto,
    ttlSpec: string,
  ): Promise<StockReservationGroupDto | null> {
    const existingGroup = await this.prisma.stockReservationGroup.findUnique({
      where: { storeId_idempotencyKey: { storeId, idempotencyKey } },
      include: RESERVATION_GROUP_INCLUDE,
    });
    if (!existingGroup) {
      return null;
    }

    const resolvedItems = await this.resolveRequestedItems(this.prisma, storeId, dto.items, true);
    const sortedItems = resolvedItems
      .slice()
      .sort((a, b) => a.inventoryItemId.localeCompare(b.inventoryItemId));

    const requestFingerprint = this.buildRequestFingerprint({
      storeId,
      checkoutSessionId: dto.checkoutSessionId ?? null,
      referenceType: dto.referenceType ?? null,
      referenceId: dto.referenceId ?? null,
      ttlSpec,
      items: sortedItems,
    });

    if (existingGroup.requestFingerprint !== requestFingerprint) {
      throw new ConflictException({
        code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
        message: 'Idempotency key has already been used with a different reservation payload',
      });
    }

    return mapReservationGroup(existingGroup);
  }

  private async findAndLockExpirableGroupIds(
    tx: Prisma.TransactionClient,
    storeId: string | null,
    now: Date,
    limit: number,
    groupIds?: string[],
  ): Promise<string[]> {
    const rawClient = tx as unknown as {
      $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
    };

    if (typeof rawClient.$queryRaw === 'function') {
      let lockedRows: unknown;
      if (storeId) {
        lockedRows = groupIds?.length
          ? await rawClient.$queryRaw`SELECT id FROM public.stock_reservation_groups WHERE store_id = ${storeId}::uuid AND status = 'active'::public.stock_reservation_status AND expires_at <= ${now} AND id = ANY(${groupIds}::uuid[]) ORDER BY expires_at ASC LIMIT ${limit} FOR UPDATE SKIP LOCKED`
          : await rawClient.$queryRaw`SELECT id FROM public.stock_reservation_groups WHERE store_id = ${storeId}::uuid AND status = 'active'::public.stock_reservation_status AND expires_at <= ${now} ORDER BY expires_at ASC LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
      } else {
        lockedRows =
          await rawClient.$queryRaw`SELECT id FROM public.stock_reservation_groups WHERE status = 'active'::public.stock_reservation_status AND expires_at <= ${now} ORDER BY expires_at ASC LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
      }

      if (Array.isArray(lockedRows)) {
        return lockedRows
          .map((r) => (typeof r === 'object' && r !== null ? (r as { id?: unknown }).id : null))
          .filter((id): id is string => typeof id === 'string');
      }
    }

    const rows = await tx.stockReservationGroup.findMany({
      where: {
        ...(storeId ? { storeId } : {}),
        status: StockReservationStatus.active,
        expiresAt: { lte: now },
        ...(groupIds?.length ? { id: { in: groupIds } } : {}),
      },
      orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }
}
