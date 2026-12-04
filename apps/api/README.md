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
- **Database & Migrations:**
  - Canonical SQL migrations and RLS policies live in `supabase/migrations/`.
  - `apps/api/prisma/schema.prisma` mirrors the SQL schema for typed backend access (`pnpm prisma:validate`, `pnpm prisma:generate`). Never run `prisma migrate` against the Supabase database.
- **OpenAPI:** `/api/docs` and `/api/docs-json` (when `SWAGGER_ENABLED=true`), or export static spec via `pnpm openapi:export`.
- **Standard envelopes:**
  - Success: `{ "data": ... }` (or `{ "data": [...], "meta": { page, limit, total, totalPages } }`)
  - Error: `{ "error": { code, message, details?, requestId } }`
