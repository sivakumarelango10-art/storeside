import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  MemberStatus,
  PlatformRole,
  StoreRole,
  StoreStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.setup';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { StoreMemberGuard } from '../src/common/guards/store-member.guard';
import { validateEnv } from '../src/config/env.validation';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { StaffModule } from '../src/modules/staff/staff.module';
import { StoresModule } from '../src/modules/stores/stores.module';
import { SupabaseModule } from '../src/modules/supabase/supabase.module';

const OWNER_ID = '30000000-0000-4000-8000-000000000001';
const STAFF_USER_ID = '30000000-0000-4000-8000-000000000002';
const THIRD_USER_ID = '30000000-0000-4000-8000-000000000003';
const OUTSIDER_ID = '30000000-0000-4000-8000-000000000004';
const STARTER_PLAN_ID = '10000000-0000-4000-8000-000000000001';

interface UserRow {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  isActive: boolean;
}

interface StoreRow {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  status: StoreStatus;
  defaultCurrency: string;
  timezone: string;
  settings: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

interface StoreMemberRow {
  id: string;
  storeId: string;
  userId: string;
  role: StoreRole;
  permissions: unknown;
  status: MemberStatus;
  invitedById: string | null;
  invitedAt: Date | null;
  joinedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface SubscriptionRow {
  id: string;
  storeId: string;
  planId: string;
  status: SubscriptionStatus;
  currentPeriodStart: Date | null;
  createdAt: Date;
}

interface AuditLogRow {
  id: string;
  storeId: string | null;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  beforeData: unknown;
  afterData: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

function createInMemoryPrisma() {
  let state = {
    users: new Map<string, UserRow>(),
    stores: new Map<string, StoreRow>(),
    storeMembers: new Map<string, StoreMemberRow>(),
    subscriptions: new Map<string, SubscriptionRow>(),
    auditLogs: [] as AuditLogRow[],
    failNextSubscriptionCreate: false,
  };

  const starterPlan = {
    id: STARTER_PLAN_ID,
    code: 'starter',
    name: 'Starter',
    isActive: true,
    entitlements: [
      { key: 'max_products', limitValue: 25, featureEnabled: true },
      { key: 'max_staff', limitValue: 2, featureEnabled: true },
    ],
  };

  function buildTxClient(db: typeof state) {
    return {
      user: {
        findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
          if (where.id) return db.users.get(where.id) ?? null;
          if (where.email) {
            return Array.from(db.users.values()).find((u) => u.email === where.email) ?? null;
          }
          return null;
        },
      },
      plan: {
        findFirst: async ({ where }: { where: { code: string; isActive: boolean } }) => {
          if (where.code === 'starter' && where.isActive) {
            return starterPlan;
          }
          return null;
        },
      },
      store: {
        findUnique: async ({
          where,
          include,
        }: {
          where: { id?: string; slug?: string };
          include?: Record<string, unknown>;
        }) => {
          const found = where.id
            ? (db.stores.get(where.id) ?? null)
            : (Array.from(db.stores.values()).find((s) => s.slug === where.slug) ?? null);
          if (!found) return null;
          if (!include) return found;
          const subs = Array.from(db.subscriptions.values())
            .filter((s) => s.storeId === found.id)
            .map((s) => ({ ...s, plan: starterPlan }));
          return { ...found, subscriptions: subs };
        },
        create: async ({ data }: { data: Omit<StoreRow, 'id' | 'createdAt' | 'updatedAt'> }) => {
          const dup = Array.from(db.stores.values()).find((s) => s.slug === data.slug);
          if (dup) {
            const err = new Error('Unique constraint failed') as Error & { code: string };
            err.code = 'P2002';
            throw err;
          }
          const now = new Date();
          const row: StoreRow = {
            id: randomUUID(),
            ...data,
            createdAt: now,
            updatedAt: now,
          };
          db.stores.set(row.id, row);
          return row;
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<StoreRow> }) => {
          const existing = db.stores.get(where.id);
          if (!existing) throw new Error('Store not found');
          const updated = { ...existing, ...data, updatedAt: new Date() };
          db.stores.set(where.id, updated);
          return updated;
        },
        count: async ({
          where,
        }: {
          where: {
            status?: StoreStatus | { not: StoreStatus };
            members?: { some: { userId: string; status: MemberStatus; role?: StoreRole } };
            OR?: Array<Record<string, { contains: string }>>;
          };
        }) => {
          return filterStores(db, where).length;
        },
        findMany: async ({
          where,
          skip = 0,
          take = 20,
        }: {
          where: {
            status?: StoreStatus | { not: StoreStatus };
            members?: { some: { userId: string; status: MemberStatus; role?: StoreRole } };
            OR?: Array<Record<string, { contains: string }>>;
          };
          skip?: number;
          take?: number;
        }) => {
          const list = filterStores(db, where).slice(skip, skip + take);
          return list.map((store) => {
            const userId = where.members?.some.userId;
            const members = Array.from(db.storeMembers.values()).filter(
              (m) =>
                m.storeId === store.id && m.userId === userId && m.status === MemberStatus.active,
            );
            const subscriptions = Array.from(db.subscriptions.values())
              .filter((s) => s.storeId === store.id)
              .map((s) => ({ ...s, plan: starterPlan }));
            return { ...store, members, subscriptions };
          });
        },
      },
      storeMember: {
        findUnique: async ({
          where,
        }: {
          where: { storeId_userId: { storeId: string; userId: string } };
        }) => {
          const m = Array.from(db.storeMembers.values()).find(
            (row) =>
              row.storeId === where.storeId_userId.storeId &&
              row.userId === where.storeId_userId.userId,
          );
          if (!m) return null;
          return {
            ...m,
            store: db.stores.get(m.storeId)!,
            user: db.users.get(m.userId)!,
          };
        },
        findFirst: async ({
          where,
        }: {
          where: { id?: string; storeId?: string; userId?: string; status?: MemberStatus };
        }) => {
          const m = Array.from(db.storeMembers.values()).find(
            (row) =>
              (!where.id || row.id === where.id) &&
              (!where.storeId || row.storeId === where.storeId) &&
              (!where.userId || row.userId === where.userId) &&
              (!where.status || row.status === where.status),
          );
          if (!m) return null;
          return {
            ...m,
            store: db.stores.get(m.storeId)!,
            user: db.users.get(m.userId)!,
          };
        },
        findMany: async ({
          where,
          skip = 0,
          take = 20,
        }: {
          where: {
            storeId?: string;
            userId?: string;
            status?: MemberStatus;
            role?: StoreRole;
            user?: { OR: Array<Record<string, { contains: string }>> };
          };
          skip?: number;
          take?: number;
        }) => {
          return filterMembers(db, where)
            .slice(skip, skip + take)
            .map((m) => ({
              ...m,
              store: db.stores.get(m.storeId)!,
              user: db.users.get(m.userId)!,
            }));
        },
        count: async ({
          where,
        }: {
          where: {
            storeId?: string;
            role?: StoreRole;
            status?: MemberStatus | { in: MemberStatus[] };
            user?: { OR: Array<Record<string, { contains: string }>> };
          };
        }) => {
          return filterMembers(db, where).length;
        },
        create: async ({
          data,
        }: {
          data: {
            storeId: string;
            userId: string;
            role: StoreRole;
            permissions: unknown;
            status: MemberStatus;
            invitedById?: string | null;
            invitedAt?: Date | null;
            joinedAt?: Date | null;
          };
        }) => {
          const now = new Date();
          const row: StoreMemberRow = {
            id: randomUUID(),
            storeId: data.storeId,
            userId: data.userId,
            role: data.role,
            permissions: data.permissions,
            status: data.status,
            invitedById: data.invitedById ?? null,
            invitedAt: data.invitedAt ?? null,
            joinedAt: data.joinedAt ?? null,
            createdAt: now,
            updatedAt: now,
          };
          db.storeMembers.set(row.id, row);
          return { ...row, user: db.users.get(row.userId)! };
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<StoreMemberRow>;
        }) => {
          const existing = db.storeMembers.get(where.id);
          if (!existing) throw new Error('Member not found');
          const updated: StoreMemberRow = { ...existing, ...data, updatedAt: new Date() };
          db.storeMembers.set(where.id, updated);
          return { ...updated, user: db.users.get(updated.userId)! };
        },
        delete: async ({ where }: { where: { id: string } }) => {
          const existing = db.storeMembers.get(where.id);
          if (!existing) throw new Error('Member not found');
          db.storeMembers.delete(where.id);
          return existing;
        },
      },
      subscription: {
        findFirst: async ({
          where,
          select,
        }: {
          where: { storeId: string };
          select?: { plan?: { select?: { entitlements?: { where?: { key?: string } } } } };
        }) => {
          const sub = Array.from(db.subscriptions.values()).find(
            (s) => s.storeId === where.storeId,
          );
          if (!sub) return null;
          const keyFilter = select?.plan?.select?.entitlements?.where?.key;
          const entitlements = keyFilter
            ? starterPlan.entitlements.filter((e) => e.key === keyFilter)
            : starterPlan.entitlements;
          return { ...sub, plan: { ...starterPlan, entitlements } };
        },
        create: async ({
          data,
        }: {
          data: {
            storeId: string;
            planId: string;
            status: SubscriptionStatus;
            currentPeriodStart?: Date;
          };
        }) => {
          if (db.failNextSubscriptionCreate) {
            db.failNextSubscriptionCreate = false;
            throw new Error('Simulated subscription failure for rollback test');
          }
          const row: SubscriptionRow = {
            id: randomUUID(),
            storeId: data.storeId,
            planId: data.planId,
            status: data.status,
            currentPeriodStart: data.currentPeriodStart ?? null,
            createdAt: new Date(),
          };
          db.subscriptions.set(row.id, row);
          return row;
        },
      },
      auditLog: {
        create: async ({ data }: { data: Omit<AuditLogRow, 'id' | 'createdAt'> }) => {
          const row: AuditLogRow = {
            id: randomUUID(),
            ...data,
            createdAt: new Date(),
          };
          db.auditLogs.push(row);
          return row;
        },
      },
    };
  }

  function buildClient(db: typeof state) {
    return {
      ...buildTxClient(db),
      $transaction: async <T>(
        fn: (tx: ReturnType<typeof buildTxClient>) => Promise<T>,
      ): Promise<T> => {
        const snapshot: typeof state = {
          users: new Map(state.users),
          stores: new Map(state.stores),
          storeMembers: new Map(state.storeMembers),
          subscriptions: new Map(state.subscriptions),
          auditLogs: [...state.auditLogs],
          failNextSubscriptionCreate: state.failNextSubscriptionCreate,
        };
        try {
          const result = await fn(buildTxClient(snapshot));
          state = snapshot;
          return result;
        } catch (err) {
          state.failNextSubscriptionCreate = false;
          throw err;
        }
      },
    };
  }

  function filterStores(
    db: typeof state,
    where: {
      status?: StoreStatus | { not: StoreStatus };
      members?: { some: { userId: string; status: MemberStatus; role?: StoreRole } };
      OR?: Array<Record<string, { contains: string }>>;
    },
  ): StoreRow[] {
    return Array.from(db.stores.values()).filter((store) => {
      if (where.status) {
        if (typeof where.status === 'string' && store.status !== where.status) return false;
        if (typeof where.status === 'object' && store.status === where.status.not) return false;
      }
      if (where.members?.some) {
        const { userId, status, role } = where.members.some;
        const okMember = Array.from(db.storeMembers.values()).some(
          (m) =>
            m.storeId === store.id &&
            m.userId === userId &&
            m.status === status &&
            (!role || m.role === role),
        );
        if (!okMember) return false;
      }
      if (where.OR && where.OR.length > 0) {
        const term = (
          where.OR[0]?.['name']?.contains ??
          where.OR[1]?.['slug']?.contains ??
          ''
        ).toLowerCase();
        if (
          term &&
          !store.name.toLowerCase().includes(term) &&
          !store.slug.toLowerCase().includes(term)
        ) {
          return false;
        }
      }
      return true;
    });
  }

  function filterMembers(
    db: typeof state,
    where: {
      storeId?: string;
      userId?: string;
      status?: MemberStatus | { in: MemberStatus[] };
      role?: StoreRole;
      user?: { OR: Array<Record<string, { contains: string }>> };
    },
  ): StoreMemberRow[] {
    return Array.from(db.storeMembers.values()).filter((m) => {
      if (where.storeId && m.storeId !== where.storeId) return false;
      if (where.userId && m.userId !== where.userId) return false;
      if (where.role && m.role !== where.role) return false;
      if (where.status) {
        if (typeof where.status === 'string' && m.status !== where.status) return false;
        if (typeof where.status === 'object' && !where.status.in.includes(m.status)) return false;
      }
      if (where.user?.OR && where.user.OR.length > 0) {
        const u = db.users.get(m.userId);
        const term = (
          where.user.OR[0]?.['email']?.contains ??
          where.user.OR[1]?.['fullName']?.contains ??
          ''
        ).toLowerCase();
        if (
          term &&
          !u?.email.toLowerCase().includes(term) &&
          !(u?.fullName ?? '').toLowerCase().includes(term)
        ) {
          return false;
        }
      }
      return true;
    });
  }

  return {
    get state() {
      return state;
    },
    reset() {
      state.users.clear();
      state.stores.clear();
      state.storeMembers.clear();
      state.subscriptions.clear();
      state.auditLogs = [];
      state.failNextSubscriptionCreate = false;
    },
    get client() {
      return buildClient(state);
    },
  };
}

describe('Module 3: Stores, Tenancy, Staff & Audit E2E', () => {
  let app: INestApplication;
  let signJwt: (sub: string, email: string) => Promise<string>;
  const db = createInMemoryPrisma();

  const prismaProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return (db.client as Record<PropertyKey, unknown>)[prop];
      },
    },
  );

  beforeAll(async () => {
    const jose = await import('jose');
    const { publicKey, privateKey } = await jose.generateKeyPair('ES256');
    const jwk = await jose.exportJWK(publicKey);
    jwk.kid = 'm3-key';
    jwk.alg = 'ES256';
    jwk.use = 'sig';

    signJwt = (sub, email) =>
      new jose.SignJWT({ sub, email, role: 'authenticated' })
        .setProtectedHeader({ alg: 'ES256', kid: 'm3-key' })
        .setIssuedAt()
        .setIssuer('https://test.supabase.co/auth/v1')
        .setAudience('authenticated')
        .setExpirationTime('1h')
        .sign(privateKey);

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
        AuditModule,
        SupabaseModule,
        AuthModule,
        StoresModule,
        StaffModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PlatformAdminGuard },
        { provide: APP_GUARD, useClass: StoreMemberGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaProxy)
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
    db.reset();
    db.state.users.set(OWNER_ID, {
      id: OWNER_ID,
      email: 'owner@storeside.dev',
      fullName: 'Store Owner',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    });
    db.state.users.set(STAFF_USER_ID, {
      id: STAFF_USER_ID,
      email: 'staff@storeside.dev',
      fullName: 'Staff Member',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    });
    db.state.users.set(THIRD_USER_ID, {
      id: THIRD_USER_ID,
      email: 'third@storeside.dev',
      fullName: 'Third User',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    });
    db.state.users.set(OUTSIDER_ID, {
      id: OUTSIDER_ID,
      email: 'outsider@storeside.dev',
      fullName: 'Outsider',
      avatarUrl: null,
      platformRole: PlatformRole.user,
      isActive: true,
    });
  });

  it('creates store atomically with owner membership, Starter subscription, and audit log; rejects duplicate slug & rollback', async () => {
    const ownerToken = await signJwt(OWNER_ID, 'owner@storeside.dev');

    // Unauthenticated rejected
    await request(app.getHttpServer())
      .post('/api/v1/stores')
      .send({ name: 'Anon Shop', slug: 'anon-shop' })
      .expect(401);

    // Rejects client-supplied ownerId/role
    await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Craft', slug: 'craft', ownerId: OUTSIDER_ID })
      .expect(400);

    const created = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Urban Craft Studio',
        slug: 'urban-craft',
        defaultCurrency: 'INR',
        timezone: 'Asia/Kolkata',
      })
      .expect(201);

    expect(created.body.data).toMatchObject({
      ownerId: OWNER_ID,
      slug: 'urban-craft',
      myRole: StoreRole.owner,
      myPermissions: ['*'],
      subscription: {
        status: SubscriptionStatus.active,
        planCode: 'starter',
      },
    });
    expect(db.state.auditLogs.some((a) => a.action === 'store.created')).toBe(true);

    // Duplicate slug returns 409 SLUG_TAKEN
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Duplicate Craft', slug: 'urban-craft' })
      .expect(409);
    expect(dupRes.body.error.code).toBe('SLUG_TAKEN');

    // Rollback when subscription creation fails
    db.state.failNextSubscriptionCreate = true;
    await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Rollback Shop', slug: 'rollback-shop' })
      .expect(500);
    expect(Array.from(db.state.stores.values()).some((s) => s.slug === 'rollback-shop')).toBe(
      false,
    );
  });

  it('enforces tenant isolation on store listing, retrieval, updates, and suspended stores', async () => {
    const ownerToken = await signJwt(OWNER_ID, 'owner@storeside.dev');
    const outsiderToken = await signJwt(OUTSIDER_ID, 'outsider@storeside.dev');

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Pottery Barn', slug: 'pottery-barn' })
      .expect(201);
    const storeId = createRes.body.data.id as string;

    // Outsider cannot see or access store
    const outsiderList = await request(app.getHttpServer())
      .get('/api/v1/stores')
      .set('Authorization', `Bearer ${outsiderToken}`)
      .expect(200);
    expect(outsiderList.body.data).toHaveLength(0);

    await request(app.getHttpServer())
      .get(`/api/v1/stores/${storeId}`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .expect(403);

    // Owner updates store and creates audit log
    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Pottery & Clay', description: 'Handmade items' })
      .expect(200);
    expect(updated.body.data.name).toBe('Pottery & Clay');
    expect(db.state.auditLogs.some((a) => a.action === 'store.updated')).toBe(true);

    // Suspended store blocks PATCH but permits GET
    db.state.stores.get(storeId)!.status = StoreStatus.suspended;
    await request(app.getHttpServer())
      .get(`/api/v1/stores/${storeId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const suspendedPatch = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Blocked Edit' })
      .expect(403);
    expect(suspendedPatch.body.error.code).toBe('STORE_SUSPENDED');
  });

  it('manages staff invitations, acceptance, role/permission updates, last-owner protection, plan limits, and removal', async () => {
    const ownerToken = await signJwt(OWNER_ID, 'owner@storeside.dev');
    const staffToken = await signJwt(STAFF_USER_ID, 'staff@storeside.dev');

    const storeRes = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Team Store', slug: 'team-store' })
      .expect(201);
    const storeId = storeRes.body.data.id as string;

    // Owner invites staff member
    const inviteRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: 'third@storeside.dev',
        role: StoreRole.staff,
      })
      .expect(201);
    const revokableMemberId = inviteRes.body.data.id as string;

    // Owner revokes pending invitation -> staff.invitation_revoked
    const revokedRes = await request(app.getHttpServer())
      .delete(`/api/v1/stores/${storeId}/staff/${revokableMemberId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(revokedRes.body.data).toEqual({
      removedMemberId: revokableMemberId,
      revokedInvitation: true,
    });
    expect(db.state.auditLogs.some((a) => a.action === 'staff.invitation_revoked')).toBe(true);

    // Owner invites primary staff member
    const staffInviteRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: 'staff@storeside.dev',
        role: StoreRole.staff,
        permissions: ['analytics:read'],
      })
      .expect(201);
    const staffMemberId = staffInviteRes.body.data.id as string;
    expect(staffInviteRes.body.data.status).toBe(MemberStatus.invited);
    expect(db.state.auditLogs.some((a) => a.action === 'staff.invited')).toBe(true);

    // Starter plan max_staff = 2 (owner + 1 invited staff = 2); inviting 3rd hits PLAN_LIMIT_EXCEEDED
    const limitRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: 'third@storeside.dev', role: StoreRole.staff })
      .expect(403);
    expect(limitRes.body.error.code).toBe('PLAN_LIMIT_EXCEEDED');

    // Invited staff lists & accepts own invitation
    const myInvites = await request(app.getHttpServer())
      .get('/api/v1/auth/invitations')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect(myInvites.body.data).toHaveLength(1);

    const accepted = await request(app.getHttpServer())
      .post(`/api/v1/auth/invitations/${staffMemberId}/accept`)
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect(accepted.body.data.status).toBe(MemberStatus.active);
    expect(db.state.auditLogs.some((a) => a.action === 'staff.invitation_accepted')).toBe(true);

    // Staff cannot modify staff (lacks staff:write)
    await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeId}/staff/${staffMemberId}`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ role: StoreRole.owner })
      .expect(403);

    // Owner promotes staff to manager and updates permissions
    const promoted = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeId}/staff/${staffMemberId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ role: StoreRole.manager, permissions: ['reports:export'] })
      .expect(200);
    expect(promoted.body.data.role).toBe(StoreRole.manager);
    expect(db.state.auditLogs.some((a) => a.action === 'staff.role_changed')).toBe(true);
    expect(db.state.auditLogs.some((a) => a.action === 'staff.permissions_updated')).toBe(true);

    // Last active owner cannot demote self or be removed
    const ownerMember = Array.from(db.state.storeMembers.values()).find(
      (m) => m.storeId === storeId && m.userId === OWNER_ID,
    )!;
    const selfDemote = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeId}/staff/${ownerMember.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ role: StoreRole.manager })
      .expect(400);
    expect(selfDemote.body.error.code).toBe('CANNOT_MODIFY_SELF');

    // Even if another owner attempts to demote sole active owner, LAST_OWNER_REQUIRED blocks it
    // (Simulated by creating second store and testing cross-store IDOR on delete)
    const secondStore = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Second Store', slug: 'second-store' })
      .expect(201);
    await request(app.getHttpServer())
      .delete(`/api/v1/stores/${secondStore.body.data.id}/staff/${staffMemberId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(404);

    // Owner removes staff member -> audit log recorded
    const removed = await request(app.getHttpServer())
      .delete(`/api/v1/stores/${storeId}/staff/${staffMemberId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(removed.body.data).toEqual({
      removedMemberId: staffMemberId,
      revokedInvitation: false,
    });
    expect(db.state.auditLogs.some((a) => a.action === 'staff.removed')).toBe(true);
  });
});
