# StoreSide Backend API (`apps/api`)

NestJS modular monolith backend for StoreSide.

## Setup

1. Copy `.env.example` to `.env` (never commit `.env`).
2. Install dependencies inside `apps/api`:
   ```bash
   pnpm install
   ```
3. Run checks and development server:
   ```bash
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build
   pnpm start:dev
   ```

## Conventions (Modules 0, 1, 2 & 3)

- **Base path:** `/api/v1`
- **Health endpoints:**
  - `GET /api/v1/health` (liveness, `@Public()`)
  - `GET /api/v1/health/ready` (readiness, `@Public()`)
- **Authentication & RBAC (Module 2):**
  - Global `JwtAuthGuard` verifies Supabase bearer JWTs via `@supabase/server/core` (JWKS) on all routes unless decorated with `@Public()`.
  - Authorization (`platformRole`, `storeMembers`, `permissions`) is always loaded from PostgreSQL — never from user-editable JWT `user_metadata`.
  - Auth endpoints:
    - `POST /api/v1/auth/sync` — Provision/refresh `public.users` from verified JWT claims.
    - `GET /api/v1/auth/me` — Get profile, `platformRole`, and active store memberships.
    - `PATCH /api/v1/auth/me` — Update own `fullName` / `avatarUrl`.
- **Stores & Tenancy (Module 3):**
  - `POST /api/v1/stores` — Atomically creates store, active `owner` membership, default `starter` subscription, and `store.created` audit log (`201`). Rejects reserved or duplicate slugs (`409 SLUG_TAKEN`).
  - `GET /api/v1/stores` — Paginated/filterable list of non-archived stores where caller has active membership (`status`, `role`, `search`, `page`, `limit`).
  - `GET /api/v1/stores/:storeId` — Requires `StoreMemberGuard` + `store:read`.
  - `PATCH /api/v1/stores/:storeId` — Requires `StoreMemberGuard` (blocked on suspended stores with `403 STORE_SUSPENDED`) + `store:write`; logs `store.updated` with `beforeData`/`afterData`.
- **Staff & Invitation Lifecycle (Module 3):**
  - `GET /api/v1/stores/:storeId/staff` — Requires `staff:read`; lists store members/invitations with filtering & pagination.
  - `POST /api/v1/stores/:storeId/staff` — Requires `staff:write`; invites an existing synced user (`status = invited`), enforces `max_staff` plan entitlement (`403 PLAN_LIMIT_EXCEEDED`), blocks non-owner role escalation, and logs `staff.invited`.
  - `PATCH /api/v1/stores/:storeId/staff/:memberId` — Requires `staff:write`; updates `role`, `permissions`, or `status` (`active | suspended`), blocks self-demotion/self-suspension (`400 CANNOT_MODIFY_SELF`), protects sole active owner (`400 LAST_OWNER_REQUIRED`), and logs `staff.role_changed` / `staff.permissions_updated` / `staff.status_changed`.
  - `DELETE /api/v1/stores/:storeId/staff/:memberId` — Requires `staff:write`; revokes pending invitation (`staff.invitation_revoked`) or removes staff member (`staff.removed`), blocking self-removal and sole-owner removal.
  - Self-service invitation endpoints:
    - `GET /api/v1/auth/invitations` — Lists caller's pending store invitations.
    - `POST /api/v1/auth/invitations/:memberId/accept` — Accepts invitation (`status = active`, `joinedAt = now()`, logs `staff.invitation_accepted`; blocked if store is suspended).
    - `POST /api/v1/auth/invitations/:memberId/decline` — Declines pending invitation (`staff.invitation_declined`).
  - **Invitation note:** Because `store_members` defines `invited_at` and `joined_at` without an expiration timestamp column, invitation expiry is not enforced at DB level without a future schema migration.
- **Categories, Product Catalog, Media & Storefront (Module 4):**
  - Categories (`/api/v1/stores/:storeId/categories`): CRUD & hierarchical tree (`view=flat|tree`), ancestor cycle detection, depth limit (`5`), `owner`/`manager` write enforcement (`catalog:write`, aligned with `categories_write_member` RLS), `catalog:read` reads, `category.*` audit logs.
  - Products (`/api/v1/stores/:storeId/products`): CRUD with `max_products` entitlement enforcement (`403 PLAN_LIMIT_EXCEEDED`), store-scoped category linking, fixed 2-decimal string prices (`"499.00"`), soft delete (`deletedAt` + `archived`), reserved slugs after deletion, `product.*` audit logs.
  - Variants (`/api/v1/stores/:storeId/products/:productId/variants`): Per-store SKU uniqueness (`409 SKU_TAKEN`), atomic `isDefault` switching, hard-delete guard (`409 RESOURCE_IN_USE`) for variants referenced by orders or inventory movements. Inventory item initialization stays deferred to Module 5.
  - Media (`/api/v1/stores/:storeId/products/:productId/media`): Tenant-scoped Supabase Storage signed upload URLs (`product-media` bucket, JPEG/PNG/WebP, 5 MiB max), strict `storagePath` validation, atomic `isPrimary` switching, `reorder`, `BigInt` -> number mapping, and Storage cleanup on delete.
  - Public Storefront (`@Public()` `/api/v1/storefront/:storeSlug/...`): Overview, active category hierarchy, product search/filter/sort/pagination, and active product detail (hides suspended/archived stores, draft/archived/deleted products, and inactive categories/variants).
- **Inventory Management & Stock Reservations (Module 5):**
  - Explicit variant inventory initialization (`PUT /api/v1/stores/:storeId/variants/:variantId/inventory`), inventory retrieval/search/filtering (`GET /api/v1/stores/:storeId/inventory`, `GET .../:inventoryItemId`, `GET .../variants/:variantId/inventory`), threshold/tracking updates (`PATCH .../:inventoryItemId`), physical adjustments (`POST .../:inventoryItemId/adjustments`), and immutable ledger history (`GET .../:inventoryItemId/movements`).
  - Atomic multi-item reservation groups (`/api/v1/stores/:storeId/inventory/reservations`) with SHA-256 request fingerprinting, `idempotencyKey` replay / `409 IDEMPOTENCY_CONFLICT`, deterministic `FOR UPDATE` row locking, and full lifecycle (`confirm`, `release`, `expire`).
- **Background expiry worker (`ReservationExpiryScheduler`)**: runs non-overlapping bounded batches across stores via `FOR UPDATE SKIP LOCKED` (`RESERVATION_EXPIRY_ENABLED`, `RESERVATION_EXPIRY_INTERVAL_MS`, `RESERVATION_EXPIRY_BATCH_SIZE`, `RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN`).
- **Cart & Checkout Management (Module 6):**
  - Storefront Cart (`/api/v1/storefront/:storeSlug/carts`, `current`, `current/items`, `current/items/:itemId`, `merge`): supports authenticated shoppers and server-issued 64-hex `X-Cart-Session` guest tokens (`@OptionalAuth()`, strict Bearer verification when header present), `unitPriceSnapshot` drift tracking, untracked/tracked inventory enforcement (`409 INVENTORY_NOT_INITIALIZED` when `product.metadata.trackInventory === true` lacks an inventory row), and atomic guest-to-customer cart merge (`POST .../carts/merge`).
  - Storefront Checkout (`/api/v1/storefront/:storeSlug/checkout/sessions`, `:checkoutSessionId`, `:checkoutSessionId/cancel`): server-side `Prisma.Decimal` pricing (`taxTotal`/`shippingTotal` default `"0.00"` unless valid `store.settings.checkout` rates exist), coupon validation without consuming `usageCount` (reserved for Module 7 order creation), `409 PRICE_CHANGED` gating unless `acknowledgePriceChanges: true`, idempotent creation (`Idempotency-Key` + SHA-256 fingerprint), atomic stock holds via `ReservationsService`, single open checkout per active cart, cancellation stock release, lazy & scheduled expiry, and Module 7 transactional handoff methods on `CheckoutService` (`lockOpenCheckoutForOrder`, `markCheckoutCompleted`).
- **Database & Migrations:**
  - Canonical SQL migrations and RLS policies live in `supabase/migrations/`.
  - `apps/api/prisma/schema.prisma` mirrors the SQL schema for typed backend access (`pnpm prisma:validate`, `pnpm prisma:generate`). Never run `prisma migrate` against the Supabase database.
- **PostgreSQL 17 Integration Tests (Isolated Ephemeral DB Only):**
  - Unit and mocked HTTP E2E tests run with `npm test` (`vitest.config.ts`) and never connect to PostgreSQL.
  - Real PostgreSQL 17 integration tests (`test/postgres/**/*.pg.spec.ts`, executed via `npm run test:pg` with `vitest.pg.config.ts`) test multi-connection row locking, `SKIP LOCKED` expiry workers, triggers, `CHECK` constraints, immutability, and RLS policies.
  - **Safety rule:** `test:pg` requires `RUN_PG_INTEGRATION_TESTS=true` and `INTEGRATION_DATABASE_URL` pointing ONLY to an isolated local/CI test database whose name contains `test` (`localhost`, `127.0.0.1`, `postgres`, or `host.docker.internal`). Hosted Supabase hosts and `.env` `DATABASE_URL` values are unconditionally blocked.
  - **Running locally with Docker PostgreSQL 17:**
    ```bash
    docker run --rm -d --name storeside-pg-test \
      -e POSTGRES_USER=postgres \
      -e POSTGRES_PASSWORD=storeside_test_password \
      -e POSTGRES_DB=storeside_test \
      -p 5432:5432 postgres:17

    PGPASSWORD=storeside_test_password psql -h 127.0.0.1 -U postgres -d storeside_test -v ON_ERROR_STOP=1 -f apps/api/test/postgres/bootstrap-supabase-stubs.sql
    for f in supabase/migrations/*.sql; do
      PGPASSWORD=storeside_test_password psql -h 127.0.0.1 -U postgres -d storeside_test -v ON_ERROR_STOP=1 -f "$f"
    done

    cd apps/api
    RUN_PG_INTEGRATION_TESTS=true \
    INTEGRATION_DATABASE_URL="postgresql://postgres:storeside_test_password@127.0.0.1:5432/storeside_test" \
    npm run test:pg

    docker stop storeside-pg-test
    ```
  - **CI execution:** `.github/workflows/ci.yml` runs `api-quality-and-tests` alongside a dedicated `postgres-integration` job backed by an ephemeral `postgres:17` service container with test-only credentials (no hosted Supabase secrets).
- **OpenAPI:** `/api/docs` and `/api/docs-json` (when `SWAGGER_ENABLED=true`), or export static spec via `pnpm openapi:export`.
- **Standard envelopes:**
  - Success: `{ "data": ... }` (or `{ "data": [...], "meta": { page, limit, total, totalPages } }`)
  - Error: `{ "error": { code, message, details?, requestId } }`
