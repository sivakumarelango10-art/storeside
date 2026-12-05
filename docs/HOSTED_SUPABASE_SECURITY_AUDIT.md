# StoreSide — Hosted Supabase Production Security Audit Report

**Audit Date:** 2026-12-05  
**Mode:** Strictly Read-Only Audit (`SELECT`-only queries against hosted PostgreSQL; static code/SQL inspection; isolated in-memory test verification; zero DDL/DML/GRANT/REVOKE/deployment/Git mutations)  
**Target Environment:** Hosted Supabase project `rappwdbklagqnnadytav` (`https://rappwdbklagqnnadytav.supabase.co`, PostgreSQL `17.12` on `aarch64-unknown-linux-gnu`)  
**Repository Baseline:** Branch `dev` at commit `b86d25f` (`Merge pull request #10 from sivakumarelango10-art/fix/security-p0-demo-payments-p1-rls-hardening`, including `1924cbe` and `b92d49e`)

---

## Executive Summary & Verdict

> **FINAL VERDICT: NO-GO — Production deployment blocked.**  
> *(For controlled staging/demo ONLY: `0014` and `0015` are safe to apply sequentially `0014 -> 0015` after preflight backup checks.)*

### Why Production Is Blocked (`NO-GO`)
1. **Hosted Database Unhardened (P0):** Migrations `202612040014_cart_and_checkout_enhancements.sql` and `202612050015_rls_grant_hardening.sql` are **NOT applied** on hosted Supabase (`rappwdbklagqnnadytav` is at `0013`). All `37` `public` tables currently retain `arwdDxtm` (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`) grants for `anon` and `authenticated`, and `29` permissive client write RLS policies remain active on `public` tables.
2. **Prisma Schema Drift vs Hosted DB (P1):** `apps/api/prisma/schema.prisma` already contains `0014` columns (`cart_items.unit_price_snapshot`, `checkout_sessions.request_fingerprint`, `shipping_address_id`, etc.) missing from the live hosted schema. Deploying `dev` API code before applying `0014` would break cart/checkout Prisma queries at runtime.
3. **No Live Production Payment Processor (P1):** `PaymentsModule` only binds `DemoPaymentGatewayService` to `PAYMENT_GATEWAY_TOKEN`. Production (`NODE_ENV=production`) correctly fails closed (`403 DEMO_PAYMENTS_DISABLED`), which prevents demo-payment abuse but leaves production unable to process real customer payments until an external PSP adapter is implemented.
4. **Control-Plane Security/Performance Advisories Unavailable (Audit Gap):** Hosted Supabase Security Advisor, Performance Advisor, Auth dashboard policy settings (leaked-password checks, MFA, signup/email confirmation settings), and PostgREST service config could not be queried because `supabase_mcp` is awaiting sign-in and `supabase` CLI is unavailable locally. These checks must not be assumed clean.

---

## Findings Register (P0–P3)

| Finding ID | Severity | Affected Object | Summary | Migration Required? | Fixed in Merged `dev`? | Present in Hosted DB? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `AUD-001` | **P0** | All 37 `public` tables (`relacl`) | `anon` and `authenticated` currently hold `arwdDxtm` privileges (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`), including `TRUNCATE` (not gated by RLS) and all 5 server-only tables. | Yes (`0015`) | Yes (`0015` revokes + allowlists) | **Yes (Unpatched)** |
| `AUD-002` | **P0** | 22 `public` tables (`29` write policies) | Direct PostgREST `INSERT`/`UPDATE`/`DELETE`/`ALL` policies (including `orders_update_member`, `carts_write_customer_or_member`, `cart_items_write`, `customers_write_member`, `inventory_items_write_member`) allow bypassing NestJS validation, stock locking, and audit logs. | Yes (`0015`) | Yes (`0015` drops all 29 policies) | **Yes (Unpatched)** |
| `AUD-003` | **P1** | `public.product_categories` (`product_categories_select_public`) | Hosted `SELECT` policy only checks `is_public_active_store(store_id)`, exposing category associations of draft, archived, or soft-deleted products and inactive categories to `anon`/`authenticated`. | Yes (`0015`) | Yes (`0015` checks active product/category) | **Yes (Unpatched)** |
| `AUD-004` | **P1** | `pg_default_acl` for `postgres` (global + `public`) | Hosted `postgres` default ACLs grant `arwdDxtm` (tables), `rwU` (sequences), and `X` (functions) to `anon`/`authenticated`, plus PostgreSQL built-in global `PUBLIC=X` on new functions. | Yes (`0015`) | Yes (`0015` global + schema revoke) | **Yes (Unpatched)** |
| `AUD-005` | **P1** | `public.orders`, `checkout_sessions`, `refunds`, and 5 child tables (`SELECT` policies) | Hosted `SELECT` policies omit `user_id = auth.uid()` ownership alignment across `checkout_sessions`/`orders`/children, and `refunds_select` omits customer read access entirely. | Yes (`0015`) | Yes (`0015` aligns all 8 `SELECT` policies) | **Yes (Unpatched)** |
| `AUD-006` | **P1** | `cart_items`, `checkout_sessions` vs `apps/api/prisma/schema.prisma` | Hosted DB is at migration `0013`, whereas `dev` Prisma schema already maps `0014` columns (`unit_price_snapshot`, `request_fingerprint`, `shipping_address_id`). | Yes (`0014`) | Yes (`0014` committed on `dev`) | **Yes (Drift Active)** |
| `AUD-007` | **P1** | `apps/api` `PaymentsModule` | Only `DemoPaymentGatewayService` is registered. Production fails closed (`403 DEMO_PAYMENTS_DISABLED`), so live production checkouts/refunds are non-functional until a real PSP exists. | No (App feature) | Partial (Fail-closed security active; no real PSP yet) | N/A |
| `AUD-008` | **P2** | `pg_default_acl` for `supabase_admin` in `public` | Hosted `supabase_admin` grants `arwdDxtm`/`rwU`/`X` to `anon`/`authenticated` in `public`. Because `postgres` is not a member of `supabase_admin`, `0015`'s guarded block cleanly skips on hosted Supabase; objects created directly by `supabase_admin` would retain broad defaults. | Optional (Admin/Dashboard ops) | Mitigated (guarded skip; app migrations run as `postgres`) | **Yes (Will persist after `0015`)** |
| `AUD-009` | **P2** | `public.plans`, `public.entitlements` (`plans_select_public`, `entitlements_select_public`) | Hosted `to anon, authenticated` policies evaluate `private.is_platform_admin()` unnecessarily for anonymous catalog queries. | Yes (`0015`) | Yes (`0015` splits `*_select_admin` to `authenticated`) | **Yes (Unpatched)** |
| `AUD-010` | **P2** | `public.order_status_history` (`order_status_history_actor_id_fkey`) | Only unindexed foreign key across all 37 `public` tables (`actor_id`), risking sequential scans during user deletes/updates or actor lookups. | Future migration | No | **Yes** |
| `AUD-011` | **P2** | `CatalogService.registerProductMedia` & `storage.objects` | `registerProductMedia` checks path prefix (`stores/{storeId}/products/{productId}/`) and blocks `..`/`\`, but does not verify object existence/metadata in `storage.objects` via Storage Admin API before creating DB rows. | No (API enhancement) | No | N/A |
| `AUD-012` | **P3** | `apps/api/test/schema-and-rls.spec.ts:277` | `checkoutMigration` assertion does not normalize `\r\n` to `\n`, causing 1/119 test failure on Windows CRLF checkouts (passes on Linux LF CI). | No (Test hygiene) | No | N/A |
| `AUD-013` | **Unavailable** | Supabase Control Plane (Advisors, Auth Dashboard, PostgREST Runtime) | Live Supabase Security/Performance Advisors, Auth dashboard policy flags, and PostgREST API config could not be inspected (`supabase_mcp` unsigned-in; `supabase` CLI absent). | Unknown | Unknown | **Unavailable** |

---

## Phase 1 & Phase 2 Baseline (Summary Reference)

- **Repository (`dev` @ `b86d25f`):** Contains all `15` chronological migrations `202612020001` through `202612050015` with no gaps or duplicate versions.
- **Hosted DB (`rappwdbklagqnnadytav`):** `supabase_migrations.schema_migrations` records **13** applied migrations (`202612020001` through `202612040013`). Both `202612040014` and `202612050015` are **absent**.
- **Data Footprint:** `1` row in `auth.users` and `public.users`; `0` rows in `public.stores`, `public.orders`, `public.payments`, `public.checkout_sessions`, and `storage.objects`.

---

## Phase 3 — Complete PostgreSQL Privilege Audit

### 3A. Role Membership & Inherited Privileges (`pg_roles`, `pg_auth_members`, `pg_has_role`)

| Role | Superuser | Inherit | BypassRLS | CanLogin | CreateRole / CreateDB | Direct / Effective Memberships & Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `anon` | No | Yes | No | No | No / No | Member of none. Used by PostgREST via `SET ROLE` for unauthenticated requests. |
| `authenticated` | No | Yes | No | No | No / No | Member of none. Used by PostgREST via `SET ROLE` for signed-in JWT users. |
| `service_role` | No | Yes | **Yes** | No | No / No | Member of none. Bypasses RLS (`rolbypassrls=true`); used by `SupabaseService.createAdminClient()`. |
| `authenticator` | No | **No** | No | **Yes** | No / No | Member (`inherit_option=false`, `set_option=true`) of `anon`, `authenticated`, `service_role`. Does **not** implicitly inherit their table grants (`has_table_privilege` = `false` across all 37 tables). |
| `postgres` | No | Yes | **Yes** | **Yes** | **Yes / Yes** | Member (`admin_option=true`) of `anon`, `authenticated`, `service_role`, `authenticator`, `pg_create_subscription`, `pg_monitor`, `pg_read_all_data`, `pg_signal_backend`, plus `supabase_privileged_role` (`admin_option=false`). **Not** a member of `supabase_admin`. |
| `supabase_admin` | **Yes** | Yes | **Yes** | **Yes** | **Yes / Yes** | Member of `postgres`, `anon`, `authenticated`, `service_role`, `authenticator`, `dashboard_user`, `supabase_auth_admin`, `supabase_storage_admin`, `supabase_realtime_admin`, `supabase_read_only_user`, `supabase_privileged_role`. |
| `PUBLIC` (pseudo-role) | N/A | N/A | N/A | N/A | N/A | Holds `USAGE` on `public` schema and `EXECUTE` on trigger/event-trigger functions whose `proacl` is `NULL` or explicitly includes `=X`. |

**Privilege Escalation Findings:**
- `authenticator` enforces `rolinherit = false` and `inherit_option = false`, preventing accidental ambient inheritance across client roles.
- **Critical Escalation Vector (`AUD-001`):** Direct table grants on all `37` `public` tables currently give `anon` and `authenticated` `arwdDxtm` privileges—including **`D` (`TRUNCATE`)**. PostgreSQL RLS policies **do not restrict `TRUNCATE`**, making direct table-grant revocation in `0015` mandatory.
- `postgres` is **not** a member of `supabase_admin`, preventing `postgres` from modifying `supabase_admin` default ACLs (`ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin`), which `0015` correctly handles with a guarded `pg_has_role` check.

### 3B. Table & Column Privileges (`public` Schema — All 37 Tables)

Inspection of `pg_class.relacl`, `aclexplode()`, `has_table_privilege()`, `pg_attribute.attacl`, and `has_column_privilege()` across all `37` `public` tables (`relkind = 'r'`):

- **Table ACLs (`pg_class.relacl`):** All `37` tables are owned by `postgres`, have `relrowsecurity = true` (`relforcerowsecurity = false`), and share the exact same `relacl`:
  `{postgres=arwdDxtm/postgres, anon=arwdDxtm/postgres, authenticated=arwdDxtm/postgres, service_role=arwdDxtm/postgres}`.
- **`PUBLIC` Table Grants:** `has_table_privilege('public', oid, ...)` is `false` for `SELECT`, `INSERT`, `UPDATE`, `DELETE` on all `37` tables (no grants were issued to `PUBLIC` directly).
- **`anon` & `authenticated` Effective Table Privileges:** Both return `true` for **all 7 checked privileges** (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`) across **all 37 tables**, including the `5` server-only tables (`outbox_events`, `payment_events`, `stock_reservation_groups`, `stock_reservations`, `webhook_events`).
- **`service_role` Effective Table Privileges:** `true` for all operations (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`) plus `rolbypassrls = true`.
- **Column-Level Privileges (`pg_attribute.attacl` & `has_column_privilege`):**
  - `0` columns across all `37` `public` tables have `attacl IS NOT NULL`.
  - Every non-dropped column in every table inherits the exact table-level privileges (`col_count` matches granted columns for `anon`, `authenticated`, and `service_role`). No column-level bypasses exist, and `0015`'s `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM public, anon, authenticated` removes table-level and any potential column-level grants uniformly.

### 3C. Sequence Privileges (`public` Schema)

- `public` currently contains **0 sequences** (`pg_class WHERE relkind = 'S'`), because StoreSide uses UUID primary keys (`gen_random_uuid()`).
- However, live `pg_default_acl` for both `postgres` and `supabase_admin` in `public` grants `rwU` (`SELECT`, `UPDATE`, `USAGE`) on future sequences (`S`) to `anon` and `authenticated`. `0015` revokes both existing sequence privileges and future `postgres` sequence defaults.

### 3D. Function Privileges (`public` and `private` Schemas)

| Schema | Function | Args | Owner | Security Definer | `proconfig` (`search_path`) | ACL (`raw_proacl`) | `PUBLIC` Exec | `anon` / `auth` Exec | Assessment |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `public` | `rls_auto_enable` | `()` | `postgres` | **Yes** | `search_path=pg_catalog` | `=X, postgres=X, anon=X, authenticated=X, service_role=X` | **Yes** | Yes / Yes | Safe. Returns `event_trigger`; cannot be called as a PostgREST RPC; safe `search_path`. |
| `private` | `is_public_active_store` | `(p_store_id uuid)` | `postgres` | **Yes** | `search_path=""` | `postgres=X, authenticated=X, anon=X` | No | **Yes / Yes** | Safe. Required by public storefront RLS policies (`stores.status = 'active'`). |
| `private` | `is_platform_admin` | `()` | `postgres` | **Yes** | `search_path=""` | `postgres=X, authenticated=X` | No | No / **Yes** | Safe. Revoked from `PUBLIC` and `anon`; requires `auth.uid()` & active `super_admin`. |
| `private` | `is_store_customer` | `(p_customer_id uuid)` | `postgres` | **Yes** | `search_path=""` | `postgres=X, authenticated=X` | No | No / **Yes** | Safe. Revoked from `PUBLIC` and `anon`; verifies `c.user_id = auth.uid()`. |
| `private` | `is_store_member` | `(p_store_id uuid, p_roles store_role[])` | `postgres` | **Yes** | `search_path=""` | `postgres=X, authenticated=X` | No | No / **Yes** | Safe. Revoked from `PUBLIC` and `anon`; verifies active `store_members` row. |
| `private` | `prevent_mutation` | `()` | `postgres` | No | `search_path=""` | `NULL` (default `=X`) | Yes (default) | Yes / Yes | Safe. Trigger function only; `private` schema is not exposed via PostgREST. |
| `private` | `set_updated_at` | `()` | `postgres` | No | `search_path=""` | `NULL` (default `=X`) | Yes (default) | Yes / Yes | Safe. Trigger function only; `search_path=""`. |
| `private` | `sync_inventory_available` | `()` | `postgres` | No | `search_path=""` | `NULL` (default `=X`) | Yes (default) | Yes / Yes | Safe. Trigger function only; `search_path=""`. |

**Summary:** Zero unsafe user-defined `public` RPC functions exist. All `SECURITY DEFINER` functions pin `search_path` (`""` or `pg_catalog`).

### 3E. Default Privileges (`pg_default_acl`) & Migration `0015` Effects

Live hosted `pg_default_acl` entries relevant to `public`:
- **`postgres` in `public`:**
  - `f` (functions): `postgres=X, anon=X, authenticated=X, service_role=X`
  - `r` (tables): `postgres=arwdDxtm, anon=arwdDxtm, authenticated=arwdDxtm, service_role=arwdDxtm`
  - `S` (sequences): `postgres=rwU, anon=rwU, authenticated=rwU, service_role=rwU`
  - *(Global `postgres` default ACL for `f` does not exist, meaning PostgreSQL's built-in `PUBLIC=X` on new functions is currently active.)*
- **`supabase_admin` in `public`:** Identical `arwdDxtm` / `rwU` / `X` grants to `postgres`, `anon`, `authenticated`, `service_role`.

**Exact effect when `0015` runs as `postgres`:**
1. Strips `PUBLIC, anon, authenticated` from all existing `public` tables and sequences and re-grants all to `service_role`.
2. Re-grants `SELECT` only to `anon` on **7** tables (`categories`, `products`, `product_variants`, `product_categories`, `product_media`, `plans`, `entitlements`) and `authenticated` on **32** client-readable tables (omitting `stock_reservation_groups`, `stock_reservations`, `payment_events`, `webhook_events`, `outbox_events`).
3. Sets `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public` to revoke tables/sequences/functions from `PUBLIC, anon, authenticated` and grant them to `service_role`.
4. Sets `ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;` globally so newly created functions by `postgres` do **not** inherit built-in `PUBLIC=X` (`AUD-004` resolved). `service_role` retains `EXECUTE` via the schema-scoped `public` default grant (plus `postgres` retains owner rights).
5. The `supabase_admin` `DO` block **cleanly skips** (`pg_has_role('postgres', 'supabase_admin', 'MEMBER') = false`), leaving `supabase_admin`'s `public` defaults untouched (`AUD-008`).

---

## Phase 4 — Complete RLS Policy Security Audit

Hosted database currently has **67 RLS policies** (`66` in `public`, `1` in `storage`). After `0015`, `29` direct write policies are removed, `11` `SELECT` policies are replaced + `2` admin `SELECT` policies are added (`plans_select_admin`, `entitlements_select_admin`), `26` `public` `SELECT` policies remain unchanged (`39` total `SELECT`-only policies in `public`), and `1` `storage` policy remains unchanged.

### 4.1 Complete Inventory of Hosted RLS Policies (`67` Policies)

| # | Schema.Table | Policy Name | Cmd | Roles | Live `USING` / `WITH CHECK` Summary | Status in `0015` | Risk Assessment |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `public.audit_logs` | `audit_logs_select_owner_or_admin` | `SELECT` | `authenticated` | `store_id IS NOT NULL AND is_store_member(store_id, ['owner','manager'])` OR `is_platform_admin()` | Unchanged | **Low.** Tenant-scoped to owner/manager + platform admin. |
| 2 | `public.cart_items` | `cart_items_select` | `SELECT` | `authenticated` | Parent `carts c` matches `c.store_id` AND (`is_store_customer(c.customer_id)` OR `is_store_member(c.store_id)`) OR `is_platform_admin()` | Unchanged | **Low.** Customer/store isolated. |
| 3 | `public.cart_items` | `cart_items_write` | `ALL` | `authenticated` | Same as above (`USING` + `WITH CHECK`) | **Removed** | **P0 (Hosted).** Allows client tampering of cart items/store references via PostgREST. |
| 4 | `public.carts` | `carts_select` | `SELECT` | `authenticated` | `(customer_id IS NOT NULL AND is_store_customer(customer_id))` OR `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** Guest carts (`customer_id IS NULL`) hidden from clients. |
| 5 | `public.carts` | `carts_write_customer_or_member` | `ALL` | `authenticated` | Same as above (`USING` + `WITH CHECK`) | **Removed** | **P0 (Hosted).** Allows direct client cart status/customer manipulation. |
| 6 | `public.categories` | `categories_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 7 | `public.categories` | `categories_select_public` | `SELECT` | `anon, authenticated` | `is_active = true AND is_public_active_store(store_id)` | Unchanged | **Low.** Active categories on active stores only. |
| 8 | `public.categories` | `categories_write_member` | `ALL` | `authenticated` | `is_store_member(store_id, ['owner','manager'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Bypasses API category cycle/audit checks. |
| 9 | `public.checkout_sessions` | `checkout_sessions_select` | `SELECT` | `authenticated` | `(customer_id IS NOT NULL AND is_store_customer(customer_id))` OR `is_store_member(store_id)` OR `is_platform_admin()` | **Replaced** | **P1 (Hosted).** Omits `user_id = auth.uid()` alignment (`0015` adds `user_id = (select auth.uid())`). |
| 10 | `public.coupon_redemptions` | `coupon_redemptions_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 11 | `public.coupons` | `coupons_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 12 | `public.coupons` | `coupons_write_member` | `ALL` | `authenticated` | `is_store_member(store_id, ['owner','manager'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Direct coupon manipulation bypasses validation/audit. |
| 13 | `public.customer_addresses` | `customer_addresses_select` | `SELECT` | `authenticated` | `is_store_customer(customer_id)` OR `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 14 | `public.customer_addresses` | `customer_addresses_write_customer_or_member` | `ALL` | `authenticated` | Same as above (`USING` + `WITH CHECK`) | **Removed** | **P0 (Hosted).** Direct address writes bypass API controls. |
| 15 | `public.customers` | `customers_select` | `SELECT` | `authenticated` | `user_id = auth.uid()` OR `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 16 | `public.customers` | `customers_write_member` | `ALL` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Store member could directly alter `customers.user_id`. |
| 17 | `public.entitlements` | `entitlements_select_public` | `SELECT` | `anon, authenticated` | Parent `plans p` has `(p.is_active = true OR is_platform_admin())` | **Replaced** | **P2 (Hosted).** Calls `is_platform_admin()` on `anon` reads; `0015` splits `entitlements_select_admin`. |
| 18 | `public.entitlements` | `entitlements_write_admin` | `ALL` | `authenticated` | `is_platform_admin()` | **Removed** | **P0 (Hosted).** Direct admin writes bypass backend audit trail. |
| 19 | `public.inventory_items` | `inventory_items_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 20 | `public.inventory_items` | `inventory_items_write_member` | `ALL` | `authenticated` | `is_store_member(store_id, ['owner','manager','staff'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Direct stock manipulation bypasses movement ledger/locking. |
| 21 | `public.inventory_movements` | `inventory_movements_insert_member` | `INSERT` | `authenticated` | `WITH CHECK: is_store_member(store_id, ['owner','manager','staff'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Direct ledger forgery via PostgREST. |
| 22 | `public.inventory_movements` | `inventory_movements_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 23 | `public.notifications` | `notifications_select_recipient_or_member` | `SELECT` | `authenticated` | `user_id = auth.uid()` OR `(store_id IS NOT NULL AND is_store_member(store_id))` OR `is_platform_admin()` | Unchanged | **Low.** |
| 24 | `public.order_addresses` | `order_addresses_select` | `SELECT` | `authenticated` | Via `orders o` (`o.store_id = order_addresses.store_id` AND (`is_store_customer(o.customer_id)` OR `is_store_member(o.store_id)`)) OR `is_platform_admin()` | **Replaced** | **P1 (Hosted).** Missing `o.user_id = auth.uid()` branch (`0015` adds it). |
| 25 | `public.order_items` | `order_items_select` | `SELECT` | `authenticated` | Same as #24 via `orders o` | **Replaced** | **P1 (Hosted).** Missing `o.user_id = auth.uid()` branch (`0015` adds it). |
| 26 | `public.order_status_history` | `order_status_history_select` | `SELECT` | `authenticated` | Via `orders o` (`o.user_id = auth.uid()` OR `is_store_customer(o.customer_id)` OR `is_store_member(o.store_id)`) OR `is_platform_admin()` | Unchanged | **Low.** Already includes `o.user_id = auth.uid()`. |
| 27 | `public.orders` | `orders_select` | `SELECT` | `authenticated` | `(customer_id IS NOT NULL AND is_store_customer(customer_id))` OR `is_store_member(store_id)` OR `is_platform_admin()` | **Replaced** | **P1 (Hosted).** Missing `user_id = auth.uid()` branch (`0015` adds it). |
| 28 | `public.orders` | `orders_update_member` | `UPDATE` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Allows store member to directly alter `orders.status`, `payment_status`, `grand_total`, `user_id`. |
| 29 | `public.payments` | `payments_select` | `SELECT` | `authenticated` | Same as #24 via `orders o` | **Replaced** | **P1 (Hosted).** Missing `o.user_id = auth.uid()` branch (`0015` adds it). |
| 30 | `public.plans` | `plans_select_public` | `SELECT` | `anon, authenticated` | `is_active = true` OR `is_platform_admin()` | **Replaced** | **P2 (Hosted).** Splits `plans_select_admin` into `authenticated` in `0015`. |
| 31 | `public.plans` | `plans_write_admin` | `ALL` | `authenticated` | `is_platform_admin()` | **Removed** | **P0 (Hosted).** |
| 32 | `public.product_categories` | `product_categories_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 33 | `public.product_categories` | `product_categories_select_public` | `SELECT` | `anon, authenticated` | `is_public_active_store(store_id)` only | **Replaced** | **P1 (Hosted).** Leaks category links for draft/deleted products and inactive categories (`0015` checks active `products` & `categories`). |
| 34 | `public.product_categories` | `product_categories_write_member` | `ALL` | `authenticated` | `is_store_member(store_id, ['owner','manager','staff'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** |
| 35 | `public.product_media` | `product_media_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 36 | `public.product_media` | `product_media_select_public` | `SELECT` | `anon, authenticated` | `is_public_active_store(store_id)` AND parent `products p` active & `deleted_at IS NULL` | Unchanged | **Low.** |
| 37 | `public.product_media` | `product_media_write_member` | `ALL` | `authenticated` | `is_store_member(store_id, ['owner','manager','staff'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Bypasses `assertSafeProductStoragePath` in API! |
| 38 | `public.product_variants` | `product_variants_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 39 | `public.product_variants` | `product_variants_select_public` | `SELECT` | `anon, authenticated` | `is_active = true` AND `is_public_active_store(store_id)` AND parent `products p` active & `deleted_at IS NULL` | Unchanged | **Low.** |
| 40 | `public.product_variants` | `product_variants_write_member` | `ALL` | `authenticated` | `is_store_member(store_id, ['owner','manager','staff'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** |
| 41 | `public.products` | `products_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 42 | `public.products` | `products_select_public` | `SELECT` | `anon, authenticated` | `status = 'active' AND deleted_at IS NULL AND is_public_active_store(store_id)` | Unchanged | **Low.** |
| 43 | `public.products` | `products_write_member` | `ALL` | `authenticated` | `is_store_member(store_id, ['owner','manager','staff'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Bypasses plan product-limit enforcement. |
| 44 | `public.refunds` | `refunds_select` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | **Replaced** | **P1 (Hosted).** Customer cannot see own refunds via RLS (`0015` adds `o.user_id` + `is_store_customer(o.customer_id)`). |
| 45 | `public.shipment_events` | `shipment_events_select` | `SELECT` | `authenticated` | Via `shipments sh` + `orders o` (`sh.store_id = shipment_events.store_id`, `is_store_customer(o.customer_id)` OR `is_store_member(o.store_id)`) OR `is_platform_admin()` | **Replaced** | **P1 (Hosted).** `0015` adds `o.store_id = sh.store_id` join condition and `o.user_id = auth.uid()`. |
| 46 | `public.shipments` | `shipments_select` | `SELECT` | `authenticated` | Same as #24 via `orders o` | **Replaced** | **P1 (Hosted).** Missing `o.user_id = auth.uid()` branch (`0015` adds it). |
| 47 | `public.shipments` | `shipments_write_member` | `ALL` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** |
| 48 | `public.store_domains` | `store_domains_manage_owner` | `ALL` | `authenticated` | `is_store_member(store_id, ['owner'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** |
| 49 | `public.store_domains` | `store_domains_select` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 50 | `public.store_members` | `store_members_delete_owner_or_admin` | `DELETE` | `authenticated` | `is_store_member(store_id, ['owner'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Could delete last owner bypassing API invariant. |
| 51 | `public.store_members` | `store_members_insert_owner_or_admin` | `INSERT` | `authenticated` | Self-owner-create OR owner OR admin | **Removed** | **P0 (Hosted).** Bypasses staff plan limits & invite checks. |
| 52 | `public.store_members` | `store_members_select` | `SELECT` | `authenticated` | `user_id = auth.uid()` OR `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 53 | `public.store_members` | `store_members_update_owner_or_admin` | `UPDATE` | `authenticated` | `is_store_member(store_id, ['owner'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** |
| 54 | `public.stores` | `stores_insert_owner` | `INSERT` | `authenticated` | `owner_id = auth.uid()` | **Removed** | **P0 (Hosted).** Allows creating stores without subscription/owner membership bootstrapping. |
| 55 | `public.stores` | `stores_select_member_or_admin` | `SELECT` | `authenticated` | `owner_id = auth.uid()` OR `is_store_member(id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 56 | `public.stores` | `stores_update_owner_or_admin` | `UPDATE` | `authenticated` | `is_store_member(id, ['owner','manager'])` OR `is_platform_admin()` | **Removed** | **P0 (Hosted).** Manager could rewrite store `status`/`owner_id` directly. |
| 57 | `public.subscriptions` | `subscriptions_select_member` | `SELECT` | `authenticated` | `is_store_member(store_id)` OR `is_platform_admin()` | Unchanged | **Low.** |
| 58 | `public.subscriptions` | `subscriptions_write_admin` | `ALL` | `authenticated` | `is_platform_admin()` | **Removed** | **P0 (Hosted).** |
| 59 | `public.user_addresses` | `user_addresses_delete` | `DELETE` | `authenticated` | `user_id = auth.uid()` OR `is_platform_admin()` | **Removed** | **P1 (Hosted).** Direct PostgREST write. |
| 60 | `public.user_addresses` | `user_addresses_insert` | `INSERT` | `authenticated` | `WITH CHECK: user_id = auth.uid()` OR `is_platform_admin()` | **Removed** | **P1 (Hosted).** Direct PostgREST write. |
| 61 | `public.user_addresses` | `user_addresses_select` | `SELECT` | `authenticated` | `user_id = auth.uid()` OR `is_platform_admin()` | Unchanged | **Low.** |
| 62 | `public.user_addresses` | `user_addresses_update` | `UPDATE` | `authenticated` | `user_id = auth.uid()` OR `is_platform_admin()` | **Removed** | **P1 (Hosted).** Direct PostgREST write. |
| 63 | `public.users` | `users_insert_self` | `INSERT` | `authenticated` | `auth.uid() = id AND platform_role = 'user' AND is_active = true` | **Removed** | **P1 (Hosted).** Direct PostgREST write. |
| 64 | `public.users` | `users_select_self_or_admin` | `SELECT` | `authenticated` | `auth.uid() = id` OR `is_platform_admin()` | Unchanged | **Low.** |
| 65 | `public.users` | `users_update_admin` | `UPDATE` | `authenticated` | `is_platform_admin()` | **Removed** | **P0 (Hosted).** |
| 66 | `public.users` | `users_update_self_profile` | `UPDATE` | `authenticated` | `auth.uid() = id` with `platform_role` / `is_active` equality check | **Removed** | **P1 (Hosted).** Direct PostgREST write. |
| 67 | `storage.objects` | `product_media_bucket_select_member` | `SELECT` | `authenticated` | `bucket_id = 'product-media'` AND `stores/<uuid>/products/<uuid>/<nonempty>` path -> `is_store_member(store_uuid, ['owner','manager','staff'])` OR `is_platform_admin()` | Unchanged | **Low.** Tenant-scoped Storage metadata read; zero direct writes. |

*(Server-only tables `outbox_events`, `payment_events`, `stock_reservation_groups`, `stock_reservations`, `webhook_events` all have `relrowsecurity = true` and `0` client RLS policies—deny by default—and will additionally lose all `anon`/`authenticated` PostgreSQL grants in `0015`.)*

### 4.2 Conceptual Isolation Matrix (Post-`0015` Posture)

| Scenario | Verified Policy / Grant Mechanism | Result |
| :--- | :--- | :--- |
| **Store A member -> Store A records** | `private.is_store_member(store_a)` verifies active membership (`status = 'active'`, `stores.status <> 'archived'`). | Allowed (`SELECT` on Store A tables via `0015` allowlist). |
| **Store A member -> Store B records** | `is_store_member(store_b)` evaluates `false`; child tables join parent `store_id` (`o.store_id = child.store_id`, `c.store_id = cart_items.store_id`, `sh.store_id = o.store_id`). | Denied (`0` rows). |
| **Customer A -> own records** | `user_id = (select auth.uid())` OR (`customer_id IS NOT NULL AND is_store_customer(customer_id)`), aligned in `0015` across `orders`, `checkout_sessions`, `refunds`, `payments`, `shipments`, `shipment_events`, `order_items`, `order_addresses`. | Allowed (`SELECT` only). |
| **Customer A -> Customer B records** | `user_id = auth.uid()` and `customers.user_id = auth.uid()` fail; `customer_id IS NOT NULL` prevents NULL matching. | Denied (`0` rows). |
| **Guest checkout session access** | `anon` has **0 grants** on `carts`, `cart_items`, `checkout_sessions`, `orders`; `authenticated` cannot match `customer_id IS NULL` or `user_id IS NULL`. Guest carts operate exclusively via backend `x-cart-token` (`postgres`). | Denied to direct `anon`/`authenticated`. |
| **Platform admin access** | `private.is_platform_admin()` checks `platform_role = 'super_admin' AND is_active = true` (`authenticated` policies only after `0015` plan/entitlement split). | Allowed (`SELECT` across tenants). |
| **Anonymous public catalog** | `anon` holds `SELECT` on 7 tables only (`categories`, `products`, `product_variants`, `product_categories`, `product_media`, `plans`, `entitlements`). | Allowed for active public catalog/plans only. |
| **Draft & deleted products** | Hosted pre-`0015` leaks `product_categories` mappings (`AUD-003`). Post-`0015`, `products`, `product_variants`, `product_media`, and `product_categories` public policies all require `status = 'active' AND deleted_at IS NULL`. | Blocked post-`0015`. |

---

## Phase 5 — Storage Security Audit (`storage` Schema & `product-media`)

- **Bucket configuration (`storage.buckets`):**
  - `id`: `product-media`, `name`: `product-media`, `public`: `true`, `file_size_limit`: `5242880` (`5 MiB`), `allowed_mime_types`: `['image/jpeg', 'image/png', 'image/webp']`, `object_count`: `0`. Matches [supabase/config.toml](file:///c:/Users/KGCAS/Desktop/store%20side/supabase/config.toml#L42-L45).
- **Object visibility & listing:**
  - Because `public = true`, anonymous HTTP GETs to public asset URLs (`/storage/v1/object/public/product-media/...`) serve known object keys directly (required for storefront images).
  - RLS is enabled (`relrowsecurity = true`) on all `10` tables in `storage`. `anon` has **0 policies** on `storage.objects` and `storage.buckets`, preventing anonymous object listing.
  - `authenticated` has only `product_media_bucket_select_member` (`SELECT`), strictly scoping listing/reads to `stores/<store_uuid>/products/<product_uuid>/<file>` where caller is an active member (`owner`/`manager`/`staff`) of `<store_uuid>` or platform admin. Store A members cannot list Store B objects.
- **Upload, Update, Delete permissions & Signed Upload Workflow:**
  - `0` `INSERT`, `UPDATE`, or `DELETE` RLS policies exist on `storage.objects`; direct client uploads/deletes via Storage API are denied by RLS.
  - Uploads flow through [CatalogService.createProductMediaUploadUrl](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/modules/catalog/catalog.service.ts#L1523-L1561) -> [SupabaseService.createSignedProductMediaUpload](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/modules/supabase/supabase.service.ts#L177-L207) (`createAdminClient()`, server-generated UUID path `stores/${storeId}/products/${productId}/${randomUUID()}.${ext}`) -> browser `uploadToSignedUrl` ([catalog.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/web/src/lib/api/catalog.ts#L434-L438)) -> [CatalogService.registerProductMedia](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/modules/catalog/catalog.service.ts#L1563-L1615).
  - Path isolation is enforced by [assertSafeProductStoragePath](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/modules/catalog/catalog.service.ts#L1755-L1777) (prefix check + rejects `..` and `\`) and prefix check prior to `removeProductMediaObject` ([line 1722](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/modules/catalog/catalog.service.ts#L1722)).
  - **Minor Gap (`AUD-011`):** `registerProductMedia` stores `dto.mimeType` and `dto.sizeBytes` without querying `storage.objects` via admin API to confirm the file actually exists or matches the declared size/MIME (bucket-level limits still reject invalid MIME or >5 MiB at upload time).
- **Migration `0015` impact on Storage:** **None.** `0015` targets only schema `public` (`storage.objects` and `product_media_bucket_select_member` remain untouched).

---

## Phase 6 — Demo Payment Security Verification (`dev` Branch)

Verified directly in merged source files and executed Vitest suites:
- **Defaults to `false`:**
  - [apps/api/.env.example](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/.env.example#L18) sets `DEMO_PAYMENTS_ENABLED=false`.
  - [env.validation.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/config/env.validation.ts#L29-L34) defaults `DEMO_PAYMENTS_ENABLED` to `false` (blank strings normalize to `false`).
  - [demo-payment-policy.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/modules/payments/demo-payment-policy.ts#L19-L58) returns `false` unless explicitly enabled in `development`, `staging`, or `test`.
- **Production fail-closed (even with `DEMO_PAYMENTS_ENABLED=true`):**
  - `validateEnv()` ([env.validation.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/config/env.validation.ts#L110-L112)) coerces `DEMO_PAYMENTS_ENABLED` to `false` when `NODE_ENV === 'production'`.
  - `isDemoPaymentsAllowed()` ([demo-payment-policy.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/modules/payments/demo-payment-policy.ts#L44-L47)) rejects `'production'` regardless of flag source or override.
- **Unknown environments fail closed:** Non-string `NODE_ENV`, missing/throwing `ConfigService`, and environments outside `['development', 'staging', 'test']` return `false`; `assertDemoPaymentsEnabled()` throws `403 ForbiddenException` with `ERROR_CODES.DEMO_PAYMENTS_DISABLED` ([error-codes.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/common/constants/error-codes.ts#L43)).
- **No payment records or stock deduction when disabled:**
  - [OrdersService.submitCheckout](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/modules/orders/orders.service.ts#L145-L149,#L183) enforces `assertCheckoutPaymentPermitted(dto)` **before** opening `prisma.$transaction`, creating orders/payments, or decrementing inventory.
  - [DemoPaymentGatewayService](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/modules/payments/demo-payment-gateway.service.ts#L38-L102) additionally calls `assertDemoPaymentsEnabled()` inside `initiatePayment()`, `initiateRefund()`, and `completeRefund()`.
  - `previewCheckout()` marks `canCheckout = false` with a blocking issue when demo payments are disallowed.
- **Client payment outcome tampering blocked:**
  - Global `ValidationPipe` ([validation.pipe.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/src/common/pipes/validation.pipe.ts#L28-L35)) uses `whitelist: true, forbidNonWhitelisted: true`, rejecting extra body fields (`paymentStatus`, `status`, etc.) with `400 Bad Request`.
  - `SubmitCheckoutDto` restricts `demoPaymentOutcome` to `'successful' | 'pending' | 'failed'`. In enabled non-prod environments, `'failed'` throws `400 PAYMENT_FAILED` pre-transaction (`orders.service.ts:207-217`) with zero order/payment/stock mutations.
- **Live Test Verification Executed (`apps/api`):**
  - Ran `.\node_modules\.bin\vitest.cmd run` (isolated in-memory unit & Supertest E2E suite, `vitest.setup.ts` strips DB/Supabase env vars): **22/23 test files passed, 118/119 tests passed**, including:
    - [env.validation.spec.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/test/env.validation.spec.ts) (all pass)
    - [orders.unit.spec.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/test/orders.unit.spec.ts) (`6/6` pass)
    - [orders.e2e.spec.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/test/orders.e2e.spec.ts) (`8/8` pass, verifying prod `403`, extra-field tamper `400`, staging disabled `403`, staging enabled `failed`/`pending`/`successful`)
  - **1 failure (`AUD-012`):** `test/schema-and-rls.spec.ts:277` failed on Windows `\r\n` vs `\n` in `202612040014` text matching.
  - PostgreSQL 17 integration suite ([rls-policies.pg.spec.ts](file:///c:/Users/KGCAS/Desktop/store%20side/apps/api/test/postgres/rls-policies.pg.spec.ts)) runs in GitHub Actions `postgres-integration` ([ci.yml](file:///c:/Users/KGCAS/Desktop/store%20side/.github/workflows/ci.yml#L95-L150)) and was not executed locally here.

---

## Phase 7 — Supabase Security, Performance & Health

### Verified via Hosted PostgreSQL Read-Only Inspection
- **Security Posture (Clean):**
  - Extensions (`pg_extension`): `plpgsql` (`pg_catalog`), `pg_stat_statements` (`extensions`), `pgcrypto` (`extensions`), `uuid-ossp` (`extensions`), `supabase_vault` (`vault`). **Zero** extensions in `public`.
  - `SECURITY DEFINER` & `search_path`: All 4 `private.*` helpers (`search_path=""`), `public.rls_auto_enable` (`search_path=pg_catalog`), and 3 `storage.*` lifecycle security-definer functions (`search_path=pg_catalog`) lock `search_path` safely.
  - Transport & Password Crypto: `ssl = on`, `password_encryption = scram-sha-256`, `row_security = on`, `authenticator` runs with `session_preload_libraries = supautils, safeupdate`, `statement_timeout = 8s` (`3s` for `anon`).
  - Event Triggers: `ensure_rls` (`rls_auto_enable`), `issue_graphql_placeholder`, `issue_pg_cron_access`, `issue_pg_graphql_access`, `issue_pg_net_access`, `pgrst_ddl_watch`, `pgrst_drop_watch` all enabled (`O`).
- **Security & Performance Issues (Verified):**
  - **P0 (`AUD-001`, `AUD-002`) / P1 (`AUD-003`–`AUD-006`)**: Pre-`0015` broad table grants, 29 direct write policies, `product_categories` draft leak, unhardened defaults, and missing `0014` schema columns.
  - **P2 (`AUD-010` — Performance):** `1` unindexed foreign key detected in `public`: `order_status_history_actor_id_fkey` (`order_status_history.actor_id`). All other foreign keys in `public` have matching leading-column B-tree indexes.

### Explicitly Unavailable Checks (Do NOT Treat as Clean)
Because `supabase_mcp` requires user sign-in and `supabase` CLI is absent locally, the following Supabase platform control-plane checks are **UNAVAILABLE**:
1. Hosted **Supabase Security Advisor** & **Performance Advisor** linter findings.
2. Hosted **Auth dashboard configuration** (leaked-password/HIBP protection, MFA settings, email confirmation, CAPTCHA, rate limits, redirect URLs).
3. Hosted **PostgREST runtime config** (`pgrst.db_schemas`, `db_extra_search_path`, `db_max_rows`) beyond PostgreSQL `pg_db_role_setting`.
4. Hosted **platform health metrics** (pooler saturation, CPU/memory/disk IOPS, PITR/backup status, network restrictions).

---

## Phase 8 — Migration `0014` and `0015` Impact Review

1. **Can `0014` be safely applied to hosted DB?** **Yes.** Live checks confirm `cart_items` lacks `unit_price_snapshot`; `checkout_sessions` lacks the 6 columns and `checkout_sessions_cart_open_uidx` index; `public.customer_addresses (id)` exists; and `checkout_sessions` has `0` open rows (`duplicate_open_carts = 0`), so the partial unique index will succeed without conflict. No `CONCURRENTLY` is used.
2. **Does `0015` depend on `0014`?** **Yes.** `0015` requires `0001`–`0014` applied first (including `0013` schema/policy additions and `0014` schema alignment). Order must strictly be `0014` -> `0015`.
3. **Any hosted schema drift that would fail `0014` or `0015`?** **No.** All 37 `public` tables exist, are owned by `postgres`, and `0015` guards optional/new policies (`plans_select_admin`, `entitlements_select_admin`) with `DROP POLICY IF EXISTS`.
4. **Compatibility with hosted role memberships?** **Yes.** Hosted migration role `postgres` owns all 37 `public` tables/functions and holds `admin_option=true` over `anon`, `authenticated`, `service_role`, `authenticator`.
5. **Will guarded `supabase_admin` default-privilege block execute or skip?** **It will cleanly skip** (`pg_has_role('postgres', 'supabase_admin', 'MEMBER') = false`). Existing `supabase_admin` defaults in `public` remain (`AUD-008`).
6. **Can any out-of-band privileges survive `0015`?** Zero `pg_attribute.attacl` column grants exist today; `REVOKE ALL ON ALL TABLES` clears both table and any column grants. Residual: `supabase_admin` `public` defaults (`AUD-008`), plus harmless `PUBLIC=X` on trigger/event-trigger functions (`private.*` triggers, `public.rls_auto_enable`).
7. **Could `0015` break existing API operations?** **No (once paired with `0014`).** NestJS `PrismaService` connects via `DATABASE_URL`/`DIRECT_URL` as **`postgres`** (`rolbypassrls = true`), Storage operations use `service_role` (`createAdminClient()`), and `apps/web` has zero PostgREST `.from()` DB queries (`getSupabaseBrowserClient().from(...)` is only used on `storage` via `uploadToSignedUrl`). `SupabaseService.createUserClient()` exists (`supabase.service.ts:139`) with zero callers in `apps/api/src`. **Note:** Deploying `dev` API **without** `0014` first will fail (`AUD-006`).
8. **Does `service_role` retain necessary access?** **Yes.** `0015` explicitly grants `ALL` on existing and future `public` tables/sequences and `EXECUTE` on future `postgres` `public` functions to `service_role`, and `service_role` retains `rolbypassrls = true`.
9. **Does any application code assume direct `authenticated` DB writes removed by `0015`?** **No.** All client writes route through NestJS API -> Prisma (`postgres`).
10. **Safe for controlled staging rollout after `0014`?** **Yes**, strictly in order `0014` -> `0015`.

### Preflight & Rollout Execution Order (Staging Only Until Production Gate Cleared)
1. Confirm GitHub Actions CI (`api-quality-and-tests`, `web-quality`, `postgres-integration`) is green on `dev`.
2. Take a hosted Supabase database snapshot/backup before any migration.
3. Verify `supabase_migrations.schema_migrations` ends at `202612040013` and `duplicate_open_carts = 0`.
4. Apply `supabase/migrations/202612040014_cart_and_checkout_enhancements.sql` and record `202612040014` in `supabase_migrations.schema_migrations`.
5. Apply `supabase/migrations/202612050015_rls_grant_hardening.sql` and record `202612050015` in `supabase_migrations.schema_migrations`.
6. Run read-only post-migration verification (`has_table_privilege` for `anon`/`authenticated`/`service_role`, `pg_policies` count = `39` in `public`, `pg_default_acl` verification, `checkout_sessions` columns/indexes).
7. Deploy `dev` API configured for staging (`NODE_ENV=staging`, `DEMO_PAYMENTS_ENABLED=true` if simulated demo testing is intended; `NODE_ENV=production` keeps `DEMO_PAYMENTS_ENABLED=false`).
8. Sign in / run Supabase Security & Performance Advisors and review Auth/PostgREST dashboard settings before any production promotion (`NO-GO` remains in force until then and until a real PSP replaces demo-only checkout).
