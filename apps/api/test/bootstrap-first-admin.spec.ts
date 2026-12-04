import { PlatformRole, PrismaClient } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { bootstrapFirstAdmin, parseBootstrapArgs } from '../src/scripts/bootstrap-first-admin';

interface MockUserRow {
  id: string;
  email: string;
  platformRole: PlatformRole;
  isActive: boolean;
}

function createBootstrapMockPrisma(initialUsers: MockUserRow[]) {
  const users = new Map<string, MockUserRow>(initialUsers.map((u) => [u.id, { ...u }]));
  const auditLogs: Array<Record<string, unknown>> = [];

  const tx = {
    user: {
      count: async ({ where }: { where?: { platformRole?: PlatformRole } }) => {
        return Array.from(users.values()).filter((u) =>
          where?.platformRole ? u.platformRole === where.platformRole : true,
        ).length;
      },
      findUnique: async ({ where }: { where: { email?: string; id?: string } }) => {
        if (where.id) return users.get(where.id) ?? null;
        if (where.email) {
          return Array.from(users.values()).find((u) => u.email === where.email) ?? null;
        }
        return null;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { platformRole: PlatformRole };
      }) => {
        const existing = users.get(where.id);
        if (!existing) throw new Error('User not found');
        const next: MockUserRow = { ...existing, platformRole: data.platformRole };
        users.set(where.id, next);
        return next;
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        auditLogs.push(data);
        return data;
      },
    },
  };

  const prisma = {
    $transaction: async <T>(cb: (client: typeof tx) => Promise<T>): Promise<T> => cb(tx),
    _users: users,
    _auditLogs: auditLogs,
  } as unknown as PrismaClient & {
    _users: Map<string, MockUserRow>;
    _auditLogs: Array<Record<string, unknown>>;
  };

  return prisma;
}

describe('First-Admin Bootstrap CLI Safety', () => {
  it('validates CLI arguments strictly', () => {
    expect(parseBootstrapArgs(['--email', 'Admin@Example.com'])).toEqual({
      email: 'admin@example.com',
      confirm: false,
    });
    expect(parseBootstrapArgs(['--email=root@example.com', '--confirm'])).toEqual({
      email: 'root@example.com',
      confirm: true,
    });
    expect(() => parseBootstrapArgs(['--confirm'])).toThrow(/Usage:/);
    expect(() => parseBootstrapArgs(['--email', 'not-an-email'])).toThrow(/Usage:/);
  });

  it('supports dry-run check without mutating database when confirm=false', async () => {
    const prisma = createBootstrapMockPrisma([
      {
        id: '10000000-0000-4000-8000-000000000001',
        email: 'founder@storeside.test',
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ]);

    const res = await bootstrapFirstAdmin(prisma, 'founder@storeside.test', false);
    expect(res.status).toBe('dry_run_ready');
    expect(res.auditRecorded).toBe(false);
    expect(prisma._users.get('10000000-0000-4000-8000-000000000001')?.platformRole).toBe(
      PlatformRole.user,
    );
    expect(prisma._auditLogs).toHaveLength(0);
  });

  it('promotes the initial super_admin when zero exist and rejects subsequent attempts', async () => {
    const prisma = createBootstrapMockPrisma([
      {
        id: '10000000-0000-4000-8000-000000000001',
        email: 'founder@storeside.test',
        platformRole: PlatformRole.user,
        isActive: true,
      },
      {
        id: '10000000-0000-4000-8000-000000000002',
        email: 'second@storeside.test',
        platformRole: PlatformRole.user,
        isActive: true,
      },
    ]);

    const res = await bootstrapFirstAdmin(prisma, 'Founder@StoreSide.test', true);
    expect(res).toEqual({
      status: 'bootstrapped',
      userId: '10000000-0000-4000-8000-000000000001',
      email: 'founder@storeside.test',
      previousRole: PlatformRole.user,
      platformRole: PlatformRole.super_admin,
      auditRecorded: true,
    });
    expect(prisma._auditLogs).toHaveLength(1);
    expect(prisma._auditLogs[0]?.['action']).toBe('platform.admin.bootstrapped');

    await expect(bootstrapFirstAdmin(prisma, 'second@storeside.test', true)).rejects.toThrow(
      /already exist/i,
    );
  });

  it('rejects missing or inactive target accounts', async () => {
    const prisma = createBootstrapMockPrisma([
      {
        id: '10000000-0000-4000-8000-000000000003',
        email: 'inactive@storeside.test',
        platformRole: PlatformRole.user,
        isActive: false,
      },
    ]);

    await expect(bootstrapFirstAdmin(prisma, 'missing@storeside.test', true)).rejects.toThrow(
      /not found/i,
    );

    await expect(bootstrapFirstAdmin(prisma, 'inactive@storeside.test', true)).rejects.toThrow(
      /inactive/i,
    );
  });
});
