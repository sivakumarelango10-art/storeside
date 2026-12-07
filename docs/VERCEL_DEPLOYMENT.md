# StoreSide Vercel Deployment Architecture & Setup Guide

## 1. Hosting Topology Overview

StoreSide uses a split hosting topology optimized for **Vercel** frontend hosting and reliable background processing on **Google Cloud Run + Cloud Tasks + Cloud Scheduler + Supabase**:

| Component | Service | Platform | Public Access |
|---|---|---|---|
| Frontend Storefront, Merchant Portal & Super Admin UI | `apps/web` (Next.js App Router) | **Vercel** | Public (`/`) |
| Core Modular Monolith REST API | `apps/api` (`dist/main.js`) | **Google Cloud Run** | Public (`/api/v1/*`) |
| Private Background Worker | `apps/api` (`dist/worker.main.js`) | **Google Cloud Run** | **Private** (Cloud Run IAM + Google OIDC only) |
| Delayed Refund / Async Queue | Cloud Tasks Queue | **Google Cloud Tasks** | Managed GCP service |
| Periodic Maintenance Trigger | Scheduler Job | **Google Cloud Scheduler** | Managed GCP service |
| Relational Database, Auth & Storage | PostgreSQL, Auth, Storage | **Supabase** | API + Worker over TLS |

All Vercel cron definitions and Vercel serverless backend services were removed from [vercel.json](../vercel.json) because Vercel Hobby crons are limited to once daily, while StoreSide requires sub-minute sweeps, outbox reconciliation, and private OIDC worker execution. See [BACKGROUND_WORKER_ARCHITECTURE.md](./BACKGROUND_WORKER_ARCHITECTURE.md) for backend details.

> [!IMPORTANT]
> Vercel's **Hobby** tier is restricted to personal, non-commercial use. Commercial staging or production marketplace operations require **Vercel Pro**.

---

## 2. Vercel Project Import Settings (`apps/web`)

1. **Import Repository:** Connect `sivakumarelango10-art/storeside` in Vercel.
2. **Framework Preset:** `Next.js`.
3. **Root Directory:** Set explicitly to `apps/web`.
4. **Package Manager & Monorepo Build:**
   - Root workspace uses `pnpm` (`pnpm@12.25.1`, `engines.node >= 22`) and [turbo.json](../turbo.json).
   - Enable **"Include source files outside of the Root Directory in the Build Step"** (default on modern Vercel monorepo imports) so `turbo.json`, `pnpm-workspace.yaml`, and `pnpm-lock.yaml` resolve properly.
   - Install Command: `pnpm install --frozen-lockfile` (or Vercel's monorepo default).
   - Build Command: `next build` (run within `apps/web`) or `pnpm --filter web run build`.
5. **Pass-Through Env in `turbo.json`:**
   [turbo.json](../turbo.json) declares `globalPassThroughEnv` for `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `BACKEND_API_ORIGIN`, `NEXT_PUBLIC_API_REWRITE_CONFIGURED`, and `VERCEL*` so Turborepo never strips required build-time variables.

---

## 3. API URL Format & Routing Modes

NestJS sets a global route prefix in [apps/api/src/app.setup.ts](../apps/api/src/app.setup.ts):

`app.setGlobalPrefix('api/v1')`

Frontend environment variables **must match** this prefix:

### Mode A: Direct Browser-to-Cloud-Run Routing (Recommended MVP Default)
- Set `NEXT_PUBLIC_API_URL` to your deployed Cloud Run API URL **including `/api/v1` and no trailing slash**:
  - Production: `https://<production-cloud-run-api-host>/api/v1`
  - Preview: `https://<staging-cloud-run-api-host>/api/v1`
- Leave `BACKEND_API_ORIGIN` **unset** (so [apps/web/next.config.ts](../apps/web/next.config.ts) emits zero `/api/:path*` rewrites).
- Browser calls go directly to Cloud Run over HTTPS with `Authorization: Bearer <supabase-access-token>` (stateless JWT; no API cookies are issued). Supabase SSR cookies remain strictly on the Vercel origin via `apps/web/src/proxy.ts`.
- Cloud Run API must include every exact Vercel frontend origin in `CORS_ORIGINS` (preflight `maxAge: 86400`), keep `TRUST_PROXY_HOPS=1`, and never use wildcard `*.vercel.app`.

### Mode B: Legacy / Rollback Same-Origin Proxy Rewrites
- Only use if direct cross-origin requests to `*.run.app` must be avoided:
  - Set `NEXT_PUBLIC_API_URL=/api/v1`
  - Set `BACKEND_API_ORIGIN=https://<cloud-run-api-host>` (**origin only — do NOT append `/api/v1`**, because `next.config.ts` rewrites `/api/:path*` to `${parsed.origin}/api/:path*`).
- [apps/web/src/lib/env.ts](../apps/web/src/lib/env.ts) rejects `NEXT_PUBLIC_API_URL=/api/v1` in production/Vercel if `BACKEND_API_ORIGIN` was not present during the Next.js build, preventing silent 404 loops.

---

## 4. Vercel Environment Variable Checklist (Development vs Preview vs Production)

| Variable | Local Development (`apps/web/.env.local`) | Vercel **Preview** | Vercel **Production** | Secret? |
|---|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000/api/v1` | `https://<staging-api-host>/api/v1` | `https://<prod-api-host>/api/v1` | Public (build-time inlined) |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | Optional or `https://<deterministic-preview-domain>` | `https://<your-production-domain>` | Public (build-time inlined) |
| `NEXT_PUBLIC_SUPABASE_URL` | Staging/Local Supabase URL | Staging Supabase Project URL | Production Supabase Project URL | Public (build-time inlined) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Staging/Local publishable key | Staging Supabase publishable key | Production Supabase publishable key | Public (build-time inlined) |
| `BACKEND_API_ORIGIN` | Unset (unless testing rewrites) | Unset (Mode A) / Staging origin (Mode B) | Unset (Mode A) / Prod origin (Mode B) | Server-only (leave unset in Mode A) |

> [!CAUTION]
> **Redeploy Required After Changing Env Vars:**
> Next.js inlines `NEXT_PUBLIC_*` values into client JavaScript during `next build`. Updating `NEXT_PUBLIC_API_URL` or Supabase keys in Vercel Settings does **not** affect an already-built deployment until you trigger a **new Vercel build / Redeploy** (with build cache cleared if stale).

> [!CAUTION]
> **Preview vs Production Isolation & CORS:**
> Cloud Run does **not** inject `VERCEL_URL` or `VERCEL_BRANCH_URL` at runtime. Configure explicit frontend origins in Staging/Production Cloud Run `CORS_ORIGINS` (never wildcard `*.vercel.app`) and matching Supabase Auth Redirect URLs.

---

## 5. Pre-Deployment & Post-Deployment Verification Checklist

- [ ] Root Directory in Vercel is set to `apps/web` and Node.js version is `22.x`.
- [ ] `NEXT_PUBLIC_API_URL` is configured per scope (Preview vs Production), uses `https://`, ends in `/api/v1`, has no trailing slash, and never uses `localhost`.
- [ ] `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are configured for both Preview and Production (no `SUPABASE_SECRET_KEY` on Vercel).
- [ ] Backend Cloud Run API is running and `CORS_ORIGINS` contains the exact Vercel Production domain (and deterministic Preview domain if used).
- [ ] Supabase Auth Site URL & Redirect URLs include the deployed Vercel origins.
- [ ] A fresh **Redeploy** was executed after saving environment variables, and `/`, `/products`, `/stores`, `/login`, and `/account` load without browser console or configuration errors.
