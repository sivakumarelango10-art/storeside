import { randomUUID } from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertSafeTestPostgresUrl, createIsolatedPostgresClient } from './pg-test-harness';

const INTEGRATION_URL = assertSafeTestPostgresUrl(
  process.env['INTEGRATION_DATABASE_URL'],
  process.env['RUN_PG_INTEGRATION_TESTS'],
  process.env['DATABASE_URL'],
);

const ROLLBACK_SENTINEL = 'ROLLBACK_PLANS_RLS_TEST_TX';

class RollbackTransactionError extends Error {
  constructor() {
    super(ROLLBACK_SENTINEL);
  }
}

describe('Anonymous and Role-Scoped Plans/Entitlements RLS Regression', () => {
  let conn: ReturnType<typeof createIsolatedPostgresClient>;

  beforeAll(async () => {
    conn = createIsolatedPostgresClient(INTEGRATION_URL);
    await conn.$connect();
  });

  afterAll(async () => {
    await conn?.$disconnect();
  });

  async function withRolledBackTestTx(
    fn: (
      tx: Parameters<Parameters<typeof conn.$transaction>[0]>[0],
      ids: {
        activePlanId: string;
        activeEntitlementId: string;
        inactivePlanId: string;
        inactiveEntitlementId: string;
        ordinaryUserId: string;
        superAdminId: string;
      },
    ) => Promise<void>,
  ): Promise<void> {
    const activePlanId = randomUUID();
    const activeEntitlementId = randomUUID();
    const inactivePlanId = randomUUID();
    const inactiveEntitlementId = randomUUID();
    const ordinaryUserId = randomUUID();
    const superAdminId = randomUUID();

    try {
      await conn.$transaction(async (tx) => {
        await tx.$executeRaw`
          INSERT INTO auth.users (id, email)
          VALUES
            (${ordinaryUserId}::uuid, ${`ordinary-${ordinaryUserId.slice(0, 8)}@test.local`}),
            (${superAdminId}::uuid, ${`admin-${superAdminId.slice(0, 8)}@test.local`})
        `;

        await tx.$executeRaw`
          INSERT INTO public.users (id, email, full_name, platform_role, is_active)
          VALUES
            (${ordinaryUserId}::uuid, ${`ordinary-${ordinaryUserId.slice(0, 8)}@test.local`}, 'Ordinary User', 'user'::public.platform_role, true),
            (${superAdminId}::uuid, ${`admin-${superAdminId.slice(0, 8)}@test.local`}, 'Super Admin', 'super_admin'::public.platform_role, true)
        `;

        await tx.$executeRaw`
          INSERT INTO public.plans (id, code, name, price_monthly, currency, is_active)
          VALUES
            (${activePlanId}::uuid, ${`active_${activePlanId.slice(0, 8)}`}, 'Active Test Plan', 499.00, 'INR', true),
            (${inactivePlanId}::uuid, ${`inactive_${inactivePlanId.slice(0, 8)}`}, 'Inactive Legacy Plan', 999.00, 'INR', false)
        `;

        await tx.$executeRaw`
          INSERT INTO public.entitlements (id, plan_id, key, limit_value, feature_enabled)
          VALUES
            (${activeEntitlementId}::uuid, ${activePlanId}::uuid, 'active_visible_feature', 100, true),
            (${inactiveEntitlementId}::uuid, ${inactivePlanId}::uuid, 'legacy_hidden_feature', 42, true)
        `;

        await fn(tx, {
          activePlanId,
          activeEntitlementId,
          inactivePlanId,
          inactiveEntitlementId,
          ordinaryUserId,
          superAdminId,
        });

        throw new RollbackTransactionError();
      });
    } catch (err) {
      if (!(err instanceof RollbackTransactionError)) {
        throw err;
      }
    }
  }

  it('verifies policy definitions on public.plans and public.entitlements without exposing private.is_platform_admin() to anon', async () => {
    const policies = await conn.$queryRaw<
      Array<{
        tablename: string;
        policyname: string;
        cmd: string;
        roles: string[];
        qual: string | null;
      }>
    >`
      SELECT tablename, policyname, cmd, roles::text[] AS roles, qual
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename IN ('plans', 'entitlements')
      ORDER BY tablename, policyname
    `;

    const plansPublic = policies.find(
      (p) => p.tablename === 'plans' && p.policyname === 'plans_select_public',
    );
    const plansAdmin = policies.find(
      (p) => p.tablename === 'plans' && p.policyname === 'plans_select_admin',
    );
    const entPublic = policies.find(
      (p) => p.tablename === 'entitlements' && p.policyname === 'entitlements_select_public',
    );
    const entAdmin = policies.find(
      (p) => p.tablename === 'entitlements' && p.policyname === 'entitlements_select_admin',
    );

    expect(plansPublic).toBeDefined();
    expect(plansPublic!.cmd).toBe('SELECT');
    expect(plansPublic!.roles).toEqual(['anon', 'authenticated']);
    expect(plansPublic!.qual).toContain('is_active = true');
    expect(plansPublic!.qual).not.toContain('is_platform_admin');

    expect(plansAdmin).toBeDefined();
    expect(plansAdmin!.cmd).toBe('SELECT');
    expect(plansAdmin!.roles).toEqual(['authenticated']);
    expect(plansAdmin!.qual).toContain('is_platform_admin');

    expect(entPublic).toBeDefined();
    expect(entPublic!.cmd).toBe('SELECT');
    expect(entPublic!.roles).toEqual(['anon', 'authenticated']);
    expect(entPublic!.qual).not.toContain('is_platform_admin');

    expect(entAdmin).toBeDefined();
    expect(entAdmin!.cmd).toBe('SELECT');
    expect(entAdmin!.roles).toEqual(['authenticated']);
    expect(entAdmin!.qual).toContain('is_platform_admin');

    const [privs] = await conn.$queryRaw<
      Array<{ public_exec: boolean; anon_exec: boolean; auth_exec: boolean }>
    >`
      SELECT
        has_function_privilege('public', 'private.is_platform_admin()', 'EXECUTE') AS public_exec,
        has_function_privilege('anon', 'private.is_platform_admin()', 'EXECUTE') AS anon_exec,
        has_function_privilege('authenticated', 'private.is_platform_admin()', 'EXECUTE') AS auth_exec
    `;
    expect(privs).toEqual({ public_exec: false, anon_exec: false, auth_exec: true });
  });

  it('allows anon to read active plans and entitlements, hides inactive ones, and still blocks direct private.is_platform_admin() calls', async () => {
    await withRolledBackTestTx(
      async (tx, { activePlanId, activeEntitlementId, inactivePlanId, inactiveEntitlementId }) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE anon');

        const activePlans = await tx.$queryRaw<
          Array<{ id: string; code: string; is_active: boolean }>
        >`
          SELECT id::text, code, is_active FROM public.plans ORDER BY code
        `;
        expect(activePlans.some((p) => p.id === activePlanId)).toBe(true);
        expect(activePlans.every((p) => p.is_active === true)).toBe(true);
        expect(activePlans.some((p) => p.id === inactivePlanId)).toBe(false);

        const inactivePlans = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM public.plans WHERE id = ${inactivePlanId}::uuid
        `;
        expect(inactivePlans).toHaveLength(0);

        const activeEntitlements = await tx.$queryRaw<Array<{ id: string; plan_id: string }>>`
          SELECT id::text, plan_id::text FROM public.entitlements
        `;
        expect(activeEntitlements.some((e) => e.id === activeEntitlementId)).toBe(true);
        expect(activeEntitlements.some((e) => e.id === inactiveEntitlementId)).toBe(false);

        const inactiveEntitlements = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM public.entitlements WHERE id = ${inactiveEntitlementId}::uuid
        `;
        expect(inactiveEntitlements).toHaveLength(0);

        await tx.$executeRawUnsafe('SAVEPOINT sp_anon_fn_check');
        await expect(tx.$queryRaw`SELECT private.is_platform_admin()`).rejects.toThrow(
          /permission denied for function is_platform_admin/i,
        );
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_anon_fn_check');
      },
    );
  });

  it('allows ordinary authenticated users to read active plans/entitlements only, while preserving inactive visibility for super_admin', async () => {
    await withRolledBackTestTx(
      async (
        tx,
        { activePlanId, inactivePlanId, inactiveEntitlementId, ordinaryUserId, superAdminId },
      ) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
        await tx.$executeRaw`SELECT set_config('request.jwt.claim.sub', ${ordinaryUserId}, true)`;

        const ordinaryActivePlans = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM public.plans
        `;
        expect(ordinaryActivePlans.some((p) => p.id === activePlanId)).toBe(true);
        expect(ordinaryActivePlans.some((p) => p.id === inactivePlanId)).toBe(false);

        const ordinaryInactiveEnts = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM public.entitlements WHERE id = ${inactiveEntitlementId}::uuid
        `;
        expect(ordinaryInactiveEnts).toHaveLength(0);

        await tx.$executeRaw`SELECT set_config('request.jwt.claim.sub', ${superAdminId}, true)`;

        const adminInactivePlan = await tx.$queryRaw<Array<{ id: string; is_active: boolean }>>`
          SELECT id::text, is_active FROM public.plans WHERE id = ${inactivePlanId}::uuid
        `;
        expect(adminInactivePlan).toEqual([{ id: inactivePlanId, is_active: false }]);

        const adminInactiveEnt = await tx.$queryRaw<Array<{ id: string; plan_id: string }>>`
          SELECT id::text, plan_id::text FROM public.entitlements WHERE id = ${inactiveEntitlementId}::uuid
        `;
        expect(adminInactiveEnt).toEqual([{ id: inactiveEntitlementId, plan_id: inactivePlanId }]);
      },
    );
  });
});
