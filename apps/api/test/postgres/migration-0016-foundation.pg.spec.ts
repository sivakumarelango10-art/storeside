import { Prisma, PaymentStatus, RefundStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertSafeTestPostgresUrl, createIsolatedPostgresClient } from './pg-test-harness';

const INTEGRATION_URL = assertSafeTestPostgresUrl(
  process.env['INTEGRATION_DATABASE_URL'],
  process.env['RUN_PG_INTEGRATION_TESTS'],
  process.env['DATABASE_URL'],
);

const MIGRATION_0016_PATH = resolve(
  __dirname,
  '../../../../supabase/migrations/202612060016_phase2_payment_lifecycle_foundation.sql',
);

function splitSqlStatementsRespectingDollarQuotes(sql: string): string[] {
  const cleaned = sql.replace(/\r\n?/g, '\n');
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDollarBlock = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]!;
    const next = cleaned[i + 1];

    if (!inSingleQuote && !inDollarBlock && ch === '-' && next === '-') {
      while (i < cleaned.length && cleaned[i] !== '\n') {
        i += 1;
      }
      current += '\n';
      continue;
    }

    if (!inDollarBlock && ch === "'") {
      current += ch;
      if (inSingleQuote && next === "'") {
        current += "'";
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }

    if (!inSingleQuote && ch === '$' && next === '$') {
      inDollarBlock = !inDollarBlock;
      current += '$$';
      i += 1;
      continue;
    }

    if (!inSingleQuote && !inDollarBlock && ch === ';') {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const trailing = current.trim();
  if (trailing.length > 0) {
    statements.push(trailing);
  }
  return statements;
}

class ExpectedRollbackSignal extends Error {
  constructor() {
    super('Expected test rollback');
  }
}

describe('Phase 2 Stage 1: Migration 0016 Database & Prisma Foundation (PostgreSQL 17)', () => {
  let conn: ReturnType<typeof createIsolatedPostgresClient>;
  const migrationSql = readFileSync(MIGRATION_0016_PATH, 'utf8');
  const migrationStatements = splitSqlStatementsRespectingDollarQuotes(migrationSql).filter(
    (stmt) => !/^(begin|commit)$/i.test(stmt.trim()),
  );
  const preflightBlock = migrationStatements.find((stmt) =>
    stmt.includes('Migration 0016 preflight aborted:'),
  );
  const backfillAndConflictBlock = migrationStatements.find((stmt) =>
    stmt.includes('[MIGRATION_0016_CAPTURE_CONFLICT_SUMMARY]'),
  );

  const TRUNCATE_ALL_TABLES_SQL = `TRUNCATE TABLE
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
  RESTART IDENTITY CASCADE`;

  beforeAll(async () => {
    conn = createIsolatedPostgresClient(INTEGRATION_URL);
    await conn.$connect();
  });

  beforeEach(async () => {
    // Isolate against rows committed by earlier sequential .pg.spec.ts suites
    await conn.$executeRawUnsafe(TRUNCATE_ALL_TABLES_SQL);
  });

  afterAll(async () => {
    await conn.$executeRawUnsafe(TRUNCATE_ALL_TABLES_SQL);
    await conn.$disconnect();
  });

  async function withRolledBackTx<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    let result!: T;
    try {
      await conn.$transaction(async (tx) => {
        result = await fn(tx);
        throw new ExpectedRollbackSignal();
      });
    } catch (error) {
      if (!(error instanceof ExpectedRollbackSignal)) {
        throw error;
      }
    }
    return result;
  }

  async function seedStoreCartAndSession(
    tx: Prisma.TransactionClient,
    params?: { storeId?: string; userId?: string },
  ) {
    const storeId = params?.storeId ?? randomUUID();
    const userId = params?.userId ?? randomUUID();
    const cartId = randomUUID();
    const sessionId = randomUUID();

    await tx.$executeRawUnsafe(
      `insert into auth.users (id, email) values ($1::uuid, $2)`,
      userId,
      `stage1-${userId}@example.test`,
    );
    await tx.$executeRawUnsafe(
      `insert into public.users (id, email, full_name) values ($1::uuid, $2, 'Stage1 Test User')`,
      userId,
      `stage1-${userId}@example.test`,
    );
    await tx.$executeRawUnsafe(
      `insert into public.stores (id, owner_id, name, slug, default_currency) values ($1::uuid, $2::uuid, 'Test Store', $3, 'INR')`,
      storeId,
      userId,
      `stage1-${storeId}`,
    );
    await tx.$executeRawUnsafe(
      `insert into public.carts (id, store_id, currency) values ($1::uuid, $2::uuid, 'INR')`,
      cartId,
      storeId,
    );
    await tx.$executeRawUnsafe(
      `insert into public.checkout_sessions (id, store_id, cart_id, user_id, grand_total, currency, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 100.00, 'INR', now() + interval '1 hour')`,
      sessionId,
      storeId,
      cartId,
      userId,
    );

    return { storeId, userId, cartId, sessionId };
  }

  async function seedCartAndSessionForStore(
    tx: Prisma.TransactionClient,
    params: { storeId: string; userId: string },
  ) {
    const cartId = randomUUID();
    const sessionId = randomUUID();

    await tx.$executeRawUnsafe(
      `insert into public.carts (id, store_id, currency) values ($1::uuid, $2::uuid, 'INR')`,
      cartId,
      params.storeId,
    );
    await tx.$executeRawUnsafe(
      `insert into public.checkout_sessions (id, store_id, cart_id, user_id, grand_total, currency, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 100.00, 'INR', now() + interval '1 hour')`,
      sessionId,
      params.storeId,
      cartId,
      params.userId,
    );

    return { cartId, sessionId };
  }

  /**
   * Executes an unmodified PL/pgSQL DO $$ block inside a savepoint and surfaces exact PostgreSQL
   * SQLSTATE + SQLERRM via ERRCODE 'P0001' so Prisma's P2002 wrapper never hides SQLSTATE '23505'
   * diagnostic messages raised by migration preflight guards.
   */
  async function executePreflightCapturingSqlError(
    tx: Prisma.TransactionClient,
    doBlockSql: string,
    savepointName: string,
  ): Promise<string> {
    const wrappedSql = `
      do $wrapper$
      begin
        execute $inner$${doBlockSql}$inner$;
      exception
        when others then
          raise exception 'PREFLIGHT_ERR[%] %', sqlstate, sqlerrm using errcode = 'P0001';
      end
      $wrapper$
    `;

    await tx.$executeRawUnsafe(`savepoint ${savepointName}`);
    let errMsg = '';
    try {
      await tx.$executeRawUnsafe(wrappedSql);
    } catch (error) {
      errMsg = error instanceof Error ? error.message : String(error);
      await tx.$executeRawUnsafe(`rollback to savepoint ${savepointName}`);
    }
    await tx.$executeRawUnsafe(`release savepoint ${savepointName}`);
    return errMsg;
  }

  it('verifies final refund index definitions and removes refunds_active_order_uidx', async () => {
    const rows = await conn.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
      select indexname, indexdef
      from pg_indexes
      where schemaname = 'public'
        and tablename = 'refunds'
      order by indexname asc
    `;

    const names = new Set(rows.map((r) => r.indexname));
    expect(names.has('refunds_active_order_uidx')).toBe(false);
    expect(names.has('refunds_pending_order_uidx')).toBe(true);
    expect(names.has('refunds_pending_payment_uidx')).toBe(true);
    expect(names.has('refunds_pending_checkout_session_uidx')).toBe(true);
    expect(names.has('refunds_idempotency_key_uidx')).toBe(true);
    expect(names.has('refunds_provider_refund_uidx')).toBe(true);

    const providerRefundIdx = rows.find((r) => r.indexname === 'refunds_provider_refund_uidx');
    expect(providerRefundIdx?.indexdef).toContain('(provider, provider_refund_id)');
  });

  it('permits multiple sequential succeeded partial refunds on one order while blocking concurrent pending duplicates', async () => {
    await withRolledBackTx(async (tx) => {
      const { storeId, sessionId, userId } = await seedStoreCartAndSession(tx);
      const orderId = randomUUID();
      const paymentId = randomUUID();

      await tx.$executeRawUnsafe(
        `insert into public.orders (id, store_id, order_number, user_id, checkout_session_id, subtotal, grand_total, currency)
         values ($1::uuid, $2::uuid, 'ORD-SEQ-1', $3::uuid, $4::uuid, 100.00, 100.00, 'INR')`,
        orderId,
        storeId,
        userId,
        sessionId,
      );
      await tx.$executeRawUnsafe(
        `insert into public.payments (id, store_id, order_id, checkout_session_id, provider, idempotency_key, amount, verified_captured_amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'demo', $5, 100.00, 100.00, 'INR', 'paid')`,
        paymentId,
        storeId,
        orderId,
        sessionId,
        `pay-${paymentId}`,
      );

      // Two sequential succeeded partial refunds on the SAME order & payment must succeed
      await tx.$executeRawUnsafe(
        `insert into public.refunds (id, store_id, order_id, checkout_session_id, payment_id, provider, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'demo', 'ref-seq-1', 30.00, 'INR', 'succeeded')`,
        randomUUID(),
        storeId,
        orderId,
        sessionId,
        paymentId,
      );
      await tx.$executeRawUnsafe(
        `insert into public.refunds (id, store_id, order_id, checkout_session_id, payment_id, provider, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'demo', 'ref-seq-2', 25.00, 'INR', 'succeeded')`,
        randomUUID(),
        storeId,
        orderId,
        sessionId,
        paymentId,
      );

      // Concurrent pending duplicate must fail cleanly (23505)
      await tx.$executeRawUnsafe(
        `insert into public.refunds (id, store_id, order_id, checkout_session_id, payment_id, provider, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'demo', 'ref-pend-1', 45.00, 'INR', 'pending')`,
        randomUUID(),
        storeId,
        orderId,
        sessionId,
        paymentId,
      );

      await tx.$executeRawUnsafe('savepoint dup_pending_sp');
      let dupFailed = false;
      try {
        await tx.$executeRawUnsafe(
          `insert into public.refunds (id, store_id, order_id, checkout_session_id, payment_id, provider, idempotency_key, amount, currency, status)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'demo', 'ref-pend-2', 10.00, 'INR', 'pending')`,
          randomUUID(),
          storeId,
          orderId,
          sessionId,
          paymentId,
        );
      } catch {
        dupFailed = true;
        await tx.$executeRawUnsafe('rollback to savepoint dup_pending_sp');
      }
      await tx.$executeRawUnsafe('release savepoint dup_pending_sp');
      expect(dupFailed).toBe(true);
    });
  });

  it('enforces verified_captured_amount > 0, strict refund idempotency CHECK, and provider-scoped refund uniqueness', async () => {
    await withRolledBackTx(async (tx) => {
      const { storeId, sessionId } = await seedStoreCartAndSession(tx);
      const payId = randomUUID();

      // Zero verified_captured_amount must fail CHECK
      await tx.$executeRawUnsafe('savepoint zero_cap_sp');
      let zeroCapRejected = false;
      try {
        await tx.$executeRawUnsafe(
          `insert into public.payments (id, store_id, checkout_session_id, provider, idempotency_key, amount, verified_captured_amount, currency, status)
           values ($1::uuid, $2::uuid, $3::uuid, 'demo', 'pay-zero-cap', 50.00, 0.00, 'INR', 'pending')`,
          payId,
          storeId,
          sessionId,
        );
      } catch {
        zeroCapRejected = true;
        await tx.$executeRawUnsafe('rollback to savepoint zero_cap_sp');
      }
      await tx.$executeRawUnsafe('release savepoint zero_cap_sp');
      expect(zeroCapRejected).toBe(true);

      // Valid pre-order payment (order_id IS NULL, checkout_session_id SET)
      await tx.$executeRawUnsafe(
        `insert into public.payments (id, store_id, order_id, checkout_session_id, provider, idempotency_key, amount, verified_captured_amount, currency, status)
         values ($1::uuid, $2::uuid, null, $3::uuid, 'demo', 'pay-valid-preorder', 50.00, 50.00, 'INR', 'pending')`,
        payId,
        storeId,
        sessionId,
      );

      // Settled refund without idempotency_key MUST fail strict CHECK
      await tx.$executeRawUnsafe('savepoint bad_refund_chk_sp');
      let settledNoKeyRejected = false;
      try {
        await tx.$executeRawUnsafe(
          `insert into public.refunds (id, store_id, checkout_session_id, payment_id, provider, idempotency_key, provider_attempt_state, amount, currency, status)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'demo', null, 'legacy_pending_unverified', 10.00, 'INR', 'succeeded')`,
          randomUUID(),
          storeId,
          sessionId,
          payId,
        );
      } catch {
        settledNoKeyRejected = true;
        await tx.$executeRawUnsafe('rollback to savepoint bad_refund_chk_sp');
      }
      await tx.$executeRawUnsafe('release savepoint bad_refund_chk_sp');
      expect(settledNoKeyRejected).toBe(true);

      // Allowed ONLY for pending + legacy_pending_unverified
      await tx.$executeRawUnsafe(
        `insert into public.refunds (id, store_id, checkout_session_id, payment_id, provider, provider_refund_id, idempotency_key, provider_attempt_state, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'demo', 'shared_ext_ref', null, 'legacy_pending_unverified', 10.00, 'INR', 'pending')`,
        randomUUID(),
        storeId,
        sessionId,
        payId,
      );

      // Duplicate (provider='demo', provider_refund_id='shared_ext_ref') fails,
      // while DIFFERENT provider='stripe' with same provider_refund_id succeeds
      await tx.$executeRawUnsafe('savepoint dup_pref_sp');
      let sameProviderRejected = false;
      try {
        await tx.$executeRawUnsafe(
          `insert into public.refunds (id, store_id, checkout_session_id, payment_id, provider, provider_refund_id, idempotency_key, amount, currency, status)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'demo', 'shared_ext_ref', 'ref-key-dup', 5.00, 'INR', 'succeeded')`,
          randomUUID(),
          storeId,
          sessionId,
          payId,
        );
      } catch {
        sameProviderRejected = true;
        await tx.$executeRawUnsafe('rollback to savepoint dup_pref_sp');
      }
      await tx.$executeRawUnsafe('release savepoint dup_pref_sp');
      expect(sameProviderRejected).toBe(true);

      await tx.$executeRawUnsafe(
        `insert into public.refunds (id, store_id, checkout_session_id, payment_id, provider, provider_refund_id, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'stripe', 'shared_ext_ref', 'ref-key-other-provider', 5.00, 'INR', 'succeeded')`,
        randomUUID(),
        storeId,
        sessionId,
        payId,
      );
    });
  });

  it('aborts migration preflight cleanly when >25 duplicate active payment.initiate groups exist, on provider mismatch, or on corrupted non-NULL session refs', async () => {
    expect(preflightBlock).toBeDefined();
    let seededStoreId = '';

    await withRolledBackTx(async (tx) => {
      const { storeId, sessionId, userId } = await seedStoreCartAndSession(tx);
      seededStoreId = storeId;

      // Temporarily drop active outbox unique index in this rolled-back TX to seed >25 duplicates
      await tx.$executeRawUnsafe(
        'drop index if exists public.outbox_events_active_payment_initiate_uidx',
      );
      const remainingOutboxUniqueIndexes = await tx.$queryRaw<Array<{ indexname: string }>>`
        select i.relname as indexname
        from pg_index ix
        join pg_class t on t.oid = ix.indrelid
        join pg_namespace n on n.oid = t.relnamespace
        join pg_class i on i.oid = ix.indexrelid
        where n.nspname = 'public'
          and t.relname = 'outbox_events'
          and ix.indisunique = true
          and ix.indisprimary = false
      `;
      expect(remainingOutboxUniqueIndexes.map((row) => row.indexname)).not.toContain(
        'outbox_events_active_payment_initiate_uidx',
      );

      for (let i = 0; i < 28; i += 1) {
        const pid = randomUUID();
        await tx.$executeRawUnsafe(
          `insert into public.outbox_events (id, store_id, aggregate_type, aggregate_id, event_type)
           values ($1::uuid, $2::uuid, 'payment', $3::uuid, 'payment.initiate')`,
          randomUUID(),
          storeId,
          pid,
        );
        await tx.$executeRawUnsafe(
          `insert into public.outbox_events (id, store_id, aggregate_type, aggregate_id, event_type)
           values ($1::uuid, $2::uuid, 'payment', $3::uuid, 'payment.initiate')`,
          randomUUID(),
          storeId,
          pid,
        );
      }

      const duplicateGroupCounts = await tx.$queryRaw<Array<{ groups: string; rows: string }>>`
        select
          count(*)::text as groups,
          coalesce(sum(cnt), 0)::text as rows
        from (
          select aggregate_id, count(*)::bigint as cnt
          from public.outbox_events
          where store_id = ${storeId}::uuid
            and aggregate_type = 'payment'
            and event_type = 'payment.initiate'
            and processed_at is null
            and dead_lettered_at is null
          group by aggregate_id
          having count(*) > 1
        ) dup_groups
      `;
      expect(duplicateGroupCounts[0]?.groups).toBe('28');
      expect(duplicateGroupCounts[0]?.rows).toBe('56');

      const outboxErrMsg = await executePreflightCapturingSqlError(
        tx,
        preflightBlock!,
        'preflight_outbox_sp',
      );
      expect(outboxErrMsg).toContain('PREFLIGHT_ERR[23505]');
      expect(outboxErrMsg).toContain('28 payment(s) (56 active rows)');

      // Clear outbox duplicates then test refund/payment provider mismatch abort
      await tx.$executeRawUnsafe(
        `delete from public.outbox_events where aggregate_type = 'payment' and event_type = 'payment.initiate'`,
      );
      const orderId = randomUUID();
      const paymentId = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into public.orders (id, store_id, order_number, user_id, checkout_session_id, subtotal, grand_total, currency)
         values ($1::uuid, $2::uuid, 'ORD-PRE-1', $3::uuid, $4::uuid, 100.00, 100.00, 'INR')`,
        orderId,
        storeId,
        userId,
        sessionId,
      );
      await tx.$executeRawUnsafe(
        `insert into public.payments (id, store_id, order_id, checkout_session_id, provider, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'razorpay', 'pay-prov-mm', 100.00, 'INR', 'paid')`,
        paymentId,
        storeId,
        orderId,
        sessionId,
      );
      const refundId = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into public.refunds (id, store_id, order_id, checkout_session_id, payment_id, provider, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'stripe', 'ref-prov-mm', 10.00, 'INR', 'succeeded')`,
        refundId,
        storeId,
        orderId,
        sessionId,
        paymentId,
      );

      const provErrMsg = await executePreflightCapturingSqlError(
        tx,
        preflightBlock!,
        'preflight_prov_sp',
      );
      expect(provErrMsg).toContain('PREFLIGHT_ERR[23503]');
      expect(provErrMsg).toContain('refund_payment_provider_mismatch');

      // Repair refund provider and test corrupted non-NULL session refs
      await tx.$executeRawUnsafe(
        `update public.refunds set provider = 'razorpay' where id = $1::uuid`,
        refundId,
      );
      const { sessionId: mismatchedSessionId } = await seedCartAndSessionForStore(tx, {
        storeId,
        userId,
      });
      await tx.$executeRawUnsafe(
        `update public.payments set checkout_session_id = $1::uuid where id = $2::uuid`,
        mismatchedSessionId,
        paymentId,
      );
      const paymentSessionMismatchErr = await executePreflightCapturingSqlError(
        tx,
        preflightBlock!,
        'preflight_pay_sess_sp',
      );
      expect(paymentSessionMismatchErr).toContain('PREFLIGHT_ERR[23503]');
      expect(paymentSessionMismatchErr).toContain('payment_order_session_mismatch');

      // Restore payment session ref and corrupt refund non-NULL session ref
      await tx.$executeRawUnsafe(
        `update public.payments set checkout_session_id = $1::uuid where id = $2::uuid`,
        sessionId,
        paymentId,
      );
      await tx.$executeRawUnsafe(
        `update public.refunds set checkout_session_id = $1::uuid where id = $2::uuid`,
        mismatchedSessionId,
        refundId,
      );
      const refundSessionMismatchErr = await executePreflightCapturingSqlError(
        tx,
        preflightBlock!,
        'preflight_ref_sess_sp',
      );
      expect(refundSessionMismatchErr).toContain('PREFLIGHT_ERR[23503]');
      expect(refundSessionMismatchErr).toContain('refund_payment_order_session_mismatch');
    });

    // Prove rollback restored schema index and zero seeded rows persisted
    const persistedStores = await conn.$queryRaw<Array<{ cnt: string }>>`
      select count(*)::text as cnt from public.stores where id = ${seededStoreId}::uuid
    `;
    const persistedOutbox = await conn.$queryRaw<Array<{ cnt: string }>>`
      select count(*)::text as cnt from public.outbox_events where store_id = ${seededStoreId}::uuid
    `;
    const restoredIndex = await conn.$queryRaw<Array<{ indexname: string }>>`
      select indexname
      from pg_indexes
      where schemaname = 'public'
        and tablename = 'outbox_events'
        and indexname = 'outbox_events_active_payment_initiate_uidx'
    `;
    expect(persistedStores[0]?.cnt).toBe('0');
    expect(persistedOutbox[0]?.cnt).toBe('0');
    expect(restoredIndex).toHaveLength(1);
  });

  it('backfills verified_captured_amount ONLY from bound confirmed capture webhooks and leaves conflicts/non-capture events NULL', async () => {
    expect(backfillAndConflictBlock).toBeDefined();
    await withRolledBackTx(async (tx) => {
      const { storeId, userId, sessionId } = await seedStoreCartAndSession(tx);

      // Payment 1: signed authorization webhook ONLY -> must remain verified_captured_amount = NULL
      const payAuth = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into public.payments (id, store_id, checkout_session_id, provider, provider_payment_id, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, 'stripe', 'pi_auth_only', 'idem_auth', 100.00, 'INR', 'paid')`,
        payAuth,
        storeId,
        sessionId,
      );
      await tx.$executeRawUnsafe(
        `insert into public.webhook_events (provider, event_id, event_type, signature_verified, verified_at, verification_method, raw_body_sha256, provider_payment_id, verified_amount, verified_currency)
         values ('stripe', 'evt_auth_1', 'payment.authorized', true, now(), 'hmac_sha256_v1', $1, 'pi_auth_only', 100.00, 'INR')`,
        'a'.repeat(64),
      );

      // Payment 2: bound confirmed capture webhook -> must backfill 100.00
      const { sessionId: sess2 } = await seedCartAndSessionForStore(tx, { storeId, userId });
      const payCap = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into public.payments (id, store_id, checkout_session_id, provider, provider_payment_id, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, 'stripe', 'pi_cap_only', 'idem_cap', 100.00, 'INR', 'paid')`,
        payCap,
        storeId,
        sess2,
      );
      await tx.$executeRawUnsafe(
        `insert into public.webhook_events (provider, event_id, event_type, signature_verified, verified_at, verification_method, raw_body_sha256, provider_payment_id, verified_amount, verified_currency)
         values ('stripe', 'evt_cap_1', 'payment.captured', true, now(), 'hmac_sha256_v1', $1, 'pi_cap_only', 100.00, 'INR')`,
        'b'.repeat(64),
      );

      // Payment 3: two conflicting capture webhooks (100.00 vs 90.00) -> must stay NULL
      const { sessionId: sess3 } = await seedCartAndSessionForStore(tx, { storeId, userId });
      const payConflict = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into public.payments (id, store_id, checkout_session_id, provider, provider_payment_id, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, 'stripe', 'pi_conflict', 'idem_conflict', 100.00, 'INR', 'paid')`,
        payConflict,
        storeId,
        sess3,
      );
      await tx.$executeRawUnsafe(
        `insert into public.webhook_events (provider, event_id, event_type, signature_verified, verified_at, verification_method, raw_body_sha256, provider_payment_id, verified_amount, verified_currency)
         values ('stripe', 'evt_conf_1', 'payment.captured', true, now(), 'hmac_sha256_v1', $1, 'pi_conflict', 100.00, 'INR'),
                ('stripe', 'evt_conf_2', 'charge.succeeded', true, now(), 'hmac_sha256_v1', $2, 'pi_conflict', 90.00, 'INR')`,
        'c'.repeat(64),
        'd'.repeat(64),
      );

      // Payment 4: idempotencyKey matches but webhook provider_payment_id conflicts with p.provider_payment_id -> must stay NULL
      const { sessionId: sess4 } = await seedCartAndSessionForStore(tx, { storeId, userId });
      const payProviderIdConflict = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into public.payments (id, store_id, checkout_session_id, provider, provider_payment_id, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, 'stripe', 'pi_expected_1', 'idem_pi_mismatch', 100.00, 'INR', 'paid')`,
        payProviderIdConflict,
        storeId,
        sess4,
      );
      await tx.$executeRawUnsafe(
        `insert into public.webhook_events (provider, event_id, event_type, signature_verified, verified_at, verification_method, raw_body_sha256, provider_payment_id, provider_idempotency_key, verified_amount, verified_currency)
         values ('stripe', 'evt_pi_mismatch', 'payment.captured', true, now(), 'hmac_sha256_v1', $1, 'pi_different_2', 'idem_pi_mismatch', 100.00, 'INR')`,
        'e'.repeat(64),
      );

      // Payment 5: capture webhook missing provider_payment_id when payment also lacks provider_payment_id -> must stay NULL
      const { sessionId: sess5 } = await seedCartAndSessionForStore(tx, { storeId, userId });
      const payNoProviderRef = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into public.payments (id, store_id, checkout_session_id, provider, provider_payment_id, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, $3::uuid, 'stripe', null, 'idem_no_ref', 100.00, 'INR', 'paid')`,
        payNoProviderRef,
        storeId,
        sess5,
      );
      await tx.$executeRawUnsafe(
        `insert into public.webhook_events (provider, event_id, event_type, signature_verified, verified_at, verification_method, raw_body_sha256, provider_payment_id, provider_idempotency_key, verified_amount, verified_currency)
         values ('stripe', 'evt_no_ref', 'payment.captured', true, now(), 'hmac_sha256_v1', $1, null, 'idem_no_ref', 100.00, 'INR')`,
        'f'.repeat(64),
      );

      await tx.$executeRawUnsafe(backfillAndConflictBlock!);

      const rows = await tx.$queryRaw<
        Array<{ id: string; verified_captured_amount: Prisma.Decimal | null }>
      >`
        select id, verified_captured_amount
        from public.payments
        where id in (${payAuth}::uuid, ${payCap}::uuid, ${payConflict}::uuid, ${payProviderIdConflict}::uuid, ${payNoProviderRef}::uuid)
      `;
      const byId = new Map(rows.map((r) => [r.id, r.verified_captured_amount?.toFixed(2) ?? null]));
      expect(byId.get(payAuth)).toBeNull();
      expect(byId.get(payCap)).toBe('100.00');
      expect(byId.get(payConflict)).toBeNull();
      expect(byId.get(payProviderIdConflict)).toBeNull();
      expect(byId.get(payNoProviderRef)).toBeNull();
    });
  });

  it('supports BIGINT claim_version > 2^53 on outbox_events and authorizes SELECT RLS via checkout_session_id when order_id is NULL', async () => {
    await withRolledBackTx(async (tx) => {
      const { storeId, userId, sessionId } = await seedStoreCartAndSession(tx);
      const otherUserId = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into auth.users (id, email) values ($1::uuid, $2)`,
        otherUserId,
        `other-${otherUserId.slice(0, 8)}@example.test`,
      );
      await tx.$executeRawUnsafe(
        `insert into public.users (id, email, full_name) values ($1::uuid, $2, 'Other Shopper')`,
        otherUserId,
        `other-${otherUserId.slice(0, 8)}@example.test`,
      );

      const largeVersion = 9007199254740993n; // 2^53 + 1
      const outboxId = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into public.outbox_events (id, store_id, aggregate_type, aggregate_id, event_type, claim_version)
         values ($1::uuid, $2::uuid, 'payment', $3::uuid, 'payment.initiate', $4::bigint)`,
        outboxId,
        storeId,
        randomUUID(),
        largeVersion.toString(),
      );

      const outboxRows = await tx.$queryRaw<Array<{ claim_version_text: string }>>`
        select claim_version::text as claim_version_text
        from public.outbox_events
        where id = ${outboxId}::uuid
      `;
      expect(outboxRows[0]?.claim_version_text).toBe('9007199254740993');

      const payId = randomUUID();
      const refundId = randomUUID();
      await tx.$executeRawUnsafe(
        `insert into public.payments (id, store_id, order_id, checkout_session_id, provider, idempotency_key, amount, verified_captured_amount, currency, status)
         values ($1::uuid, $2::uuid, null, $3::uuid, 'demo', 'rls-preorder-pay', 40.00, 40.00, 'INR', $4::public.payment_status)`,
        payId,
        storeId,
        sessionId,
        PaymentStatus.pending,
      );
      await tx.$executeRawUnsafe(
        `insert into public.refunds (id, store_id, order_id, checkout_session_id, payment_id, provider, idempotency_key, amount, currency, status)
         values ($1::uuid, $2::uuid, null, $3::uuid, $4::uuid, 'demo', 'rls-orphan-ref', 40.00, 'INR', $5::public.refund_status)`,
        refundId,
        storeId,
        sessionId,
        payId,
        RefundStatus.pending,
      );

      // Session owner can SELECT both pre-order payment & orphan compensation refund
      await tx.$executeRawUnsafe('savepoint rls_owner_sp');
      await tx.$executeRawUnsafe(`set local role authenticated`);
      await tx.$executeRawUnsafe(`select set_config('request.jwt.claim.sub', $1, true)`, userId);
      const ownerPayments = await tx.$queryRaw<Array<{ id: string }>>`
        select id from public.payments where id = ${payId}::uuid
      `;
      const ownerRefunds = await tx.$queryRaw<Array<{ id: string }>>`
        select id from public.refunds where id = ${refundId}::uuid
      `;

      // Client write lockdown from migration 0015 remains enforced even for session owner
      let writeBlocked = false;
      await tx.$executeRawUnsafe('savepoint rls_write_sp');
      try {
        await tx.$executeRawUnsafe(
          `update public.payments set status = 'paid' where id = '${payId}'::uuid`,
        );
      } catch {
        writeBlocked = true;
        await tx.$executeRawUnsafe('rollback to savepoint rls_write_sp');
      }
      await tx.$executeRawUnsafe('release savepoint rls_write_sp');
      await tx.$executeRawUnsafe('rollback to savepoint rls_owner_sp');
      await tx.$executeRawUnsafe('release savepoint rls_owner_sp');

      expect(ownerPayments.map((r) => r.id)).toEqual([payId]);
      expect(ownerRefunds.map((r) => r.id)).toEqual([refundId]);
      expect(writeBlocked).toBe(true);

      // Unrelated user sees 0 rows
      await tx.$executeRawUnsafe('savepoint rls_other_sp');
      await tx.$executeRawUnsafe(`set local role authenticated`);
      await tx.$executeRawUnsafe(
        `select set_config('request.jwt.claim.sub', $1, true)`,
        otherUserId,
      );
      const otherPayments = await tx.$queryRaw<Array<{ id: string }>>`
        select id from public.payments where id = ${payId}::uuid
      `;
      const otherRefunds = await tx.$queryRaw<Array<{ id: string }>>`
        select id from public.refunds where id = ${refundId}::uuid
      `;
      await tx.$executeRawUnsafe('rollback to savepoint rls_other_sp');
      await tx.$executeRawUnsafe('release savepoint rls_other_sp');

      expect(otherPayments).toHaveLength(0);
      expect(otherRefunds).toHaveLength(0);
    });
  });
});
