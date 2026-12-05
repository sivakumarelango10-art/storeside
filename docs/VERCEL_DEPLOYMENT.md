# StoreSide Vercel Deployment Architecture

## 1. Hosting Topology Overview

StoreSide uses a split hosting topology optimized for **Vercel Hobby** constraints and reliable background processing:

| Component | Service | Platform | Public Access |
|---|---|---|---|
| Frontend Storefront, Merchant Portal & Super Admin UI | `apps/web` (Next.js) | **Vercel Hobby** | Public (`/`) |
| Core Modular Monolith REST API | `apps/api` (`dist/main.js`) | **Google Cloud Run** | Public (`/api/v1/*`) |
| Private Background Worker | `apps/api` (`dist/worker.main.js`) | **Google Cloud Run** | **Private** (Cloud Run IAM + Google OIDC only) |
| Delayed Demo Refund Queue | `storeside-refund-queue` | **Google Cloud Tasks** | Managed GCP service |
| Periodic Maintenance Trigger | Scheduler Job | **Google Cloud Scheduler** | Managed GCP service |
| Relational Database, Auth & Storage | PostgreSQL, Auth, Storage | **Supabase** | API + Worker over TLS |

### Why Vercel Cron was Removed

Vercel Hobby limits cron jobs to at most once per day (`0 0 * * *`). StoreSide requires:
1. Sub-minute **8-second delayed demo refund completion** (`demo.refund.complete`).
2. Periodic **inventory reservation expiry** sweeps before stale holds block stock availability.
3. Periodic **outbox reconciliation** to recover queue submission failures.

All cron definitions (`crons` and Vercel Serverless `services.api`) have been removed from [vercel.json](../vercel.json). Background work now runs externally on Google Cloud Tasks, Google Cloud Scheduler, and a private Google Cloud Run worker. See [BACKGROUND_WORKER_ARCHITECTURE.md](./BACKGROUND_WORKER_ARCHITECTURE.md) for the complete backend and worker architecture.

---

## 2. Vercel Hobby Configuration (`apps/web`)

1. Configure **Root Directory** in Vercel Project Settings to `apps/web`.
2. Leave Build & Install commands at pnpm monorepo defaults (`pnpm install --frozen-lockfile` / `next build`), or customize only if needed for workspace filtering.
3. Root [vercel.json](../vercel.json) intentionally contains no `crons` entries and no Vercel-hosted backend `services`.

### Direct Browser-to-Cloud-Run API Routing (Primary Production MVP)

`apps/web/next.config.ts` and `apps/web/src/lib/env.ts` support direct browser-to-Cloud-Run communication as the **primary MVP architecture**:

1. **Direct Cross-Origin API Routing (Recommended for Production MVP):**
   - On Vercel, set `NEXT_PUBLIC_API_URL=https://<storeside-api>.run.app/api/v1` (**must** include the full `/api/v1` prefix, no trailing slash).
   - Leave `BACKEND_API_ORIGIN` **unset** so [apps/web/next.config.ts](../apps/web/next.config.ts) emits zero `/api/:path*` proxy rewrites.
   - Browsers send requests directly to Cloud Run over HTTPS with stateless `Authorization: Bearer <token>` headers (no API cookies are issued or transmitted; Supabase Auth SSR cookies remain strictly on the Vercel origin).
   - On Cloud Run API (`SERVICE_ROLE=api`), keep **`TRUST_PROXY_HOPS=1`** (the `NODE_ENV=production` default) and configure exact allowlisted frontend origins in `CORS_ORIGINS` (preflight responses cache for `maxAge: 86400`).

> [!WARNING]
> Never set `TRUST_PROXY_HOPS=2` on an openly accessible Cloud Run `*.run.app` service (`--allow-unauthenticated` with `--ingress=all`). Under direct routing or whenever a caller can bypass an external proxy and reach `*.run.app` directly (1 hop via Google Frontend), `trust proxy = 2` skips both Cloud Run GFE and the real client IP, allowing callers to spoof leftmost `X-Forwarded-For` values and evade rate limits and audit IP logging.

2. **Legacy / Rollback-Only Same-Domain Rewrite Proxy:**
   - Only enable `BACKEND_API_ORIGIN=https://<storeside-api>.run.app` (with `NEXT_PUBLIC_API_URL` unset or `/api/v1`) as a temporary rollback path if direct cross-origin access to `*.run.app` must be avoided.
   - Note that behind Vercel Next.js rewrites + Cloud Run GFE (2 hops), keeping `TRUST_PROXY_HOPS=1` protects against spoofing but shares rate-limit buckets per Vercel Edge egress IP, while `TRUST_PROXY_HOPS=2` must **never** be used unless direct public ingress to `*.run.app` is blocked.

---

## 3. Production vs. Preview Environment Separation & CORS

1. **Isolate Production and Preview Backends:**
   - **Vercel Production** (`main` / custom domain) must point `NEXT_PUBLIC_API_URL` to the **Production** Cloud Run API + Production Supabase project.
   - **Vercel Preview** branches should point `NEXT_PUBLIC_API_URL` to a separate **Staging** Cloud Run API + Staging Supabase project so unreviewed preview deployments cannot read or mutate production customer/order data.
2. **Dynamic Vercel Preview CORS Strategy:**
   - Vercel automatically injects `VERCEL_URL` and `VERCEL_BRANCH_URL` only inside **Vercel** deployments — Google Cloud Run does **not** receive Vercel preview hostnames at runtime.
   - Static production `CORS_ORIGINS` on Cloud Run API will therefore reject dynamically generated Vercel Preview origins (`https://<project>-<hash>-<team>.vercel.app`).
   - For staging previews calling a staging Cloud Run API directly, configure an **explicit staging CORS allowlist** (for example, deterministic Git-branch preview aliases such as `https://storeside-git-dev-<your-team>.vercel.app` in staging `CORS_ORIGINS` and Supabase Auth Redirect URLs).
   - **NEVER** configure or recommend wildcard `*.vercel.app` in `CORS_ORIGINS` — doing so would grant cross-origin API access to arbitrary third-party Vercel applications.

---

## 4. Environment Variables in Vercel (`apps/web` Project Settings)

| Variable | Environment | Secret | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | Production, Preview | Public | Full backend API base URL including `/api/v1` (Prod Cloud Run API for Production; Staging Cloud Run API for Preview) |
| `BACKEND_API_ORIGIN` | Legacy / Rollback-only | Server-only | Leave **unset** for primary direct Cloud Run MVP routing; set only when rolling back to `/api/:path*` rewrites |
| `NEXT_PUBLIC_SITE_URL` | Production, Preview | Public | Canonical frontend URL (`https://<domain>`) |
| `NEXT_PUBLIC_SUPABASE_URL` | Production, Preview | Public | Supabase project URL (separate Production and Staging projects recommended) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production, Preview | Public | Supabase anon/publishable client key |

> [!CAUTION]
> Never set `SUPABASE_SECRET_KEY`, `DATABASE_URL`, `DIRECT_URL`, or GCP service account credentials in `NEXT_PUBLIC_*` or Vercel frontend environment variables.
