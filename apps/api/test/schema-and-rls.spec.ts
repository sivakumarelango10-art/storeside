import { ConfigService } from '@nestjs/config';
import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { validateEnv, ValidatedEnv } from '../src/config/env.validation';
import { PrismaService } from '../src/database/prisma.service';

const REPO_ROOT = resolve(__dirname, '../../..');
const MIGRATIONS_DIR = join(REPO_ROOT, 'supabase', 'migrations');
const SEED_PATH = join(REPO_ROOT, 'supabase', 'seed.sql');
const PRISMA_SCHEMA_PATH = join(REPO_ROOT, 'apps', 'api', 'prisma', 'schema.prisma');

function readAllMigrations(): Array<{ file: string; sql: string }> {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  return files.map((file) => ({
    file,
    sql: readFileSync(join(MIGRATIONS_DIR, file), 'utf8').replace(/\r\n?/g, '\n'),
  }));
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\r\n?/g, '\n')
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('Module 1: SQL Migrations, RLS & Prisma Schema Consistency', () => {
  const migrations = readAllMigrations();
  const combinedSql = migrations.map((m) => m.sql).join('\n');
  const prismaSchema = readFileSync(PRISMA_SCHEMA_PATH, 'utf8').replace(/\r\n?/g, '\n');
  const seedSql = readFileSync(SEED_PATH, 'utf8').replace(/\r\n?/g, '\n');

  it('has all 17 ordered SQL migration files', () => {
    expect(migrations.length).toBe(17);
    expect(migrations.map((m) => m.file)).toEqual([
      '202612020001_extensions_and_enums.sql',
      '202612020002_identity_and_tenancy.sql',
      '202612020003_catalog_and_media.sql',
      '202612020004_inventory.sql',
      '202612020005_customers_and_carts.sql',
      '202612020006_checkout_and_orders.sql',
      '202612020007_payments_and_shipments.sql',
      '202612020008_coupons_and_subscriptions.sql',
      '202612020009_audit_notifications_and_outbox.sql',
      '202612020010_rls_policies_and_helpers.sql',
      '202612040011_storage_product_media_bucket.sql',
      '202612040012_inventory_reservations_enhancements.sql',
      '202612040013_phase4_cart_checkout_orders.sql',
      '202612040014_cart_and_checkout_enhancements.sql',
      '202612050015_rls_grant_hardening.sql',
      '202612060016_phase2_payment_lifecycle_foundation.sql',
      '202612070017_phase2_webhook_recovery_reliability.sql',
    ]);
  });

  it('has balanced parentheses, dollar-quoted blocks, and no banned SQL patterns', () => {
    for (const { file, sql } of [...migrations, { file: 'seed.sql', sql: seedSql }]) {
      const stripped = stripSqlComments(sql);
      const dollarTags = stripped.match(/\$\$/g) ?? [];
      expect(dollarTags.length % 2, `Unbalanced $$ block in ${file}`).toBe(0);

      let depth = 0;
      let inSingleQuote = false;
      for (let i = 0; i < stripped.length; i += 1) {
        const ch = stripped[i];
        if (ch === "'" && stripped[i + 1] !== "'") {
          inSingleQuote = !inSingleQuote;
        } else if (ch === "'" && stripped[i + 1] === "'") {
          i += 1;
        } else if (!inSingleQuote) {
          if (ch === '(') depth += 1;
          if (ch === ')') depth -= 1;
          expect(depth, `Negative paren depth in ${file}`).toBeGreaterThanOrEqual(0);
        }
      }
      expect(inSingleQuote, `Unclosed string literal in ${file}`).toBe(false);
      expect(depth, `Unclosed parenthesis in ${file}`).toBe(0);
    }

    expect(combinedSql.toLowerCase()).not.toContain('auth.role(');
    expect(combinedSql.toLowerCase()).not.toContain('add constraint if not exists');
  });

  it('orders migrations so every foreign key references an already-created table', () => {
    const createdTables = new Set<string>(['auth.users']);

    for (const { file, sql } of migrations) {
      const stripped = stripSqlComments(sql);
      const tableCreations = [...stripped.matchAll(/create table (public\.[a-z0-9_]+)\s*\(/g)].map(
        (m) => m[1]!,
      );
      for (const tbl of tableCreations) {
        createdTables.add(tbl);
      }

      const refs = [...stripped.matchAll(/references\s+((?:public|auth)\.[a-z0-9_]+)\s*\(/g)].map(
        (m) => m[1]!,
      );
      for (const ref of refs) {
        expect(
          createdTables.has(ref),
          `Migration ${file} references ${ref} before it is created`,
        ).toBe(true);
      }
    }
  });

  it('enables RLS on every public table and pairs UPDATE policies with WITH CHECK', () => {
    const tableMatches = [...combinedSql.matchAll(/create table public\.([a-z0-9_]+)\s*\(/g)].map(
      (m) => m[1]!,
    );
    const rlsMatches = new Set(
      [...combinedSql.matchAll(/alter table public\.([a-z0-9_]+) enable row level security;/g)].map(
        (m) => m[1]!,
      ),
    );

    expect(tableMatches.length).toBe(37);
    for (const table of tableMatches) {
      expect(rlsMatches.has(table), `Missing ENABLE ROW LEVEL SECURITY for public.${table}`).toBe(
        true,
      );
    }

    const updateOrAllPolicies = combinedSql
      .split(';')
      .filter((stmt) => /create policy[\s\S]*for (update|all)\b/i.test(stmt));
    expect(updateOrAllPolicies.length).toBeGreaterThan(10);
    for (const policy of updateOrAllPolicies) {
      expect(policy.toLowerCase()).toContain('with check');
    }
  });

  it('synchronizes every SQL table and enum 1-to-1 with schema.prisma', () => {
    const sqlTables = [...combinedSql.matchAll(/create table public\.([a-z0-9_]+)\s*\(/g)]
      .map((m) => m[1]!)
      .sort();
    const prismaTables = [...prismaSchema.matchAll(/@@map\("([a-z0-9_]+)"\)/g)]
      .map((m) => m[1])
      .filter((name): name is string => Boolean(name));

    const sqlEnums = [...combinedSql.matchAll(/create type public\.([a-z0-9_]+) as enum/g)]
      .map((m) => m[1]!)
      .sort();

    const prismaModelMaps = prismaTables.filter((n) => !sqlEnums.includes(n)).sort();
    const prismaEnumMaps = prismaTables.filter((n) => sqlEnums.includes(n)).sort();

    expect(prismaModelMaps).toEqual(sqlTables);
    expect(prismaEnumMaps).toEqual(sqlEnums);
  });

  it('keeps monetary columns at NUMERIC(12, 2)', () => {
    const numericCols = [...combinedSql.matchAll(/\bnumeric\((\d+,\s*\d+)\)/g)].map((m) =>
      m[1]?.replace(/\s+/g, ''),
    );
    expect(numericCols.length).toBeGreaterThan(15);
    for (const precision of numericCols) {
      expect(precision).toBe('12,2');
    }
  });

  it('allows PrismaService to remain unconfigured safely when DATABASE_URL is absent', async () => {
    const previousDatabaseUrl = process.env['DATABASE_URL'];
    delete process.env['DATABASE_URL'];
    try {
      const env = validateEnv({});
      const configService = new ConfigService<ValidatedEnv, true>(env);
      const prisma = new PrismaService(configService);

      expect(prisma.isConfigured()).toBe(false);
      await expect(prisma.onModuleInit()).resolves.toBeUndefined();
      await expect(prisma.ping()).resolves.toBe(false);
      await expect(prisma.onModuleDestroy()).resolves.toBeUndefined();
    } finally {
      if (previousDatabaseUrl !== undefined) {
        process.env['DATABASE_URL'] = previousDatabaseUrl;
      }
    }
  });

  it('enforces signed-upload-only writes and denies anonymous listing on product-media Storage bucket', () => {
    const rawStorageMigration =
      migrations.find((m) => m.file === '202612040011_storage_product_media_bucket.sql')?.sql ?? '';
    const storageMigration = stripSqlComments(rawStorageMigration);

    expect(storageMigration).not.toEqual('');
    expect(storageMigration.toLowerCase()).not.toContain('alter table storage.objects');
    expect(storageMigration.toLowerCase()).not.toContain('for select to anon');
    expect(storageMigration).toContain("'product-media'");
    expect(storageMigration).toContain('5242880');
    expect(storageMigration).toContain('create policy product_media_bucket_select_member');
    expect(storageMigration).toContain('private.is_store_member');
    expect(storageMigration).toContain('private.is_platform_admin');

    // Direct INSERT, UPDATE, and DELETE policies must NOT exist; uploads/deletes go via backend signed URLs / admin client
    const directWritePolicies = storageMigration
      .split(';')
      .filter((stmt) => /create policy[\s\S]*for (insert|update|delete|all)\b/i.test(stmt));
    expect(directWritePolicies).toHaveLength(0);
    expect(storageMigration).not.toContain('create policy product_media_bucket_insert_member');
    expect(storageMigration).not.toContain('create policy product_media_bucket_update_member');
    expect(storageMigration).not.toContain('create policy product_media_bucket_delete_member');
  });

  it('enforces server-only RLS, available stock trigger invariants, and group uniqueness in migration 0012', () => {
    const rawInventoryMigration =
      migrations.find((m) => m.file === '202612040012_inventory_reservations_enhancements.sql')
        ?.sql ?? '';
    const inventoryMigration = stripSqlComments(rawInventoryMigration).replace(/\r\n/g, '\n');

    expect(inventoryMigration).not.toEqual('');
    expect(inventoryMigration.toLowerCase()).not.toContain('concurrently');

    // stock_reservation_groups must stay server-only (RLS enabled, zero client policies)
    expect(inventoryMigration).toContain(
      'alter table public.stock_reservation_groups enable row level security;',
    );
    expect(inventoryMigration.toLowerCase()).not.toContain('create policy');

    // Multi-item group idempotency, active checkout uniqueness, and per-item uniqueness
    expect(inventoryMigration).toContain(
      'constraint stock_reservation_groups_store_idem_unique unique (store_id, idempotency_key)',
    );
    expect(inventoryMigration).toContain(
      'create unique index stock_reservation_groups_checkout_active_uidx',
    );
    expect(inventoryMigration).toContain(
      'constraint stock_reservations_group_item_unique unique (group_id, inventory_item_id)',
    );

    // Backfill and trigger-maintained available stock invariants
    expect(inventoryMigration).toContain(
      'update public.inventory_items\n  set available = on_hand - reserved;',
    );
    expect(inventoryMigration).toContain(
      'constraint inventory_items_available_nonneg_check check (available >= 0)',
    );
    expect(inventoryMigration).toContain(
      'constraint inventory_items_available_sync_check check (available = on_hand - reserved)',
    );
    expect(inventoryMigration).toContain(
      'create or replace function private.sync_inventory_available()',
    );
    expect(inventoryMigration).toContain("set search_path = ''");
    expect(inventoryMigration).toContain('create trigger trg_inventory_items_sync_available');

    // Prisma schema synchronization for 0012 additions
    expect(prismaSchema).toContain('model StockReservationGroup');
    expect(prismaSchema).toContain('available         Int      @default(0)');
    expect(prismaSchema).toContain(
      'groupId           String                 @map("group_id") @db.Uuid',
    );
    expect(prismaSchema).toContain(
      'checkoutSessionId String?                @map("checkout_session_id") @db.Uuid',
    );
  });

  it('enforces phase 4 user addresses, order history immutability, price snapshot precision, single open checkout per cart, and Prisma sync in migrations 0013 and 0014', () => {
    const rawPhase4Migration =
      migrations.find((m) => m.file === '202612040013_phase4_cart_checkout_orders.sql')?.sql ?? '';
    const phase4Migration = stripSqlComments(rawPhase4Migration);

    expect(phase4Migration).not.toEqual('');
    expect(phase4Migration).toContain('create table public.user_addresses');
    expect(phase4Migration).toContain('create table public.order_status_history');
    expect(phase4Migration).toContain('shipping_address_snapshot');
    expect(prismaSchema).toContain('model UserAddress');
    expect(prismaSchema).toContain('model OrderStatusHistory');

    const rawCheckoutMigration =
      migrations.find((m) => m.file === '202612040014_cart_and_checkout_enhancements.sql')?.sql ??
      '';
    const checkoutMigration = stripSqlComments(rawCheckoutMigration);

    expect(checkoutMigration).not.toEqual('');
    expect(checkoutMigration.toLowerCase()).not.toContain('concurrently');
    expect(checkoutMigration).toContain('add column unit_price_snapshot numeric(12, 2);');
    expect(checkoutMigration).toContain(
      "create unique index checkout_sessions_cart_open_uidx\n  on public.checkout_sessions (cart_id)\n  where status = 'open';",
    );
    expect(checkoutMigration).toContain('references public.customer_addresses (id)');

    expect(prismaSchema).toContain(
      'unitPriceSnapshot Decimal? @map("unit_price_snapshot") @db.Decimal(12, 2)',
    );
    expect(prismaSchema).toContain(
      'shippingAddressId       String?               @map("shipping_address_id") @db.Uuid',
    );
    expect(prismaSchema).toContain(
      'requestFingerprint      String?               @map("request_fingerprint")',
    );
  });

  it('enforces backend-only writes, least-privilege defaults, and isolated SELECT policies in migration 0015', () => {
    const rawRlsHardeningMigration =
      migrations.find((m) => m.file === '202612050015_rls_grant_hardening.sql')?.sql ?? '';
    const rlsHardeningMigration = stripSqlComments(rawRlsHardeningMigration)
      .replace(/\r\n/g, '\n')
      .toLowerCase();

    expect(rlsHardeningMigration).not.toEqual('');
    expect(rlsHardeningMigration).not.toMatch(
      /\bgrant\s+all\b[^;]*\bto\s+(public|anon|authenticated)\b/,
    );
    expect(rlsHardeningMigration).not.toMatch(
      /\bcreate\s+policy\b[\s\S]*?\bfor\s+(insert|update|delete|all)\b/,
    );
    expect(rlsHardeningMigration).not.toContain('to public');
    expect(rlsHardeningMigration).toContain('drop policy if exists orders_update_member');
    expect(rlsHardeningMigration).toContain('drop policy if exists carts_write_customer_or_member');
    expect(rlsHardeningMigration).toContain('drop policy if exists cart_items_write');
    expect(rlsHardeningMigration).toContain(
      'revoke all on all tables in schema public from public, anon, authenticated;',
    );
    expect(rlsHardeningMigration).toContain(
      'revoke all on all sequences in schema public from public, anon, authenticated;',
    );
    expect(rlsHardeningMigration).toContain(
      'grant all on all tables in schema public to service_role;',
    );
    expect(rlsHardeningMigration).toContain(
      'alter default privileges for role postgres in schema public\n  revoke all on functions from public, anon, authenticated;',
    );
    expect(rlsHardeningMigration).toContain('create policy plans_select_admin on public.plans');
    expect(rlsHardeningMigration).toContain(
      'create policy entitlements_select_admin on public.entitlements',
    );
  });

  it('enforces atomic locking, preflights, strict refund/capture invariants, SELECT-only RLS, and Prisma sync in migration 0016', () => {
    const rawPhase2Migration =
      migrations.find((m) => m.file === '202612060016_phase2_payment_lifecycle_foundation.sql')
        ?.sql ?? '';
    const phase2Migration = stripSqlComments(rawPhase2Migration)
      .replace(/\r\n/g, '\n')
      .toLowerCase();

    expect(phase2Migration).not.toEqual('');
    expect(phase2Migration.trimStart().startsWith('begin;')).toBe(true);
    expect(phase2Migration.trimEnd().endsWith('commit;')).toBe(true);
    expect(phase2Migration).not.toContain('concurrently');
    expect(phase2Migration).toContain('pg_advisory_xact_lock');
    expect(phase2Migration).toContain('lock table public.payments in share row exclusive mode;');
    expect(phase2Migration).toContain('lock table public.refunds in share row exclusive mode;');
    expect(phase2Migration).toContain(
      'lock table public.outbox_events in share row exclusive mode;',
    );
    expect(phase2Migration).toContain('drop index if exists public.refunds_active_order_uidx;');
    expect(phase2Migration).toContain('create unique index refunds_pending_order_uidx');
    expect(phase2Migration).toContain('create unique index refunds_pending_payment_uidx');
    expect(phase2Migration).toContain('create unique index refunds_pending_checkout_session_uidx');
    expect(phase2Migration).toContain('create unique index refunds_provider_refund_uidx');
    expect(phase2Migration).toContain('on public.refunds (provider, provider_refund_id)');
    expect(phase2Migration).toContain(
      'check (verified_captured_amount is null or verified_captured_amount > 0)',
    );
    expect(phase2Migration).toContain(
      "idempotency_key is not null\n      or (status = 'pending' and provider_attempt_state = 'legacy_pending_unverified')",
    );
    expect(phase2Migration).not.toMatch(
      /\bcreate\s+policy\b[\s\S]*?\bfor\s+(insert|update|delete|all)\b/,
    );
    expect(phase2Migration).toContain('create policy payments_select on public.payments');
    expect(phase2Migration).toContain('create policy refunds_select on public.refunds');

    // Prisma sync checks for 0016 additions
    expect(prismaSchema).toContain(
      'claimVersion   BigInt    @default(0) @map("claim_version") @db.BigInt',
    );
    expect(prismaSchema).toContain(
      'signatureVerified      Boolean   @default(false) @map("signature_verified")',
    );
    expect(prismaSchema).toContain(
      'verifiedCapturedAmount Decimal?      @map("verified_captured_amount") @db.Decimal(12, 2)',
    );
    expect(prismaSchema).toContain('orderId              String?      @map("order_id") @db.Uuid');
  });

  it('enforces webhook recovery state machine, idempotent payment_events dedupe, and active recovery index in migration 0017', () => {
    const rawWebhookMigration =
      migrations.find((m) => m.file === '202612070017_phase2_webhook_recovery_reliability.sql')
        ?.sql ?? '';
    const webhookMigration = stripSqlComments(rawWebhookMigration)
      .replace(/\r\n/g, '\n')
      .toLowerCase();

    expect(webhookMigration).not.toEqual('');
    expect(webhookMigration.trimStart().startsWith('begin;')).toBe(true);
    expect(webhookMigration.trimEnd().endsWith('commit;')).toBe(true);
    expect(webhookMigration).not.toContain('concurrently');
    expect(webhookMigration).toContain('pg_advisory_xact_lock');
    expect(webhookMigration).toContain(
      'lock table public.webhook_events in share row exclusive mode;',
    );
    expect(webhookMigration).toContain('webhook_events_status_check');
    expect(webhookMigration).toContain('webhook_events_state_timestamps_check');
    expect(webhookMigration).toContain('create unique index payment_events_dedupe_uidx');
    expect(webhookMigration).toContain(
      'create unique index outbox_events_active_webhook_recover_uidx',
    );
    expect(prismaSchema).toContain('status                 String    @default("received")');
    expect(prismaSchema).toContain('processingOutcome      String?   @map("processing_outcome")');
    expect(prismaSchema).toContain('dedupeKey       String?  @map("dedupe_key")');
  });
});
