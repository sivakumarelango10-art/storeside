# StoreSide Phase 10 – Backend Branch Inspection and Integration Readiness

**Repository:** `C:\Users\samru\storeside`
**Frontend Branch:** `feature/frontend` (`494fc1c`)
**Inspected Backend Branch:** `origin/feature/backend` (`6a563ef`, inspected read-only via `git ls-tree` and `git show` without checkout, fetch, or merge)

> **Classification:** **`Partially ready`** (Auth/User Sync, Store Management, Staff RBAC, Database Schema, and RLS Defense-in-Depth are implemented in `origin/feature/backend`; however, **Catalog/Products, Categories, Public Storefronts, Inventory, Cart, Wishlist, Checkout, Orders, Payments, and Admin APIs are not yet implemented**, and runtime execution against live Supabase/PostgreSQL requires verification).

---

## 1. Repository State and Branch References

- **Current branch:** `feature/frontend` (`494fc1c48a1bd63507a9941b5d0c999b1b297bc7`) — *Verified in source code (`.git/HEAD`, `git show-ref`)*
- **Local branches:** `feature/frontend` (`494fc1c`), `main` (`d5752e4`) — *Verified*
- **Remote-tracking branches:**
  - `origin/main` (`711a22a`), `origin/HEAD` (`711a22a`)
  - `origin/dev` (`be49415`), `origin/feature/admin-panel` (`be49415`)
  - `origin/feature/backend` (`6a563ef`) — **Available locally as a remote-tracking ref**
  - `origin/feature/frontend` (`494fc1c`)
- **Working tree on `feature/frontend`:** Preserved untouched, including pre-existing `M apps/api/.prettierrc`, `M apps/api/package.json`, and frontend Phase 2–9 additions/docs.

---

## 2. Backend Architecture Discovered (`origin/feature/backend`)

- **App Module & Global Guard Chain** (`apps/api/src/app.module.ts`):
  - **Verified in source code:** Imports `ConfigModule`, `PrismaModule`, `AuditModule`, `SupabaseModule`, `HealthModule`, `AuthModule`, `StoresModule`, and `StaffModule`.
  - Registers 4 global `APP_GUARD`s in order:
    1. `JwtAuthGuard`
    2. `PlatformAdminGuard`
    3. `StoreMemberGuard`
    4. `PermissionsGuard`
- **HTTP Pipeline** (`apps/api/src/app.setup.ts`):
  - Global prefix `/api/v1`, `helmet()`, CORS (`credentials: true`, `allowedHeaders` includes `x-cart-token`), `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`), `RequestIdInterceptor`, `LoggingInterceptor`, `AllExceptionsFilter`, and Swagger/OpenAPI (`'supabase-jwt'`).
- **Tests Present** (`apps/api/test/`):
  - 9 Vitest suites: `all-exceptions.filter.spec.ts`, `app.e2e.spec.ts`, `auth-rbac.e2e.spec.ts`, `env.validation.spec.ts`, `pagination.spec.ts`, `permissions.spec.ts`, `schema-and-rls.spec.ts`, `stores-staff.e2e.spec.ts`, `stores-staff.unit.spec.ts`. *Requires runtime verification* (not executed since `origin/feature/backend` was not checked out).

---

## 3. Actual Implemented API Endpoints (`origin/feature/backend`)

All routes below are **Verified in source code** under `/api/v1`:

| Module | Method & Path | Auth / Guard / Permissions | Purpose & DTOs |
| :--- | :--- | :--- | :--- |
| **Health** | `GET /api/v1/health` | Public | Liveness (`HealthController.getLiveness`) |
| **Health** | `GET /api/v1/health/ready` | Public | DB readiness (`HealthController.getReadiness`) |
| **Auth** | `POST /api/v1/auth/sync` | `JwtAuthGuard` + `@AllowUnprovisionedUser()` | Provision/refresh user from verified Supabase JWT (`SyncUserDto` -> `AuthProfileDto`) |
| **Auth** | `GET /api/v1/auth/me` | `JwtAuthGuard` | Get authenticated profile & active `memberships[]` (`AuthProfileDto`) |
| **Auth** | `PATCH /api/v1/auth/me` | `JwtAuthGuard` | Update `fullName` / `avatarUrl` (`UpdateProfileDto` -> `AuthProfileDto`) |
| **Stores** | `POST /api/v1/stores` | `JwtAuthGuard` | Create seller store + owner membership + Starter plan (`CreateStoreDto` -> `StoreSummaryDto`) |
| **Stores** | `GET /api/v1/stores` | `JwtAuthGuard` | List stores where caller is an **active member** (`ListStoresQueryDto` -> `okPaginated(StoreSummaryDto)`) |
| **Stores** | `GET /api/v1/stores/:storeId` | `JwtAuthGuard` + `StoreMemberGuard` + `@RequirePermissions('store:read')` | Get member store details, role, and subscription (`StoreSummaryDto`) |
| **Stores** | `PATCH /api/v1/stores/:storeId` | `JwtAuthGuard` + `StoreMemberGuard` + `@RequirePermissions('store:write')` | Update store metadata & settings (`UpdateStoreDto` -> `StoreSummaryDto`) |
| **Staff** | `GET /api/v1/stores/:storeId/staff` | `@RequirePermissions('staff:read')` | List store staff & pending invitations (`ListStaffQueryDto`) |
| **Staff** | `POST /api/v1/stores/:storeId/staff` | `@RequirePermissions('staff:write')` | Invite existing user to store staff (`InviteStaffDto`) |
| **Staff** | `PATCH /api/v1/stores/:storeId/staff/:memberId` | `@RequirePermissions('staff:write')` | Update staff role, permissions, or status (`UpdateStaffMemberDto`) |
| **Staff** | `DELETE /api/v1/stores/:storeId/staff/:memberId` | `@RequirePermissions('staff:write')` | Remove staff member or revoke pending invitation |
| **Invitations** | `GET /api/v1/auth/invitations` | `JwtAuthGuard` | List pending invitations for authenticated user (`PendingInvitationDto[]`) |
| **Invitations** | `POST /api/v1/auth/invitations/:memberId/accept` | `JwtAuthGuard` | Accept pending staff invitation |
| **Invitations** | `POST /api/v1/auth/invitations/:memberId/decline` | `JwtAuthGuard` | Decline pending staff invitation |

---

## 4. Database Schema and Migrations Found

- **Prisma Schema (`apps/api/prisma/schema.prisma`) & Supabase SQL Migrations (`supabase/migrations/202612020001..0010.sql` + `supabase/seed.sql`) — *Verified in source code*:**
  - **34 models & 18 enums** across all domain areas:
    - Identity/Tenancy: `User`, `Store`, `StoreMember`, `StoreDomain`
    - Catalog/Media: `Category`, `Product`, `ProductVariant`, `ProductCategory`, `ProductMedia`
    - Inventory: `InventoryItem`, `InventoryMovement`, `StockReservation`
    - Customer/Cart: `Customer`, `CustomerAddress`, `Cart`, `CartItem`, `CheckoutSession`
    - Orders/Payments/Fulfillment: `Order`, `OrderItem`, `OrderAddress`, `Payment`, `PaymentEvent`, `Refund`, `Shipment`, `ShipmentEvent`
    - Growth/Ops: `Coupon`, `CouponRedemption`, `Plan`, `Entitlement`, `Subscription`, `AuditLog`, `Notification`, `WebhookEvent`, `OutboxEvent`
  - **Not found in schema:** `Wishlist` model/table is **not present** in `schema.prisma` or `supabase/migrations/`.
  - **Money & Currency representation:** Prisma models store monetary amounts as `Decimal @db.Decimal(12, 2)` and default currency `"INR"` (e.g., `Store.defaultCurrency`, `Product.basePrice`, `Order.grandTotal`).

---

## 5. Authentication and Authorization Findings

- **JWT Verification (`apps/api/src/modules/supabase/supabase.service.ts`) — *Verified in source code*:**
  - Uses `@supabase/server/core` `verifyCredentials({ token, apikey: null }, { auth: 'user', env })` with `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and `SUPABASE_JWKS_URL` / `SUPABASE_JWKS`.
  - Extracts `userId` and normalized `email`; explicitly does **not** trust `user_metadata` for roles or permissions.
- **Database-Backed Identity (`apps/api/src/common/guards/jwt-auth.guard.ts`) — *Verified in source code*:**
  - Queries `prisma.user.findUnique({ where: { id: claims.userId } })`, rejects unprovisioned users (`USER_NOT_PROVISIONED` unless `@AllowUnprovisionedUser()`) and inactive accounts (`ACCOUNT_INACTIVE`).
- **Admin RBAC (`apps/api/src/common/guards/platform-admin.guard.ts`) — *Verified in source code (Guard only)*:**
  - Enforces `req.user.platformRole === PlatformRole.super_admin` on `@PlatformAdmin()` routes; however, **no Admin controller routes use it yet** (*Not found*).

---

## 6. Tenant Isolation and RLS Findings

- **NestJS Tenant Guard (`apps/api/src/common/guards/store-member.guard.ts`) — *Verified in source code*:**
  - Validates `:storeId` UUID format, queries `prisma.storeMember.findUnique({ where: { storeId_userId } })`, requires `MemberStatus.active` and non-archived store, blocks mutations on `StoreStatus.suspended`, and resolves granular permissions (`STORE_PERMISSIONS` in `permissions.ts`).
- **PostgreSQL RLS (`supabase/migrations/202612020010_rls_policies_and_helpers.sql`) — *Verified in source code*:**
  - Enables RLS on **all 34 public tables** and creates `SECURITY DEFINER` helpers in `private` schema (`private.is_platform_admin()`, `private.is_store_member()`, `private.is_store_customer()`, `private.is_public_active_store()`), revoking direct execution from `public`/`anon` where privileged. *Requires runtime verification* against live Supabase PostgreSQL.

---

## 7. Payment and Order Security Findings

- **Database readiness — *Verified in source code*:** `orders`, `order_items` (with `skuSnapshot`, `unitPrice`, `lineTotal`), `payments` (with `@unique idempotency_key`), `payment_events`, `refunds`, `stock_reservations`, and `webhook_events` tables exist in `schema.prisma` and migrations `0004`, `0006`, `0007`.
- **Application layer — *Not found*:** No NestJS `CartModule`, `CheckoutModule`, `OrdersModule`, `PaymentsModule`, or webhook signature verification controller/service exists on `origin/feature/backend` yet.

---

## 8. Frontend / Backend Compatibility Matrix

| Frontend Module (`docs/BACKEND_FRONTEND_INTEGRATION_PLAN.md`) | `origin/feature/backend` Status | Evidence & Compatibility Notes |
| :--- | :--- | :--- |
| **Auth (`/login`, `/signup`, `/forgot-password`, `/auth/sync`, `/auth/me`)** | **Partially implemented** | Backend `/auth/sync`, `GET/PATCH /auth/me` + `JwtAuthGuard` exist (*Verified*). Frontend needs `@supabase/ssr` client + `/auth/sync` call on login/signup. |
| **Seller Stores (`/seller/settings`, store creation)** | **Partially implemented** | `POST/GET/PATCH /api/v1/stores` + `StoreMemberGuard` exist (*Verified*), but `defaultCurrency` defaults to `"INR"` and `StoreSummaryDto` uses `storeId` UUIDs rather than demo slugs. |
| **Seller Staff (not yet in frontend)** | **Verified in source code** | Full `/stores/:storeId/staff` + `/auth/invitations` endpoints exist on backend; no frontend UI built yet. |
| **Public Stores (`/stores`, `/store/[slug]`)** | **Not found** | `GET /api/v1/stores` is authenticated member-only; no public storefront discovery/slug endpoints exist yet. |
| **Products & Categories (`/products`, `/seller/products`, `/admin/categories`)** | **Not found** | DB tables exist in Prisma/SQL, but zero NestJS endpoints exist. Also **incompatible money contract**: frontend uses `priceCents` (`number`, `$`), backend schema uses `Decimal(12, 2)` + `"INR"`. |
| **Inventory (`/seller/inventory`)** | **Not found** | DB tables exist (`inventory_items`, `inventory_movements`, `stock_reservations`), zero NestJS endpoints exist. |
| **Customer Profile & Addresses (`/account/profile`, `/account/addresses`)** | **Partially implemented / Not found** | `PATCH /api/v1/auth/me` covers `fullName`/`avatarUrl`, but `Customer` & `CustomerAddress` endpoints are **Not found**. |
| **Cart & Checkout (`/cart`, `/checkout`)** | **Not found** | DB tables exist (`carts`, `cart_items`, `checkout_sessions`), `x-cart-token` CORS header exists, zero NestJS endpoints exist. |
| **Wishlist (`/wishlist`)** | **Not found** | Absent from both Prisma/SQL schema and NestJS modules. |
| **Orders & Payments (`/account/orders`, `/seller/orders`, `/admin/orders`)** | **Not found** | DB tables exist, zero NestJS endpoints or payment webhook handlers exist. |
| **Admin Moderation & Analytics (`/admin/*`)** | **Not found** | `PlatformAdminGuard` + `AuditService` + `AuditLog` table exist, zero Admin/Analytics NestJS endpoints exist. |

---

## 9. Missing Implementation Summary
1. Public Storefront endpoints (`GET /public/stores`, `GET /public/stores/:slug`).
2. Catalog & Category NestJS modules (public + seller CRUD + admin category CRUD).
3. Inventory NestJS module + transactional stock reservation service.
4. Customer, Addresses, Cart, Wishlist (schema + API), Checkout, Orders, and Payments + Webhook modules.
5. Admin & Analytics NestJS controllers using `@PlatformAdmin()`.

---

## 10. Recommended Integration Sequence
1. **Sync `feature/frontend` & `origin/feature/backend` via team merge/dev branch** (never force-merge unreviewed).
2. **Align Money & Env Contracts** (resolve `Decimal(12, 2)` vs `priceCents`, `INR` vs `USD`, and `SUPABASE_PUBLISHABLE_KEY` vs `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
3. **Wire Auth First:** Connect Supabase Auth + `POST /api/v1/auth/sync` + `GET/PATCH /api/v1/auth/me` (already implemented on backend!).
4. **Wire Seller Store Management:** Connect `/seller/settings` to `POST/GET/PATCH /api/v1/stores` (already implemented on backend!).
5. **Implement & Wire Public Catalog + Stores** -> **Customer Addresses/Cart/Wishlist** -> **Inventory/Checkout/Orders/Payments** -> **Admin & Analytics**.

---

## 11. Specific Questions Requiring Gopi's Confirmation
1. **Money & Currency Contract:** Prisma uses `@db.Decimal(12, 2)` and `"INR"`, while frontend uses integer `priceCents` and `$`. Should API DTOs serialize money as integer minor units (`paise`/`cents`) or decimal strings (`"64.00"`), and what is the launch currency?
2. **Multi-Seller vs Single-Store Cart/Order:** `schema.prisma` scopes `Cart` and `Order` to a single `store_id`, whereas frontend Phases 2–7 support multi-seller carts/orders. Should checkout create one `Order` per store or introduce a parent `OrderGroup`?
3. **Wishlist Persistence:** Since `wishlist` is not in `schema.prisma`, should we add a `wishlists` table/module or keep wishlist client-side for MVP?
4. **Public Storefront Routes:** Will public storefront/catalog endpoints live under `/api/v1/public/*` or `@Public()` routes on `StoresController` / `ProductsController`?
5. **Env Variable Naming:** Backend `.env.example` on `origin/feature/backend` uses `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (`@supabase/server`), whereas `feature/frontend` `.env.example` had `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`. Confirm `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY` are canonical.
6. **Payment Gateway:** Which payment provider (e.g. Razorpay vs Stripe) will be wired to `payments` and `webhook_events`?
