# StoreSide – Backend API Contract Audit & Frontend Integration Plan (Phase 9)

**Repository:** `https://github.com/sivakumarelango10-art/storeside`
**Inspected Branch:** `feature/frontend` (`.git/HEAD`)
**Remote Branches Observed in `.git/refs/remotes/origin/`:** `main`, `dev`, `feature/frontend`, `feature/backend`, `feature/admin-panel`
**Audit Scope:** Read-only inspection of `apps/api`, `packages/shared`, `docs/ARCHITECTURE.md`, and `docs/FRONTEND_PRODUCTION_READINESS_AUDIT.md`.

> [!IMPORTANT]
> **Critical Finding:** On the inspected `feature/frontend` branch, `apps/api` contains **only Module 0 (platform foundation + HealthModule)**. No Prisma schema (`schema.prisma`), no Supabase SQL migrations, no Auth guards, and no commerce domain modules (`auth`, `users`, `stores`, `products`, `orders`, etc.) exist in `apps/api` on this branch yet. Additional backend work may exist on `origin/feature/backend` (not checked out or fetched during this read-only audit).

---

## 1. Verified Existing Backend Architecture (`apps/api`)

### 1.1 Runtime & Middleware (`apps/api/src/app.setup.ts`, `main.ts`)
- **Framework:** NestJS 10 modular monolith (`apps/api/package.json`).
- **Global Prefix:** `/api/v1` (`API_GLOBAL_PREFIX = 'api/v1'` in `apps/api/src/app.setup.ts#L11`).
- **Security & Headers:** `helmet()` and CORS enabled (`CORS_ORIGINS`, `credentials: true`, `allowedHeaders: ['Content-Type', 'Authorization', 'x-request-id', 'x-cart-token']`, `exposedHeaders: ['x-request-id']` in `apps/api/src/app.setup.ts#L44-L51`). Note that `x-cart-token` is already whitelisted for guest cart support.
- **Validation:** Global `ValidationPipe` with `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`, `enableImplicitConversion: false` (`apps/api/src/common/pipes/validation.pipe.ts#L28-L44`).
- **Request Correlation & Logging:** `RequestIdInterceptor` and `LoggingInterceptor` (`apps/api/src/app.setup.ts#L55`).
- **Exception Handling:** Global `AllExceptionsFilter` (`apps/api/src/common/filters/all-exceptions.filter.ts#L118-L197`) returning sanitized `{ error: { code, message, details?, requestId } }` and mapping Prisma-like errors (`P2002`, `P2003`, `P2025`).
- **OpenAPI / Swagger:** Bearer JWT security scheme `'supabase-jwt'` configured in `buildOpenApiDocument` (`apps/api/src/app.setup.ts#L16-L33`); served at `/api/docs` and `/api/docs-json` when `SWAGGER_ENABLED=true`, with static export script `pnpm openapi:export` (`apps/api/src/openapi.export.ts`).

### 1.2 Verified Endpoints & Common Contracts
| Module | Exists? | Endpoint(s) | Method | Auth / Role / Tenant | Response / DTO | Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Health** | Yes | `/api/v1/health` | `GET` | Public | `{ data: { status: 'ok', service, timestamp } }` | `apps/api/src/modules/health/health.controller.ts#L17-L22` |
| **Health** | Yes | `/api/v1/health/ready` | `GET` | Public | `{ data: { status, service, checks: { database }, timestamp } }` or `503` | `apps/api/src/modules/health/health.controller.ts#L24-L42` |
| **Common Envelopes** | Yes | — | — | — | `ok(data)`, `okPaginated(data, meta)`, `ApiErrorResponseDto` | `apps/api/src/common/dto/api-response.dto.ts` |
| **Pagination DTO** | Yes | — | — | — | `PaginationQueryDto` (`page`, `limit <= 100`, `sortBy`, `sortOrder: 'asc'|'desc'`) | `apps/api/src/common/dto/pagination-query.dto.ts` |
| **Error Codes** | Yes | — | — | — | `VALIDATION_ERROR`, `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `PAYLOAD_TOO_LARGE`, `TOO_MANY_REQUESTS`, `INTERNAL_SERVER_ERROR`, `SERVICE_UNAVAILABLE` | `apps/api/src/common/constants/error-codes.ts` |
| **Tests** | Yes | — | — | — | 4 Vitest files (`all-exceptions.filter.spec.ts`, `app.e2e.spec.ts`, `env.validation.spec.ts`, `pagination.spec.ts`) | `apps/api/test/` |

### 1.3 Modules Not Yet Present in `apps/api` (Verified Absent on `feature/frontend`)
All 16 domain modules are **absent** from `apps/api/src/modules/` on `feature/frontend`:
- Authentication (`auth`), Users (`users`), Customers (`customers`), Sellers (`sellers`), Stores (`stores`), Products (`products`), Categories (`categories`), Inventory (`inventory`), Cart (`cart`), Wishlist (`wishlist`), Orders (`orders`), Payments (`payments`), Addresses (`addresses`), Admin (`admin`), Analytics (`analytics`), Uploads/Storage (`media`/`uploads`).
- `packages/shared` contains no source files yet.
- No Prisma schema (`schema.prisma`) or Supabase SQL migrations exist on `feature/frontend`.

---

## 2. Authentication, Authorization & Tenant-Security Audit

### Verified Implementation
- `apps/api/src/config/env.validation.ts#L30-L54` validates `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_JWT_SECRET` (enforcing required DB/Supabase keys when `NODE_ENV=production`).
- `apps/api/src/app.setup.ts#L21-L29` defines the OpenAPI bearer scheme `'supabase-jwt'`, and `apps/api/README.md` / `docs/ARCHITECTURE.md` specify server-side JWT validation + `store_members` membership checks + PostgreSQL RLS.

### Verified Security Gaps
1. **No JWT Guard Implemented:** No NestJS `AuthGuard` or Supabase JWT verification middleware exists in `apps/api/src` yet.
2. **No RBAC or `store_members` Guard:** No role guard (`customer`, `seller`, `admin`) or tenant membership verification exists yet.
3. **No Database / RLS Policies on Branch:** No Supabase SQL migrations or Prisma schema exist on `feature/frontend`.
4. **Frontend Exposure Restriction:** `/seller/*`, `/admin/*`, `/account/*`, and `/checkout` **must not** be exposed as live authenticated/transactional routes in production until backend JWT verification, `store_members` tenant guards, and admin RBAC guards are implemented and verified.

---

## 3. Frontend-to-Backend Comparison Matrix

| Frontend Feature (`apps/web`) | Target Backend Module | Existing Endpoint on `feature/frontend` | Integration Status | Gap |
| :--- | :--- | :--- | :--- | :--- |
| Customer authentication (`/login`, `/signup`, `/forgot-password`) | Auth / Users | None | **Blocked by security** | Supabase Auth client integration + NestJS JWT guard + `/auth/me` sync missing |
| Customer profile (`/account/profile`) | Users / Customers | None | **Missing** | Customer profile schema, GET/PATCH endpoints, and JWT guard missing |
| Saved addresses (`/account/addresses`) | Addresses | None | **Missing** | `customer_addresses` CRUD endpoints + ownership guard missing |
| Product catalog (`/products`, `/products/[slug]`) | Products | None | **Missing** | Public catalog list/filter/sort/detail endpoints + Prisma models missing |
| Seller storefronts (`/stores`, `/store/[slug]`) | Stores | None | **Missing** | Public store directory + store-by-slug + store products endpoints missing |
| Seller management (`/seller/dashboard`, `/seller/products*`, `/seller/settings`) | Sellers / Stores / Products | None | **Blocked by security** | `store_members` tenant guard, seller product CRUD, and store settings endpoints missing |
| Inventory (`/seller/inventory`) | Inventory | None | **Blocked by security** | `inventory_items` / `inventory_movements` / `stock_reservations` + tenant guard missing |
| Shopping cart (`/cart`, header drawer) | Cart | None | **Requires a team decision** | `x-cart-token` CORS header exists, but cart endpoints + guest-to-user merge rules are missing |
| Wishlist (`/wishlist`) | Wishlist | None | **Missing** | Wishlist endpoints + persistence model missing |
| Checkout (`/checkout`) | Checkout / Orders | None | **Blocked by security** | Transactional server-side price/tax/shipping calculation + stock reservation missing |
| Orders (`/account/orders*`, `/seller/orders*`, `/admin/orders*`) | Orders | None | **Blocked by security** | Customer, seller-scoped (multi-tenant split), and admin cross-seller order endpoints missing |
| Payments (`/checkout`, `/order-success`) | Payments | None | **Requires a team decision** | Payment provider choice, payment intent creation, and signed webhook handler missing |
| Admin management (`/admin/sellers`, `/admin/customers`) | Admin | None | **Blocked by security** | Admin RBAC guard, seller approval/suspension, and audit logging missing |
| Product moderation (`/admin/products`) | Admin / Products | None | **Blocked by security** | Moderation status schema, admin endpoints, and `audit_logs` missing |
| Categories (`/admin/categories`, filters) | Categories | None | **Missing** | Public read + admin CRUD category endpoints missing |
| Analytics (`/seller/dashboard`, `/admin/dashboard`) | Analytics | None | **Missing** | Aggregated seller & platform KPI/trend endpoints missing |

---

## 4. Frontend API Architecture Proposal

1. **Central API Client (`apps/web/src/lib/api/client.ts`):**
   - Single `fetch`-based wrapper using `NEXT_PUBLIC_API_URL` (default `http://localhost:4000/api/v1`), attaching `Authorization: Bearer <token>`, `x-request-id`, and `x-cart-token` (when guest cart is active).
   - Parses `{ data, meta }` success envelopes and normalizes `{ error: { code, message, details, requestId } }` into a typed `ApiClientError` preserving `requestId` for support/debugging without exposing stack traces.
2. **Typed Contracts (`packages/shared` or `apps/web/src/lib/api/types.ts`):**
   - Generate TypeScript types directly from NestJS OpenAPI (`/api/docs-json` / `pnpm --filter @storeside/api openapi:export`) using `openapi-typescript` when backend domain endpoints are added.
3. **Authentication & Session Strategy:**
   - Use Supabase Auth (`@supabase/ssr` for Next.js App Router) so Server Components and Route Handlers read verified sessions via HTTP-only cookies, passing short-lived access tokens to NestJS APIs and letting Supabase handle token refresh.
4. **Data Fetching, Caching & Component Boundaries:**
   - **Public catalog & storefronts (`/`, `/products`, `/stores`, `/store/[slug]`):** Fetch in Server Components (`next: { revalidate }` or tag-based revalidation) for SEO and fast TTFB.
   - **Interactive customer/seller/admin mutations:** Use TanStack Query (as specified in `docs/ARCHITECTURE.md#L36`) inside Client Components with optimistic/invalidated cache updates, explicit loading skeletons, and retry buttons.
5. **Forms, Pagination & Filtering:**
   - Align React Hook Form + Zod schemas with NestJS `ValidationPipe` DTOs and map `error.details[]` (`{ field, issue }`) directly to form field errors.
   - Map frontend `?page=&limit=&sortBy=&sortOrder=` query params directly to `PaginationQueryDto` (`limit <= 100`).

---

## 5. Recommended Integration Sequence

*(Adjusted from generic order because Module 0 is complete while Prisma/Supabase/Auth are not yet on `feature/frontend`)*

1. **Database Schema & Migrations (Prerequisite):** Land Prisma schema + canonical Supabase SQL migrations (`users`, `stores`, `store_members`, `products`, `categories`, `inventory_items`, `carts`, `orders`, `payments`, `audit_logs`) and RLS policies.
2. **Authentication & User Identity:** Integrate Supabase Auth + NestJS JWT guard + `/api/v1/auth/me` profile sync.
3. **Store & Tenant Resolution:** Implement public `/stores` + `store_members` membership guard for seller routes.
4. **Categories & Product Catalog:** Connect `/products`, `/products/[slug]`, `/stores`, and `/store/[slug]` to real APIs (retiring static `CATALOG_PRODUCTS` / `DEMO_STORES`).
5. **Customer Profile & Addresses:** Connect `/account/profile` and `/account/addresses`.
6. **Cart & Wishlist:** Connect `/cart` (with `x-cart-token` guest-to-user merge) and `/wishlist`.
7. **Inventory:** Connect `/seller/inventory` and server-side stock checks.
8. **Order Creation & History:** Connect `/checkout` transactional order creation + `/account/orders` + seller-scoped `/seller/orders`.
9. **Payment Gateway & Webhooks:** Integrate payment intent + signed webhook verification before enabling live checkout.
10. **Seller Management (`/seller/*`):** Connect seller product CRUD, store settings, and analytics.
11. **Admin Operations & Analytics (`/admin/*`):** Connect admin RBAC, seller approvals, product moderation, category CRUD, and `audit_logs`.

---

## 6. Environment Variables Required (Names Only)

- **Frontend (`apps/web`):**
  - `NEXT_PUBLIC_SITE_URL` (already used in `apps/web/src/lib/seo.ts`)
  - `NEXT_PUBLIC_API_URL` (proposed: NestJS `/api/v1` base URL)
  - `NEXT_PUBLIC_SUPABASE_URL` (proposed: Supabase project URL)
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (proposed: public anon key)
- **Backend (`apps/api`, verified in `apps/api/src/config/env.validation.ts`):**
  - `NODE_ENV`, `PORT`, `CORS_ORIGINS`, `SWAGGER_ENABLED`, `LOG_LEVEL`, `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`.

---

## 7. Questions Requiring Gopi's Confirmation (Unresolved Decisions)

1. **Branch Sync:** Does `origin/feature/backend` already contain Prisma schemas, Supabase migrations, or domain modules beyond Module 0?
2. **Money Representation:** Frontend uses integer `priceCents` (`number`), while `docs/ARCHITECTURE.md#L66` mentions "decimal/numeric money values". Will API DTOs standardize on integer minor units (`priceCents`) or decimal strings?
3. **Guest Cart Strategy:** `x-cart-token` is already in `CORS` `allowedHeaders` (`app.setup.ts#L49`). Should guest carts merge into user carts on login via `x-cart-token`, or use HTTP-only cookies?
4. **Payment Provider:** Which payment provider (e.g., Stripe, Razorpay) and currency (`USD` vs `INR` — note frontend currently mixes `$` display with `UPI`/`pinCode` demo fields) will MVP launch with?
5. **Seller Onboarding & Multi-Seller Split:** Can a single customer checkout span multiple stores (as modeled in frontend Phases 3–7), and how will backend split `order_items` / settlements per `store_id`?
6. **Admin Role Claim:** Will platform super-admin privileges be stored in a `users.role` database table column (never editable Supabase `user_metadata`, per `ARCHITECTURE.md#L54`)?
