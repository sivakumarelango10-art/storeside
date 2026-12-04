import {
  InventoryItem,
  InventoryMovement,
  Prisma,
  ProductStatus,
  StockReservation,
  StockReservationGroup,
} from '@prisma/client';
import {
  InventoryItemDto,
  InventoryMovementDto,
  StockReservationGroupDto,
  StockReservationLineDto,
} from './dto/inventory-response.dto';

export interface InventoryItemWithVariant extends InventoryItem {
  variant?: {
    id: string;
    productId: string;
    title: string;
    sku: string;
    barcode: string | null;
    isActive: boolean;
    product: {
      title: string;
      slug: string;
      status: ProductStatus;
    };
  };
}

export interface StockReservationWithVariant extends StockReservation {
  inventoryItem?: {
    variant: {
      id: string;
      title: string;
      sku: string;
    };
  };
}

export interface StockReservationGroupWithItems extends StockReservationGroup {
  items: StockReservationWithVariant[];
}

export const INVENTORY_VARIANT_INCLUDE = {
  variant: {
    select: {
      id: true,
      productId: true,
      title: true,
      sku: true,
      barcode: true,
      isActive: true,
      product: {
        select: {
          title: true,
          slug: true,
          status: true,
        },
      },
    },
  },
} as const;

export const RESERVATION_GROUP_INCLUDE = {
  items: {
    orderBy: { inventoryItemId: 'asc' as const },
    include: {
      inventoryItem: {
        select: {
          variant: {
            select: {
              id: true,
              title: true,
              sku: true,
            },
          },
        },
      },
    },
  },
} as const;

/**
 * Maps an `InventoryItem` record to the API DTO, treating DB-maintained `available` as authoritative.
 */
export function mapInventoryItem(row: InventoryItemWithVariant): InventoryItemDto {
  return {
    id: row.id,
    storeId: row.storeId,
    variantId: row.variantId,
    onHand: row.onHand,
    reserved: row.reserved,
    available: row.available,
    lowStockThreshold: row.lowStockThreshold,
    trackInventory: row.trackInventory,
    isLowStock: row.trackInventory && row.available <= row.lowStockThreshold,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.variant
      ? {
          variant: {
            id: row.variant.id,
            productId: row.variant.productId,
            title: row.variant.title,
            sku: row.variant.sku,
            barcode: row.variant.barcode,
            isActive: row.variant.isActive,
            productTitle: row.variant.product.title,
            productSlug: row.variant.product.slug,
            productStatus: row.variant.product.status,
          },
        }
      : {}),
  };
}

export function mapInventoryMovement(row: InventoryMovement): InventoryMovementDto {
  return {
    id: row.id,
    storeId: row.storeId,
    inventoryItemId: row.inventoryItemId,
    delta: row.delta,
    reason: row.reason,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    note: row.note,
    actorId: row.actorId,
    createdAt: row.createdAt,
  };
}

export function mapReservationLine(row: StockReservationWithVariant): StockReservationLineDto {
  return {
    id: row.id,
    storeId: row.storeId,
    groupId: row.groupId,
    inventoryItemId: row.inventoryItemId,
    variantId: row.inventoryItem?.variant.id ?? null,
    sku: row.inventoryItem?.variant.sku ?? null,
    variantTitle: row.inventoryItem?.variant.title ?? null,
    checkoutSessionId: row.checkoutSessionId,
    quantity: row.quantity,
    status: row.status,
    expiresAt: row.expiresAt,
    confirmedAt: row.confirmedAt,
    releasedAt: row.releasedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapReservationGroup(row: StockReservationGroupWithItems): StockReservationGroupDto {
  return {
    id: row.id,
    storeId: row.storeId,
    checkoutSessionId: row.checkoutSessionId,
    idempotencyKey: row.idempotencyKey,
    requestFingerprint: row.requestFingerprint,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    status: row.status,
    expiresAt: row.expiresAt,
    confirmedAt: row.confirmedAt,
    releasedAt: row.releasedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    items: row.items.map(mapReservationLine),
  };
}

export function toInventoryAuditSnapshot(item: InventoryItem): Record<string, unknown> {
  return {
    id: item.id,
    variantId: item.variantId,
    onHand: item.onHand,
    reserved: item.reserved,
    available: item.available,
    lowStockThreshold: item.lowStockThreshold,
    trackInventory: item.trackInventory,
  };
}

/**
 * Acquires row locks (`FOR UPDATE`) on `inventory_items` in deterministic UUID order to prevent deadlocks.
 * When `storeId` is null (cross-store system expiry sweep), locks by globally sorted item UUIDs.
 */
export async function lockInventoryItemsForUpdate(
  tx: Prisma.TransactionClient,
  storeId: string | null,
  inventoryItemIds: readonly string[],
): Promise<void> {
  const sortedIds = Array.from(new Set(inventoryItemIds)).sort();
  if (sortedIds.length === 0) {
    return;
  }

  const rawClient = tx as unknown as {
    $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };

  if (typeof rawClient.$queryRaw === 'function') {
    if (storeId) {
      await rawClient.$queryRaw`SELECT id FROM public.inventory_items WHERE store_id = ${storeId}::uuid AND id = ANY(${sortedIds}::uuid[]) ORDER BY id ASC FOR UPDATE`;
    } else {
      await rawClient.$queryRaw`SELECT id FROM public.inventory_items WHERE id = ANY(${sortedIds}::uuid[]) ORDER BY id ASC FOR UPDATE`;
    }
  }
}

/**
 * Acquires a row lock (`FOR UPDATE`) on a `stock_reservation_groups` row inside a transaction.
 */
export async function lockReservationGroupForUpdate(
  tx: Prisma.TransactionClient,
  storeId: string,
  groupId: string,
): Promise<void> {
  const rawClient = tx as unknown as {
    $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };

  if (typeof rawClient.$queryRaw === 'function') {
    await rawClient.$queryRaw`SELECT id FROM public.stock_reservation_groups WHERE id = ${groupId}::uuid AND store_id = ${storeId}::uuid FOR UPDATE`;
  }
}

/**
 * Acquires a transaction-scoped advisory lock on `(storeId, idempotencyKey)` so concurrent
 * requests sharing an idempotency key serialize cleanly before reading/updating stock.
 */
export async function acquireReservationIdempotencyLock(
  tx: Prisma.TransactionClient,
  storeId: string,
  idempotencyKey: string,
): Promise<void> {
  const rawClient = tx as unknown as {
    $executeRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };

  if (typeof rawClient.$executeRaw === 'function') {
    const lockScope = `${storeId}:${idempotencyKey}`;
    await rawClient.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockScope}, 0))`;
  }
}
