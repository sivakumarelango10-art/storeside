import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InventoryMovementReason, Prisma } from '@prisma/client';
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
import { AdjustInventoryDto, InventoryAdjustmentOperation } from './dto/adjust-inventory.dto';
import { InitializeInventoryDto } from './dto/initialize-inventory.dto';
import {
  InventoryAdjustmentResultDto,
  InventoryItemDto,
  InventoryMovementDto,
} from './dto/inventory-response.dto';
import { ListInventoryQueryDto } from './dto/list-inventory-query.dto';
import { ListMovementsQueryDto } from './dto/list-movements-query.dto';
import { UpdateInventorySettingsDto } from './dto/update-inventory-settings.dto';
import {
  INVENTORY_VARIANT_INCLUDE,
  lockInventoryItemsForUpdate,
  mapInventoryItem,
  mapInventoryMovement,
  toInventoryAuditSnapshot,
} from './inventory.mapper';

const ALLOWED_INVENTORY_SORT_FIELDS = new Set([
  'createdAt',
  'updatedAt',
  'onHand',
  'reserved',
  'available',
  'lowStockThreshold',
]);

const ALLOWED_MOVEMENT_SORT_FIELDS = new Set(['createdAt', 'delta', 'reason']);

/**
 * Manages store-scoped inventory initialization, queries, physical stock adjustments, and movement history.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async initializeVariantInventory(
    actorId: string,
    storeId: string,
    variantId: string,
    dto: InitializeInventoryDto,
    auditMeta: RequestAuditMeta,
  ): Promise<InventoryItemDto> {
    const onHand = dto.onHand ?? 0;
    const trackInventory = dto.trackInventory ?? true;
    const lowStockThreshold = dto.lowStockThreshold ?? 5;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const variant = await tx.productVariant.findFirst({
          where: {
            id: variantId,
            storeId,
            product: { deletedAt: null },
          },
          select: { id: true },
        });
        if (!variant) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Product variant not found in this store',
          });
        }

        const existing = await tx.inventoryItem.findFirst({
          where: { variantId },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictException({
            code: ERROR_CODES.INVENTORY_ALREADY_INITIALIZED,
            message: 'Inventory has already been initialized for this variant',
          });
        }

        // `available` is intentionally omitted so DB `DEFAULT 0` + `BEFORE INSERT` trigger own it.
        const created = await tx.inventoryItem.create({
          data: {
            storeId,
            variantId,
            onHand,
            reserved: 0,
            trackInventory,
            lowStockThreshold,
          },
          include: INVENTORY_VARIANT_INCLUDE,
        });

        let movementId: string | null = null;
        if (onHand > 0) {
          const movement = await tx.inventoryMovement.create({
            data: {
              storeId,
              inventoryItemId: created.id,
              delta: onHand,
              reason: InventoryMovementReason.initial,
              referenceType: 'inventory_initialization',
              referenceId: created.id,
              note: dto.note ?? 'Initial inventory setup',
              actorId,
            },
          });
          movementId = movement.id;
        }

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'inventory_item.initialized',
            resourceType: 'inventory_item',
            resourceId: created.id,
            beforeData: null,
            afterData: {
              ...toInventoryAuditSnapshot(created),
              ...(movementId ? { movementId } : {}),
            },
            ...auditMeta,
          },
          tx,
        );

        return mapInventoryItem(created);
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: ERROR_CODES.INVENTORY_ALREADY_INITIALIZED,
          message: 'Inventory has already been initialized for this variant',
        });
      }
      throw error;
    }
  }

  async listInventory(
    storeId: string,
    query: ListInventoryQueryDto,
  ): Promise<{ items: InventoryItemDto[]; meta: PaginationMeta }> {
    const sortBy =
      query.sortBy && ALLOWED_INVENTORY_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortOrder = query.sortOrder ?? SortOrder.DESC;

    const variantFilter: Prisma.ProductVariantWhereInput = {};
    if (query.productId) {
      variantFilter.productId = query.productId;
    }

    const andFilters: Prisma.InventoryItemWhereInput[] = [{ storeId }];

    if (query.variantId) {
      andFilters.push({ variantId: query.variantId });
    }
    if (query.productId) {
      andFilters.push({ variant: variantFilter });
    }
    if (query.trackInventory !== undefined) {
      andFilters.push({ trackInventory: query.trackInventory });
    }
    if (query.outOfStockOnly) {
      andFilters.push({ trackInventory: true, available: { lte: 0 } });
    }
    if (query.lowStockOnly) {
      andFilters.push({ trackInventory: true });
      const thresholdField = this.prisma.inventoryItem?.fields?.lowStockThreshold;
      if (thresholdField) {
        andFilters.push({ available: { lte: thresholdField } });
      }
    }
    if (query.search) {
      andFilters.push({
        variant: {
          OR: [
            { sku: { contains: query.search, mode: 'insensitive' } },
            { title: { contains: query.search, mode: 'insensitive' } },
            { product: { title: { contains: query.search, mode: 'insensitive' } } },
          ],
        },
      });
    }

    const where: Prisma.InventoryItemWhereInput = { AND: andFilters };
    const skip = (query.page - 1) * query.limit;

    const [total, rows] = await Promise.all([
      this.prisma.inventoryItem.count({ where }),
      this.prisma.inventoryItem.findMany({
        where,
        include: INVENTORY_VARIANT_INCLUDE,
        orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
        skip,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map(mapInventoryItem),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getInventoryItemById(storeId: string, inventoryItemId: string): Promise<InventoryItemDto> {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id: inventoryItemId, storeId },
      include: INVENTORY_VARIANT_INCLUDE,
    });
    if (!item) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Inventory item not found in this store',
      });
    }

    return mapInventoryItem(item);
  }

  async getVariantInventory(storeId: string, variantId: string): Promise<InventoryItemDto> {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { variantId, storeId },
      include: INVENTORY_VARIANT_INCLUDE,
    });
    if (!item) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Inventory item not found for this variant in this store',
      });
    }

    return mapInventoryItem(item);
  }

  async adjustInventory(
    actorId: string,
    storeId: string,
    inventoryItemId: string,
    dto: AdjustInventoryDto,
    auditMeta: RequestAuditMeta,
  ): Promise<InventoryAdjustmentResultDto> {
    if (dto.operation === InventoryAdjustmentOperation.set && dto.quantity !== undefined) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'quantity must not be provided when operation is "set"',
      });
    }
    if (dto.operation !== InventoryAdjustmentOperation.set && dto.targetOnHand !== undefined) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: `targetOnHand is only permitted when operation is "set"`,
      });
    }
    if (dto.referenceId && !dto.referenceType) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'referenceType is required when referenceId is specified',
      });
    }
    const reason = this.resolveAdjustmentReason(dto.operation, dto.reason);

    return this.prisma.$transaction(async (tx) => {
      await lockInventoryItemsForUpdate(tx, storeId, [inventoryItemId]);

      const current = await tx.inventoryItem.findFirst({
        where: { id: inventoryItemId, storeId },
      });
      if (!current) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Inventory item not found in this store',
        });
      }

      const delta = this.computePhysicalDelta(dto, current.onHand);
      if (delta === 0) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Adjustment must result in a non-zero change to on-hand stock',
        });
      }

      const nextOnHand = current.onHand + delta;
      if (nextOnHand < 0) {
        throw new ConflictException({
          code: ERROR_CODES.INSUFFICIENT_STOCK,
          message: 'On-hand stock cannot be reduced below zero',
        });
      }
      if (nextOnHand < current.reserved) {
        throw new ConflictException({
          code: ERROR_CODES.INSUFFICIENT_STOCK,
          message: 'On-hand stock cannot be reduced below reserved quantity',
        });
      }

      // `available` is omitted so Postgres `BEFORE UPDATE` trigger computes `on_hand - reserved`.
      const updated = await tx.inventoryItem.update({
        where: { id: current.id },
        data: { onHand: nextOnHand },
        include: INVENTORY_VARIANT_INCLUDE,
      });

      const movement = await tx.inventoryMovement.create({
        data: {
          storeId,
          inventoryItemId: current.id,
          delta,
          reason,
          referenceType: dto.referenceType ?? null,
          referenceId: dto.referenceId ?? null,
          note: dto.note ?? null,
          actorId,
        },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action:
            reason === InventoryMovementReason.restock
              ? 'inventory_item.restocked'
              : 'inventory_item.adjusted',
          resourceType: 'inventory_item',
          resourceId: current.id,
          beforeData: toInventoryAuditSnapshot(current),
          afterData: {
            ...toInventoryAuditSnapshot(updated),
            operation: dto.operation,
            reason,
            delta,
            movementId: movement.id,
          },
          ...auditMeta,
        },
        tx,
      );

      return {
        inventory: mapInventoryItem(updated),
        movement: mapInventoryMovement(movement),
      };
    });
  }

  async updateInventorySettings(
    actorId: string,
    storeId: string,
    inventoryItemId: string,
    dto: UpdateInventorySettingsDto,
    auditMeta: RequestAuditMeta,
  ): Promise<InventoryItemDto> {
    if (dto.trackInventory === undefined && dto.lowStockThreshold === undefined) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'At least one setting (trackInventory or lowStockThreshold) must be provided',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.inventoryItem.findFirst({
        where: { id: inventoryItemId, storeId },
      });
      if (!current) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Inventory item not found in this store',
        });
      }

      const updated = await tx.inventoryItem.update({
        where: { id: current.id },
        data: {
          ...(dto.trackInventory !== undefined ? { trackInventory: dto.trackInventory } : {}),
          ...(dto.lowStockThreshold !== undefined
            ? { lowStockThreshold: dto.lowStockThreshold }
            : {}),
        },
        include: INVENTORY_VARIANT_INCLUDE,
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'inventory_item.settings_updated',
          resourceType: 'inventory_item',
          resourceId: current.id,
          beforeData: toInventoryAuditSnapshot(current),
          afterData: toInventoryAuditSnapshot(updated),
          ...auditMeta,
        },
        tx,
      );

      return mapInventoryItem(updated);
    });
  }

  async listMovements(
    storeId: string,
    inventoryItemId: string,
    query: ListMovementsQueryDto,
  ): Promise<{ items: InventoryMovementDto[]; meta: PaginationMeta }> {
    const existing = await this.prisma.inventoryItem.findFirst({
      where: { id: inventoryItemId, storeId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Inventory item not found in this store',
      });
    }

    const fromDate = query.from ? new Date(query.from) : undefined;
    const toDate = query.to ? new Date(query.to) : undefined;
    if (
      (fromDate && Number.isNaN(fromDate.getTime())) ||
      (toDate && Number.isNaN(toDate.getTime()))
    ) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: '`from` and `to` must be valid ISO-8601 timestamps',
      });
    }
    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: '`from` timestamp must be before or equal to `to` timestamp',
      });
    }

    const sortBy =
      query.sortBy && ALLOWED_MOVEMENT_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortOrder = query.sortOrder ?? SortOrder.DESC;

    const where: Prisma.InventoryMovementWhereInput = {
      storeId,
      inventoryItemId,
      ...(query.reason ? { reason: query.reason } : {}),
      ...(query.referenceType ? { referenceType: query.referenceType } : {}),
      ...(query.referenceId ? { referenceId: query.referenceId } : {}),
      ...(fromDate || toDate
        ? {
            createdAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const [total, rows] = await Promise.all([
      this.prisma.inventoryMovement.count({ where }),
      this.prisma.inventoryMovement.findMany({
        where,
        orderBy: [{ [sortBy]: sortOrder }, { id: 'desc' }],
        skip,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map(mapInventoryMovement),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  private resolveAdjustmentReason(
    operation: InventoryAdjustmentOperation,
    requestedReason?: InventoryMovementReason,
  ): InventoryMovementReason {
    if (operation === InventoryAdjustmentOperation.restock) {
      if (requestedReason && requestedReason !== InventoryMovementReason.restock) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Restock operations require reason "restock"',
        });
      }
      return InventoryMovementReason.restock;
    }

    if (operation === InventoryAdjustmentOperation.increase) {
      const reason = requestedReason ?? InventoryMovementReason.adjustment;
      if (
        reason !== InventoryMovementReason.adjustment &&
        reason !== InventoryMovementReason.return &&
        reason !== InventoryMovementReason.restock
      ) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Increase adjustments permit reason "adjustment", "return", or "restock"',
        });
      }
      return reason;
    }

    // `decrease` and `set` only accept `adjustment` on this endpoint.
    if (requestedReason && requestedReason !== InventoryMovementReason.adjustment) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: `Operation "${operation}" only permits reason "adjustment"`,
      });
    }
    return InventoryMovementReason.adjustment;
  }

  private computePhysicalDelta(dto: AdjustInventoryDto, currentOnHand: number): number {
    switch (dto.operation) {
      case InventoryAdjustmentOperation.restock:
      case InventoryAdjustmentOperation.increase:
        return dto.quantity ?? 0;
      case InventoryAdjustmentOperation.decrease:
        return -(dto.quantity ?? 0);
      case InventoryAdjustmentOperation.set:
        return (dto.targetOnHand ?? 0) - currentOnHand;
    }
  }
}
