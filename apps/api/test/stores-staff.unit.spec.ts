import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { MemberStatus, StoreRole, StoreStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { StaffService } from '../src/modules/staff/staff.service';
import { StoresService } from '../src/modules/stores/stores.service';

describe('Module 3 Unit Tests: AuditService & StoresService', () => {
  it('redacts sensitive fields before persisting audit logs', async () => {
    const createMock = vi.fn().mockResolvedValue({});
    const mockPrisma = {
      auditLog: { create: createMock },
    } as unknown as PrismaService;

    const auditService = new AuditService(mockPrisma);
    await auditService.record({
      storeId: 'store-1',
      actorId: 'user-1',
      action: 'store.updated',
      resourceType: 'store',
      resourceId: 'store-1',
      afterData: {
        name: 'Craft Shop',
        nested: {
          apiKey: 'secret-key-val',
          password: 'pw',
          token: 'tok',
          safeField: 'visible',
        },
      },
      ipAddress: '127.0.0.1',
      userAgent: 'vitest',
    });

    expect(createMock).toHaveBeenCalledTimes(1);
    const callArg = createMock.mock.calls[0]?.[0] as {
      data: { afterData: { name: string; nested: Record<string, string> } };
    };
    expect(callArg.data.afterData.name).toBe('Craft Shop');
    expect(callArg.data.afterData.nested.apiKey).toBe('[REDACTED]');
    expect(callArg.data.afterData.nested.password).toBe('[REDACTED]');
    expect(callArg.data.afterData.nested.token).toBe('[REDACTED]');
    expect(callArg.data.afterData.nested.safeField).toBe('visible');
  });

  it('rejects reserved store slugs and invalid IANA timezones before DB writes', async () => {
    const txMock = vi.fn();
    const storesService = new StoresService(
      { $transaction: txMock } as unknown as PrismaService,
      new AuditService({} as PrismaService),
    );

    await expect(
      storesService.createStore(
        'user-1',
        { name: 'Admin Store', slug: 'admin' },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toThrow(/Request validation failed/);

    await expect(
      storesService.createStore(
        'user-1',
        { name: 'Valid Shop', slug: 'valid-shop', timezone: 'Mars/Olympus' },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toThrow(/Request validation failed/);

    expect(txMock).not.toHaveBeenCalled();
  });

  it('throws ServiceUnavailableException when Starter plan is missing inside store creation transaction', async () => {
    const txClient = {
      store: { findUnique: vi.fn().mockResolvedValue(null) },
      plan: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const mockPrisma = {
      $transaction: vi.fn(async (cb: (tx: typeof txClient) => Promise<unknown>) => cb(txClient)),
    } as unknown as PrismaService;

    const storesService = new StoresService(mockPrisma, new AuditService(mockPrisma));

    await expect(
      storesService.createStore(
        'user-1',
        { name: 'Craft Shop', slug: 'craft-shop' },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('enforces LAST_OWNER_REQUIRED when demoting or removing the sole active owner', async () => {
    const ownerRow = {
      id: 'member-1',
      storeId: 'store-1',
      userId: 'owner-1',
      role: StoreRole.owner,
      permissions: ['*'],
      status: MemberStatus.active,
      user: { id: 'owner-1', email: 'owner@storeside.dev', fullName: 'Owner', avatarUrl: null },
    };

    const txClient = {
      storeMember: {
        findFirst: vi.fn().mockResolvedValue(ownerRow),
        count: vi.fn().mockResolvedValue(1),
      },
    };
    const mockPrisma = {
      $transaction: vi.fn(async (cb: (tx: typeof txClient) => Promise<unknown>) => cb(txClient)),
    } as unknown as PrismaService;

    const staffService = new StaffService(mockPrisma, new AuditService(mockPrisma));
    const membershipCtx = {
      storeId: 'store-1',
      storeName: 'Store',
      storeSlug: 'store',
      storeStatus: StoreStatus.active,
      role: StoreRole.owner,
      permissions: ['*'],
    };

    await expect(
      staffService.updateStaffMember(
        'actor-owner-2',
        membershipCtx,
        'member-1',
        { role: StoreRole.manager },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toMatchObject({
      response: { code: 'LAST_OWNER_REQUIRED' },
    });

    await expect(
      staffService.removeStaffMember('actor-owner-2', membershipCtx, 'member-1', {
        ipAddress: null,
        userAgent: null,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
