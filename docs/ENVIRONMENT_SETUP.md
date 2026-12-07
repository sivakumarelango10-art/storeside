# StoreSide — Environment Variable Setup & Inventory

This document catalogs all environment variables across the StoreSide monorepo (`apps/web`, `apps/api`, worker runtime, Prisma CLI, and Vercel/GCP deployment). It aligns strictly with:
- [apps/web/src/lib/env.ts](../apps/web/src/lib/env.ts) & [apps/web/next.config.ts](../apps/web/next.config.ts)
- [apps/api/src/config/env.validation.ts](../apps/api/src/config/env.validation.ts)
- [apps/web/.env.example](../apps/web/.env.example) & [apps/api/.env.example](../apps/api/.env.example)

---

## 1. Security Classification Rules

1. **Browser-Public (`NEXT_PUBLIC_*`) Only in Client Bundles:**  
   Next.js inlines all `NEXT_PUBLIC_*` values at build time. Only non-sensitive public URLs and the Supabase publishable/anon client key belong here.
2. **Never Expose Backend Secrets to `apps/web` or Browser JS:**  
   Never place `SUPABASE_SECRET_KEY`, `DATABASE_URL`, `DIRECT_URL`, `RAZORPAY_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET`, `GOOGLE_APPLICATION_CREDENTIALS`, or payment provider API secrets in `apps/web` or any `NEXT_PUBLIC_*` variable.
3. **Never Commit Real `.env` Files:**  
   Root [.gitignore](../.gitignore) ignores `.env`, `.env.*` (except `!.env.example`), `*.pem`, `*.key`, and `*service-account*.json`.

---

## 2. Frontend Variables (`apps/web`)

| Variable | Req / Opt | Scope | Default / Fallback | Used By | Notes |
|---|---|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | Required in Prod/Preview | Public (Browser + Server) | Dev local browser: `http://localhost:4000/api/v1` | `apps/web/src/lib/env.ts` | Must end with `/api/v1`, no trailing slash. Production/Vercel rejects `localhost`; relative `/api/v1` is permitted only if `BACKEND_API_ORIGIN` rewrite is active. |
| `NEXT_PUBLIC_SITE_URL` | Optional (Recommended in Prod) | Public (Server metadata/SEO) | Falls back to `VERCEL_PROJECT_PRODUCTION_URL` -> `VERCEL_URL` -> `http://localhost:3000` | `apps/web/src/lib/seo.ts` | Canonical site origin for `robots.ts` and OpenGraph `metadataBase`. |
| `NEXT_PUBLIC_SUPABASE_URL` | Required | Public | None (throws `ApiConfigurationError` on Supabase client use) | `apps/web/src/lib/env.ts`, `supabase/*`, `proxy.ts` | Supabase project URL (`https://<ref>.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Required | Public | None | `apps/web/src/lib/env.ts`, `supabase/*`, `proxy.ts` | Supabase public anon/publishable key. |
| `BACKEND_API_ORIGIN` | Optional (Legacy rollback only) | Server-only (`next.config.ts`, `env.ts`) | Unset | `apps/web/next.config.ts`, `apps/web/src/lib/env.ts` | Leave unset for direct browser -> Cloud Run routing. When set (without `/api/v1`), enables `/api/:path*` rewrites and injects `NEXT_PUBLIC_API_REWRITE_CONFIGURED=true`. |
| `NEXT_PUBLIC_API_REWRITE_CONFIGURED` | Internal build flag | Public (Injected by `next.config.ts`) | Unset | `apps/web/next.config.ts`, `apps/web/src/lib/env.ts` | Do not set manually unless mimicking Next.js rewrite build output in tests. |
| `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `NEXT_PUBLIC_VERCEL_ENV`, `NEXT_PUBLIC_VERCEL_URL` | Platform-injected | Vercel runtime/build | Provided automatically by Vercel | `apps/web/src/lib/env.ts`, `seo.ts`, `turbo.json` | Passed through Turbo via `globalPassThroughEnv`. |

---

## 3. Backend API & Worker Variables (`apps/api`)

### A. Core Runtime & Security

| Variable | Req / Opt | Local Default | Production Rule | Used By |
|---|---|---|---|---|
| `NODE_ENV` | Optional | `development` | `production` (enum: `development\|staging\|test\|production`) | `env.validation.ts`, guards, CORS, Swagger |
| `SERVICE_ROLE` | Optional | `api` | `api` (Cloud Run API) \| `worker` (Private Worker) | `env.validation.ts`, `worker.main.ts` |
| `PORT` | Optional | `4000` (`4001` worker fallback) | Cloud Run injects `8080` | `main.ts`, `worker.main.ts` |
| `TRUST_PROXY_HOPS` | Optional | `0` (`1` in prod) | Keep `1` on public Cloud Run GFE | `app.setup.ts`, `rate-limit.guard.ts` |
| `CORS_ORIGINS` | Optional | `http://localhost:3000` | Required exact comma-separated Vercel/custom origins | `app.setup.ts`, `env.validation.ts` |
| `SWAGGER_ENABLED` | Optional | `true` (`false` in prod) | Keep `false` in production | `app.setup.ts`, `env.validation.ts` |
| `DEMO_PAYMENTS_ENABLED` | Optional | `false` | Always forced `false` when `NODE_ENV=production` | `env.validation.ts`, `orders.service.ts` |
| `RATE_LIMIT_ENABLED` | Optional | Test bypass disabled unless `true` | Only for forcing throttling during automated tests | `rate-limit.guard.ts`, `env.validation.ts` |
| `LOG_LEVEL` | Optional | `info` | Validated enum (`error\|warn\|info\|debug`); reserved for logger config | `env.validation.ts` |

### B. Database & Supabase Connections (Secret / Server-Only)

| Variable | Req / Opt | Scope | Notes |
|---|---|---|---|
| `DATABASE_URL` | Required in Prod (Optional in mocked tests) | Secret | Supabase transaction pooler URI (`:6543?pgbouncer=true&connection_limit=5`) over TLS. |
| `DIRECT_URL` | Optional at runtime (Required for Prisma CLI migrations) | Secret | Direct session/migration URI (`:5432`). **Never** mount in Cloud Run runtime containers. |
| `INTEGRATION_DATABASE_URL` | Test-only (PG suite) | Secret | Ephemeral PostgreSQL 17 connection string for `npm run test:pg` and `apply-migrations-with-verification.ts`. |
| `SUPABASE_URL` | Required when `NODE_ENV=production` (`SERVICE_ROLE=api`) | Config | Supabase project URL. |
| `SUPABASE_PUBLISHABLE_KEY` | Required when `NODE_ENV=production` (`SERVICE_ROLE=api`) | Public/Config | Used by backend Supabase client helpers. |
| `SUPABASE_SECRET_KEY` | Required when `NODE_ENV=production` (`SERVICE_ROLE=api`) | Secret | Privileged service-role key; backend-only. |
| `SUPABASE_JWKS_URL` | Required in Prod (unless `SUPABASE_JWKS` supplied) | Config | Supabase Auth JWKS URL for stateless JWT verification. |
| `SUPABASE_JWKS` | Optional (Test-only override) | Test Secret/JSON | Inline JWKS JSON for offline/unit JWKS tests. |
| `SUPABASE_STORAGE_BUCKET_MEDIA` | Optional | Config (`product-media`) | Validated by `env.validation.ts`; `supabase.service.ts` expects bucket `product-media` (migration 0011). |

### C. Payments, Webhooks & Reconciliation (Phase 2)

| Variable | Req / Opt | Default | Notes |
|---|---|---|---|
| `RAZORPAY_WEBHOOK_SECRET` | Optional until Razorpay live webhooks enabled | Unset | HMAC-SHA256 verification secret for `POST /api/v1/webhooks/payments/razorpay`. |
| `STRIPE_WEBHOOK_SECRET` | Optional until Stripe live webhooks enabled | Unset | Stripe webhook signing secret (`t=...,v1=...`) for `POST /api/v1/webhooks/payments/stripe`. |
| `WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS` | Optional | `300` | Replay/timestamp tolerance window (`10`–`3600` seconds). |
| `WEBHOOK_RECOVERY_MAX_ATTEMPTS` | Optional | Fallback in `webhook-ingestion.service.ts` | Max retry attempts before dead-lettering unmatched webhooks. |
| `WEBHOOK_RECOVERY_BACKOFF_BASE_MS` | Optional | Fallback in `webhook-ingestion.service.ts` | Initial webhook recovery retry delay (ms). |
| `WEBHOOK_RECOVERY_BACKOFF_MAX_MS` | Optional | Fallback in `webhook-ingestion.service.ts` | Maximum webhook recovery backoff delay (ms). |
| `PAYMENT_STALE_PENDING_MS` | Optional | `900000` (15m) | Threshold before pending payments enter reconciliation scan. |
| `REFUND_STALE_PENDING_MS` | Optional | `900000` (15m) | Threshold before pending refunds enter reconciliation scan. |
| `PAYMENT_RECONCILE_BATCH_SIZE` | Optional | `25` | Bounded batch size per reconciliation phase. |
| `PAYMENT_RECONCILE_MAX_BATCHES` | Optional | `5` | Max pagination batches per sweep. |
| `PAYMENT_RECONCILE_MAX_ATTEMPTS` | Optional | Fallback in `payment-reconciliation.service.ts` | Max reconciliation attempts per record. |
| `PAYMENT_RECONCILE_BACKOFF_BASE_MS` | Optional | Fallback in `payment-reconciliation.service.ts` | Initial reconciliation retry backoff (ms). |
| `PAYMENT_RECONCILE_BACKOFF_MAX_MS` | Optional | Fallback in `payment-reconciliation.service.ts` | Max reconciliation retry backoff (ms). |
| `PAYMENT_RECONCILE_INTERVAL_MS` | Optional | `60000` | Validated by `env.validation.ts`; production uses Cloud Scheduler -> worker endpoint. |

### D. Transactional Outbox, Queue & GCP Worker

| Variable | Req / Opt | Local / Prod Rule |
|---|---|---|
| `BACKGROUND_QUEUE_PROVIDER` | Prod requires `gcp_cloud_tasks` | Local default `local` (prod forbids `local`). |
| `LOCAL_QUEUE_AUTO_RUN` | Prod forbids `true` | Local dev defaults `true` (disabled in `test`). |
| `WORKER_TASK_AUTH_MODE` | Prod requires `gcp_oidc` | Local default `local_dev` (prod forbids `local_dev`). |
| `DEMO_REFUND_DELAY_MS` | Optional (`8000`) | Simulated demo refund completion delay. |
| `REFUND_POLLER_ENABLED` | Optional (`false`) | Legacy poller flag (`false` recommended; use queue + scheduler). |
| `OUTBOX_RECONCILE_BATCH_SIZE`, `OUTBOX_STALE_DISPATCH_GRACE_MS`, `OUTBOX_LEASE_DURATION_MS`, `OUTBOX_MAX_ATTEMPTS`, `OUTBOX_BACKOFF_BASE_MS`, `OUTBOX_BACKOFF_MAX_MS` | Optional (defaults: `25`, `60000`, `30000`, `5`, `5000`, `300000`) | Outbox claiming, lease duration, and exponential retry controls. |
| `RESERVATION_EXPIRY_ENABLED`, `RESERVATION_EXPIRY_INTERVAL_MS`, `RESERVATION_EXPIRY_BATCH_SIZE`, `RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN` | Optional (`true` in dev; `false` in prod/test, `60000`, `50`, `10`) | Local reservation sweep settings. Production sweeps run via Cloud Scheduler. |
| `GOOGLE_CLOUD_PROJECT_ID`, `GOOGLE_CLOUD_LOCATION`, `GOOGLE_CLOUD_TASKS_QUEUE`, `WORKER_BASE_URL`, `WORKER_OIDC_AUDIENCE`, `GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT` | Required when `BACKGROUND_QUEUE_PROVIDER=gcp_cloud_tasks` | `WORKER_BASE_URL` must be non-local `https://` in production. |
| `GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT` | Required when `SERVICE_ROLE=worker` and `WORKER_TASK_AUTH_MODE=gcp_oidc` | Cloud Scheduler invoker identity validated by `WorkerOidcGuard`. |
| `GOOGLE_OIDC_JWKS_URL` | Optional (`https://www.googleapis.com/oauth2/v3/certs`) | Must be `https://` in production. |
| `GOOGLE_APPLICATION_CREDENTIALS` | Optional local/staging file path | Never mount JSON key files in Cloud Run production (use Cloud Run metadata server). |
| `GOOGLE_OIDC_JWKS`, `GOOGLE_CLOUD_ACCESS_TOKEN` | Non-production test overrides only | Explicitly rejected if set when `NODE_ENV=production`. |
| `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL` | Optional Vercel hints | Absent on Cloud Run; configure explicit frontend origins in `CORS_ORIGINS`. |

---

## 4. Validating Your Setup

- Validate backend schema parsing: `npm --prefix apps/api test -- test/env.validation.spec.ts`
- Validate frontend URL/CORS/API routing logic: `npm --prefix apps/web test`
