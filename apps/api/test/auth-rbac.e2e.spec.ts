import { Controller, Get, INestApplication, Param, Post } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { MemberStatus, PlatformRole, StoreRole, StoreStatus } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApp } from '../src/app.setup';
import { STORE_PERMISSIONS } from '../src/common/constants/permissions';
import { CurrentStore } from '../src/common/decorators/current-store.decorator';
import { PlatformAdmin } from '../src/common/decorators/platform-admin.decorator';
import { RequirePermissions } from '../src/common/decorators/require-permissions.decorator';
import { StoreRoles } from '../src/common/decorators/store-roles.decorator';
import { ok } from '../src/common/dto/api-response.dto';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { StoreMembershipContext } from '../src/common/interfaces/authenticated-user.interface';
import { validateEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { AuthModule } from '../src/modules/auth/auth.module';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';

const STORE_ID = '40000000-0000-4000-8000-000000000001';
const OTHER_STORE_ID = '40000000-0000-4000-8000-000000000002';
const USER_ID = '30000000-0000-4000-8000-000000000001';
const ADMIN_ID = '30000000-0000-4000-8000-000000000099';

@Controller('stores/:storeId/test-rbac')
class TestStoreRbacController {
  @Get('catalog')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_READ)
  readCatalog(@CurrentStore() store: StoreMembershipContext) {
    return ok({ storeId: store.storeId, role: store.role });
  }

  @Post('catalog')
  @RequirePermissions(STORE_PERMISSIONS.CATALOG_WRITE)
  writeCatalog(@Param('storeId') storeId: string) {
    return ok({ updated: storeId });
  }

  @Post('owner-only')
  @StoreRoles(StoreRole.owner)
  ownerOnly(@Param('storeId') storeId: string) {
    return ok({ ownerAction: storeId });
  }
}

@Controller('admin/test-rbac')
class TestAdminRbacController {
  @Get('stores/:storeId')
  @PlatformAdmin()
  inspectStore(@Param('storeId') storeId: string) {
    return ok({ adminInspectedStoreId: storeId });
  }
}

interface MockUserRecord {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  isActive: boolean;
}

interface MockMembershipRecord {
  storeId: string;
  userId: string;
  role: StoreRole;
  permissions: unknown;
  status: MemberStatus;
  store: {
    id: string;
    name: string;
    slug: string;
    status: StoreStatus;
  };
}

describe('Module 2: Auth & RBAC E2E (Real JWKS JWT Verification)', () => {
  let app: INestApplication;
  let signJwt: (
    payload: Record<string, unknown>,
    options?: { expiresIn?: string },
  ) => Promise<string>;

  const users = new Map<string, MockUserRecord>();
  const memberships = new Map<string, MockMembershipRecord>();

  const mockPrisma = {
    user: {
      findUnique: vi.fn(
        async ({ where, select }: { where: { id: string }; select?: Record<string, unknown> }) => {
          const u = users.get(where.id);
          if (!u) return null;
          if (select && 'storeMemberships' in select) {
            const activeMemberships = Array.from(memberships.values()).filter(
              (m) =>
                m.userId === u.id &&
                m.status === MemberStatus.active &&
                m.store.status !== StoreStatus.archived,
            );
            return { ...u, storeMemberships: activeMemberships };
          }
          return u;
        },
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { id: string };
          create: MockUserRecord;
          update: Partial<MockUserRecord>;
        }) => {
          const existing = users.get(where.id);
          if (existing) {
            const updated: MockUserRecord = { ...existing, ...update };
            users.set(where.id, updated);
            return updated;
          }
          users.set(where.id, create);
          return create;
        },
      ),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Partial<MockUserRecord> }) => {
          const existing = users.get(where.id);
          if (!existing) throw new Error('Not found');
          const updated: MockUserRecord = { ...existing, ...data };
          users.set(where.id, updated);
          return updated;
        },
      ),
    },
    storeMember: {
      findUnique: vi.fn(
        async ({ where }: { where: { storeId_userId: { storeId: string; userId: string } } }) => {
          return (
            memberships.get(`${where.storeId_userId.storeId}:${where.storeId_userId.userId}`) ??
            null
          );
        },
      ),
    },
  };

  beforeAll(async () => {
    const jose = await import('jose');
    const { publicKey, privateKey } = await jose.generateKeyPair('ES256');
    const jwk = await jose.exportJWK(publicKey);
    jwk.kid = 'test-key-1';
    jwk.alg = 'ES256';
    jwk.use = 'sig';

    signJwt = async (payload, options) => {
      return new jose.SignJWT(payload)
        .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
        .setIssuedAt()
        .setIssuer('https://test.supabase.co/auth/v1')
        .setAudience('authenticated')
        .setExpirationTime(options?.expiresIn ?? '1h')
        .sign(privateKey);
    };

    const env = validateEnv({
      NODE_ENV: 'test',
      SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      SUPABASE_SECRET_KEY: 'sb_secret_test',
      SUPABASE_JWKS: JSON.stringify({ keys: [jwk] }),
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => env],
        }),
        PrismaModule,
        SupabaseModule,
        AuthModule,
      ],
      controllers: [TestStoreRbacController, TestAdminRbacController],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PlatformAdminGuard },
        { provide: APP_GUARD, useClass: StoreMemberGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(() => {
    users.clear();
    memberships.clear();
    vi.clearAllMocks();
  });

  it('rejects unauthenticated requests and malformed/expired tokens with 401', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not.a.jwt')
      .expect(401);

    const expired = await signJwt(
      { sub: USER_ID, email: 'seller@storeside.dev', role: 'authenticated' },
      { expiresIn: '-10s' },
    );
    const expiredRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    expect(expiredRes.body.error.code).toBe('INVALID_TOKEN');
  });

  it('requires /auth/sync before accessing /auth/me and ignores user_metadata role claims', async () => {
    const token = await signJwt({
      sub: USER_ID,
      email: 'Seller@StoreSide.dev',
      role: 'authenticated',
      user_metadata: { role: 'super_admin', full_name: 'Gopi' },
    });

    const preSync = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(preSync.body.error.code).toBe('USER_NOT_PROVISIONED');

    const syncRes = await request(app.getHttpServer())
      .post('/api/v1/auth/sync')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);

    expect(syncRes.body.data).toMatchObject({
      id: USER_ID,
      email: 'seller@storeside.dev',
      fullName: 'Gopi',
      platformRole: PlatformRole.user,
      isActive: true,
      memberships: [],
    });

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(meRes.body.data.platformRole).toBe(PlatformRole.user);
  });

  it('blocks deactivated users and prevents self-escalation via PATCH /auth/me', async () => {
    users.set(USER_ID, {
      id: USER_ID,
      email: 'gopi@storeside.dev',
      fullName: 'Gopi',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    });
    const token = await signJwt({ sub: USER_ID, email: 'gopi@storeside.dev' });

    await request(app.getHttpServer())
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ platformRole: 'super_admin' })
      .expect(400);

    const updated = await request(app.getHttpServer())
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ fullName: 'Gopi Updated' })
      .expect(200);
    expect(updated.body.data.fullName).toBe('Gopi Updated');

    users.get(USER_ID)!.isActive = false;
    const inactiveRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(inactiveRes.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('enforces store membership, role/permission RBAC, and suspended/archived store checks', async () => {
    users.set(USER_ID, {
      id: USER_ID,
      email: 'staff@storeside.dev',
      fullName: 'Staff User',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    });
    memberships.set(`${STORE_ID}:${USER_ID}`, {
      storeId: STORE_ID,
      userId: USER_ID,
      role: StoreRole.staff,
      permissions: [],
      status: MemberStatus.active,
      store: {
        id: STORE_ID,
        name: 'Store A',
        slug: 'store-a',
        status: StoreStatus.active,
      },
    });
    const token = await signJwt({ sub: USER_ID, email: 'staff@storeside.dev' });

    await request(app.getHttpServer())
      .get('/api/v1/stores/not-a-uuid/test-rbac/catalog')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    await request(app.getHttpServer())
      .get(`/api/v1/stores/${OTHER_STORE_ID}/test-rbac/catalog`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_ID}/test-rbac/catalog`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const ownerOnlyRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_ID}/test-rbac/owner-only`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(ownerOnlyRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');

    // Suspended store blocks writes but allows safe reads
    memberships.get(`${STORE_ID}:${USER_ID}`)!.store.status = StoreStatus.suspended;
    await request(app.getHttpServer())
      .get(`/api/v1/stores/${STORE_ID}/test-rbac/catalog`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const suspendedWrite = await request(app.getHttpServer())
      .post(`/api/v1/stores/${STORE_ID}/test-rbac/catalog`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(suspendedWrite.body.error.code).toBe('STORE_SUSPENDED');
  });

  it('restricts @PlatformAdmin routes strictly to super_admin without requiring store membership', async () => {
    users.set(USER_ID, {
      id: USER_ID,
      email: 'user@storeside.dev',
      fullName: 'Normal User',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    });
    users.set(ADMIN_ID, {
      id: ADMIN_ID,
      email: 'admin@storeside.dev',
      fullName: 'Super Admin',
      avatarUrl: null,
      platformRole: PlatformRole.super_admin,
      isActive: true,
    });

    const userToken = await signJwt({ sub: USER_ID, email: 'user@storeside.dev' });
    const adminToken = await signJwt({ sub: ADMIN_ID, email: 'admin@storeside.dev' });

    await request(app.getHttpServer())
      .get(`/api/v1/admin/test-rbac/stores/${OTHER_STORE_ID}`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);

    const adminRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/test-rbac/stores/${OTHER_STORE_ID}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminRes.body.data.adminInspectedStoreId).toBe(OTHER_STORE_ID);
  });
});
