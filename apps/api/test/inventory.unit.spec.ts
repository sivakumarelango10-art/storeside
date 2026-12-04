import { BadRequestException, ConflictException } from '@nestjs/common';
import { InventoryMovementReason, StockReservationStatus } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { ERROR_CODES } from '../src/common/constants/error-codes';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import {
  AdjustInventoryDto,
  InventoryAdjustmentOperation,
} from '../src/modules/inventory/dto/adjust-inventory.dto';
import { CreateReservationGroupDto } from '../src/modules/inventory/dto/create-reservation-group.dto';
import { InitializeInventoryDto } from '../src/modules/inventory/dto/initialize-inventory.dto';
import {
  acquireReservationIdempotencyLock,
  lockInventoryItemsForUpdate,
  mapInventoryItem,
} from '../src/modules/inventory/inventory.mapper';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { ReservationsService } from '../src/modules/inventory/reservations.service';

const STORE_ID = '40000000-0000-4000-8000-000000000001';
const ACTOR_ID = '30000000-0000-4000-8000-000000000001';
const VARIANT_A = '50000000-0000-4000-8000-000000000001';
const ITEM_A = '60000000-0000-4000-8000-000000000001';
const ITEM_B = '60000000-0000-4000-8000-000000000002';
const GROUP_ID = '70000000-0000-4000-8000-000000000001';
const EMPTY_AUDIT_META = { ipAddress: null, userAgent: null };

describe('Module 5: Inventory Unit Tests', () => {
  it('validates DTO constraints for initialization, adjustments, and reservations', async () => {
    const badInit = plainToInstance(InitializeInventoryDto, { onHand: -1, lowStockThreshold: -2 });
    const badInitErrors = await validate(badInit);
    expect(badInitErrors.length).toBe(2);

    const badAdjust = plainToInstance(AdjustInventoryDto, {
      operation: InventoryAdjustmentOperation.restock,
      quantity: 0,
      reason: InventoryMovementReason.sale,
    });
    const badAdjustErrors = await validate(badAdjust);
    expect(badAdjustErrors.map((e) => e.property)).toEqual(
      expect.arrayContaining(['quantity', 'reason']),
    );

    const badReserve = plainToInstance(CreateReservationGroupDto, {
      idempotencyKey: '   ',
      items: [],
    });
    const badReserveErrors = await validate(badReserve);
    expect(badReserveErrors.map((e) => e.property)).toEqual(
      expect.arrayContaining(['idempotencyKey', 'items']),
    );
  });

  it('treats DB-maintained available column as authoritative in mapper', () => {
    const now = new Date();
    const mapped = mapInventoryItem({
      id: ITEM_A,
      storeId: STORE_ID,
      variantId: VARIANT_A,
      onHand: 10,
      reserved: 4,
      available: 6,
      lowStockThreshold: 6,
      trackInventory: true,
      createdAt: now,
      updatedAt: now,
    });

    expect(mapped.available).toBe(6);
    expect(mapped.isLowStock).toBe(true);
  });

  it('locks inventory items in ascending UUID order to prevent multi-item deadlocks', async () => {
    const queries: unknown[][] = [];
    const tx = {
      $queryRaw: vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
        queries.push(values);
        return [];
      }),
    };

    await lockInventoryItemsForUpdate(tx as never, STORE_ID, [ITEM_B, ITEM_A, ITEM_B]);
    expect(queries).toHaveLength(1);
    expect(queries[0]?.[0]).toBe(STORE_ID);
    expect(queries[0]?.[1]).toEqual([ITEM_A, ITEM_B]);
  });

  it('rejects conflicting idempotency key headers and zero-delta set adjustments', async () => {
    const mockTx = {
      inventoryItem: {
        findFirst: vi.fn().mockResolvedValue({
          id: ITEM_A,
          storeId: STORE_ID,
          variantId: VARIANT_A,
          onHand: 12,
          reserved: 2,
          available: 10,
          lowStockThreshold: 5,
          trackInventory: true,
        }),
      },
    };
    const prismaMock = {
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx)),
    } as unknown as PrismaService;
    const auditMock = { record: vi.fn() } as unknown as AuditService;

    const inventoryService = new InventoryService(prismaMock, auditMock);
    await expect(
      inventoryService.adjustInventory(
        ACTOR_ID,
        STORE_ID,
        ITEM_A,
        { operation: InventoryAdjustmentOperation.set, targetOnHand: 12 },
        EMPTY_AUDIT_META,
      ),
    ).rejects.toThrow(BadRequestException);

    const reservationsService = new ReservationsService(prismaMock, auditMock);
    await expect(
      reservationsService.createReservationGroup(
        ACTOR_ID,
        STORE_ID,
        {
          idempotencyKey: 'key-a',
          items: [{ inventoryItemId: ITEM_A, quantity: 1 }],
        },
        'key-b',
        EMPTY_AUDIT_META,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects confirmation on an expired reservation group without modifying inventory', async () => {
    const updateMock = vi.fn();
    const movementCreateMock = vi.fn();
    const mockTx = {
      stockReservationGroup: {
        findFirst: vi.fn().mockResolvedValue({
          id: GROUP_ID,
          storeId: STORE_ID,
          checkoutSessionId: null,
          idempotencyKey: 'expired-key',
          requestFingerprint: 'abc',
          referenceType: null,
          referenceId: null,
          status: StockReservationStatus.active,
          expiresAt: new Date(Date.now() - 60_000),
          confirmedAt: null,
          releasedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          items: [],
        }),
      },
      inventoryItem: { update: updateMock },
      inventoryMovement: { create: movementCreateMock },
    };
    const prismaMock = {
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx)),
    } as unknown as PrismaService;
    const auditMock = { record: vi.fn() } as unknown as AuditService;

    const reservationsService = new ReservationsService(prismaMock, auditMock);
    await expect(
      reservationsService.confirmReservationGroup(ACTOR_ID, STORE_ID, GROUP_ID, EMPTY_AUDIT_META),
    ).rejects.toMatchObject({
      response: { code: ERROR_CODES.RESERVATION_EXPIRED },
    });

    expect(updateMock).not.toHaveBeenCalled();
    expect(movementCreateMock).not.toHaveBeenCalled();

    // Already-confirmed groups are idempotent and do not duplicate updates or movements
    mockTx.stockReservationGroup.findFirst = vi.fn().mockResolvedValue({
      id: GROUP_ID,
      storeId: STORE_ID,
      checkoutSessionId: null,
      idempotencyKey: 'confirmed-key',
      requestFingerprint: 'abc',
      referenceType: null,
      referenceId: null,
      status: StockReservationStatus.confirmed,
      expiresAt: new Date(Date.now() + 60_000),
      confirmedAt: new Date(),
      releasedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    });
    const replayed = await reservationsService.confirmReservationGroup(
      ACTOR_ID,
      STORE_ID,
      GROUP_ID,
      EMPTY_AUDIT_META,
    );
    expect(replayed.status).toBe(StockReservationStatus.confirmed);
    expect(updateMock).not.toHaveBeenCalled();

    // Released groups cannot be confirmed
    mockTx.stockReservationGroup.findFirst = vi.fn().mockResolvedValue({
      id: GROUP_ID,
      storeId: STORE_ID,
      checkoutSessionId: null,
      idempotencyKey: 'released-key',
      requestFingerprint: 'abc',
      referenceType: null,
      referenceId: null,
      status: StockReservationStatus.released,
      expiresAt: new Date(Date.now() + 60_000),
      confirmedAt: null,
      releasedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    });
    await expect(
      reservationsService.confirmReservationGroup(ACTOR_ID, STORE_ID, GROUP_ID, EMPTY_AUDIT_META),
    ).rejects.toThrow(ConflictException);
  });

  it('uses $executeRaw for advisory idempotency locks and handles post-lock concurrent replays safely', async () => {
    const executedScopes: unknown[] = [];
    const advisoryTx = {
      $executeRaw: vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
        executedScopes.push(values[0]);
        return 1;
      }),
    };
    await acquireReservationIdempotencyLock(advisoryTx as never, STORE_ID, 'idem-race-1');
    expect(executedScopes).toEqual([`${STORE_ID}:idem-race-1`]);

    // Simulate T2 initially seeing no group, waiting on lock, then seeing T1's committed group
    const findUniqueMock = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: GROUP_ID,
        storeId: STORE_ID,
        checkoutSessionId: null,
        idempotencyKey: 'idem-race-1',
        requestFingerprint: 'different-or-matching',
        referenceType: null,
        referenceId: null,
        status: StockReservationStatus.active,
        expiresAt: new Date(Date.now() + 60_000),
        confirmedAt: null,
        releasedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        items: [],
      });

    const txMock = {
      inventoryItem: {
        findMany: vi.fn().mockResolvedValue([{ id: ITEM_A, variantId: VARIANT_A }]),
      },
      stockReservationGroup: {
        findUnique: findUniqueMock,
      },
    };
    const prismaMock = {
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(txMock)),
    } as unknown as PrismaService;
    const auditMock = { record: vi.fn() } as unknown as AuditService;

    const reservationsService = new ReservationsService(prismaMock, auditMock);
    await expect(
      reservationsService.createReservationGroup(
        ACTOR_ID,
        STORE_ID,
        {
          idempotencyKey: 'idem-race-1',
          items: [{ inventoryItemId: ITEM_A, quantity: 5 }],
        },
        undefined,
        EMPTY_AUDIT_META,
      ),
    ).rejects.toMatchObject({
      response: { code: ERROR_CODES.IDEMPOTENCY_CONFLICT },
    });

    const inventoryService = new InventoryService(prismaMock, auditMock);
    await expect(
      inventoryService.adjustInventory(
        ACTOR_ID,
        STORE_ID,
        ITEM_A,
        { operation: InventoryAdjustmentOperation.set, targetOnHand: 10, quantity: -5 },
        EMPTY_AUDIT_META,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      inventoryService.adjustInventory(
        ACTOR_ID,
        STORE_ID,
        ITEM_A,
        {
          operation: InventoryAdjustmentOperation.restock,
          quantity: 5,
          referenceId: GROUP_ID,
        },
        EMPTY_AUDIT_META,
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
