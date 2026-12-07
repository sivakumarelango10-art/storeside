import {
  CouponDiscountType,
  InventoryMovementReason,
  MemberStatus,
  NotificationChannel,
  NotificationStatus,
  OrderAddressType,
  OrderStatus,
  PaymentStatus,
  PlatformRole,
  Prisma,
  ProductStatus,
  RefundStatus,
  ShipmentStatus,
  StockReservationStatus,
  StoreRole,
  StoreStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertSafeTestPostgresUrl, createIsolatedPostgresClient } from './pg-test-harness';

const INTEGRATION_URL = assertSafeTestPostgresUrl(
  process.env['INTEGRATION_DATABASE_URL'],
  process.env['RUN_PG_INTEGRATION_TESTS'],
  process.env['DATABASE_URL'],
);

type PostgresTestRole = 'postgres' | 'anon' | 'authenticated' | 'service_role';

interface TableSpec {
  readonly name: string;
  readonly dummyUpdateCol: string;
  readonly anonReadable: boolean;
  readonly authReadable: boolean;
  readonly serverOnly: boolean;
}

const PUBLIC_TABLE_SPECS: readonly TableSpec[] = [
  // 7 public catalog & SaaS plan tables
  {
    name: 'categories',
    dummyUpdateCol: 'id',
    anonReadable: true,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'products',
    dummyUpdateCol: 'id',
    anonReadable: true,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'product_variants',
    dummyUpdateCol: 'id',
    anonReadable: true,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'product_categories',
    dummyUpdateCol: 'store_id',
    anonReadable: true,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'product_media',
    dummyUpdateCol: 'id',
    anonReadable: true,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'plans',
    dummyUpdateCol: 'id',
    anonReadable: true,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'entitlements',
    dummyUpdateCol: 'id',
    anonReadable: true,
    authReadable: true,
    serverOnly: false,
  },

  // 25 authenticated-only readable tenant, customer & order tables
  {
    name: 'users',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'stores',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'store_members',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'store_domains',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'inventory_items',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'inventory_movements',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'customers',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'customer_addresses',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'user_addresses',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'carts',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'cart_items',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'checkout_sessions',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'orders',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'order_items',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'order_addresses',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'order_status_history',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'payments',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'refunds',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'shipments',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'shipment_events',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'coupons',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'coupon_redemptions',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'subscriptions',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'audit_logs',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },
  {
    name: 'notifications',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: true,
    serverOnly: false,
  },

  // 5 server-only tables
  {
    name: 'stock_reservations',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: false,
    serverOnly: true,
  },
  {
    name: 'stock_reservation_groups',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: false,
    serverOnly: true,
  },
  {
    name: 'payment_events',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: false,
    serverOnly: true,
  },
  {
    name: 'webhook_events',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: false,
    serverOnly: true,
  },
  {
    name: 'outbox_events',
    dummyUpdateCol: 'id',
    anonReadable: false,
    authReadable: false,
    serverOnly: true,
  },
];

class IntentionalRollbackError extends Error {
  constructor() {
    super('Intentional transaction rollback after test probe');
  }
}

function getSqlState(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { code?: unknown; meta?: unknown };
    if (typeof candidate.meta === 'object' && candidate.meta !== null && 'code' in candidate.meta) {
      const metaCode = (candidate.meta as { code?: unknown }).code;
      if (typeof metaCode === 'string' && /^\d{5}$/.test(metaCode)) {
        return metaCode;
      }
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      const metaCode = error.meta?.['code'];
      return typeof metaCode === 'string' ? metaCode : error.code;
    }
    return typeof candidate.code === 'string' ? candidate.code : undefined;
  }
  return undefined;
}

describe('Module 6 P1: Live PostgreSQL 17 RLS, Grants, Sequences, Functions & Tenant Isolation', () => {
  let conn: ReturnType<typeof createIsolatedPostgresClient>;

  beforeAll(async () => {
    conn = createIsolatedPostgresClient(INTEGRATION_URL);
    await conn.$connect();
  });

  beforeEach(async () => {
    await conn.$executeRawUnsafe(
      `TRUNCATE TABLE
        public.outbox_events,
        public.webhook_events,
        public.notifications,
        public.audit_logs,
        public.subscriptions,
        public.coupon_redemptions,
        public.coupons,
        public.entitlements,
        public.plans,
        public.shipment_events,
        public.shipments,
        public.refunds,
        public.payment_events,
        public.payments,
        public.order_status_history,
        public.order_addresses,
        public.order_items,
        public.orders,
        public.stock_reservations,
        public.stock_reservation_groups,
        public.checkout_sessions,
        public.cart_items,
        public.carts,
        public.user_addresses,
        public.customer_addresses,
        public.customers,
        public.inventory_movements,
        public.inventory_items,
        public.product_media,
        public.product_categories,
        public.product_variants,
        public.products,
        public.categories,
        public.store_domains,
        public.store_members,
        public.stores,
        public.users,
        auth.users
      RESTART IDENTITY CASCADE`,
    );
  });

  afterAll(async () => {
    await conn?.$disconnect();
  });

  async function withRole<T>(
    role: PostgresTestRole,
    userId: string | null,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    let captured!: T;
    try {
      await conn.$transaction(async (tx) => {
        if (role !== 'postgres') {
          await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
        }
        await tx.$executeRaw`SELECT set_config('request.jwt.claim.sub', ${userId ?? ''}, true)`;
        captured = await fn(tx);
        throw new IntentionalRollbackError();
      });
    } catch (error: unknown) {
      if (!(error instanceof IntentionalRollbackError)) {
        throw error;
      }
    }
    return captured;
  }

  async function withRolledBackPostgres(
    fn: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    try {
      await conn.$transaction(async (tx) => {
        await fn(tx);
        throw new IntentionalRollbackError();
      });
    } catch (error: unknown) {
      if (!(error instanceof IntentionalRollbackError)) {
        throw error;
      }
    }
  }

  async function expectSqlState42501(
    tx: Prisma.TransactionClient,
    label: string,
    op: () => Promise<unknown>,
  ): Promise<void> {
    await tx.$executeRawUnsafe('SAVEPOINT rls_assert_sp');
    try {
      await op();
      throw new Error(`Expected PostgreSQL permission denied (42501) for ${label}`);
    } catch (error: unknown) {
      const sqlState = getSqlState(error);
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT rls_assert_sp');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT rls_assert_sp');
      expect(sqlState, `${label} returned SQLSTATE "${sqlState ?? 'unknown'}"`).toBe('42501');
      return;
    }
  }

  async function insertAuthUsers(users: Array<{ id: string; email: string }>): Promise<void> {
    for (const u of users) {
      await conn.$executeRaw`INSERT INTO auth.users (id, email) VALUES (${u.id}::uuid, ${u.email})`;
    }
  }

  it('enforces least-privilege table grants across all 37 public tables and locks all 5 server-only tables', async () => {
    expect(PUBLIC_TABLE_SPECS).toHaveLength(37);
    expect(PUBLIC_TABLE_SPECS.filter((t) => t.serverOnly)).toHaveLength(5);

    const adminId = randomUUID();
    const adminEmail = `admin-${adminId}@example.com`;
    await insertAuthUsers([{ id: adminId, email: adminEmail }]);
    await conn.user.create({
      data: {
        id: adminId,
        email: adminEmail,
        platformRole: PlatformRole.super_admin,
        isActive: true,
      },
    });

    // 1. Inspect catalog ACLs: zero PUBLIC grants; exact anon (7), authenticated (32), service_role (37)
    const tableGrants = await conn.$queryRaw<
      Array<{
        table_name: string;
        rls_enabled: boolean;
        has_public_grant: boolean;
        anon_privs: string[] | null;
        auth_privs: string[] | null;
        service_privs: string[] | null;
      }>
    >`
      select
        c.relname as table_name,
        c.relrowsecurity as rls_enabled,
        exists (
          select 1 from aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
          where a.grantee = 0
        ) as has_public_grant,
        array(
          select a.privilege_type
          from aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
          where a.grantee = 'anon'::regrole::oid
          order by a.privilege_type
        ) as anon_privs,
        array(
          select a.privilege_type
          from aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
          where a.grantee = 'authenticated'::regrole::oid
          order by a.privilege_type
        ) as auth_privs,
        array(
          select a.privilege_type
          from aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
          where a.grantee = 'service_role'::regrole::oid
          order by a.privilege_type
        ) as service_privs
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname
    `;

    expect(tableGrants).toHaveLength(37);
    const grantsByTable = new Map(tableGrants.map((row) => [row.table_name, row]));

    // 1b. Inspect effective table privileges via has_table_privilege across all 37 tables
    const effectiveTablePrivs = await conn.$queryRaw<
      Array<{
        table_name: string;
        anon_sel: boolean;
        anon_ins: boolean;
        anon_upd: boolean;
        anon_del: boolean;
        anon_trunc: boolean;
        anon_ref: boolean;
        anon_trig: boolean;
        auth_sel: boolean;
        auth_ins: boolean;
        auth_upd: boolean;
        auth_del: boolean;
        auth_trunc: boolean;
        auth_ref: boolean;
        auth_trig: boolean;
        srv_all_eight: boolean;
      }>
    >`
      select
        c.relname as table_name,
        has_table_privilege('anon', c.oid, 'SELECT') as anon_sel,
        has_table_privilege('anon', c.oid, 'INSERT') as anon_ins,
        has_table_privilege('anon', c.oid, 'UPDATE') as anon_upd,
        has_table_privilege('anon', c.oid, 'DELETE') as anon_del,
        has_table_privilege('anon', c.oid, 'TRUNCATE') as anon_trunc,
        has_table_privilege('anon', c.oid, 'REFERENCES') as anon_ref,
        has_table_privilege('anon', c.oid, 'TRIGGER') as anon_trig,
        has_table_privilege('authenticated', c.oid, 'SELECT') as auth_sel,
        has_table_privilege('authenticated', c.oid, 'INSERT') as auth_ins,
        has_table_privilege('authenticated', c.oid, 'UPDATE') as auth_upd,
        has_table_privilege('authenticated', c.oid, 'DELETE') as auth_del,
        has_table_privilege('authenticated', c.oid, 'TRUNCATE') as auth_trunc,
        has_table_privilege('authenticated', c.oid, 'REFERENCES') as auth_ref,
        has_table_privilege('authenticated', c.oid, 'TRIGGER') as auth_trig,
        (
          has_table_privilege('service_role', c.oid, 'SELECT')
          and has_table_privilege('service_role', c.oid, 'INSERT')
          and has_table_privilege('service_role', c.oid, 'MAINTAIN')
          and has_table_privilege('service_role', c.oid, 'UPDATE')
          and has_table_privilege('service_role', c.oid, 'DELETE')
          and has_table_privilege('service_role', c.oid, 'TRUNCATE')
          and has_table_privilege('service_role', c.oid, 'REFERENCES')
          and has_table_privilege('service_role', c.oid, 'TRIGGER')
        ) as srv_all_eight
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname
    `;
    const effectiveByTable = new Map(effectiveTablePrivs.map((row) => [row.table_name, row]));

    for (const spec of PUBLIC_TABLE_SPECS) {
      const row = grantsByTable.get(spec.name);
      expect(row, `Missing table metadata for public.${spec.name}`).toBeDefined();
      expect(row?.rls_enabled, `RLS must be enabled on public.${spec.name}`).toBe(true);
      expect(row?.has_public_grant, `PUBLIC must hold zero grants on public.${spec.name}`).toBe(
        false,
      );
      expect(row?.anon_privs ?? []).toEqual(spec.anonReadable ? ['SELECT'] : []);
      expect(row?.auth_privs ?? []).toEqual(spec.authReadable ? ['SELECT'] : []);
      expect(row?.service_privs ?? []).toEqual([
        'DELETE',
        'INSERT',
        'MAINTAIN',
        'REFERENCES',
        'SELECT',
        'TRIGGER',
        'TRUNCATE',
        'UPDATE',
      ]);

      const eff = effectiveByTable.get(spec.name);
      expect(eff, `Missing effective table privilege row for public.${spec.name}`).toBeDefined();
      expect(eff).toEqual({
        table_name: spec.name,
        anon_sel: spec.anonReadable,
        anon_ins: false,
        anon_upd: false,
        anon_del: false,
        anon_trunc: false,
        anon_ref: false,
        anon_trig: false,
        auth_sel: spec.authReadable,
        auth_ins: false,
        auth_upd: false,
        auth_del: false,
        auth_trunc: false,
        auth_ref: false,
        auth_trig: false,
        srv_all_eight: true,
      });
    }

    // 1c. Inspect pg_attribute.attacl and effective has_column_privilege across EVERY non-dropped column
    const colPrivRows = await conn.$queryRaw<
      Array<{
        table_name: string;
        column_name: string;
        has_client_or_public_attacl: boolean;
        anon_col_sel: boolean;
        anon_col_ins: boolean;
        anon_col_upd: boolean;
        anon_col_ref: boolean;
        auth_col_sel: boolean;
        auth_col_ins: boolean;
        auth_col_upd: boolean;
        auth_col_ref: boolean;
        srv_col_all: boolean;
      }>
    >`
      select
        c.relname as table_name,
        a.attname as column_name,
        exists (
          select 1 from aclexplode(a.attacl) acl
          where acl.grantee in (0, 'anon'::regrole::oid, 'authenticated'::regrole::oid)
        ) as has_client_or_public_attacl,
        has_column_privilege('anon', c.oid, a.attname, 'SELECT') as anon_col_sel,
        has_column_privilege('anon', c.oid, a.attname, 'INSERT') as anon_col_ins,
        has_column_privilege('anon', c.oid, a.attname, 'UPDATE') as anon_col_upd,
        has_column_privilege('anon', c.oid, a.attname, 'REFERENCES') as anon_col_ref,
        has_column_privilege('authenticated', c.oid, a.attname, 'SELECT') as auth_col_sel,
        has_column_privilege('authenticated', c.oid, a.attname, 'INSERT') as auth_col_ins,
        has_column_privilege('authenticated', c.oid, a.attname, 'UPDATE') as auth_col_upd,
        has_column_privilege('authenticated', c.oid, a.attname, 'REFERENCES') as auth_col_ref,
        (
          has_column_privilege('service_role', c.oid, a.attname, 'SELECT')
          and has_column_privilege('service_role', c.oid, a.attname, 'INSERT')
          and has_column_privilege('service_role', c.oid, a.attname, 'UPDATE')
          and has_column_privilege('service_role', c.oid, a.attname, 'REFERENCES')
        ) as srv_col_all
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind = 'r'
        and a.attnum > 0
        and not a.attisdropped
      order by c.relname, a.attnum
    `;

    const specByName = new Map(PUBLIC_TABLE_SPECS.map((s) => [s.name, s]));
    const checkedTables = new Set<string>();
    for (const col of colPrivRows) {
      const spec = specByName.get(col.table_name);
      expect(spec, `Unexpected public table in pg_attribute: ${col.table_name}`).toBeDefined();
      checkedTables.add(col.table_name);
      expect(col.has_client_or_public_attacl, `${col.table_name}.${col.column_name} attacl`).toBe(
        false,
      );
      expect(col.anon_col_sel, `${col.table_name}.${col.column_name} anon SELECT`).toBe(
        spec?.anonReadable,
      );
      expect(col.anon_col_ins, `${col.table_name}.${col.column_name} anon INSERT`).toBe(false);
      expect(col.anon_col_upd, `${col.table_name}.${col.column_name} anon UPDATE`).toBe(false);
      expect(col.anon_col_ref, `${col.table_name}.${col.column_name} anon REFERENCES`).toBe(false);
      expect(col.auth_col_sel, `${col.table_name}.${col.column_name} auth SELECT`).toBe(
        spec?.authReadable,
      );
      expect(col.auth_col_ins, `${col.table_name}.${col.column_name} auth INSERT`).toBe(false);
      expect(col.auth_col_upd, `${col.table_name}.${col.column_name} auth UPDATE`).toBe(false);
      expect(col.auth_col_ref, `${col.table_name}.${col.column_name} auth REFERENCES`).toBe(false);
      expect(col.srv_col_all, `${col.table_name}.${col.column_name} service_role`).toBe(true);
    }
    expect(checkedTables.size).toBe(37);

    // 1d. Verify any existing sequences in public deny PUBLIC, anon, and authenticated
    const existingSequences = await conn.$queryRaw<
      Array<{
        seq_name: string;
        has_public_grant: boolean;
        anon_any: boolean;
        auth_any: boolean;
      }>
    >`
      select
        c.relname as seq_name,
        exists (
          select 1 from aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
          where a.grantee = 0
        ) as has_public_grant,
        (
          has_sequence_privilege('anon', c.oid, 'USAGE')
          or has_sequence_privilege('anon', c.oid, 'SELECT')
          or has_sequence_privilege('anon', c.oid, 'UPDATE')
        ) as anon_any,
        (
          has_sequence_privilege('authenticated', c.oid, 'USAGE')
          or has_sequence_privilege('authenticated', c.oid, 'SELECT')
          or has_sequence_privilege('authenticated', c.oid, 'UPDATE')
        ) as auth_any
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'S'
      order by c.relname
    `;
    for (const seq of existingSequences) {
      expect(seq.has_public_grant, `PUBLIC sequence grant on ${seq.seq_name}`).toBe(false);
      expect(seq.anon_any, `anon sequence privilege on ${seq.seq_name}`).toBe(false);
      expect(seq.auth_any, `authenticated sequence privilege on ${seq.seq_name}`).toBe(false);
    }

    // 2. Runtime execution checks as anon across all 37 tables
    await withRole('anon', null, async (tx) => {
      for (const spec of PUBLIC_TABLE_SPECS) {
        if (spec.anonReadable) {
          await tx.$queryRawUnsafe(`SELECT count(*)::int AS cnt FROM public.${spec.name}`);
        } else {
          await expectSqlState42501(tx, `anon SELECT ${spec.name}`, () =>
            tx.$queryRawUnsafe(`SELECT * FROM public.${spec.name} LIMIT 1`),
          );
        }

        await expectSqlState42501(tx, `anon INSERT ${spec.name}`, () =>
          tx.$executeRawUnsafe(`INSERT INTO public.${spec.name} DEFAULT VALUES`),
        );
        await expectSqlState42501(tx, `anon UPDATE ${spec.name}`, () =>
          tx.$executeRawUnsafe(
            `UPDATE public.${spec.name} SET ${spec.dummyUpdateCol} = ${spec.dummyUpdateCol} WHERE false`,
          ),
        );
        await expectSqlState42501(tx, `anon DELETE ${spec.name}`, () =>
          tx.$executeRawUnsafe(`DELETE FROM public.${spec.name} WHERE false`),
        );
        await expectSqlState42501(tx, `anon TRUNCATE ${spec.name}`, () =>
          tx.$executeRawUnsafe(`TRUNCATE TABLE public.${spec.name}`),
        );
      }
    });

    // 3. Runtime execution checks as super_admin authenticated across all 37 tables
    await withRole('authenticated', adminId, async (tx) => {
      for (const spec of PUBLIC_TABLE_SPECS) {
        if (spec.authReadable) {
          await tx.$queryRawUnsafe(`SELECT count(*)::int AS cnt FROM public.${spec.name}`);
        } else {
          await expectSqlState42501(tx, `authenticated SELECT server-only ${spec.name}`, () =>
            tx.$queryRawUnsafe(`SELECT * FROM public.${spec.name} LIMIT 1`),
          );
        }

        await expectSqlState42501(tx, `authenticated INSERT ${spec.name}`, () =>
          tx.$executeRawUnsafe(`INSERT INTO public.${spec.name} DEFAULT VALUES`),
        );
        await expectSqlState42501(tx, `authenticated UPDATE ${spec.name}`, () =>
          tx.$executeRawUnsafe(
            `UPDATE public.${spec.name} SET ${spec.dummyUpdateCol} = ${spec.dummyUpdateCol} WHERE false`,
          ),
        );
        await expectSqlState42501(tx, `authenticated DELETE ${spec.name}`, () =>
          tx.$executeRawUnsafe(`DELETE FROM public.${spec.name} WHERE false`),
        );
        await expectSqlState42501(tx, `authenticated TRUNCATE ${spec.name}`, () =>
          tx.$executeRawUnsafe(`TRUNCATE TABLE public.${spec.name}`),
        );
      }
    });
  });

  it('removes prior column-level grants and clears pg_attribute.attacl via table-level REVOKE ALL', async () => {
    await withRolledBackPostgres(async (tx) => {
      // Simulate pre-existing column-level grants before running Migration 0015's table-level REVOKE
      await tx.$executeRawUnsafe('GRANT UPDATE (grand_total) ON public.orders TO authenticated;');
      await tx.$executeRawUnsafe('GRANT SELECT (email) ON public.users TO anon;');

      const beforeRevoke = await tx.$queryRaw<
        Array<{
          table_name: string;
          column_name: string;
          has_attacl_auth_update: boolean;
          has_attacl_anon_select: boolean;
          eff_auth_upd: boolean;
          eff_anon_sel: boolean;
        }>
      >`
        select
          c.relname as table_name,
          a.attname as column_name,
          exists (
            select 1 from aclexplode(a.attacl) acl
            where acl.grantee = 'authenticated'::regrole::oid and acl.privilege_type = 'UPDATE'
          ) as has_attacl_auth_update,
          exists (
            select 1 from aclexplode(a.attacl) acl
            where acl.grantee = 'anon'::regrole::oid and acl.privilege_type = 'SELECT'
          ) as has_attacl_anon_select,
          has_column_privilege('authenticated', 'public.orders'::regclass, 'grand_total', 'UPDATE') as eff_auth_upd,
          has_column_privilege('anon', 'public.users'::regclass, 'email', 'SELECT') as eff_anon_sel
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and (
            (c.relname = 'orders' and a.attname = 'grand_total')
            or (c.relname = 'users' and a.attname = 'email')
          )
        order by c.relname
      `;

      expect(beforeRevoke).toHaveLength(2);
      const ordersBefore = beforeRevoke.find((r) => r.table_name === 'orders');
      const usersBefore = beforeRevoke.find((r) => r.table_name === 'users');
      expect(ordersBefore?.has_attacl_auth_update).toBe(true);
      expect(ordersBefore?.eff_auth_upd).toBe(true);
      expect(usersBefore?.has_attacl_anon_select).toBe(true);
      expect(usersBefore?.eff_anon_sel).toBe(true);

      // Verify effective column grant actually succeeds before REVOKE
      await tx.$executeRawUnsafe('SAVEPOINT col_pre_revoke_sp');
      await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
      await tx.$executeRawUnsafe('UPDATE public.orders SET grand_total = grand_total WHERE false;');
      await tx.$executeRawUnsafe('SET LOCAL ROLE anon');
      await tx.$queryRawUnsafe('SELECT email FROM public.users LIMIT 1');
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT col_pre_revoke_sp');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT col_pre_revoke_sp');

      // Apply the exact table-level REVOKE statement from Migration 0015
      await tx.$executeRawUnsafe(
        'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM public, anon, authenticated;',
      );

      const afterRevoke = await tx.$queryRaw<
        Array<{
          table_name: string;
          has_any_client_attacl: boolean;
          eff_auth_upd: boolean;
          eff_anon_sel: boolean;
        }>
      >`
        select
          c.relname as table_name,
          exists (
            select 1 from aclexplode(a.attacl) acl
            where acl.grantee in (0, 'anon'::regrole::oid, 'authenticated'::regrole::oid)
          ) as has_any_client_attacl,
          has_column_privilege('authenticated', 'public.orders'::regclass, 'grand_total', 'UPDATE') as eff_auth_upd,
          has_column_privilege('anon', 'public.users'::regclass, 'email', 'SELECT') as eff_anon_sel
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and (
            (c.relname = 'orders' and a.attname = 'grand_total')
            or (c.relname = 'users' and a.attname = 'email')
          )
        order by c.relname
      `;

      for (const row of afterRevoke) {
        expect(row.has_any_client_attacl).toBe(false);
        expect(row.eff_auth_upd).toBe(false);
        expect(row.eff_anon_sel).toBe(false);
      }

      await tx.$executeRawUnsafe('SAVEPOINT col_post_revoke_auth_sp');
      await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
      await expectSqlState42501(
        tx,
        'authenticated column UPDATE revoked on orders.grand_total',
        () =>
          tx.$executeRawUnsafe('UPDATE public.orders SET grand_total = grand_total WHERE false;'),
      );
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT col_post_revoke_auth_sp');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT col_post_revoke_auth_sp');

      await tx.$executeRawUnsafe('SAVEPOINT col_post_revoke_anon_sp');
      await tx.$executeRawUnsafe('SET LOCAL ROLE anon');
      await expectSqlState42501(tx, 'anon column SELECT revoked on users.email', () =>
        tx.$queryRawUnsafe('SELECT email FROM public.users LIMIT 1'),
      );
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT col_post_revoke_anon_sp');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT col_post_revoke_anon_sp');
    });
  });

  it('allows anon and standard users active-only plans/entitlements without helper errors while super_admin sees inactive rows', async () => {
    const userId = randomUUID();
    const adminId = randomUUID();
    const activePlanId = randomUUID();
    const inactivePlanId = randomUUID();

    await insertAuthUsers([
      { id: userId, email: `u-${userId}@example.com` },
      { id: adminId, email: `a-${adminId}@example.com` },
    ]);

    await conn.user.createMany({
      data: [
        { id: userId, email: `u-${userId}@example.com`, platformRole: PlatformRole.user },
        {
          id: adminId,
          email: `a-${adminId}@example.com`,
          platformRole: PlatformRole.super_admin,
          isActive: true,
        },
      ],
    });

    await conn.plan.createMany({
      data: [
        {
          id: activePlanId,
          code: 'starter_active',
          name: 'Starter Active',
          priceMonthly: new Prisma.Decimal('999.00'),
          isActive: true,
        },
        {
          id: inactivePlanId,
          code: 'legacy_hidden',
          name: 'Legacy Hidden',
          priceMonthly: new Prisma.Decimal('499.00'),
          isActive: false,
        },
      ],
    });

    await conn.entitlement.createMany({
      data: [
        { planId: activePlanId, key: 'max_products', limitValue: 100, featureEnabled: true },
        { planId: inactivePlanId, key: 'legacy_quota', limitValue: 5, featureEnabled: false },
      ],
    });

    const anonResult = await withRole('anon', null, async (tx) => {
      const plans = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.plans`;
      const entitlements = await tx.$queryRaw<Array<{ plan_id: string }>>`
        SELECT plan_id FROM public.entitlements
      `;
      return { plans, entitlements };
    });

    expect(anonResult.plans.map((p) => p.id)).toEqual([activePlanId]);
    expect(anonResult.entitlements.map((e) => e.plan_id)).toEqual([activePlanId]);

    const userResult = await withRole('authenticated', userId, async (tx) => {
      const plans = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.plans`;
      const entitlements = await tx.$queryRaw<Array<{ plan_id: string }>>`
        SELECT plan_id FROM public.entitlements
      `;
      return { plans, entitlements };
    });

    expect(userResult.plans.map((p) => p.id)).toEqual([activePlanId]);
    expect(userResult.entitlements.map((e) => e.plan_id)).toEqual([activePlanId]);

    const adminResult = await withRole('authenticated', adminId, async (tx) => {
      const plans = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.plans ORDER BY code
      `;
      const entitlements = await tx.$queryRaw<Array<{ plan_id: string }>>`
        SELECT plan_id FROM public.entitlements ORDER BY key
      `;
      return { plans, entitlements };
    });

    expect(adminResult.plans.map((p) => p.id).sort()).toEqual(
      [activePlanId, inactivePlanId].sort(),
    );
    expect(adminResult.entitlements.map((e) => e.plan_id).sort()).toEqual(
      [activePlanId, inactivePlanId].sort(),
    );
  });

  it('locks future public tables, sequences, and functions for PUBLIC/anon/authenticated while preserving service_role and postgres', async () => {
    // Verify pg_default_acl for postgres in public has no anon/authenticated/PUBLIC (0) entries
    const defaultAcls = await conn.$queryRaw<
      Array<{
        obj_type: string;
        has_public: boolean;
        has_anon: boolean;
        has_auth: boolean;
        has_service_role: boolean;
      }>
    >`
      select
        d.defaclobjtype::text as obj_type,
        exists (
          select 1 from aclexplode(d.defaclacl) a where a.grantee = 0
        ) as has_public,
        exists (
          select 1 from aclexplode(d.defaclacl) a where a.grantee = 'anon'::regrole::oid
        ) as has_anon,
        exists (
          select 1 from aclexplode(d.defaclacl) a where a.grantee = 'authenticated'::regrole::oid
        ) as has_auth,
        exists (
          select 1 from aclexplode(d.defaclacl) a where a.grantee = 'service_role'::regrole::oid
        ) as has_service_role
      from pg_default_acl d
      join pg_namespace n on n.oid = d.defaclnamespace
      where d.defaclrole = 'postgres'::regrole
        and n.nspname = 'public'
      order by obj_type
    `;

    const aclByType = new Map(defaultAcls.map((row) => [row.obj_type, row]));
    for (const objType of ['S', 'f', 'r'] as const) {
      const entry = aclByType.get(objType);
      expect(
        entry,
        `Missing pg_default_acl entry for postgres in public (${objType})`,
      ).toBeDefined();
      expect(entry?.has_public).toBe(false);
      expect(entry?.has_anon).toBe(false);
      expect(entry?.has_auth).toBe(false);
      expect(entry?.has_service_role).toBe(true);
    }

    await withRolledBackPostgres(async (tx) => {
      await tx.$executeRawUnsafe(`
        CREATE TABLE public.__rls_future_probe (
          id bigserial primary key,
          note text not null
        );
      `);
      await tx.$executeRawUnsafe(`INSERT INTO public.__rls_future_probe (note) VALUES ('seed');`);
      await tx.$executeRawUnsafe(`
        CREATE FUNCTION public.__rls_future_fn_probe(x integer)
        RETURNS integer
        LANGUAGE sql
        AS $$ SELECT x + 1; $$;
      `);

      // Verify anon is denied on future table, bigserial sequence, and function
      await tx.$executeRawUnsafe('SAVEPOINT role_anon_sp');
      await tx.$executeRawUnsafe('SET LOCAL ROLE anon');
      await expectSqlState42501(tx, 'anon SELECT future table', () =>
        tx.$queryRawUnsafe('SELECT * FROM public.__rls_future_probe'),
      );
      await expectSqlState42501(tx, 'anon INSERT future table', () =>
        tx.$executeRawUnsafe(`INSERT INTO public.__rls_future_probe (note) VALUES ('x')`),
      );
      await expectSqlState42501(tx, 'anon TRUNCATE future table', () =>
        tx.$executeRawUnsafe('TRUNCATE TABLE public.__rls_future_probe'),
      );
      await expectSqlState42501(tx, 'anon nextval future sequence', () =>
        tx.$queryRawUnsafe(`SELECT nextval('public.__rls_future_probe_id_seq')`),
      );
      await expectSqlState42501(tx, 'anon EXECUTE future function', () =>
        tx.$queryRawUnsafe('SELECT public.__rls_future_fn_probe(1)'),
      );
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT role_anon_sp');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT role_anon_sp');

      // Verify authenticated is also denied on future table, bigserial sequence, and function
      await tx.$executeRawUnsafe('SAVEPOINT role_auth_sp');
      await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
      await expectSqlState42501(tx, 'authenticated SELECT future table', () =>
        tx.$queryRawUnsafe('SELECT * FROM public.__rls_future_probe'),
      );
      await expectSqlState42501(tx, 'authenticated INSERT future table', () =>
        tx.$executeRawUnsafe(`INSERT INTO public.__rls_future_probe (note) VALUES ('y')`),
      );
      await expectSqlState42501(tx, 'authenticated UPDATE future table', () =>
        tx.$executeRawUnsafe(`UPDATE public.__rls_future_probe SET note = 'z' WHERE false`),
      );
      await expectSqlState42501(tx, 'authenticated DELETE future table', () =>
        tx.$executeRawUnsafe('DELETE FROM public.__rls_future_probe WHERE false'),
      );
      await expectSqlState42501(tx, 'authenticated TRUNCATE future table', () =>
        tx.$executeRawUnsafe('TRUNCATE TABLE public.__rls_future_probe'),
      );
      await expectSqlState42501(tx, 'authenticated nextval future sequence', () =>
        tx.$queryRawUnsafe(`SELECT nextval('public.__rls_future_probe_id_seq')`),
      );
      await expectSqlState42501(tx, 'authenticated setval future sequence', () =>
        tx.$queryRawUnsafe(`SELECT setval('public.__rls_future_probe_id_seq', 99)`),
      );
      await expectSqlState42501(tx, 'authenticated EXECUTE future function', () =>
        tx.$queryRawUnsafe('SELECT public.__rls_future_fn_probe(1)'),
      );
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT role_auth_sp');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT role_auth_sp');

      // Verify postgres (owner) and service_role retain full CRUD, sequence, and function execution permissions
      const pgFnRows = await tx.$queryRawUnsafe<Array<{ res: number }>>(
        'SELECT public.__rls_future_fn_probe(41)::int AS res',
      );
      expect(pgFnRows[0]?.res).toBe(42);

      await tx.$executeRawUnsafe('SAVEPOINT role_service_sp');
      await tx.$executeRawUnsafe('SET LOCAL ROLE service_role');
      const seqRows = await tx.$queryRawUnsafe<Array<{ val: bigint }>>(
        `SELECT nextval('public.__rls_future_probe_id_seq') AS val`,
      );
      expect(Number(seqRows[0]?.val)).toBeGreaterThanOrEqual(2);
      await tx.$executeRawUnsafe(
        `INSERT INTO public.__rls_future_probe (note) VALUES ('service-ok');`,
      );
      const fnRows = await tx.$queryRawUnsafe<Array<{ res: number }>>(
        'SELECT public.__rls_future_fn_probe(41)::int AS res',
      );
      expect(fnRows[0]?.res).toBe(42);
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT role_service_sp');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT role_service_sp');

      // Verify explicit GRANT EXECUTE opt-in for authenticated while anon stays blocked
      await tx.$executeRawUnsafe(
        'GRANT EXECUTE ON FUNCTION public.__rls_future_fn_probe(integer) TO authenticated;',
      );
      await tx.$executeRawUnsafe('SAVEPOINT role_optin_auth_sp');
      await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
      const optInRows = await tx.$queryRawUnsafe<Array<{ res: number }>>(
        'SELECT public.__rls_future_fn_probe(9)::int AS res',
      );
      expect(optInRows[0]?.res).toBe(10);
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT role_optin_auth_sp');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT role_optin_auth_sp');

      await tx.$executeRawUnsafe('SAVEPOINT role_optin_anon_sp');
      await tx.$executeRawUnsafe('SET LOCAL ROLE anon');
      await expectSqlState42501(tx, 'anon remains denied after GRANT TO authenticated', () =>
        tx.$queryRawUnsafe('SELECT public.__rls_future_fn_probe(9)'),
      );
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT role_optin_anon_sp');
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT role_optin_anon_sp');
    });
  });

  it('verifies all four private RLS helper ACLs using proacl/aclexplode and checks DDL event-trigger compatibility', async () => {
    const helperAcls = await conn.$queryRaw<
      Array<{
        proname: string;
        has_explicit_acl: boolean;
        anon_effective_exec: boolean;
        auth_effective_exec: boolean;
        has_public_grant: boolean;
        has_explicit_anon_grant: boolean;
        has_explicit_auth_grant: boolean;
      }>
    >`
      select
        p.proname,
        p.proacl is not null as has_explicit_acl,
        has_function_privilege('anon', p.oid, 'EXECUTE') as anon_effective_exec,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_effective_exec,
        exists (
          select 1 from aclexplode(coalesce(p.proacl, array[]::aclitem[])) a
          where a.grantee = 0 and a.privilege_type = 'EXECUTE'
        ) as has_public_grant,
        exists (
          select 1 from aclexplode(coalesce(p.proacl, array[]::aclitem[])) a
          where a.grantee = 'anon'::regrole::oid and a.privilege_type = 'EXECUTE'
        ) as has_explicit_anon_grant,
        exists (
          select 1 from aclexplode(coalesce(p.proacl, array[]::aclitem[])) a
          where a.grantee = 'authenticated'::regrole::oid and a.privilege_type = 'EXECUTE'
        ) as has_explicit_auth_grant
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private'
        and p.proname in (
          'is_public_active_store',
          'is_platform_admin',
          'is_store_customer',
          'is_store_member'
        )
      order by p.proname
    `;

    expect(helperAcls).toHaveLength(4);
    const byName = new Map(helperAcls.map((row) => [row.proname, row]));

    const publicStoreFn = byName.get('is_public_active_store');
    expect(publicStoreFn).toEqual({
      proname: 'is_public_active_store',
      has_explicit_acl: true,
      anon_effective_exec: true,
      auth_effective_exec: true,
      has_public_grant: false,
      has_explicit_anon_grant: true,
      has_explicit_auth_grant: true,
    });

    for (const authOnlyHelper of ['is_platform_admin', 'is_store_customer', 'is_store_member']) {
      expect(byName.get(authOnlyHelper)).toEqual({
        proname: authOnlyHelper,
        has_explicit_acl: true,
        anon_effective_exec: false,
        auth_effective_exec: true,
        has_public_grant: false,
        has_explicit_anon_grant: false,
        has_explicit_auth_grant: true,
      });
    }

    // Check active DDL event triggers and verify CREATE TABLE runs cleanly without trigger failures
    await withRolledBackPostgres(async (tx) => {
      const eventTriggers = await tx.$queryRaw<Array<{ evtname: string; evtevent: string }>>`
        SELECT evtname, evtevent FROM pg_event_trigger ORDER BY evtname
      `;

      await tx.$executeRawUnsafe(`
        CREATE TABLE public.__rls_evt_probe (
          id uuid primary key default gen_random_uuid()
        );
      `);

      const probeMeta = await tx.$queryRaw<Array<{ rls_enabled: boolean }>>`
        SELECT relrowsecurity AS rls_enabled
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = '__rls_evt_probe'
      `;
      expect(probeMeta).toHaveLength(1);

      const hasEnsureRls = eventTriggers.some((t) => t.evtname === 'ensure_rls');
      if (hasEnsureRls) {
        expect(probeMeta[0]?.rls_enabled).toBe(true);
      }
    });
  });

  it('isolates customer user_id-only, customer_id-linked, and guest orders/sessions across all customer-readable tables', async () => {
    const ownerId = randomUUID();
    const customerAUserId = randomUUID();
    const userA2OnlyId = randomUUID();
    const customerBUserId = randomUUID();

    await insertAuthUsers([
      { id: ownerId, email: `o-${ownerId}@example.com` },
      { id: customerAUserId, email: `ca-${customerAUserId}@example.com` },
      { id: userA2OnlyId, email: `ua2-${userA2OnlyId}@example.com` },
      { id: customerBUserId, email: `cb-${customerBUserId}@example.com` },
    ]);

    await conn.user.createMany({
      data: [
        { id: ownerId, email: `o-${ownerId}@example.com` },
        { id: customerAUserId, email: `ca-${customerAUserId}@example.com` },
        { id: userA2OnlyId, email: `ua2-${userA2OnlyId}@example.com` },
        { id: customerBUserId, email: `cb-${customerBUserId}@example.com` },
      ],
    });

    const store = await conn.store.create({
      data: {
        ownerId,
        name: 'Customer Iso Store',
        slug: `cust-iso-${randomUUID().slice(0, 8)}`,
        status: StoreStatus.active,
      },
    });

    const product = await conn.product.create({
      data: {
        storeId: store.id,
        title: 'Iso Shirt',
        slug: 'iso-shirt',
        status: ProductStatus.active,
        basePrice: new Prisma.Decimal('500.00'),
      },
    });

    const variant = await conn.productVariant.create({
      data: {
        storeId: store.id,
        productId: product.id,
        title: 'M',
        sku: 'ISO-M',
        price: new Prisma.Decimal('500.00'),
      },
    });

    const custA = await conn.customer.create({
      data: {
        storeId: store.id,
        userId: customerAUserId,
        email: `ca-${customerAUserId}@example.com`,
      },
    });
    const custB = await conn.customer.create({
      data: {
        storeId: store.id,
        userId: customerBUserId,
        email: `cb-${customerBUserId}@example.com`,
      },
    });

    await conn.customerAddress.createMany({
      data: [
        {
          storeId: store.id,
          customerId: custA.id,
          recipientName: 'A Recip',
          line1: '1 A St',
          city: 'Chennai',
          state: 'TN',
          postalCode: '600001',
          countryCode: 'IN',
        },
        {
          storeId: store.id,
          customerId: custB.id,
          recipientName: 'B Recip',
          line1: '1 B St',
          city: 'Chennai',
          state: 'TN',
          postalCode: '600002',
          countryCode: 'IN',
        },
      ],
    });

    await conn.userAddress.createMany({
      data: [
        {
          userId: customerAUserId,
          recipientName: 'A Home',
          line1: '1 A Home',
          city: 'Chennai',
          state: 'TN',
          postalCode: '600001',
          countryCode: 'IN',
        },
        {
          userId: customerBUserId,
          recipientName: 'B Home',
          line1: '1 B Home',
          city: 'Chennai',
          state: 'TN',
          postalCode: '600002',
          countryCode: 'IN',
        },
      ],
    });

    const cartA = await conn.cart.create({ data: { storeId: store.id, customerId: custA.id } });
    const cartB = await conn.cart.create({ data: { storeId: store.id, customerId: custB.id } });
    const cartGuest = await conn.cart.create({
      data: { storeId: store.id, sessionToken: 'guest-tok-1' },
    });
    const cartUserA2 = await conn.cart.create({
      data: { storeId: store.id, sessionToken: 'ua2-tok-1' },
    });

    await conn.cartItem.createMany({
      data: [
        { storeId: store.id, cartId: cartA.id, variantId: variant.id, quantity: 1 },
        { storeId: store.id, cartId: cartB.id, variantId: variant.id, quantity: 2 },
        { storeId: store.id, cartId: cartGuest.id, variantId: variant.id, quantity: 3 },
      ],
    });

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const csA = await conn.checkoutSession.create({
      data: { storeId: store.id, cartId: cartA.id, customerId: custA.id, userId: null, expiresAt },
    });
    const csA2 = await conn.checkoutSession.create({
      data: {
        storeId: store.id,
        cartId: cartUserA2.id,
        customerId: null,
        userId: userA2OnlyId,
        expiresAt,
      },
    });
    const csB = await conn.checkoutSession.create({
      data: {
        storeId: store.id,
        cartId: cartB.id,
        customerId: custB.id,
        userId: customerBUserId,
        expiresAt,
      },
    });
    const csGuest = await conn.checkoutSession.create({
      data: { storeId: store.id, cartId: cartGuest.id, customerId: null, userId: null, expiresAt },
    });

    async function seedFullOrder(opts: {
      orderNumber: string;
      customerId: string | null;
      userId: string | null;
      checkoutSessionId: string;
    }) {
      const order = await conn.order.create({
        data: {
          storeId: store.id,
          orderNumber: opts.orderNumber,
          customerId: opts.customerId,
          userId: opts.userId,
          checkoutSessionId: opts.checkoutSessionId,
          status: OrderStatus.confirmed,
          paymentStatus: PaymentStatus.paid,
          subtotal: new Prisma.Decimal('500.00'),
          grandTotal: new Prisma.Decimal('500.00'),
        },
      });
      await conn.orderItem.create({
        data: {
          storeId: store.id,
          orderId: order.id,
          productId: product.id,
          variantId: variant.id,
          productTitleSnapshot: 'Iso Shirt',
          variantTitleSnapshot: 'M',
          skuSnapshot: 'ISO-M',
          unitPrice: new Prisma.Decimal('500.00'),
          quantity: 1,
          lineTotal: new Prisma.Decimal('500.00'),
        },
      });
      await conn.orderAddress.create({
        data: {
          storeId: store.id,
          orderId: order.id,
          type: OrderAddressType.shipping,
          recipientName: opts.orderNumber,
          line1: 'Line 1',
          city: 'Chennai',
          state: 'TN',
          postalCode: '600001',
          countryCode: 'IN',
        },
      });
      await conn.orderStatusHistory.create({
        data: {
          storeId: store.id,
          orderId: order.id,
          toStatus: OrderStatus.confirmed,
          actorType: 'customer',
        },
      });
      const payment = await conn.payment.create({
        data: {
          storeId: store.id,
          orderId: order.id,
          provider: 'demo',
          idempotencyKey: `idem-${opts.orderNumber}`,
          amount: new Prisma.Decimal('500.00'),
          status: PaymentStatus.paid,
        },
      });
      await conn.refund.create({
        data: {
          storeId: store.id,
          orderId: order.id,
          paymentId: payment.id,
          provider: 'demo',
          idempotencyKey: `rls-refund-${opts.orderNumber}`,
          amount: new Prisma.Decimal('100.00'),
          status: RefundStatus.succeeded,
        },
      });
      const shipment = await conn.shipment.create({
        data: { storeId: store.id, orderId: order.id, status: ShipmentStatus.in_transit },
      });
      await conn.shipmentEvent.create({
        data: { storeId: store.id, shipmentId: shipment.id, status: ShipmentStatus.in_transit },
      });
      return order;
    }

    const orderA = await seedFullOrder({
      orderNumber: 'ORD-A-1',
      customerId: custA.id,
      userId: null,
      checkoutSessionId: csA.id,
    });
    const orderA2 = await seedFullOrder({
      orderNumber: 'ORD-A2-1',
      customerId: null,
      userId: userA2OnlyId,
      checkoutSessionId: csA2.id,
    });
    await seedFullOrder({
      orderNumber: 'ORD-B-1',
      customerId: custB.id,
      userId: customerBUserId,
      checkoutSessionId: csB.id,
    });
    await seedFullOrder({
      orderNumber: 'ORD-G-1',
      customerId: null,
      userId: null,
      checkoutSessionId: csGuest.id,
    });

    await conn.notification.createMany({
      data: [
        {
          userId: customerAUserId,
          channel: NotificationChannel.email,
          templateKey: 'order_confirmed',
          recipient: 'a@example.com',
          status: NotificationStatus.sent,
        },
        {
          userId: customerBUserId,
          channel: NotificationChannel.email,
          templateKey: 'order_confirmed',
          recipient: 'b@example.com',
          status: NotificationStatus.sent,
        },
      ],
    });

    // Customer A (customer_id-linked, order.userId is null) sees strictly Customer A data only
    const viewA = await withRole('authenticated', customerAUserId, async (tx) => {
      const orders = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.orders`;
      const orderItems = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.order_items
      `;
      const orderAddrs = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.order_addresses
      `;
      const history = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.order_status_history
      `;
      const payments = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.payments
      `;
      const refunds = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.refunds
      `;
      const shipments = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.shipments
      `;
      const shipmentEvents = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.shipment_events
      `;
      const sessions = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.checkout_sessions
      `;
      const carts = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.carts`;
      const cartItems = await tx.$queryRaw<Array<{ cart_id: string }>>`
        SELECT cart_id FROM public.cart_items
      `;
      const customers = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.customers
      `;
      const custAddrs = await tx.$queryRaw<Array<{ customer_id: string }>>`
        SELECT customer_id FROM public.customer_addresses
      `;
      const userAddrs = await tx.$queryRaw<Array<{ user_id: string }>>`
        SELECT user_id FROM public.user_addresses
      `;
      const notifs = await tx.$queryRaw<Array<{ user_id: string }>>`
        SELECT user_id FROM public.notifications
      `;
      return {
        orders,
        orderItems,
        orderAddrs,
        history,
        payments,
        refunds,
        shipments,
        shipmentEvents,
        sessions,
        carts,
        cartItems,
        customers,
        custAddrs,
        userAddrs,
        notifs,
      };
    });

    expect(viewA.orders.map((r) => r.id)).toEqual([orderA.id]);
    expect(viewA.orderItems.map((r) => r.order_id)).toEqual([orderA.id]);
    expect(viewA.orderAddrs.map((r) => r.order_id)).toEqual([orderA.id]);
    expect(viewA.history.map((r) => r.order_id)).toEqual([orderA.id]);
    expect(viewA.payments.map((r) => r.order_id)).toEqual([orderA.id]);
    expect(viewA.refunds.map((r) => r.order_id)).toEqual([orderA.id]);
    expect(viewA.shipments.map((r) => r.order_id)).toEqual([orderA.id]);
    expect(viewA.shipmentEvents).toHaveLength(1);
    expect(viewA.sessions.map((r) => r.id)).toEqual([csA.id]);
    expect(viewA.carts.map((r) => r.id)).toEqual([cartA.id]);
    expect(viewA.cartItems.map((r) => r.cart_id)).toEqual([cartA.id]);
    expect(viewA.customers.map((r) => r.id)).toEqual([custA.id]);
    expect(viewA.custAddrs.map((r) => r.customer_id)).toEqual([custA.id]);
    expect(viewA.userAddrs.map((r) => r.user_id)).toEqual([customerAUserId]);
    expect(viewA.notifs.map((r) => r.user_id)).toEqual([customerAUserId]);

    // User A2 (user_id-only, customer_id is null) sees strictly A2 orders/sessions and 0 others
    const viewA2 = await withRole('authenticated', userA2OnlyId, async (tx) => {
      const orders = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.orders`;
      const orderItems = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.order_items
      `;
      const orderAddrs = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.order_addresses
      `;
      const history = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.order_status_history
      `;
      const payments = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.payments
      `;
      const refunds = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.refunds
      `;
      const shipments = await tx.$queryRaw<Array<{ order_id: string }>>`
        SELECT order_id FROM public.shipments
      `;
      const shipmentEvents = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.shipment_events
      `;
      const sessions = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.checkout_sessions
      `;
      return {
        orders,
        orderItems,
        orderAddrs,
        history,
        payments,
        refunds,
        shipments,
        shipmentEvents,
        sessions,
      };
    });

    expect(viewA2.orders.map((r) => r.id)).toEqual([orderA2.id]);
    expect(viewA2.orderItems.map((r) => r.order_id)).toEqual([orderA2.id]);
    expect(viewA2.orderAddrs.map((r) => r.order_id)).toEqual([orderA2.id]);
    expect(viewA2.history.map((r) => r.order_id)).toEqual([orderA2.id]);
    expect(viewA2.payments.map((r) => r.order_id)).toEqual([orderA2.id]);
    expect(viewA2.refunds.map((r) => r.order_id)).toEqual([orderA2.id]);
    expect(viewA2.shipments.map((r) => r.order_id)).toEqual([orderA2.id]);
    expect(viewA2.shipmentEvents).toHaveLength(1);
    expect(viewA2.sessions.map((r) => r.id)).toEqual([csA2.id]);
  });

  it('enforces multi-tenant isolation, audit_logs role gating, and blocks public draft/deleted product_categories leaks', async () => {
    const ownerA = randomUUID();
    const managerA = randomUUID();
    const staffA = randomUUID();
    const ownerB = randomUUID();
    const outsiderId = randomUUID();

    await insertAuthUsers([
      { id: ownerA, email: `oa-${ownerA}@example.com` },
      { id: managerA, email: `ma-${managerA}@example.com` },
      { id: staffA, email: `sa-${staffA}@example.com` },
      { id: ownerB, email: `ob-${ownerB}@example.com` },
      { id: outsiderId, email: `out-${outsiderId}@example.com` },
    ]);

    await conn.user.createMany({
      data: [
        { id: ownerA, email: `oa-${ownerA}@example.com` },
        { id: managerA, email: `ma-${managerA}@example.com` },
        { id: staffA, email: `sa-${staffA}@example.com` },
        { id: ownerB, email: `ob-${ownerB}@example.com` },
        { id: outsiderId, email: `out-${outsiderId}@example.com` },
      ],
    });

    const storeA = await conn.store.create({
      data: {
        ownerId: ownerA,
        name: 'Store A',
        slug: `store-a-${randomUUID().slice(0, 8)}`,
        status: StoreStatus.active,
      },
    });
    const storeB = await conn.store.create({
      data: {
        ownerId: ownerB,
        name: 'Store B',
        slug: `store-b-${randomUUID().slice(0, 8)}`,
        status: StoreStatus.active,
      },
    });
    const storeC = await conn.store.create({
      data: {
        ownerId: ownerB,
        name: 'Store C Suspended',
        slug: `store-c-${randomUUID().slice(0, 8)}`,
        status: StoreStatus.suspended,
      },
    });

    await conn.storeMember.createMany({
      data: [
        { storeId: storeA.id, userId: ownerA, role: StoreRole.owner, status: MemberStatus.active },
        {
          storeId: storeA.id,
          userId: managerA,
          role: StoreRole.manager,
          status: MemberStatus.active,
        },
        { storeId: storeA.id, userId: staffA, role: StoreRole.staff, status: MemberStatus.active },
        { storeId: storeB.id, userId: ownerB, role: StoreRole.owner, status: MemberStatus.active },
      ],
    });

    await conn.storeDomain.createMany({
      data: [
        { storeId: storeA.id, domain: `a-${storeA.id.slice(0, 8)}.example.com`, isPrimary: true },
        { storeId: storeB.id, domain: `b-${storeB.id.slice(0, 8)}.example.com`, isPrimary: true },
      ],
    });

    const catAActive = await conn.category.create({
      data: { storeId: storeA.id, name: 'Active Cat A', slug: 'active-cat-a', isActive: true },
    });
    const catAInactive = await conn.category.create({
      data: { storeId: storeA.id, name: 'Hidden Cat A', slug: 'hidden-cat-a', isActive: false },
    });
    const catBActive = await conn.category.create({
      data: { storeId: storeB.id, name: 'Active Cat B', slug: 'active-cat-b', isActive: true },
    });
    const catBInactive = await conn.category.create({
      data: { storeId: storeB.id, name: 'Hidden Cat B', slug: 'hidden-cat-b', isActive: false },
    });
    const catCActive = await conn.category.create({
      data: { storeId: storeC.id, name: 'Suspended Cat C', slug: 'active-cat-c', isActive: true },
    });

    const prodAActive = await conn.product.create({
      data: {
        storeId: storeA.id,
        title: 'A Active',
        slug: 'a-active',
        status: ProductStatus.active,
        basePrice: new Prisma.Decimal('100.00'),
      },
    });
    const prodADraft = await conn.product.create({
      data: {
        storeId: storeA.id,
        title: 'A Draft',
        slug: 'a-draft',
        status: ProductStatus.draft,
        basePrice: new Prisma.Decimal('100.00'),
      },
    });
    const prodADeleted = await conn.product.create({
      data: {
        storeId: storeA.id,
        title: 'A Deleted',
        slug: 'a-deleted',
        status: ProductStatus.active,
        deletedAt: new Date(),
        basePrice: new Prisma.Decimal('100.00'),
      },
    });
    const prodBActive = await conn.product.create({
      data: {
        storeId: storeB.id,
        title: 'B Active',
        slug: 'b-active',
        status: ProductStatus.active,
        basePrice: new Prisma.Decimal('200.00'),
      },
    });
    const prodBDraft = await conn.product.create({
      data: {
        storeId: storeB.id,
        title: 'B Draft',
        slug: 'b-draft',
        status: ProductStatus.draft,
        basePrice: new Prisma.Decimal('200.00'),
      },
    });
    const prodCActive = await conn.product.create({
      data: {
        storeId: storeC.id,
        title: 'C Suspended Store Product',
        slug: 'c-active',
        status: ProductStatus.active,
        basePrice: new Prisma.Decimal('300.00'),
      },
    });

    await conn.productCategory.createMany({
      data: [
        { storeId: storeA.id, productId: prodAActive.id, categoryId: catAActive.id },
        { storeId: storeA.id, productId: prodADraft.id, categoryId: catAActive.id },
        { storeId: storeA.id, productId: prodADeleted.id, categoryId: catAActive.id },
        { storeId: storeA.id, productId: prodAActive.id, categoryId: catAInactive.id },
        { storeId: storeB.id, productId: prodBActive.id, categoryId: catBActive.id },
        { storeId: storeC.id, productId: prodCActive.id, categoryId: catCActive.id },
      ],
    });

    const varA = await conn.productVariant.create({
      data: {
        storeId: storeA.id,
        productId: prodAActive.id,
        title: 'A-1',
        sku: 'A-1',
        price: new Prisma.Decimal('100.00'),
        isActive: true,
      },
    });
    const varAInactive = await conn.productVariant.create({
      data: {
        storeId: storeA.id,
        productId: prodAActive.id,
        title: 'A-Inactive',
        sku: 'A-INACT',
        price: new Prisma.Decimal('100.00'),
        isActive: false,
      },
    });
    const varADraftProd = await conn.productVariant.create({
      data: {
        storeId: storeA.id,
        productId: prodADraft.id,
        title: 'A-Draft-Var',
        sku: 'A-DRAFT',
        price: new Prisma.Decimal('100.00'),
        isActive: true,
      },
    });
    const varB = await conn.productVariant.create({
      data: {
        storeId: storeB.id,
        productId: prodBActive.id,
        title: 'B-1',
        sku: 'B-1',
        price: new Prisma.Decimal('200.00'),
        isActive: true,
      },
    });
    const varBDraftProd = await conn.productVariant.create({
      data: {
        storeId: storeB.id,
        productId: prodBDraft.id,
        title: 'B-Draft-Var',
        sku: 'B-DRAFT',
        price: new Prisma.Decimal('200.00'),
        isActive: true,
      },
    });
    const varC = await conn.productVariant.create({
      data: {
        storeId: storeC.id,
        productId: prodCActive.id,
        title: 'C-1',
        sku: 'C-1',
        price: new Prisma.Decimal('300.00'),
        isActive: true,
      },
    });

    const mediaAActive = await conn.productMedia.create({
      data: {
        storeId: storeA.id,
        productId: prodAActive.id,
        storagePath: `stores/${storeA.id}/products/${prodAActive.id}/active.jpg`,
      },
    });
    const mediaADraft = await conn.productMedia.create({
      data: {
        storeId: storeA.id,
        productId: prodADraft.id,
        storagePath: `stores/${storeA.id}/products/${prodADraft.id}/draft.jpg`,
      },
    });
    const mediaADeleted = await conn.productMedia.create({
      data: {
        storeId: storeA.id,
        productId: prodADeleted.id,
        storagePath: `stores/${storeA.id}/products/${prodADeleted.id}/deleted.jpg`,
      },
    });
    const mediaBActive = await conn.productMedia.create({
      data: {
        storeId: storeB.id,
        productId: prodBActive.id,
        storagePath: `stores/${storeB.id}/products/${prodBActive.id}/active.jpg`,
      },
    });
    const mediaBDraft = await conn.productMedia.create({
      data: {
        storeId: storeB.id,
        productId: prodBDraft.id,
        storagePath: `stores/${storeB.id}/products/${prodBDraft.id}/draft.jpg`,
      },
    });
    const mediaCActive = await conn.productMedia.create({
      data: {
        storeId: storeC.id,
        productId: prodCActive.id,
        storagePath: `stores/${storeC.id}/products/${prodCActive.id}/suspended.jpg`,
      },
    });

    const invA = await conn.inventoryItem.create({
      data: { storeId: storeA.id, variantId: varA.id, onHand: 10 },
    });
    const invB = await conn.inventoryItem.create({
      data: { storeId: storeB.id, variantId: varB.id, onHand: 10 },
    });
    await conn.inventoryMovement.createMany({
      data: [
        {
          storeId: storeA.id,
          inventoryItemId: invA.id,
          delta: 10,
          reason: InventoryMovementReason.initial,
        },
        {
          storeId: storeB.id,
          inventoryItemId: invB.id,
          delta: 10,
          reason: InventoryMovementReason.initial,
        },
      ],
    });

    const couponA = await conn.coupon.create({
      data: {
        storeId: storeA.id,
        code: 'SAVE10A',
        discountType: CouponDiscountType.percentage,
        discountValue: new Prisma.Decimal('10.00'),
      },
    });
    await conn.coupon.create({
      data: {
        storeId: storeB.id,
        code: 'SAVE10B',
        discountType: CouponDiscountType.percentage,
        discountValue: new Prisma.Decimal('10.00'),
      },
    });

    const plan = await conn.plan.create({
      data: {
        code: 'growth_plan',
        name: 'Growth',
        priceMonthly: new Prisma.Decimal('1999.00'),
        isActive: true,
      },
    });
    await conn.subscription.createMany({
      data: [
        { storeId: storeA.id, planId: plan.id, status: SubscriptionStatus.active },
        { storeId: storeB.id, planId: plan.id, status: SubscriptionStatus.active },
      ],
    });

    await conn.auditLog.createMany({
      data: [
        { storeId: storeA.id, actorId: ownerA, action: 'store.updated', resourceType: 'store' },
        { storeId: storeB.id, actorId: ownerB, action: 'store.updated', resourceType: 'store' },
      ],
    });

    // Seed Store A vs Store B customer/cart/order child records for tenant isolation checks
    const custStoreA = await conn.customer.create({
      data: { storeId: storeA.id, email: `cust-ta-${storeA.id.slice(0, 8)}@example.com` },
    });
    const custStoreB = await conn.customer.create({
      data: { storeId: storeB.id, email: `cust-tb-${storeB.id.slice(0, 8)}@example.com` },
    });
    await conn.customerAddress.createMany({
      data: [
        {
          storeId: storeA.id,
          customerId: custStoreA.id,
          recipientName: 'Tenant A Cust',
          line1: '10 A Rd',
          city: 'Chennai',
          state: 'TN',
          postalCode: '600001',
          countryCode: 'IN',
        },
        {
          storeId: storeB.id,
          customerId: custStoreB.id,
          recipientName: 'Tenant B Cust',
          line1: '20 B Rd',
          city: 'Chennai',
          state: 'TN',
          postalCode: '600002',
          countryCode: 'IN',
        },
      ],
    });

    const cartStoreA = await conn.cart.create({
      data: { storeId: storeA.id, customerId: custStoreA.id },
    });
    const cartStoreB = await conn.cart.create({
      data: { storeId: storeB.id, customerId: custStoreB.id },
    });
    await conn.cartItem.createMany({
      data: [
        { storeId: storeA.id, cartId: cartStoreA.id, variantId: varA.id, quantity: 1 },
        { storeId: storeB.id, cartId: cartStoreB.id, variantId: varB.id, quantity: 1 },
      ],
    });

    const tenantCsExpires = new Date(Date.now() + 60 * 60 * 1000);
    const csStoreA = await conn.checkoutSession.create({
      data: {
        storeId: storeA.id,
        cartId: cartStoreA.id,
        customerId: custStoreA.id,
        expiresAt: tenantCsExpires,
      },
    });
    const csStoreB = await conn.checkoutSession.create({
      data: {
        storeId: storeB.id,
        cartId: cartStoreB.id,
        customerId: custStoreB.id,
        expiresAt: tenantCsExpires,
      },
    });

    const orderA = await conn.order.create({
      data: {
        storeId: storeA.id,
        orderNumber: 'TA-1',
        customerId: custStoreA.id,
        checkoutSessionId: csStoreA.id,
        subtotal: new Prisma.Decimal('100.00'),
        grandTotal: new Prisma.Decimal('100.00'),
      },
    });
    const orderB = await conn.order.create({
      data: {
        storeId: storeB.id,
        orderNumber: 'TB-1',
        customerId: custStoreB.id,
        checkoutSessionId: csStoreB.id,
        subtotal: new Prisma.Decimal('200.00'),
        grandTotal: new Prisma.Decimal('200.00'),
      },
    });

    await conn.orderItem.createMany({
      data: [
        {
          storeId: storeA.id,
          orderId: orderA.id,
          productId: prodAActive.id,
          variantId: varA.id,
          productTitleSnapshot: 'A Active',
          variantTitleSnapshot: 'A-1',
          skuSnapshot: 'A-1',
          unitPrice: new Prisma.Decimal('100.00'),
          quantity: 1,
          lineTotal: new Prisma.Decimal('100.00'),
        },
        {
          storeId: storeB.id,
          orderId: orderB.id,
          productId: prodBActive.id,
          variantId: varB.id,
          productTitleSnapshot: 'B Active',
          variantTitleSnapshot: 'B-1',
          skuSnapshot: 'B-1',
          unitPrice: new Prisma.Decimal('200.00'),
          quantity: 1,
          lineTotal: new Prisma.Decimal('200.00'),
        },
      ],
    });
    await conn.orderAddress.createMany({
      data: [
        {
          storeId: storeA.id,
          orderId: orderA.id,
          type: OrderAddressType.shipping,
          recipientName: 'Order A Recip',
          line1: '10 A Rd',
          city: 'Chennai',
          state: 'TN',
          postalCode: '600001',
          countryCode: 'IN',
        },
        {
          storeId: storeB.id,
          orderId: orderB.id,
          type: OrderAddressType.shipping,
          recipientName: 'Order B Recip',
          line1: '20 B Rd',
          city: 'Chennai',
          state: 'TN',
          postalCode: '600002',
          countryCode: 'IN',
        },
      ],
    });
    await conn.orderStatusHistory.createMany({
      data: [
        {
          storeId: storeA.id,
          orderId: orderA.id,
          toStatus: OrderStatus.pending,
          actorType: 'seller',
        },
        {
          storeId: storeB.id,
          orderId: orderB.id,
          toStatus: OrderStatus.pending,
          actorType: 'seller',
        },
      ],
    });
    const payStoreA = await conn.payment.create({
      data: {
        storeId: storeA.id,
        orderId: orderA.id,
        provider: 'demo',
        idempotencyKey: 'tenant-pay-a',
        amount: new Prisma.Decimal('100.00'),
        status: PaymentStatus.paid,
      },
    });
    const payStoreB = await conn.payment.create({
      data: {
        storeId: storeB.id,
        orderId: orderB.id,
        provider: 'demo',
        idempotencyKey: 'tenant-pay-b',
        amount: new Prisma.Decimal('200.00'),
        status: PaymentStatus.paid,
      },
    });
    await conn.refund.createMany({
      data: [
        {
          storeId: storeA.id,
          orderId: orderA.id,
          paymentId: payStoreA.id,
          provider: 'demo',
          idempotencyKey: 'tenant-refund-a',
          amount: new Prisma.Decimal('50.00'),
          status: RefundStatus.succeeded,
        },
        {
          storeId: storeB.id,
          orderId: orderB.id,
          paymentId: payStoreB.id,
          provider: 'demo',
          idempotencyKey: 'tenant-refund-b',
          amount: new Prisma.Decimal('50.00'),
          status: RefundStatus.succeeded,
        },
      ],
    });
    const shipStoreA = await conn.shipment.create({
      data: { storeId: storeA.id, orderId: orderA.id, status: ShipmentStatus.label_created },
    });
    const shipStoreB = await conn.shipment.create({
      data: { storeId: storeB.id, orderId: orderB.id, status: ShipmentStatus.label_created },
    });
    await conn.shipmentEvent.createMany({
      data: [
        { storeId: storeA.id, shipmentId: shipStoreA.id, status: ShipmentStatus.label_created },
        { storeId: storeB.id, shipmentId: shipStoreB.id, status: ShipmentStatus.label_created },
      ],
    });

    await conn.couponRedemption.createMany({
      data: [
        {
          storeId: storeA.id,
          couponId: couponA.id,
          orderId: orderA.id,
          discountApplied: new Prisma.Decimal('10.00'),
        },
      ],
    });

    // 1. Anon storefront sees ONLY active categories, active variants of active non-deleted products,
    //    and active product media in active stores (no draft/deleted/inactive category/suspended)
    const anonLinks = await withRole('anon', null, async (tx) => {
      const pc = await tx.$queryRaw<Array<{ product_id: string; category_id: string }>>`
        SELECT product_id, category_id FROM public.product_categories
      `;
      const prods = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.products`;
      const cats = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.categories`;
      const vars = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.product_variants
      `;
      const media = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.product_media`;
      return { pc, prods, cats, vars, media };
    });

    expect(anonLinks.pc).toEqual([
      { product_id: prodAActive.id, category_id: catAActive.id },
      { product_id: prodBActive.id, category_id: catBActive.id },
    ]);
    expect(anonLinks.prods.map((p) => p.id).sort()).toEqual(
      [prodAActive.id, prodBActive.id].sort(),
    );
    expect(anonLinks.prods.map((p) => p.id)).not.toContain(prodCActive.id);
    expect(anonLinks.cats.map((c) => c.id).sort()).toEqual([catAActive.id, catBActive.id].sort());
    expect(anonLinks.cats.map((c) => c.id)).not.toContain(catAInactive.id);
    expect(anonLinks.cats.map((c) => c.id)).not.toContain(catBInactive.id);
    expect(anonLinks.cats.map((c) => c.id)).not.toContain(catCActive.id);
    expect(anonLinks.vars.map((v) => v.id).sort()).toEqual([varA.id, varB.id].sort());
    expect(anonLinks.vars.map((v) => v.id)).not.toContain(varAInactive.id);
    expect(anonLinks.vars.map((v) => v.id)).not.toContain(varADraftProd.id);
    expect(anonLinks.vars.map((v) => v.id)).not.toContain(varBDraftProd.id);
    expect(anonLinks.vars.map((v) => v.id)).not.toContain(varC.id);
    expect(anonLinks.media.map((m) => m.id).sort()).toEqual(
      [mediaAActive.id, mediaBActive.id].sort(),
    );
    expect(anonLinks.media.map((m) => m.id)).not.toContain(mediaADraft.id);
    expect(anonLinks.media.map((m) => m.id)).not.toContain(mediaADeleted.id);
    expect(anonLinks.media.map((m) => m.id)).not.toContain(mediaBDraft.id);
    expect(anonLinks.media.map((m) => m.id)).not.toContain(mediaCActive.id);

    // 2. Store A staff (standard non-admin user) sees own user row, Store A memberships/catalog
    //    (including inactive/draft Store A items) + active public Store B catalog ONLY,
    //    strictly Store A tenant/customer/order child tables (0 Store B/C rows), and ZERO audit_logs
    const staffView = await withRole('authenticated', staffA, async (tx) => {
      const selfUsers = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.users`;
      const members = await tx.$queryRaw<Array<{ store_id: string; user_id: string }>>`
        SELECT store_id, user_id FROM public.store_members
      `;
      const cats = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.categories`;
      const vars = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.product_variants
      `;
      const media = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.product_media`;
      const stores = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.stores`;
      const domains = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.store_domains
      `;
      const inv = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.inventory_items
      `;
      const movs = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.inventory_movements
      `;
      const coupons = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.coupons
      `;
      const redemptions = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.coupon_redemptions
      `;
      const subs = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.subscriptions
      `;
      const customers = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.customers
      `;
      const custAddrs = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.customer_addresses
      `;
      const carts = await tx.$queryRaw<
        Array<{ store_id: string }>
      >`SELECT store_id FROM public.carts`;
      const cartItems = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.cart_items
      `;
      const sessions = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.checkout_sessions
      `;
      const orders = await tx.$queryRaw<Array<{ id: string; store_id: string }>>`
        SELECT id, store_id FROM public.orders
      `;
      const orderItems = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.order_items
      `;
      const orderAddrs = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.order_addresses
      `;
      const orderHist = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.order_status_history
      `;
      const payments = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.payments
      `;
      const refunds = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.refunds
      `;
      const shipments = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.shipments
      `;
      const shipEvents = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.shipment_events
      `;
      const logs = await tx.$queryRaw<Array<{ store_id: string }>>`
        SELECT store_id FROM public.audit_logs
      `;
      const prods = await tx.$queryRaw<Array<{ id: string; store_id: string }>>`
        SELECT id, store_id FROM public.products WHERE status = 'draft'
      `;
      return {
        selfUsers,
        members,
        cats,
        vars,
        media,
        stores,
        domains,
        inv,
        movs,
        coupons,
        redemptions,
        subs,
        customers,
        custAddrs,
        carts,
        cartItems,
        sessions,
        orders,
        orderItems,
        orderAddrs,
        orderHist,
        payments,
        refunds,
        shipments,
        shipEvents,
        logs,
        prods,
      };
    });

    expect(staffView.selfUsers.map((r) => r.id)).toEqual([staffA]);
    expect(staffView.members.map((r) => r.user_id).sort()).toEqual(
      [ownerA, managerA, staffA].sort(),
    );
    expect(staffView.members.every((r) => r.store_id === storeA.id)).toBe(true);
    expect(staffView.cats.map((r) => r.id).sort()).toEqual(
      [catAActive.id, catAInactive.id, catBActive.id].sort(),
    );
    expect(staffView.vars.map((r) => r.id).sort()).toEqual(
      [varA.id, varAInactive.id, varADraftProd.id, varB.id].sort(),
    );
    expect(staffView.media.map((r) => r.id).sort()).toEqual(
      [mediaAActive.id, mediaADraft.id, mediaADeleted.id, mediaBActive.id].sort(),
    );
    expect(staffView.stores.map((r) => r.id)).toEqual([storeA.id]);
    expect(staffView.domains.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.inv.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.movs.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.coupons.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.redemptions.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.subs.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.customers.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.custAddrs.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.carts.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.cartItems.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.sessions.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.orders.map((r) => r.id)).toEqual([orderA.id]);
    expect(staffView.orders.map((r) => r.id)).not.toContain(orderB.id);
    expect(staffView.orderItems.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.orderAddrs.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.orderHist.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.payments.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.refunds.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.shipments.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.shipEvents.map((r) => r.store_id)).toEqual([storeA.id]);
    expect(staffView.logs).toHaveLength(0);
    expect(staffView.prods.map((r) => r.id)).toEqual([prodADraft.id]);

    // 3. Store A manager CAN read Store A audit_logs (and zero Store B audit_logs)
    const managerLogs = await withRole('authenticated', managerA, async (tx) => {
      return tx.$queryRaw<Array<{ store_id: string }>>`SELECT store_id FROM public.audit_logs`;
    });
    expect(managerLogs.map((r) => r.store_id)).toEqual([storeA.id]);

    // 4. Unaffiliated outsider sees own users row ONLY, 0 store_members, 0 stores/orders/inventory/coupons/audit_logs
    const outsiderView = await withRole('authenticated', outsiderId, async (tx) => {
      const selfUsers = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.users`;
      const members = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.store_members
      `;
      const stores = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.stores`;
      const orders = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.orders`;
      const coupons = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.coupons`;
      const inv = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.inventory_items
      `;
      const logs = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.audit_logs`;
      return { selfUsers, members, stores, orders, coupons, inv, logs };
    });

    expect(outsiderView.selfUsers.map((r) => r.id)).toEqual([outsiderId]);
    expect(outsiderView.members).toHaveLength(0);
    expect(outsiderView.stores).toHaveLength(0);
    expect(outsiderView.orders).toHaveLength(0);
    expect(outsiderView.coupons).toHaveLength(0);
    expect(outsiderView.inv).toHaveLength(0);
    expect(outsiderView.logs).toHaveLength(0);

    // 5. Explicit non-admin write denials for store owner, staff, and standard user on critical tables
    await withRole('authenticated', ownerA, async (tx) => {
      await expectSqlState42501(tx, 'ownerA UPDATE orders', () =>
        tx.$executeRawUnsafe(
          `UPDATE public.orders SET status = 'confirmed'::public.order_status WHERE id = '${orderA.id}'::uuid`,
        ),
      );
      await expectSqlState42501(tx, 'ownerA INSERT orders', () =>
        tx.$executeRawUnsafe('INSERT INTO public.orders DEFAULT VALUES'),
      );
      await expectSqlState42501(tx, 'ownerA DELETE orders', () =>
        tx.$executeRawUnsafe(`DELETE FROM public.orders WHERE id = '${orderA.id}'::uuid`),
      );
    });

    await withRole('authenticated', outsiderId, async (tx) => {
      for (const tbl of ['orders', 'user_addresses', 'carts', 'cart_items'] as const) {
        await expectSqlState42501(tx, `standard user INSERT ${tbl}`, () =>
          tx.$executeRawUnsafe(`INSERT INTO public.${tbl} DEFAULT VALUES`),
        );
        await expectSqlState42501(tx, `standard user UPDATE ${tbl}`, () =>
          tx.$executeRawUnsafe(`UPDATE public.${tbl} SET id = id WHERE false`),
        );
        await expectSqlState42501(tx, `standard user DELETE ${tbl}`, () =>
          tx.$executeRawUnsafe(`DELETE FROM public.${tbl} WHERE false`),
        );
        await expectSqlState42501(tx, `standard user TRUNCATE ${tbl}`, () =>
          tx.$executeRawUnsafe(`TRUNCATE TABLE public.${tbl}`),
        );
      }
    });
  });

  it('preserves service_role backend CRUD across server-only and client tables while respecting immutability triggers', async () => {
    const ownerId = randomUUID();
    await insertAuthUsers([{ id: ownerId, email: `srv-${ownerId}@example.com` }]);
    await conn.user.create({ data: { id: ownerId, email: `srv-${ownerId}@example.com` } });

    const store = await conn.store.create({
      data: {
        ownerId,
        name: 'Service Role Store',
        slug: `srv-${randomUUID().slice(0, 8)}`,
        status: StoreStatus.active,
      },
    });
    const product = await conn.product.create({
      data: {
        storeId: store.id,
        title: 'Srv Prod',
        slug: 'srv-prod',
        status: ProductStatus.active,
        basePrice: new Prisma.Decimal('100.00'),
      },
    });
    const variant = await conn.productVariant.create({
      data: {
        storeId: store.id,
        productId: product.id,
        title: 'Default',
        sku: 'SRV-1',
        price: new Prisma.Decimal('100.00'),
      },
    });
    const inv = await conn.inventoryItem.create({
      data: { storeId: store.id, variantId: variant.id, onHand: 5 },
    });
    const order = await conn.order.create({
      data: {
        storeId: store.id,
        orderNumber: 'SRV-ORD-1',
        subtotal: new Prisma.Decimal('100.00'),
        grandTotal: new Prisma.Decimal('100.00'),
      },
    });
    const payment = await conn.payment.create({
      data: {
        storeId: store.id,
        orderId: order.id,
        provider: 'demo',
        idempotencyKey: 'srv-pay-1',
        amount: new Prisma.Decimal('100.00'),
        status: PaymentStatus.paid,
      },
    });
    const audit = await conn.auditLog.create({
      data: {
        storeId: store.id,
        actorId: ownerId,
        action: 'order.created',
        resourceType: 'order',
      },
    });

    await withRole('service_role', null, async (tx) => {
      const groupId = randomUUID();
      const expiresAt = new Date(Date.now() + 60_000).toISOString();

      await tx.$executeRawUnsafe(`
        INSERT INTO public.stock_reservation_groups (
          id, store_id, idempotency_key, request_fingerprint, status, expires_at
        ) VALUES (
          '${groupId}'::uuid, '${store.id}'::uuid, 'grp-1', 'fp-1', '${StockReservationStatus.active}'::public.stock_reservation_status, '${expiresAt}'::timestamptz
        );
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO public.stock_reservations (
          store_id, group_id, inventory_item_id, quantity, status, expires_at
        ) VALUES (
          '${store.id}'::uuid, '${groupId}'::uuid, '${inv.id}'::uuid, 1, '${StockReservationStatus.active}'::public.stock_reservation_status, '${expiresAt}'::timestamptz
        );
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO public.payment_events (store_id, payment_id, event_type)
        VALUES ('${store.id}'::uuid, '${payment.id}'::uuid, 'payment.succeeded');
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO public.webhook_events (provider, event_id, event_type)
        VALUES ('demo', 'evt-1', 'payment.succeeded');
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO public.outbox_events (store_id, aggregate_type, aggregate_id, event_type)
        VALUES ('${store.id}'::uuid, 'order', '${order.id}'::uuid, 'order.confirmed');
      `);
      await tx.$executeRawUnsafe(`
        UPDATE public.orders SET status = 'confirmed'::public.order_status WHERE id = '${order.id}'::uuid;
      `);
      await tx.$executeRawUnsafe(`
        UPDATE public.webhook_events SET status = 'processed', processed_at = now() WHERE provider = 'demo' AND event_id = 'evt-1';
      `);

      const outbox = await tx.$queryRaw<Array<{ event_type: string }>>`
        SELECT event_type FROM public.outbox_events
      `;
      expect(outbox.map((o) => o.event_type)).toEqual(['order.confirmed']);

      await tx.$executeRawUnsafe(
        `DELETE FROM public.outbox_events WHERE aggregate_id = '${order.id}'::uuid;`,
      );
      await tx.$executeRawUnsafe(
        `DELETE FROM public.stock_reservations WHERE group_id = '${groupId}'::uuid;`,
      );
      await tx.$executeRawUnsafe(
        `DELETE FROM public.stock_reservation_groups WHERE id = '${groupId}'::uuid;`,
      );

      const remainingOutbox = await tx.$queryRaw<Array<{ cnt: number }>>`
        SELECT count(*)::int AS cnt FROM public.outbox_events
      `;
      expect(remainingOutbox[0]?.cnt).toBe(0);

      // Immutability trigger on audit_logs still blocks UPDATE even for service_role
      await expectSqlState42501(tx, 'service_role immutable audit_logs UPDATE', () =>
        tx.$executeRawUnsafe(
          `UPDATE public.audit_logs SET action = 'tampered' WHERE id = '${audit.id}'::uuid`,
        ),
      );
    });
  });
});
