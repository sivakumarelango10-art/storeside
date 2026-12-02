# Storeside Architecture

## Product scope

Storeside is a multi-tenant ecommerce SaaS: independent sellers create stores, manage catalog and inventory, receive customer orders, accept payments, and manage subscriptions. Build original branding, UI, code, and assets.

## System shape

Use a **modular monolith**: one Next.js web application, one NestJS API application, and a worker process launched from the same backend codebase when background jobs are introduced. Avoid microservices until measured scale and operational needs justify them.

```text
Browser
  └─ Next.js web (marketing, auth, seller, admin, storefront)
       └─ NestJS REST API (/api/v1)
            ├─ Auth / Users
            ├─ Stores / Memberships
            ├─ Catalog / Categories / Media
            ├─ Inventory
            ├─ Customers / Cart / Checkout
            ├─ Orders / Payments / Refunds
            ├─ Shipping / Coupons
            ├─ Subscriptions / Entitlements
            ├─ Notifications / Analytics / Admin
            └─ PostgreSQL (Supabase) via Prisma

Supabase Auth ─ identity and sessions
Supabase Storage ─ product and store media
Redis + BullMQ ─ asynchronous jobs and cache (add when needed)
Payment provider ─ checkout and signed webhooks
Email / WhatsApp / shipping providers ─ adapters behind backend modules
```

## Stack

- Frontend: Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui.
- Frontend state: TanStack Query for remote data; Zustand only for local UI/cart state where appropriate; React Hook Form + Zod.
- Backend: NestJS, TypeScript, REST, Swagger/OpenAPI.
- Database: Supabase-hosted PostgreSQL.
- Identity: Supabase Auth. NestJS validates bearer JWTs and performs authorization checks.
- Data access: Prisma for backend queries and generated types.
- Migrations: Supabase CLI SQL migrations are the canonical migration history. Do not independently run Prisma migrations against the same production schema. Keep Prisma schema synchronized and verify generated client after migration changes.
- Storage: Supabase Storage initially; use private buckets and signed URLs for non-public assets.
- Jobs/cache: Redis + BullMQ when required; do not make Redis a hard dependency for basic local development.
- Testing: Vitest/Jest-compatible unit tests, Supertest integration tests, Playwright end-to-end tests.
- Tooling: pnpm workspaces, Turborepo, ESLint, Prettier, TypeScript strict mode, GitHub Actions.

## Multi-tenancy and authorization

- Every seller-owned record carries a non-null `store_id` (or has an explicit, documented ownership relationship).
- A user accesses a store through `store_members` and role/permission checks.
- Never trust a client-provided store ID. Resolve and verify membership on every privileged request.
- Apply tenant predicates in backend queries and enable PostgreSQL RLS for exposed tables as defense in depth.
- RLS policies must express actual membership/ownership rules; `TO authenticated` alone is not authorization.
- Never use editable user metadata for authorization claims.
- Privileged Supabase secret/service-role credentials stay server-side and should be narrowly scoped.

## Domain model (initial)

Identity/tenancy: users (linked to auth.users), stores, store_members, store_domains.
Catalog: products, product_variants, categories, product_categories, product_media.
Inventory: inventory_items, inventory_movements, stock_reservations.
Customer: customers, customer_addresses, carts, cart_items, checkout_sessions.
Commerce: orders, order_items (with immutable purchase snapshots), order_addresses, payments, payment_events, refunds, shipments, shipment_events.
Growth: coupons, coupon_redemptions, subscriptions, plans, entitlements, notifications, audit_logs, webhook_events, outbox_events.

Use UUID identifiers, timestamps, explicit currency, and decimal/numeric money values. Store monetary amounts in a consistent documented currency representation; never use JS floating-point for calculations.

## Critical workflows

### Checkout and inventory
1. Load cart and current catalog from server-side data.
2. Recalculate prices, discounts, shipping and tax on server.
3. Validate stock and create expiring stock reservations transactionally.
4. Create pending order, immutable order-item snapshots and payment attempt.
5. Initiate payment with provider using an idempotency key.
6. Verify signed webhook server-side; deduplicate provider event IDs.
7. Mark order paid and confirm inventory reservation in a transaction.
8. Release expired reservations and handle delayed/failed payments safely.

### Subscription
Represent plans as entitlements and enforce limits in backend services, not only UI. Model pending, active, past-due, cancelled and expired states.

### Background work
Use an outbox pattern for reliable post-commit notifications and integration events. Jobs must be idempotent, retryable and observable.

## API conventions

- Base path: `/api/v1`.
- REST resources, DTO validation, consistent errors, pagination, filtering and sorting.
- Generate OpenAPI from NestJS Swagger and generate typed frontend API clients from the spec.
- Keep provider-specific payment/shipping/email logic behind adapter interfaces.
- Never return secrets or privileged provider payloads.

## Deployment shape

- Next.js: Vercel or equivalent.
- NestJS API and worker: persistent Node hosting; do not depend on sleeping/free instances for production webhooks.
- Database/Auth/Storage: Supabase.
- Redis: managed Redis only when queues/cache are introduced.
- CI: install from lockfile, lint, typecheck, unit tests, build; run integration/E2E in configured environments.
- Free tiers are development/MVP allowances, not a production availability guarantee. Budget for domain, backups, reliable API hosting, payment fees, messaging and bandwidth.

## Scale strategy

Design for 1,000–10,000 registered sellers but size resources from observed active usage. Add indexes, pooling, queue workers, CDN/image optimization, search service, read replicas and service extraction only when metrics justify them.

## Non-negotiables

Tenant isolation, transactional stock/order handling, webhook idempotency, audit logs for sensitive admin actions, backups and a tested restore process, secure secrets management, accessibility and mobile responsiveness.
