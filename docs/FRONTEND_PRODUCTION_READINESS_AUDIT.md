# StoreSide Frontend Production Readiness Audit (Phase 8)

**Branch:** `feature/frontend`
**Scope:** `apps/web` (Customer Storefront, Seller Workspace, Platform Admin Demo Console)
**Backend Status:** Audited for integration readiness only; `apps/api`, Prisma schema, and Supabase migrations were not modified.

---

## 1. Route Inventory

| Surface | Route | Rendering Mode (Next 16) | Indexable | Status |
| :--- | :--- | :--- | :--- | :--- |
| Customer | `/` | Static (`○`) | Yes | Verified |
| Customer | `/products` | Static (`○`) | Yes | Verified |
| Customer | `/products/[slug]` | Partial Prerender (`◐`) + `not-found.tsx` | Yes | Verified |
| Customer | `/stores` | Static (`○`) | Yes | Verified |
| Customer | `/store/[slug]` | Partial Prerender (`◐`) + `not-found.tsx` | Yes | Verified |
| Customer | `/cart`, `/wishlist` | Static (`○`) | No (disallowed) | Verified |
| Customer | `/checkout`, `/order-success` | Static (`○`) | No (disallowed) | Verified |
| Customer Auth | `/login`, `/signup`, `/forgot-password` | Static (`○`) | No (disallowed) | Demo UI only |
| Customer Account | `/account`, `/account/orders`, `/account/orders/[id]`, `/account/profile`, `/account/addresses` | Static / PPR | No (disallowed) | Demo persistence |
| Seller | `/seller/dashboard`, `/seller/products`, `/seller/products/new`, `/seller/products/[id]/edit`, `/seller/inventory`, `/seller/orders`, `/seller/orders/[id]`, `/seller/settings` | Static / PPR | No (`noindex, nofollow`) | Demo persistence |
| Admin | `/admin/dashboard`, `/admin/sellers`, `/admin/customers`, `/admin/products`, `/admin/orders`, `/admin/orders/[id]`, `/admin/categories`, `/admin/activity`, `/admin/settings` | Static / PPR | No (`noindex, nofollow`) | Demo persistence |
| System / SEO | `/robots.txt`, `/sitemap.xml`, `error.tsx`, `not-found.tsx` | Static / Error boundary | — | Added in Phase 8 |

---

## 2. Audit Findings, Fixes Completed & Remaining Items

### Fixed in Phase 6.1 & Phase 8
1. **Production Hydration Mismatch (React `#418`):** Fixed by placing `SellerProvider` and `AdminProvider` **inside** `<Suspense>` in their respective layouts and gating `localStorage`-backed snapshots behind `isHydrated` (`useSyncExternalStore`), plus enforcing `timeZone: "UTC"` and `Intl.NumberFormat("en-US")` for deterministic formatting.
2. **Missing Root Error & 404 Boundaries:** Added `apps/web/src/app/error.tsx` (safe retry UI without stack traces) and `apps/web/src/app/not-found.tsx`.
3. **SEO Gaps:** Added `apps/web/src/lib/seo.ts` (configurable `NEXT_PUBLIC_SITE_URL` with `http://localhost:3000` fallback), `metadataBase` in `app/layout.tsx`, `app/robots.ts`, `app/sitemap.ts`, and `robots: { index: false, follow: false }` on `/seller/*` and `/admin/*`.
4. **Skip-Link & Keyboard Polish:** Added `id="main-content"` to `<main>` in `SellerShell` and `AdminShell`, and added `Escape` key handlers to close open popovers/menus/mobile drawers.
5. **Image URL Validation:** Hardened `validateSellerProductForm` in `apps/web/src/lib/seller.ts` to require `/`, `https://`, or `http://` prefixes.
6. **Image Lint Compliance:** Converted 8 of 9 seller `<img>` tags to `next/image` (keeping 1 documented `<img>` for live user-typed URL preview in `seller-product-form-client.tsx`).

### Recommendations (Non-Blocking)
- Split large client modules (e.g., `storefront-provider.tsx`) into domain-focused stores once backend APIs replace `localStorage`.
- Add automated unit tests (e.g., Vitest) for `lib/checkout.ts`, `lib/seller.ts`, and `lib/admin.ts` selectors alongside the production browser suite.

### Unresolved Production Deployment Blockers
1. **Authentication & Authorization:** `/login`, `/signup`, `/forgot-password`, `/seller/*`, and `/admin/*` have no server session validation, JWT/cookie enforcement, or RBAC guards.
2. **Backend API & Database Persistence:** Cart, checkout, customer orders, seller products/inventory, and admin moderation/settings currently persist only in browser `localStorage` and static seed files.
3. **Real Payment & Fulfillment:** Checkout (`/checkout`) creates demo order references only; no payment gateway or webhook processing is connected.
4. **Environment Configuration:** Set `NEXT_PUBLIC_SITE_URL` to the canonical production origin at deploy time.

---

## 3. Accessibility, Performance & SEO Summary
- **Accessibility:** Semantic `<header>`, `<nav>`, `<main id="main-content">`, `<footer>`, skip-to-content link, `Escape` closing for drawers/menus, explicit `<label>`/`aria-label` associations, `aria-invalid` form states, and `role="alertdialog"` on destructive confirmations.
- **Performance:** Zero chart library bloat (custom responsive SVG/CSS charts), `next/font/google` (`Plus Jakarta Sans`, `Fraunces`, `Geist Mono`), AVIF/WebP image formats enabled, and `useSyncExternalStore` with raw-string snapshot caching to prevent unnecessary re-renders.
- **SEO:** Public catalog and storefront routes are indexable with Open Graph metadata and included in `sitemap.xml`; `/seller/*`, `/admin/*`, `/account/*`, `/cart`, `/checkout`, and auth routes are excluded via `robots.txt` and `noindex`.

---

## 4. Security Limitations
- No secrets, service-role keys, `dangerouslySetInnerHTML`, or `eval()` exist in `apps/web/src`.
- `localStorage` is **not** a security boundary; client-side seller switching, demo moderation, and demo status controls are preview-only and must be replaced with server-side RBAC in `apps/api` before production launch.

---

## 5. API Integration Dependency Map (Proposed Frontend-to-Backend Mapping)

*Note: Confirmed repository architecture uses Next.js (`apps/web`) + NestJS (`apps/api`) + Prisma/Supabase. Specific NestJS endpoint paths below are **proposed requirements** pending backend contract confirmation.*

| Frontend Module | Current Demo Source | State to Move to Server APIs | Proposed Backend Operations |
| :--- | :--- | :--- | :--- |
| Public Catalog (`/products`, `/products/[slug]`) | `CATALOG_PRODUCTS` (`data/catalog.ts`) | Product listings, pricing, stock, ratings, categories | List/search/filter/sort products; fetch product by slug |
| Public Stores (`/stores`, `/store/[slug]`) | `DEMO_STORES` (`data/stores.ts`) | Store profiles, eco pledges, policies, store catalog | List/filter stores; fetch store by slug with products |
| Cart & Wishlist (`/cart`, `/wishlist`) | `StorefrontProvider` (`localStorage`) | Authenticated user cart & wishlist sync | Get/add/update/remove cart items & wishlist items |
| Checkout & Orders (`/checkout`, `/account/orders`) | `placeDemoOrder`, `DEFAULT_DEMO_ORDERS` | Order creation, payment intent, order history | Create order, verify payment, list customer orders, fetch order detail |
| Customer Auth & Account (`/login`, `/account/*`) | `DEFAULT_DEMO_PROFILE`, `DEFAULT_DEMO_ADDRESSES` | Auth session, profile, saved addresses | Login/signup/logout/reset, get/update profile, CRUD addresses |
| Seller Workspace (`/seller/*`) | `SellerProvider`, `SEED_SELLER_PRODUCTS` | Seller-scoped products, inventory logs, seller orders, store settings | CRUD seller products, adjust inventory + audit log, list/update seller order items, update store profile/policies |
| Platform Admin (`/admin/*`) | `AdminProvider`, `SEED_ADMIN_*` | Platform KPIs, seller approvals, product moderation, cross-seller orders, categories, audit logs, platform config | Admin RBAC guard, aggregate metrics, approve/suspend sellers, moderate products, CRUD categories, read audit logs, update platform settings |
