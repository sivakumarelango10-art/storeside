# StoreSide — Staging Database Rollout Runbook (`0014` -> `0015`)

**Target Environment:** Hosted Supabase (`rappwdbklagqnnadytav`) — **Staging / Controlled Demo Rollout Only**  
**Repository Baseline:** Branch `dev` (`b86d25f` + CRLF fix in `apps/api/test/schema-and-rls.spec.ts`)  
**Migration Scope:**
1. `supabase/migrations/202612040014_cart_and_checkout_enhancements.sql`
2. `supabase/migrations/202612050015_rls_grant_hardening.sql`

> **SAFETY CLASSIFICATION CONVENTION:**  
> Every SQL block below is explicitly labeled as either **`[READ-ONLY]`** (`SELECT` inspection only; zero state mutation) or **`[MUTATING DDL/DCL]`** (changes schema, policies, grants, defaults, or migration history — **do NOT execute without approved change window and verified backup**).

---

## 1. Pre-Migration Backup & Preflight Checklist

Complete every item before executing any `[MUTATING DDL/DCL]` step:

- [ ] **GitHub Actions CI Green:** Confirm `api-quality-and-tests`, `web-quality`, and `postgres-integration` (ephemeral PostgreSQL `17`) passed on the target `dev` commit.
- [ ] **Database Backup / Snapshot Created:** Trigger a manual backup / verify Point-in-Time Recovery (PITR) restore point on hosted Supabase project `rappwdbklagqnnadytav` (`Dashboard -> Database -> Backups`). Record backup timestamp/ID before proceeding.
- [ ] **API Deployment Hold:** Verify no staging/production NestJS API instance running post-`0014` `apps/api/prisma/schema.prisma` is serving traffic before `0014` finishes (pre-`0014` DB lacks `cart_items.unit_price_snapshot` and `checkout_sessions` columns).
- [ ] **Execution Role Confirmed:** Confirm database migration connection runs as role `postgres` (owner of all `37` `public` tables; `rolbypassrls = true`).
- [ ] **No Secrets in Logs:** Ensure CI/operator terminal does not print `DATABASE_URL`, `DIRECT_URL`, or `SUPABASE_SECRET_KEY`.

---

## 2. Hosted Migration History & Pre-Check Verification `[READ-ONLY]`

Run the following **`[READ-ONLY]`** `SELECT` queries before applying any migration:

```sql
-- [READ-ONLY] 2.1 Verify applied migrations stop cleanly at 202612040013 (13 rows)
SELECT version, name
FROM supabase_migrations.schema_migrations
ORDER BY version;

-- [READ-ONLY] 2.2 Verify execution role & baseline public table count (expect 37)
SELECT current_user, session_user,
       (SELECT COUNT(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r') AS public_table_count;

-- [READ-ONLY] 2.3 Verify 0014 columns are not yet present
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'cart_items' AND column_name = 'unit_price_snapshot')
    OR (table_name = 'checkout_sessions' AND column_name IN (
      'request_fingerprint', 'customer_email', 'shipping_address_id',
      'shipping_address', 'billing_address', 'notes'
    ))
  )
ORDER BY table_name, column_name;

-- [READ-ONLY] 2.4 Verify zero duplicate open checkout sessions per cart (must return 0)
SELECT COUNT(*) AS duplicate_open_carts
FROM (
  SELECT cart_id
  FROM public.checkout_sessions
  WHERE status = 'open'
  GROUP BY cart_id
  HAVING COUNT(*) > 1
) dupes;
```

**Expected Pre-Check Result:**
- `schema_migrations`: exactly `13` rows (`202612020001` through `202612040013`); `202612040014` and `202612050015` absent.
- `public_table_count`: `37`.
- Query `2.3`: `0` rows.
- `duplicate_open_carts`: `0`.

---

## 3. Migration `0014` Execution Instructions **`[MUTATING DDL]`**

**Precondition:** Section 2 checks passed cleanly and Section 1 backup is confirmed.  
**File:** `supabase/migrations/202612040014_cart_and_checkout_enhancements.sql`

> **WARNING `[MUTATING DDL]`:** Alters `public.cart_items` and `public.checkout_sessions` and creates indexes (`checkout_sessions_shipping_address_id_idx`, `checkout_sessions_cart_open_uidx`).

Execute via approved Supabase CLI (`supabase db push` / linked project pipeline) **OR** inside a single explicit transaction as `postgres` followed by recording the migration version:

```sql
-- [MUTATING DDL] Execute contents of supabase/migrations/202612040014_cart_and_checkout_enhancements.sql
BEGIN;

-- (Paste exact SQL from supabase/migrations/202612040014_cart_and_checkout_enhancements.sql)

INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('202612040014', 'cart_and_checkout_enhancements');

COMMIT;
```

*(If using Supabase CLI `db push`, the CLI automatically executes the file and inserts into `supabase_migrations.schema_migrations` — do not insert manually a second time.)*

---

## 4. Post-`0014` Verification SQL `[READ-ONLY]`

Run immediately after `0014` commits, before starting `0015`:

```sql
-- [READ-ONLY] 4.1 Confirm 14 migrations recorded
SELECT version, name
FROM supabase_migrations.schema_migrations
ORDER BY version;

-- [READ-ONLY] 4.2 Confirm new columns on cart_items and checkout_sessions
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'cart_items' AND column_name = 'unit_price_snapshot')
    OR (table_name = 'checkout_sessions' AND column_name IN (
      'request_fingerprint', 'customer_email', 'shipping_address_id',
      'shipping_address', 'billing_address', 'notes'
    ))
  )
ORDER BY table_name, column_name;

-- [READ-ONLY] 4.3 Confirm check constraints and indexes created by 0014
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conname IN (
  'cart_items_unit_price_snapshot_nonneg_check',
  'checkout_sessions_email_lowercase_check',
  'checkout_sessions_fingerprint_nonempty_check'
)
ORDER BY conname;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'checkout_sessions'
  AND indexname IN (
    'checkout_sessions_shipping_address_id_idx',
    'checkout_sessions_cart_open_uidx'
  )
ORDER BY indexname;
```

**Expected Result:** `14` rows in `schema_migrations`, all `7` columns present (`1` on `cart_items`, `6` on `checkout_sessions`), all `3` check constraints present, and both indexes valid.

---

## 5. Migration `0015` Execution Instructions **`[MUTATING DDL/DCL]`**

**Precondition:** Section 4 passed cleanly (`0014` applied and verified).  
**File:** `supabase/migrations/202612050015_rls_grant_hardening.sql`

> **WARNING `[MUTATING DDL/DCL]`:** Drops `29` direct client write policies, replaces `11` `SELECT` policies and adds `2` admin `SELECT` policies (`plans_select_admin`, `entitlements_select_admin`), revokes all existing `public` table/sequence grants from `PUBLIC`, `anon`, and `authenticated`, locks `postgres` default privileges (globally for function `EXECUTE`, and in schema `public` for tables/sequences/functions), grants `SELECT` allowlists (`7` tables `anon`, `32` tables `authenticated`), and preserves `service_role`.
> **Role Note:** When executed as `postgres` on hosted Supabase (`pg_has_role('postgres', 'supabase_admin', 'MEMBER') = false`), the guarded `supabase_admin` `DO` block cleanly no-ops without error.

Execute via approved Supabase CLI migration flow **OR** inside an explicit transaction as `postgres`:

```sql
-- [MUTATING DDL/DCL] Execute contents of supabase/migrations/202612050015_rls_grant_hardening.sql
BEGIN;

-- (Paste exact SQL from supabase/migrations/202612050015_rls_grant_hardening.sql)

INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('202612050015', 'rls_grant_hardening');

COMMIT;
```

---

## 6. Post-`0015` Verification SQL `[READ-ONLY]`

```sql
-- [READ-ONLY] 6.1 Confirm all 15 migrations recorded
SELECT version, name
FROM supabase_migrations.schema_migrations
ORDER BY version;

-- [READ-ONLY] 6.2 Confirm public policies are strictly SELECT-only (expect 39 public + 1 storage = 40 total)
SELECT schemaname, cmd, COUNT(*) AS policy_count
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
GROUP BY schemaname, cmd
ORDER BY schemaname, cmd;

-- [READ-ONLY] 6.3 Confirm zero non-SELECT policies remain in public (must return 0 rows)
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND cmd <> 'SELECT'
ORDER BY tablename, policyname;

-- [READ-ONLY] 6.4 Inspect postgres default ACLs (global + public)
SELECT pg_get_userbyid(d.defaclrole) AS owner_role,
       COALESCE(n.nspname, 'GLOBAL') AS schema_scope,
       d.defaclobjtype::text AS obj_type,
       d.defaclacl::text[] AS defacl
FROM pg_default_acl d
LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
WHERE pg_get_userbyid(d.defaclrole) = 'postgres'
  AND (n.nspname IS NULL OR n.nspname = 'public')
ORDER BY schema_scope, obj_type;
```

**Expected Result:**
- `schema_migrations`: `15` rows (`202612020001` through `202612050015`).
- `pg_policies`: `public` has `39` `SELECT` policies (`0` `INSERT`/`UPDATE`/`DELETE`/`ALL`), `storage` retains `1` `SELECT` policy (`product_media_bucket_select_member`).
- `pg_default_acl` for `postgres`:
  - `GLOBAL` / `f`: `PUBLIC`, `anon`, and `authenticated` `EXECUTE` revoked (owner retained globally; `service_role` receives `EXECUTE` in schema `public` below).
  - `public` / `r`, `S`, `f`: `service_role` granted; `PUBLIC`/`anon`/`authenticated` excluded.

---

## 7. RLS and Permission Verification SQL `[READ-ONLY]`

```sql
-- [READ-ONLY] 7.1 Verify exact anon (7 SELECT), authenticated (32 SELECT), and 0 write/truncate grants across all 37 tables
SELECT c.relname AS table_name,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon_sel,
       (has_table_privilege('anon', c.oid, 'INSERT')
        OR has_table_privilege('anon', c.oid, 'UPDATE')
        OR has_table_privilege('anon', c.oid, 'DELETE')
        OR has_table_privilege('anon', c.oid, 'TRUNCATE')) AS anon_write_or_trunc,
       has_table_privilege('authenticated', c.oid, 'SELECT') AS auth_sel,
       (has_table_privilege('authenticated', c.oid, 'INSERT')
        OR has_table_privilege('authenticated', c.oid, 'UPDATE')
        OR has_table_privilege('authenticated', c.oid, 'DELETE')
        OR has_table_privilege('authenticated', c.oid, 'TRUNCATE')) AS auth_write_or_trunc,
       (has_table_privilege('service_role', c.oid, 'SELECT')
        AND has_table_privilege('service_role', c.oid, 'INSERT')
        AND has_table_privilege('service_role', c.oid, 'UPDATE')
        AND has_table_privilege('service_role', c.oid, 'DELETE')) AS srv_rw
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;

-- [READ-ONLY] 7.2 Confirm 5 server-only tables grant ZERO privileges to anon and authenticated (must return 5 rows with all false)
SELECT c.relname AS server_only_table,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon_sel,
       has_table_privilege('authenticated', c.oid, 'SELECT') AS auth_sel,
       has_table_privilege('service_role', c.oid, 'SELECT') AS srv_sel
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'stock_reservation_groups', 'stock_reservations',
    'payment_events', 'webhook_events', 'outbox_events'
  )
ORDER BY c.relname;

-- [READ-ONLY] 7.3 Confirm zero column-level ACL overrides exist in public (expect 0)
SELECT COUNT(*) AS non_null_attacl_count
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND a.attnum > 0
  AND NOT a.attisdropped
  AND a.attacl IS NOT NULL;

-- [READ-ONLY] 7.4 Confirm private RLS helper ACLs exclude PUBLIC and grant only intended roles
SELECT p.proname,
       EXISTS (
         SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) x
         WHERE x.grantee = 0 AND x.privilege_type = 'EXECUTE'
       ) AS public_exec,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'private'
  AND p.proname IN (
    'is_platform_admin', 'is_store_member',
    'is_store_customer', 'is_public_active_store'
  )
ORDER BY p.proname;

-- [READ-ONLY] 7.5 Confirm Storage bucket & product_media_bucket_select_member policy remain intact
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'product-media';

SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects';
```

**Expected Verification Summary:**
- `anon_sel = true` on exactly `7` tables (`categories`, `products`, `product_variants`, `product_categories`, `product_media`, `plans`, `entitlements`); `anon_write_or_trunc = false` on all `37`.
- `auth_sel = true` on exactly `32` tables (`false` on the `5` server-only tables); `auth_write_or_trunc = false` on all `37`.
- `srv_rw = true` on all `37` tables.
- `non_null_attacl_count = 0`.
- `is_public_active_store`: `public_exec=false, anon_exec=true, auth_exec=true`; other `3` helpers: `public_exec=false, anon_exec=false, auth_exec=true`.
- Storage bucket `product-media` (`public=true`, `5242880` bytes, `image/jpeg`, `image/png`, `image/webp`) and `product_media_bucket_select_member` intact.

---

## 8. API Health Checks

After deploying the matching `dev` API build to **staging**:

1. `GET /api/v1/health` -> expect `200 OK` (`status: "ok"`).
2. `GET /api/v1/health/ready` -> expect `200 OK` (confirms `PrismaService.ping()` executes `SELECT 1` successfully without pooler/TLS issues).
3. Verify application logs contain zero Prisma `P2022` ("column does not exist") errors on cart/checkout routes.

---

## 9. Cart & Checkout Staging Smoke Tests

Run against staging (`NODE_ENV=staging`, `DEMO_PAYMENTS_ENABLED=true`):

1. **Anonymous Public Catalog (`GET /api/v1/storefront/...`):** Confirm active stores/products/variants/categories return `200`, while draft/deleted products and their `product_categories` links are excluded.
2. **Authenticated Cart & User Address:** Add active variant to cart (`POST /api/v1/cart/items`), fetch cart (`GET /api/v1/cart`), create a saved address (`POST /api/v1/account/addresses`), confirm cart/order creation works via API (`postgres`) while direct PostgREST `INSERT`/`UPDATE` as `authenticated` fails with `403` / permission denied.
3. **Checkout Preview (`POST /api/v1/checkout/preview`):** Verify `canCheckout = true` and authoritative INR tax/shipping totals.
4. **Checkout Failure Path (`demoPaymentOutcome: "failed"`):** Confirm `400 PAYMENT_FAILED`, **0** orders created, **0** payment rows created, and **0** inventory deducted.
5. **Checkout Pending & Success Paths + Idempotency:** Submit with `demoPaymentOutcome: "successful"` and unique `idempotencyKey`; replay with same `idempotencyKey` -> confirm `idempotentReplay = true` and single order/payment/stock deduction.
6. **Cancellation & Simulated Refund:** Cancel order (`POST /api/v1/orders/:id/cancel`), verify stock restores, refund starts `pending`, and `RefundProcessorService` advances it to `succeeded` (`order.status = 'refunded'`).
7. **Fail-Closed Verification:** Confirm extra client fields (`paymentStatus: "paid"`) return `400 VALIDATION_ERROR`, and in any `NODE_ENV=production` config check, `/api/v1/checkout` returns `403 DEMO_PAYMENTS_DISABLED`.
8. **Storage Signed Upload Flow:** Seller calls signed upload URL endpoint, uploads image directly via signed URL, registers media, and verifies cross-store `storagePath` registration is rejected with `400`.

---

## 10. Rollback & Recovery Considerations

- **Primary Recovery Strategy (Recommended): Snapshot / PITR Restore.** Because `0015` alters global/schema `ALTER DEFAULT PRIVILEGES`, replaces `11` RLS policies, and drops `29` write policies, restoring the pre-migration Supabase backup/PITR checkpoint is cleaner and less error-prone than hand-writing reverse DCL/DDL during an incident.
- **Synchronized Code Rollback Rule:** If `0014` is rolled back (restored to `0013`), **you MUST also roll back the NestJS API deployment** to the pre-`0014` release, because `dev`'s `apps/api/prisma/schema.prisma` selects `0014` columns (`unit_price_snapshot`, `request_fingerprint`, etc.).
- **Post-`0015` Emergency Policy Adjustment:** If a specific client query unexpectedly requires an additional `SELECT` policy or grant after `0015`, add a forward migration (`0016`) rather than re-enabling broad `GRANT ALL` or client write policies.

---

## 11. Staging Environment Requirements

Required configuration for staging API instances:

- `NODE_ENV=staging`
- `DEMO_PAYMENTS_ENABLED=true` *(set ONLY in staging/development demo environments; forcibly ignored/disabled when `NODE_ENV=production`)*
- `SWAGGER_ENABLED=true` *(or `false` if external exposure is restricted)*
- `DATABASE_URL` (Transaction pooler `:6543?pgbouncer=true`, server-only) & `DIRECT_URL` (Session/direct `:5432`, server-only)
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (server-only)
- `SUPABASE_JWKS_URL` (or `SUPABASE_JWKS`)
- `SUPABASE_STORAGE_BUCKET_MEDIA=product-media`
- `CORS_ORIGINS` restricted strictly to staging frontend origin(s)

---

## 12. Remaining Production Deployment Blockers

Even after `0014` and `0015` succeed in staging, **production deployment remains `NO-GO`** until:

1. **Real Payment Gateway Integration (`AUD-007`):** Replace/complement `DemoPaymentGatewayService` with a real production PSP adapter; today `NODE_ENV=production` cleanly blocks all checkouts/refunds with `403 DEMO_PAYMENTS_DISABLED`.
2. **Supabase Control-Plane Security & Performance Advisors (`AUD-013`):** Connect `supabase_mcp` or inspect Supabase Dashboard Advisors directly for `rappwdbklagqnnadytav`, including Auth settings (leaked-password protection, MFA, signup/confirmation, redirect allowlist) and PostgREST `db_schemas` runtime config.
3. **Database & API Hardening Follow-ups:**
   - Add index for `order_status_history_actor_id_fkey` (`AUD-010`) in a follow-up migration.
   - Verify uploaded objects in `CatalogService.registerProductMedia` against Storage object metadata (`AUD-011`).
   - Optionally harden `supabase_admin` `public` default privileges via privileged Dashboard/admin role if any ad-hoc `supabase_admin` DDL will ever occur (`AUD-008`).
