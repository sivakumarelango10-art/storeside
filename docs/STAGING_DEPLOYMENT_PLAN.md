# StoreSide — Staging Infrastructure Assessment & Deployment Plan

> [!CAUTION]
> **STANDING NO-BILLING CONSTRAINT (MANDATORY GATE):**
> - **GCP Project:** `storeside-staging-2026` (Project Number `323008723069`, Google Account `sivakumarelango10@gmail.com`) — **Billing is NOT LINKED** (`billingEnabled: false`, `billingAccountName: ""`).
> - **User Standing Instruction:** **NO BILLING** for current or future StoreSide staging operations unless the user explicitly changes this instruction.
> - **Prohibited Without Explicit User Approval:** Do **not** link a billing account, enable paid services or subscriptions (Vercel Pro / Supabase Pro), enable billing-required GCP APIs (`run.googleapis.com`, `artifactregistry.googleapis.com`, `cloudbuild.googleapis.com`, `cloudtasks.googleapis.com`, `cloudscheduler.googleapis.com`, `secretmanager.googleapis.com`), or create resources that require billing.
> - **Free-Tier Disclaimer:** Free-tier allowances are **never a guarantee of zero charges** once a billing account is linked. Any provisioning step requiring billing **remains BLOCKED** (Steps 4–10 & Step 12 below) and requires explicit prior user approval.

> **Planning & Architecture Document (Read-Only Assessment):** This document specifies the isolated staging infrastructure, Vercel commercial licensing policy, resource-level runtime vs. deployment-operator IAM design, Cloud Tasks / Cloud Scheduler Google-managed service-agent permissions, Cloud Build / Artifact Registry authorization, guarded database migration & admin recovery procedures, confirmed Sydney region alignment (`ap-southeast-2` <-> `australia-southeast1`), phase-gated deployment/rollback runbook, free/local non-billing verification alternatives, and conditional cost estimates for StoreSide. Never commit or print secrets, tokens, or credentials.

---

## 1. Architecture Overview

Staging replicates the verified split-hosting production architecture while keeping every stateful store, identity pool, queue, and credential isolated from production:

```mermaid
flowchart LR
    Browser["Browser / Next.js Staging\n(Vercel Preview / Deterministic Staging Domain)\nNEXT_PUBLIC_API_URL -> Staging API\nBACKEND_API_ORIGIN unset"] -->|"Direct HTTPS + Authorization: Bearer <jwt>\nExact Origin CORS (credentials: false, maxAge: 86400)"| API["Public Staging API\nCloud Run: <STAGING_API_SERVICE>\nSERVICE_ROLE=api, TRUST_PROXY_HOPS=1"]
    Browser -->|"Supabase SSR cookies (proxy.ts)\n+ Signed URL binary upload"| Supa["Staging Supabase Project (<STAGING_SUPABASE_REF>)\nPostgreSQL + Auth + Storage (product-media)"]
    API -->|"Atomic TX: order cancel + pending refund +\noutbox_events (pending_dispatch)"| Supa
    API -->|"Post-commit task (+8s)\ndeterministic ID: demo-refund-<id>\nActAs <TASKS_INVOKER_SA>"| CT["Staging Cloud Tasks (<STAGING_TASKS_QUEUE>)\nMinted by Cloud Tasks Service Agent"]
    CT -->|"POST /api/v1/internal/worker/refunds/process\nGoogle OIDC JWT (<TASKS_INVOKER_SA>)\n+ Worker IAM run.invoker"| Worker["Private Staging Worker\nCloud Run: <STAGING_WORKER_SERVICE>\nSERVICE_ROLE=worker\n--no-allow-unauthenticated"]
    CS["Staging Cloud Scheduler (<STAGING_SCHEDULER_JOB>)\nMinted by Cloud Scheduler Service Agent"] -->|"POST /api/v1/internal/worker/maintenance\nGoogle OIDC JWT (<SCHEDULER_INVOKER_SA>)\n+ Worker IAM run.invoker"| Worker
    Worker -->|"FOR UPDATE SKIP LOCKED\nComplete refund / Expire reservations /\nReconcile failed or stale outbox events"| Supa
```

### Validated Architectural Invariants Preserved

1. **Direct Browser-to-API Routing ([apps/web/src/lib/env.ts](../apps/web/src/lib/env.ts), [apps/web/src/lib/api-client.ts](../apps/web/src/lib/api-client.ts)):** All frontend API calls go through `apiClient` using `NEXT_PUBLIC_API_URL` (`https://<STAGING_API_HOST>/api/v1`). Zero Next.js API Route Handlers (`/api/*`) or Server Actions (`"use server"`) proxy API requests, and `BACKEND_API_ORIGIN` remains unset so [apps/web/next.config.ts](../apps/web/next.config.ts) registers no `/api/:path*` rewrites.
2. **Cookie-Free Cross-Origin API Authentication ([jwt-auth.guard.ts](../apps/api/src/common/guards/jwt-auth.guard.ts), [app.setup.ts](../apps/api/src/app.setup.ts)):** Supabase Auth SSR cookies ([proxy.ts](../apps/web/src/proxy.ts), [supabase/client.ts](../apps/web/src/lib/supabase/client.ts), [supabase/server.ts](../apps/web/src/lib/supabase/server.ts)) remain strictly on the Vercel frontend origin. API calls use `Authorization: Bearer <access_token>` without `credentials: 'include'`, matching `credentials: false`, `maxAge: 86400`, exact `CORS_ORIGINS`, and `exposedHeaders: ['x-request-id']`.
3. **Proxy Trust, Rate Limiting, & Audit IP Extraction ([env.validation.ts](../apps/api/src/config/env.validation.ts), [rate-limit.guard.ts](../apps/api/src/common/guards/rate-limit.guard.ts), [request-context.ts](../apps/api/src/common/utils/request-context.ts)):** Under `NODE_ENV=production`, Cloud Run API defaults `TRUST_PROXY_HOPS=1` (trusting only Google Frontend's rightmost appended IP) and resolves canonical `resolveClientIp(req)` (`req.ip` normalized), ignoring raw `X-Forwarded-For`, `X-Real-IP`, and `Forwarded` headers in both `RateLimitGuard` and `extractRequestAuditMeta`.
4. **Private Worker Defense-in-Depth ([worker.main.ts](../apps/api/src/worker.main.ts), [worker.app.module.ts](../apps/api/src/modules/worker.app.module.ts), [worker-oidc.guard.ts](../apps/api/src/modules/worker/worker-oidc.guard.ts)):** `WorkerAppModule` mounts only `/api/v1/health`, `/api/v1/health/ready`, and `/api/v1/internal/worker/*`, registers `app.enableShutdownHooks()` for graceful `SIGTERM` Prisma disconnect, and enforces Cloud Run IAM (`--no-allow-unauthenticated`) + cryptographic Google OIDC JWT validation with endpoint-level caller separation.
5. **Direct-to-Storage Signed Media Uploads ([catalog.ts](../apps/web/src/lib/api/catalog.ts), [supabase.service.ts](../apps/api/src/modules/supabase/supabase.service.ts)):** Sellers request signed upload URLs from Staging API, upload JPEG/PNG/WebP bytes (`<= 5 MB`) directly to Staging Supabase Storage `product-media`, and register metadata back to Staging API.

---

## 2. Repository Inspection: Configuration Discrepancies & Guardrails

| Area | Verified Codebase Behavior | Required Staging Handling |
|---|---|---|
| Service role variable name | [env.validation.ts](../apps/api/src/config/env.validation.ts#L45) and [worker.main.ts](../apps/api/src/worker.main.ts#L12) use **`SERVICE_ROLE`** (`api` \| `worker`), not `APP_ROLE`. | Set `SERVICE_ROLE=api` on API and `SERVICE_ROLE=worker` on Worker. |
| Storage bucket name | [env.validation.ts](../apps/api/src/config/env.validation.ts#L61-L64) declares `SUPABASE_STORAGE_BUCKET_MEDIA` (`product-media`), while [supabase.service.ts](../apps/api/src/modules/supabase/supabase.service.ts#L9) hardcodes `PRODUCT_MEDIA_BUCKET = 'product-media'`. | Staging Supabase bucket must stay named **`product-media`** (provisioned by migration `202612040011_storage_product_media_bucket.sql`). |
| Cloud Run `PORT` | Cloud Run sets `PORT=8080` (`EXPOSE 8080` in [Dockerfile](../apps/api/Dockerfile#L49)); `worker.main.ts` falls back to `4001` only when `PORT` is unset. | Allow Cloud Run's default `8080` on both API and Worker (do not override `PORT` on `gcloud run deploy`). |
| `DIRECT_URL` separation | [schema.prisma](../apps/api/prisma/schema.prisma#L8) declares `DIRECT_URL`, while [env.validation.ts](../apps/api/src/config/env.validation.ts#L55) leaves it optional at runtime. | Use `DIRECT_URL` **only** in ephemeral local migration/seed/bootstrap CLI runs; **never** store `DIRECT_URL` in Cloud Run Secret Manager mounts or runtime env vars. |
| `VERCEL_*` origin injection | [env.validation.ts](../apps/api/src/config/env.validation.ts#L89-L91,L296-L305) reads `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, which are **absent** on Google Cloud Run. | Configure explicit staging origin(s) in Cloud Run `CORS_ORIGINS`; never set `VERCEL_PROJECT_PRODUCTION_URL` on staging API. |
| `supabase/seed.sql` Section 2 | [supabase/seed.sql](../supabase/seed.sql#L8-L170) mixes required `plans`/`entitlements` (Section 1, lines 8–59) with local dev dummy `auth.users` / `demo-seller@storeside.local` rows (Section 2, lines 65–170). | **Explicitly exclude Section 2** on hosted staging; apply Section 1 only and create real test accounts via Staging Supabase Auth. |
| Scheduler SA separation | [env.validation.ts](../apps/api/src/config/env.validation.ts#L232-L239) requires `GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT` only for `SERVICE_ROLE=worker` with `WORKER_TASK_AUTH_MODE=gcp_oidc`. | Provide `GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT` only on Worker; omit it on API. |

---

## 3. Staging Isolation, Vercel Licensing, Preview Domain Policy, & Region Alignment

### A. Vercel Plan Policy & Preview Architecture

1. **Vercel Hobby Restriction (Non-Commercial Only):** Vercel's Hobby tier is strictly restricted to **personal, non-commercial projects**. While initial non-commercial prototyping/evaluation may run on Hobby within its bandwidth and serverless limits, **StoreSide must use Vercel Pro ($20/seat/month + metered overages) for any commercial staging or production operation** (operating a multi-tenant SaaS marketplace).
2. **Staging Compatibility with Vercel Preview Deployments:** Scope staging frontend environment variables (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`) strictly to Vercel's **Preview** environment pointing only to Staging API and Staging Supabase, with `BACKEND_API_ORIGIN` unset.
3. **Recommended Deterministic Staging Domain:**
   - Assign **one deterministic staging origin** — either a custom staging subdomain (`https://<STAGING_DOMAIN>`) pointed at the staging branch (`dev` / `staging`) or the deterministic Vercel Git-branch alias (`https://<VERCEL_PROJECT>-git-<STAGING_BRANCH>-<VERCEL_TEAM>.vercel.app`) — and configure **that exact origin** in Staging API `CORS_ORIGINS` and Staging Supabase Auth Redirect URLs.
   - **Unrestricted Preview Domains Forbidden:** Never add wildcard `*.vercel.app` to `CORS_ORIGINS`. Ad-hoc PR previews with random commit hashes (`https://<VERCEL_PROJECT>-<HASH>-<VERCEL_TEAM>.vercel.app`) are blocked by CORS unless tested after merging to the deterministic staging branch or temporarily adding a single exact branch alias and removing it right after verification.

### B. Full-Stack Staging Isolation Matrix

| Resource | Staging Boundary | Rationale |
|---|---|---|
| **Supabase Project** | Dedicated Staging project (`<STAGING_SUPABASE_REF>`) | Isolates Postgres schema/data, `auth.users`, JWT signing keys (JWKS), and `product-media` bucket objects from production. |
| **GCP Services** | Dedicated Cloud Run services (`<STAGING_API_SERVICE>`, `<STAGING_WORKER_SERVICE>`) | Separate service URLs, separate `WORKER_OIDC_AUDIENCE`, bounded `--max-instances=2` for in-memory rate limiting, independent rollbacks. |
| **GCP Async Infra** | Dedicated queue (`<STAGING_TASKS_QUEUE>`) + 1 combined Scheduler job (`<STAGING_SCHEDULER_JOB>`) | Isolates Cloud Tasks 1-hour deterministic name tombstones (`demo-refund-<id>`) and staging retries from production queues. |
| **GCP Project & IAM** | Dedicated Staging GCP Project `storeside-staging-2026` (`323008723069`, standalone project with no parent folder/org; currently `user:sivakumarelango10@gmail.com` holds `roles/owner`) | Isolates staging configuration, service accounts, secrets, queues, and worker services from production. *(Creating/binding runtime SAs remains blocked under the NO-BILLING gate.)* |

### C. Confirmed Sydney Region Alignment & Regional vs. Global Resource Placement (`ap-southeast-2` <-> `australia-southeast1`)

Confirmed staging regions:
- **Supabase Staging Database / Auth / Storage Region:** **`ap-southeast-2`** *(Sydney)*. Supabase uses AWS regional identifiers, where `ap-southeast-2` corresponds to Sydney.
- **Google Cloud Staging Region:** **`australia-southeast1`** *(Sydney)*. Google Cloud's corresponding Sydney region co-locates Cloud Run API, Private Worker, Cloud Tasks, Cloud Scheduler, Artifact Registry, Cloud Build, Cloud Storage staging bucket, and user-managed Secret Manager replicas next to Supabase `ap-southeast-2`, minimizing TLS/SQL pooler (`:6543`) round-trips, `FOR UPDATE SKIP LOCKED` lock duration, and inter-region latency.

Do **not** assume every Google Cloud resource is purely single-region; regional vs. global/multi-region placement for StoreSide staging is governed below:

| Service / Resource | Placement Scope & Supported Options | StoreSide Staging Choice & Rationale | Billing / Compatibility Note |
|---|---|---|---|
| **Supabase Project (`<STAGING_SUPABASE_REF>`)** | Regional (`ap-southeast-2` Sydney) for Postgres, Auth runtime, and Storage bucket `product-media` | **`ap-southeast-2` (Sydney)** | Supabase uses AWS region IDs (`ap-southeast-2` = Sydney). Free tier does not attach GCP billing, but caps at 2 active Free projects/org (7-day idle pause). |
| **Cloud Run API & Worker (`<STAGING_API_SERVICE>`, `<STAGING_WORKER_SERVICE>`)** | Regional compute | **`australia-southeast1` (Sydney)** | Subject to Cloud Run **Tier-2** pricing; `run.googleapis.com` is currently **disabled** (`SERVICE_DISABLED`) and blocked until billing is approved. |
| **Cloud Tasks Queue (`<STAGING_TASKS_QUEUE>`)** | Regional queue (`--location=australia-southeast1`) | **`australia-southeast1` (Sydney)** | Supported in `australia-southeast1`; co-located with Worker to avoid cross-region task dispatch latency/egress. |
| **Cloud Scheduler Job (`<STAGING_SCHEDULER_JOB>`)** | Regional job (`--location=australia-southeast1`) | **`australia-southeast1` (Sydney)** | Cloud Scheduler directly supports `australia-southeast1` without App Engine. |
| **Artifact Registry (`<STAGING_AR_REPO>`)** | Regional (`australia-southeast1`) OR multi-region (`australia`, `asia`, `us`, `europe`) | **Regional: `australia-southeast1`** | Pinning regional storage avoids multi-region cross-area egress when Cloud Run (`australia-southeast1`) pulls images. |
| **Cloud Build (`gcloud builds submit`)** | Default global endpoint OR regional execution (`--region=australia-southeast1`); source staging bucket regional or multi-region | **`--region=australia-southeast1`** + regional bucket `gs://<STAGING_BUILD_BUCKET>` (`australia-southeast1`) | Without `--gcs-source-staging-dir`, default Cloud Build buckets can land in multi-region `US`; pinning `--region` + single-region Sydney bucket preserves residency and avoids cross-region transfer. |
| **Secret Manager (`<STAGING_DB_SECRET>`, `<STAGING_SUPA_SECRET_KEY>`)** | Project-scoped resource; replication policy is either **automatic (global)** *(default)* OR **user-managed regional** | **`--replication-policy="user-managed" --locations="australia-southeast1"`** | Pins encrypted secret payload replicas inside Sydney rather than global automatic replication. |
| **IAM Service Accounts & Project IAM Policy** | **Global / Project-scoped** (`*.iam.gserviceaccount.com` on `storeside-staging-2026`) | Project `storeside-staging-2026` *(standalone; no org/folder ancestors)* | IAM service accounts and project IAM policies have no regional `--location` flag. |
| **Vercel Frontend (`apps/web`)** | Global edge CDN + configurable serverless function region (`iad1` default unless configured toward `syd1`) | Deterministic Vercel Preview origin | Static/edge assets serve globally via Vercel CDN; browser calls Cloud Run `australia-southeast1` directly via `NEXT_PUBLIC_API_URL`. |

---

## 4. Environment Variable Matrices

> Never store secret values in Git or print them in terminal/CI logs. Store runtime secrets in **Google Secret Manager** and mount them via `--set-secrets`.

### A. Vercel Frontend (`apps/web`, Vercel Scope: `Preview`)

| Variable | Req / Opt | Staging Placeholder | Public / Secret | Build vs Runtime | Differs from Prod? | Notes |
|---|---|---|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | Required | `https://<STAGING_API_HOST>/api/v1` | Public | Build-time (client bundle) & Runtime (SSR) | **Yes** | Must include full `/api/v1` path, no trailing slash. Redeploy Preview if changed. |
| `BACKEND_API_ORIGIN` | **Must stay Unset** | *(unset)* | Server-only | Next `rewrites()` config | No (unset in both) | Legacy/rollback-only; leaving unset disables `/api/:path*` proxy rewrites. |
| `NEXT_PUBLIC_SUPABASE_URL` | Required | `https://<STAGING_SUPABASE_REF>.supabase.co` | Public | Build-time & Runtime | **Yes** | Staging Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Required | `sb_publishable_<STAGING_KEY>` | Public | Build-time & Runtime | **Yes** | Public/anon client key only; never `SUPABASE_SECRET_KEY`. |
| `NEXT_PUBLIC_SITE_URL` | Recommended | `https://<STAGING_FRONTEND_ORIGIN>` | Public | Build-time & Runtime | **Yes** | Should match the single deterministic staging origin. |
| `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL` | Auto-injected | Managed by Vercel (`VERCEL_ENV=preview`) | System | Build/Runtime | Auto-managed | Never define manually. |

### B. Cloud Run Public Staging API (`<STAGING_API_SERVICE>`, `node apps/api/dist/main.js`)

| Variable | Req / Opt | Staging Placeholder | Public / Secret | Injection | Differs from Prod? | Notes |
|---|---|---|---|---|---|---|
| `NODE_ENV` | Required | `production` | Config | Runtime | No | Enforces fail-closed validation and disables local queue/auth modes. |
| `SERVICE_ROLE` | Required | `api` | Config | Runtime | No | Mounts public API routes only (`env.validation.ts` uses `SERVICE_ROLE`, not `APP_ROLE`). |
| `PORT` | Cloud Run managed | `8080` *(injected by Cloud Run)* | Config | Runtime | No | Matches `EXPOSE 8080` in `apps/api/Dockerfile`. |
| `TRUST_PROXY_HOPS` | Optional (default `1`) | `1` | Config | Runtime | No | Trusts Cloud Run GFE (1 hop). **Never set `2` on open `*.run.app`.** |
| `CORS_ORIGINS` | Required | `https://<STAGING_FRONTEND_ORIGIN>` | Config | Runtime | **Yes** | Exact deterministic staging origin(s), no trailing slash, no wildcard `*.vercel.app`. |
| `SWAGGER_ENABLED` | Optional | `false` | Config | Runtime | No | Keep disabled; defaults to `false` under `NODE_ENV=production`. |
| `LOG_LEVEL` | Optional | `info` | Config | Runtime | Optional | Avoid prolonged `debug` logging to control ingestion costs. |
| `DATABASE_URL` | Required | `postgresql://postgres.<STAGING_SUPABASE_REF>:<PASSWORD>@<STAGING_POOLER_HOST>:6543/postgres?pgbouncer=true&connection_limit=5` | **Secret** (Secret Manager) | Runtime | **Yes** | Staging Supabase transaction pooler (`connection_limit=5`). |
| `DIRECT_URL` | **Omit at runtime** | *(CLI migrations / bootstrap only)* | **Secret** | CLI only | **Yes** | Never pass `DIRECT_URL` to Cloud Run services or runtime Secret Manager mounts. |
| `SUPABASE_URL` | Required | `https://<STAGING_SUPABASE_REF>.supabase.co` | Config | Runtime | **Yes** | Staging Supabase URL. |
| `SUPABASE_PUBLISHABLE_KEY` | Required | `sb_publishable_<STAGING_KEY>` | Config | Runtime | **Yes** | Required when `NODE_ENV=production` and `SERVICE_ROLE=api`. |
| `SUPABASE_SECRET_KEY` | Required | `sb_secret_<STAGING_KEY>` | **Secret** (Secret Manager) | Runtime | **Yes** | Admin privileges for signed upload URLs (`product-media`); keep off Worker and Frontend. |
| `SUPABASE_JWKS_URL` | Required | `https://<STAGING_SUPABASE_REF>.supabase.co/auth/v1/.well-known/jwks.json` | Config | Runtime | **Yes** | Verifies staging user JWTs. |
| `SUPABASE_STORAGE_BUCKET_MEDIA` | Optional (default `product-media`) | `product-media` | Config | Runtime | No | Must match hardcoded `PRODUCT_MEDIA_BUCKET = 'product-media'`. |
| `BACKGROUND_QUEUE_PROVIDER` | Required | `gcp_cloud_tasks` | Config | Runtime | No | `local` is rejected in `NODE_ENV=production`. |
| `LOCAL_QUEUE_AUTO_RUN` | Required | `false` | Config | Runtime | No | `true` is rejected in `NODE_ENV=production`. |
| `WORKER_TASK_AUTH_MODE` | Required | `gcp_oidc` | Config | Runtime | No | `local_dev` is rejected in `NODE_ENV=production`. |
| `DEMO_REFUND_DELAY_MS` | Optional (default `8000`) | `8000` | Config | Runtime | Optional | Delay (`ms`) before refund task eligibility. |
| `REFUND_POLLER_ENABLED` | Optional (default `false`) | `false` | Config | Runtime | No | Disabled; Cloud Tasks + Worker process refunds. |
| `RESERVATION_EXPIRY_ENABLED` | Optional (default `false`) | `false` | Config | Runtime | No | Disabled on API; Cloud Scheduler triggers Worker. |
| `GOOGLE_CLOUD_PROJECT_ID` | Required | `storeside-staging-2026` | Config | Runtime | **Yes** | Staging GCP project ID. |
| `GOOGLE_CLOUD_LOCATION` | Required | `australia-southeast1` | Config | Runtime | Align with `ap-southeast-2` | Staging Cloud Tasks queue region (Sydney). |
| `GOOGLE_CLOUD_TASKS_QUEUE` | Required | `<STAGING_TASKS_QUEUE>` | Config | Runtime | **Yes** | Staging Cloud Tasks queue ID. |
| `WORKER_BASE_URL` | Required | `https://<STAGING_WORKER_HOST>` | Config | Runtime | **Yes** | Exact HTTPS URL of Staging Worker (no trailing slash). |
| `WORKER_OIDC_AUDIENCE` | Required | `https://<STAGING_WORKER_HOST>` | Config | Runtime | **Yes** | Exact `aud` claim minted on Cloud Tasks OIDC tokens. |
| `GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT` | Required | `<TASKS_INVOKER_SA>` | Config | Runtime | **Yes** | Customer-managed Cloud Tasks invoker SA email. |
| `GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT` | **Omit on API** | *(omit on `SERVICE_ROLE=api`)* | N/A | N/A | N/A | Required only on Worker; omitting limits blast radius. |
| `GOOGLE_OIDC_JWKS_URL` | Optional (default Google certs) | `https://www.googleapis.com/oauth2/v3/certs` | Config | Runtime | No | Must be HTTPS. |
| `GOOGLE_CLOUD_ACCESS_TOKEN`, `GOOGLE_OIDC_JWKS` | **Forbidden** | *(unset)* | N/A | N/A | Forbidden | Startup fails if supplied in `NODE_ENV=production`. |

### C. Cloud Run Private Staging Worker (`<STAGING_WORKER_SERVICE>`, `node apps/api/dist/worker.main.js`)

| Variable | Req / Opt | Staging Placeholder | Public / Secret | Injection | Differs from Prod? | Notes |
|---|---|---|---|---|---|---|
| `NODE_ENV` | Required | `production` | Config | Runtime | No | Enforces fail-closed checks and `gcp_oidc`. |
| `SERVICE_ROLE` | Required | `worker` | Config | Runtime | No | Mounts only `/health*` and `/internal/worker/*`. |
| `PORT` | Cloud Run managed | `8080` *(injected by Cloud Run)* | Config | Runtime | No | Worker listens on Cloud Run `PORT`. |
| `TRUST_PROXY_HOPS` | Optional (default `1`) | `1` | Config | Runtime | No | Single Cloud Run GFE hop. |
| `CORS_ORIGINS` | Optional | *(unset/default)* | Config | Runtime | No | Private service (`--no-allow-unauthenticated`). |
| `SWAGGER_ENABLED` | Optional | `false` | Config | Runtime | No | Never expose OpenAPI on Worker. |
| `LOG_LEVEL` | Optional | `info` | Config | Runtime | Optional | Structured JSON logs. |
| `DATABASE_URL` | Required | `postgresql://postgres.<STAGING_SUPABASE_REF>:<PASSWORD>@<STAGING_POOLER_HOST>:6543/postgres?pgbouncer=true&connection_limit=5` | **Secret** (Secret Manager) | Runtime | **Yes** | Staging Supabase pooler (`DIRECT_URL` omitted). |
| `BACKGROUND_QUEUE_PROVIDER` | Required | `gcp_cloud_tasks` | Config | Runtime | No | Used by `OutboxReconciliationService` to re-enqueue within-window tasks. |
| `LOCAL_QUEUE_AUTO_RUN` | Required | `false` | Config | Runtime | No | Forbidden `true` in `NODE_ENV=production`. |
| `WORKER_TASK_AUTH_MODE` | Required | `gcp_oidc` | Config | Runtime | No | Enforced by `WorkerOidcGuard`. |
| `GOOGLE_CLOUD_PROJECT_ID` | Required | `storeside-staging-2026` | Config | Runtime | **Yes** | Target staging GCP project. |
| `GOOGLE_CLOUD_LOCATION` | Required | `australia-southeast1` | Config | Runtime | Align with `ap-southeast-2` | Target staging queue region (Sydney). |
| `GOOGLE_CLOUD_TASKS_QUEUE` | Required | `<STAGING_TASKS_QUEUE>` | Config | Runtime | **Yes** | Target staging Cloud Tasks queue. |
| `WORKER_BASE_URL` | Required | `https://<STAGING_WORKER_HOST>` | Config | Runtime | **Yes** | Base URL for re-enqueued task targets. |
| `WORKER_OIDC_AUDIENCE` | Required | `https://<STAGING_WORKER_HOST>` | Config | Runtime | **Yes** | Enforced against incoming JWT `aud` claim by `WorkerOidcGuard`. |
| `GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT` | Required | `<TASKS_INVOKER_SA>` | Config | Runtime | **Yes** | Only email allowed on `/api/v1/internal/worker/refunds/process`. |
| `GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT` | **Required on Worker** | `<SCHEDULER_INVOKER_SA>` | Config | Runtime | **Yes** | Only email allowed on `/reservations/expire`, `/outbox/reconcile`, `/maintenance`. |
| `GOOGLE_OIDC_JWKS_URL` | Optional (default Google certs) | `https://www.googleapis.com/oauth2/v3/certs` | Config | Runtime | No | Google OIDC public JWKS. |
| `RESERVATION_EXPIRY_ENABLED` | Required | `false` | Config | Runtime | No | Driven strictly by Cloud Scheduler. |
| `RESERVATION_EXPIRY_BATCH_SIZE` | Optional (default `50`) | `50` | Config | Runtime | No | Bounded `FOR UPDATE SKIP LOCKED` batch size. |
| `RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN` | Optional (default `10`) | `10` | Config | Runtime | No | Caps sweeps per Scheduler invocation. |
| `REFUND_POLLER_ENABLED` | Required | `false` | Config | Runtime | No | In-process poller disabled. |
| `OUTBOX_RECONCILE_BATCH_SIZE` | Optional (default `25`) | `25` | Config | Runtime | No | Max pending/stale outbox events scanned per run. |
| `OUTBOX_STALE_DISPATCH_GRACE_MS` | Optional (default `60000`) | `60000` | Config | Runtime | No | Wait after `max(processAfter, dispatchedAt)` before direct recovery. |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_JWKS_URL` | **Omit on Worker** | *(omit on Worker)* | N/A | N/A | N/A | Worker validates Google OIDC + Postgres directly; omitting reduces secret exposure. |

---

## 5. Runtime IAM, Google-Managed Service Agents, & Deployment Operator IAM

Separate identities strictly across four tiers: **(A) Initial Provisioning Operator** (temporary/JIT setup only; currently `user:sivakumarelango10@gmail.com` holds `roles/owner` on standalone project `storeside-staging-2026`), **(B) Routine Deployment Operator** (ongoing CI/CD releases), **(C) Permanent Runtime Identities**, and **(D) Google-Managed Service Agents**. Never grant `roles/editor` or `roles/owner` to any operator automation or runtime service account. *(Under the NO-BILLING instruction, do not create SAs or attach billing-dependent service roles without prior user approval.)*

### Part A — Initial Provisioning Operator (Temporary / JIT Setup Identity)

Use temporary elevated privileges (PIM/JIT or time-boxed setup principal `<INIT_PROVISIONING_OPERATOR>`) **only** for initial infrastructure provisioning (Steps 4–8, if/when billing is approved), then revoke every setup role immediately in Step 10. Note: Phase 7.0 confirmed `user:sivakumarelango10@gmail.com` currently acts as the project `roles/owner`; once dedicated SAs exist, separate day-to-day CI/deploy automation onto `<ROUTINE_DEPLOY_OPERATOR>`.

| Role | Scope (Project vs. Resource) | Why Required During Initial Setup | Narrower Role / Custom Alternative & Rationale | Lifecycle |
|---|---|---|---|---|
| `roles/serviceusage.serviceUsageAdmin` | **Project-level** (`storeside-staging-2026`) | Enables required GCP APIs (`run`, `cloudtasks`, `cloudscheduler`, `artifactregistry`, `secretmanager`, `cloudbuild`, `cloudasset`). | Custom role with `serviceusage.services.enable`, `.get`, `.list` avoids quota/consumer-override changes, or retain standard role JIT and revoke after Step 4. | **Initial provisioning only** (revoke after Step 4) |
| `roles/iam.serviceAccountAdmin` | **Project-level** (create SAs) -> **SA resource-level** (policy updates) | Creates `<API_RUNTIME_SA>`, `<WORKER_RUNTIME_SA>`, `<TASKS_INVOKER_SA>`, `<SCHEDULER_INVOKER_SA>`, `<CLOUD_BUILD_SA>` and binds SA-level `iam.serviceAccountUser`. | Prefer creating SAs via `serviceAccountAdmin` rather than using project-wide `iam.securityAdmin`, since `serviceAccountAdmin` cannot alter project-level IAM policies. | **Initial provisioning only** (revoke after Step 8) |
| `roles/iam.securityAdmin` | **Project-level** (`resourcemanager.projects.setIamPolicy`) **+ all child resources** | Broad IAM policy writer capable of mutating **project-level** and resource-level policies across all GCP services. **Avoid in steady state.** | **Preferred narrower alternative:** do **not** bind `iam.securityAdmin` when resource-specific admin roles handle every required binding (`iam.serviceAccountAdmin` for SA policies, `run.admin` for Worker `setIamPolicy`, `secretmanager.admin` for secret `setIamPolicy`, `cloudtasks.admin` for queue `setIamPolicy`, `artifactregistry.admin` for AR repo, `storage.admin` for build bucket). Only use `iam.securityAdmin` (or `resourcemanager.projectIamAdmin`) briefly if repairing missing project-level service-agent bindings, or use an org custom role with resource-only `*.setIamPolicy` (excluding `resourcemanager.projects.setIamPolicy`). | **Initial provisioning only** (revoke immediately after Step 8) |
| `roles/secretmanager.admin` | **Project-level** (create secrets) -> **Secret resource-level** | Creates `<STAGING_DB_SECRET>` and `<STAGING_SUPA_SECRET_KEY>`, adds initial versions, and sets per-secret `secretAccessor` bindings. | Routine code deploys need **zero** Secret Manager write access. For later secret rotation, narrow to per-secret `roles/secretmanager.secretVersionAdder` (write new value without modifying IAM or reading existing payloads). | **Initial provisioning only** (revoke after Step 4) |
| `roles/artifactregistry.admin` | **Project-level** (or Region/Repo `australia-southeast1/<STAGING_AR_REPO>` once created) | Creates `<STAGING_AR_REPO>`, configures 7-day / keep-3 cleanup policy, and grants `<CLOUD_BUILD_SA>` `artifactregistry.writer`. | Ongoing image pushes are performed by `<CLOUD_BUILD_SA>` holding **repo-level** `roles/artifactregistry.writer`—human/CI deployers need neither `admin` nor `writer` on the repo. | **Initial provisioning only** (revoke after Step 5) |
| `roles/cloudtasks.admin` | **Project-level** (create queue) -> **Queue resource-level** | Creates `<STAGING_TASKS_QUEUE>` in `australia-southeast1` with retry/rate bounds and grants `<API_RUNTIME_SA>` + `<WORKER_RUNTIME_SA>` queue-level `cloudtasks.enqueuer`. | Ongoing diagnostics only need queue-level `roles/cloudtasks.viewer` (inspect queue depth/tasks without purging or mutating IAM). | **Initial provisioning only** (revoke after Step 7) |
| `roles/cloudscheduler.admin` + `roles/iam.serviceAccountUser` | **Region/Project-level** (`cloudscheduler.admin` / `australia-southeast1`) + **SA resource-level** (`iam.serviceAccountUser` on `<SCHEDULER_INVOKER_SA>` only) | Creates `<STAGING_SCHEDULER_JOB>` targeting `${STAGING_WORKER_URL}/api/v1/internal/worker/maintenance` with `--oidc-service-account-email=<SCHEDULER_INVOKER_SA>`. | Routine operational control (manual run/pause/resume) only needs `roles/cloudscheduler.jobRunner` (or custom `cloudscheduler.jobs.{get,list,run,pause,resume}`) without `serviceAccountUser` on `<SCHEDULER_INVOKER_SA>`. Re-grant `admin` + `serviceAccountUser` temporarily only if changing `--oidc-service-account-email`. | **Initial provisioning only** (revoke after Step 8) |
| `roles/run.admin` | **Service resource-level** (`<STAGING_API_SERVICE>`, `<STAGING_WORKER_SERVICE>`) or Project during first deploy | Grants `run.services.setIamPolicy` needed on initial Worker setup to enforce `--no-allow-unauthenticated` and bind `roles/run.invoker` for `<TASKS_INVOKER_SA>` / `<SCHEDULER_INVOKER_SA>`, and public `allUsers` on `<STAGING_API_SERVICE>`. | `roles/run.developer` lacks `run.services.setIamPolicy`; once service IAM is bound in Steps 6–9, downgrade to service-level `roles/run.developer`. | **Initial provisioning only** (downgrade to `run.developer` after Step 9) |
| `roles/storage.admin` | **Bucket resource-level** (`gs://<STAGING_BUILD_BUCKET>` only, in `australia-southeast1`) | Creates regional Cloud Build source-staging bucket with 7-day lifecycle cleanup and grants `<CLOUD_BUILD_SA>` `objectViewer` + deployers `objectCreator`. | Cannot inspect/write app buckets (media stays in Supabase Storage). Narrow to `roles/storage.objectCreator` on `<STAGING_BUILD_BUCKET>` for ongoing builds. | **Initial provisioning only** (revoke after Step 5) |

### Part B — Routine Deployment Operator (Ongoing CI/CD & Operational Identity)

After initial provisioning completes, `<ROUTINE_DEPLOY_OPERATOR>` retains **no** `securityAdmin`, `serviceAccountAdmin`, `secretmanager.admin`, `artifactregistry.admin`, `cloudtasks.admin`, `cloudscheduler.admin`, or `run.admin` roles:

| Role | Scope (Project vs. Resource) | Why Required on Routine Deploys | Narrower Role / Custom Alternative | Lifecycle |
|---|---|---|---|---|
| `roles/run.developer` | **Service resource-level** (`<STAGING_API_SERVICE>`, `<STAGING_WORKER_SERVICE>` only) | Updates Cloud Run container images, env vars, scaling flags, and traffic routing on `gcloud run deploy`. | Custom role omitting `run.services.delete` prevents accidental service deletion; `run.developer` already excludes `run.services.setIamPolicy`, protecting Worker auth boundaries. | **Every deployment** |
| `roles/iam.serviceAccountUser` | **SA resource-level ONLY** on `<API_RUNTIME_SA>`, `<WORKER_RUNTIME_SA>`, and `<CLOUD_BUILD_SA>` | Required to attach `--service-account` on `gcloud run deploy` and `--service-account` on `gcloud builds submit`. **Never** grant project-wide or on `<TASKS_INVOKER_SA>` / `<SCHEDULER_INVOKER_SA>`. | Cannot be narrowed further in IAM (`iam.serviceAccounts.actAs`), so strict SA-resource scoping is the primary safeguard. | **Every deployment** |
| `roles/cloudbuild.builds.editor` | **Project-level** (`storeside-staging-2026`) | Submits and tracks `gcloud builds submit` jobs (actual image push happens under `<CLOUD_BUILD_SA>`, Section 6). | Already narrower than `roles/cloudbuild.builds.builder` or project `editor`; pair with SA-level `iam.serviceAccountUser` on `<CLOUD_BUILD_SA>` only. | **Every build/deploy** |
| `roles/storage.objectCreator` | **Bucket resource-level** (`gs://<STAGING_BUILD_BUCKET>` only) | Uploads packed source context from `gcloud builds submit --gcs-source-staging-dir`. | Bucket-scoped only; cannot overwrite/delete existing artifacts in other buckets. | **Every build/deploy** |
| `roles/logging.viewer` + `roles/run.viewer` + `roles/cloudtasks.viewer` + `roles/cloudscheduler.jobRunner` + `roles/cloudasset.viewer` *(optional ops set)* | **Project-level** (`logging.viewer`, `run.viewer`, `cloudasset.viewer`) + **Resource-level** (`cloudtasks.viewer` on queue, `jobRunner` on job) | Read-only logs, revision status, queue visibility, manual job pause/run, and inherited IAM analysis (`analyze-iam-policy`). | Secret rotation (separate from code deploy) uses per-secret `roles/secretmanager.secretVersionAdder` JIT only. | **Ongoing ops (least-privilege)** |

#### Revocation of Temporary Setup Roles & Effective IAM Check

```bash
# 1. After Steps 4-9, revoke temporary initial-provisioning roles from <INIT_PROVISIONING_OPERATOR>
for role in roles/serviceusage.serviceUsageAdmin roles/iam.serviceAccountAdmin roles/iam.securityAdmin roles/resourcemanager.projectIamAdmin roles/secretmanager.admin roles/artifactregistry.admin roles/cloudtasks.admin roles/cloudscheduler.admin roles/run.admin roles/storage.admin; do
  gcloud projects remove-iam-policy-binding "storeside-staging-2026" \
    --member="<INIT_PROVISIONING_OPERATOR>" --role="$role" || true
done

# 2. Inspect project + ancestor allow AND deny policies across parent folders/org (note: Phase 7.0 confirmed standalone project with no parent folder/org; requires gcloud beta component)
gcloud beta projects get-ancestors-iam-policy "storeside-staging-2026" \
  --include-deny --format=json

# 3. Inspect Cloud Asset Inventory effective allow policies for staging Cloud Run services, SAs, and AR repo
#    (requires cloudasset.googleapis.com enabled; use --scope="projects/storeside-staging-2026" on this standalone project, or --scope="organizations/<ORG_ID>" if later moved under an org)
gcloud asset get-effective-iam-policy \
  --scope="projects/storeside-staging-2026" \
  --names="//run.googleapis.com/projects/storeside-staging-2026/locations/australia-southeast1/services/<STAGING_WORKER_SERVICE>,//run.googleapis.com/projects/storeside-staging-2026/locations/australia-southeast1/services/<STAGING_API_SERVICE>,//iam.googleapis.com/projects/storeside-staging-2026/serviceAccounts/<TASKS_INVOKER_SA>,//iam.googleapis.com/projects/storeside-staging-2026/serviceAccounts/<SCHEDULER_INVOKER_SA>,//iam.googleapis.com/projects/storeside-staging-2026/serviceAccounts/<CLOUD_BUILD_SA>,//artifactregistry.googleapis.com/projects/storeside-staging-2026/locations/australia-southeast1/repositories/<STAGING_AR_REPO>"

gcloud asset search-all-iam-policies \
  --scope="projects/storeside-staging-2026" \
  --query="policy:(<API_RUNTIME_SA> OR <WORKER_RUNTIME_SA>)" \
  --format="table(resource,policy.bindings.role,policy.bindings.members)"
```

> **Caveat (Allow-Only Inspection):** Cloud Asset Inventory (`get-effective-iam-policy`, `analyze-iam-policy`, `search-all-iam-policies`) evaluates **allow policies only** and **does not** evaluate IAM Deny policies or Principal Access Boundary (PAB) policies. Treat it as an allow-policy inventory check—not a complete authorization proof—and combine it with `gcloud beta projects get-ancestors-iam-policy ... --include-deny --format=json` plus live HTTP/OIDC probes (Section 10B).

### Part C — Permanent Runtime Identities

Never grant runtime identities (`<API_RUNTIME_SA>`, `<WORKER_RUNTIME_SA>`, `<TASKS_INVOKER_SA>`, `<SCHEDULER_INVOKER_SA>`) project-wide `roles/run.invoker`, project-wide `roles/secretmanager.secretAccessor`, or any operator/deployment roles.

| Identity | Category | Exact Required IAM Role(s) | Exact Target Resource | Worker Access & OIDC Role |
|---|---|---|---|---|
| `<API_RUNTIME_SA>` | Customer Runtime SA (API Cloud Run identity) | `roles/cloudtasks.enqueuer`<br>`roles/iam.serviceAccountUser`<br>`roles/secretmanager.secretAccessor`<br>`roles/secretmanager.secretAccessor` | Queue `<STAGING_TASKS_QUEUE>` only<br>SA `<TASKS_INVOKER_SA>` only<br>Secret `<STAGING_DB_SECRET>` only<br>Secret `<STAGING_SUPA_SECRET_KEY>` only | **Cannot invoke Worker** (`no roles/run.invoker`). |
| `<WORKER_RUNTIME_SA>` | Customer Runtime SA (Worker Cloud Run identity) | `roles/cloudtasks.enqueuer`<br>`roles/iam.serviceAccountUser`<br>`roles/secretmanager.secretAccessor` | Queue `<STAGING_TASKS_QUEUE>` only<br>SA `<TASKS_INVOKER_SA>` only<br>Secret `<STAGING_DB_SECRET>` only (no `SUPABASE_SECRET_KEY`) | **Cannot invoke Worker** (`no roles/run.invoker`; no access to `<SCHEDULER_INVOKER_SA>`). |
| `<TASKS_INVOKER_SA>` | Customer OIDC Caller SA (Cloud Tasks tasks identity) | `roles/run.invoker` | Cloud Run service `<STAGING_WORKER_SERVICE>` only | Allowed at Cloud Run IAM; `WorkerOidcGuard` permits `/refunds/process` **only** (`403` on `/maintenance`, `/reservations/expire`, `/outbox/reconcile`). |
| `<SCHEDULER_INVOKER_SA>` | Customer OIDC Caller SA (Cloud Scheduler job identity) | `roles/run.invoker` | Cloud Run service `<STAGING_WORKER_SERVICE>` only | Allowed at Cloud Run IAM; `WorkerOidcGuard` permits `/maintenance`, `/reservations/expire`, `/outbox/reconcile` **only** (`403` on `/refunds/process`). |

### Part D — Google-Managed Service Agents

| Service Agent Identity | Required IAM Role(s) | Exact Target Resource | Interaction with Invoker SAs & Worker |
|---|---|---|---|
| `service-323008723069@gcp-sa-cloudtasks.iam.gserviceaccount.com` *(Cloud Tasks Service Agent)* | `roles/cloudtasks.serviceAgent` *(project-level, verify)*<br>**`roles/iam.serviceAccountUser`** *(critical!)* | Project `storeside-staging-2026`<br>**SA `<TASKS_INVOKER_SA>` only** *(resource-level; never broad access to app resources/secrets/API/Worker)* | Cloud Tasks service agent acts as `<TASKS_INVOKER_SA>` to mint OIDC tokens at task dispatch. Does **not** receive `roles/run.invoker` on Worker or access to application DB/secrets. |
| `service-323008723069@gcp-sa-cloudscheduler.iam.gserviceaccount.com` *(Cloud Scheduler Service Agent)* | `roles/cloudscheduler.serviceAgent` *(project-level, verify)* | Project `storeside-staging-2026` | **Distinct from `<SCHEDULER_INVOKER_SA>`:** Cloud Scheduler's Google-managed service agent generates OIDC tokens *on behalf of* `<SCHEDULER_INVOKER_SA>`, while **only `<SCHEDULER_INVOKER_SA>`** holds `roles/run.invoker` on `<STAGING_WORKER_SERVICE>`. |

#### Why Both Service-Agent Bindings Are Required

1. **Cloud Tasks OIDC Minting:** When `<API_RUNTIME_SA>` (or `<WORKER_RUNTIME_SA>`) creates a task specifying `oidcToken.serviceAccountEmail=<TASKS_INVOKER_SA>`, GCP requires:
   - Caller ActAs: `<API_RUNTIME_SA>` and `<WORKER_RUNTIME_SA>` hold `roles/iam.serviceAccountUser` on `<TASKS_INVOKER_SA>`.
   - Token Minting at Dispatch Time: Google's **Cloud Tasks service agent** (`service-323008723069@gcp-sa-cloudtasks.iam.gserviceaccount.com`) must hold **`roles/iam.serviceAccountUser` on `<TASKS_INVOKER_SA>` only**, in addition to `roles/cloudtasks.serviceAgent` on `storeside-staging-2026`. Without this resource-level binding, Cloud Tasks cannot mint OIDC tokens when dispatching delayed refund tasks.
2. **Cloud Scheduler OIDC Minting:** Google's **Cloud Scheduler service agent** (`service-323008723069@gcp-sa-cloudscheduler.iam.gserviceaccount.com`) uses its project-level `roles/cloudscheduler.serviceAgent` role to generate OIDC tokens on behalf of `<SCHEDULER_INVOKER_SA>` (while the principal creating or updating the Scheduler job holds `roles/iam.serviceAccountUser` on `<SCHEDULER_INVOKER_SA>`). Do **not** grant `roles/run.invoker` on `<STAGING_WORKER_SERVICE>` to the Google-managed service agent, and do **not** confuse it with `<SCHEDULER_INVOKER_SA>`.

---

## 6. Cloud Build Identity & Artifact Registry Permissions (`gcloud builds submit`)

Inspecting the repository ([apps/api/Dockerfile](../apps/api/Dockerfile), [.dockerignore](../.dockerignore)) confirms `gcloud builds submit --project="storeside-staging-2026" --region="australia-southeast1" --service-account="projects/storeside-staging-2026/serviceAccounts/<CLOUD_BUILD_SA>" --gcs-source-staging-dir="gs://<STAGING_BUILD_BUCKET>/source" --tag="australia-southeast1-docker.pkg.dev/storeside-staging-2026/<STAGING_AR_REPO>/api-worker:<IMAGE_TAG>" -f apps/api/Dockerfile .` uploads the workspace context to a single-region Sydney staging bucket, executes the build in `australia-southeast1`, and pushes the image to Artifact Registry (`australia-southeast1`).

### Execution Identity Caution (Do Not Assume Legacy Default SA)

Depending on when a GCP project was created and its Organization Policies (`iam.disableCloudBuildDefaultServiceAccount`, regional build behavior), an omitted `--service-account` flag in `gcloud builds submit` may run under:
1. The **Compute Engine default service account** (`323008723069-compute@developer.gserviceaccount.com`, common on projects created in 2024+),
2. The **legacy Cloud Build service account** (`323008723069@cloudbuild.gserviceaccount.com`), or
3. Fail under org policies requiring an explicit SA + regional staging bucket.

**Staging Standard:** Always create and pass a dedicated **same-project** user-managed **`<CLOUD_BUILD_SA>`** with explicit `--region="australia-southeast1"` and `--gcs-source-staging-dir="gs://<STAGING_BUILD_BUCKET>/source"` so build permissions remain deterministic and never piggyback on an over-privileged Compute Engine default SA.

### Complete Cloud Build Permission Matrix

| Identity | Required Role | Exact Scope / Resource | Purpose & Security Boundary |
|---|---|---|---|
| **`<CLOUD_BUILD_SA>`** *(same-project user-managed SA)* | `roles/artifactregistry.writer`<br>`roles/logging.logWriter`<br>`roles/storage.objectViewer` | Repo `<STAGING_AR_REPO>` (`australia-southeast1`)<br>Project `storeside-staging-2026`<br>Bucket `gs://<STAGING_BUILD_BUCKET>` (`australia-southeast1`) | Pushes built images, streams Cloud Build logs, and reads uploaded source archives. **Prohibited:** `secretmanager.*`, `run.admin`, `run.developer`, `iam.serviceAccountUser` on runtime/invoker SAs. |
| **`<ROUTINE_DEPLOY_OPERATOR>`** *(build submitter / CI)* | `roles/cloudbuild.builds.editor`<br>`roles/iam.serviceAccountUser`<br>`roles/storage.objectCreator` | Project `storeside-staging-2026`<br>SA `<CLOUD_BUILD_SA>` only<br>Bucket `gs://<STAGING_BUILD_BUCKET>` | Submits `gcloud builds submit`, acts as `<CLOUD_BUILD_SA>` only, and writes build source tarballs to staging GCS. |
| `service-323008723069@gcp-sa-cloudbuild.iam.gserviceaccount.com` *(Google-managed Cloud Build SA)* | `roles/cloudbuild.serviceAgent` | Project `storeside-staging-2026` *(auto-bound on API enablement; verify)* | Orchestrates builds and supplies **`iam.serviceAccounts.getAccessToken`** to mint tokens for a **same-project** user-managed build SA (`<CLOUD_BUILD_SA>`). |

> **Same-Project vs. Cross-Project Build SA Impersonation:** Because `<CLOUD_BUILD_SA>` resides in `storeside-staging-2026` (same-project architecture), `roles/cloudbuild.serviceAgent` already grants `service-323008723069@gcp-sa-cloudbuild.iam.gserviceaccount.com` the `iam.serviceAccounts.getAccessToken` permission needed to impersonate `<CLOUD_BUILD_SA>`—no separate `roles/iam.serviceAccountTokenCreator` grant is required. Grant `roles/iam.serviceAccountTokenCreator` to the Cloud Build service agent on `<CLOUD_BUILD_SA>` **only** if `<CLOUD_BUILD_SA>` lives in a **different project** (in which case also ensure org policy `constraints/iam.disableCrossProjectServiceAccountUsage` does not block it) or if the project's default `roles/cloudbuild.serviceAgent` binding was modified or removed.

### Pre-Build Verification & Binding Commands

```bash
# 1. Verify existing build defaults / recent SA usage & Google-managed Cloud Build service agent
gcloud builds list --project="storeside-staging-2026" --region="australia-southeast1" --limit=5 --format="table(id,serviceAccount,status)"
gcloud projects get-iam-policy "storeside-staging-2026" --flatten="bindings[].members" \
  --filter="bindings.members:service-323008723069@gcp-sa-cloudbuild.iam.gserviceaccount.com" \
  --format="table(bindings.role,bindings.members)"

# 2. Verify/grant <CLOUD_BUILD_SA> repository, logging, and staging-bucket read permissions
gcloud artifacts repositories add-iam-policy-binding "<STAGING_AR_REPO>" \
  --location="australia-southeast1" --project="storeside-staging-2026" \
  --member="serviceAccount:<CLOUD_BUILD_SA>" --role="roles/artifactregistry.writer"

gcloud projects add-iam-policy-binding "storeside-staging-2026" \
  --member="serviceAccount:<CLOUD_BUILD_SA>" --role="roles/logging.logWriter"

gcloud storage buckets add-iam-policy-binding "gs://<STAGING_BUILD_BUCKET>" \
  --member="serviceAccount:<CLOUD_BUILD_SA>" --role="roles/storage.objectViewer"

# 3. Verify/grant submitter ActAs + source-upload rights (ONLY on <CLOUD_BUILD_SA> & <STAGING_BUILD_BUCKET>)
gcloud iam service-accounts add-iam-policy-binding "<CLOUD_BUILD_SA>" \
  --project="storeside-staging-2026" \
  --member="<ROUTINE_DEPLOY_OPERATOR>" --role="roles/iam.serviceAccountUser"

gcloud storage buckets add-iam-policy-binding "gs://<STAGING_BUILD_BUCKET>" \
  --member="<ROUTINE_DEPLOY_OPERATOR>" --role="roles/storage.objectCreator"

# 4. Pre-build audit check before running gcloud builds submit
gcloud artifacts repositories get-iam-policy "<STAGING_AR_REPO>" --location="australia-southeast1" --project="storeside-staging-2026" --format="table(bindings.role,bindings.members)"
gcloud storage buckets get-iam-policy "gs://<STAGING_BUILD_BUCKET>" --format="table(bindings.role,bindings.members)"
gcloud iam service-accounts get-iam-policy "<CLOUD_BUILD_SA>" --project="storeside-staging-2026" --format="table(bindings.role,bindings.members)"
```

---

## 7. Staging Database Migration Safety, Seed Exclusion, & Admin Bootstrap Recovery

### A. Guarded Migration Procedure (No Wildcard Blind Execution)

Never execute an unverified wildcard `for f in supabase/migrations/*.sql` loop against a hosted database. Staging migrations must explicitly validate the file manifest, verify the target Supabase project reference, halt immediately on any SQL error, and exclude `supabase/seed.sql` Section 2:

```bash
#!/usr/bin/env bash
set -euo pipefail

# 1. Exact expected canonical migrations (must match repository 1-for-1)
EXPECTED_MIGRATIONS=(
  "202612020001_extensions_and_enums.sql"
  "202612020002_identity_and_tenancy.sql"
  "202612020003_catalog_and_media.sql"
  "202612020004_inventory.sql"
  "202612020005_customers_and_carts.sql"
  "202612020006_checkout_and_orders.sql"
  "202612020007_payments_and_shipments.sql"
  "202612020008_coupons_and_subscriptions.sql"
  "202612020009_audit_notifications_and_outbox.sql"
  "202612020010_rls_policies_and_helpers.sql"
  "202612040011_storage_product_media_bucket.sql"
  "202612040012_inventory_reservations_enhancements.sql"
  "202612040013_phase4_cart_checkout_orders.sql"
)

# 2. Detect unexpected additional or missing migration files before touching database
ACTUAL_MIGRATIONS=()
while IFS= read -r fname; do
  ACTUAL_MIGRATIONS+=("$fname")
done < <(find supabase/migrations -maxdepth 1 -type f -name '*.sql' -exec basename {} \; | LC_ALL=C sort)

if [[ "${#ACTUAL_MIGRATIONS[@]}" -ne "${#EXPECTED_MIGRATIONS[@]}" ]]; then
  echo "ABORT: Migration count mismatch (expected ${#EXPECTED_MIGRATIONS[@]}, found ${#ACTUAL_MIGRATIONS[@]})." >&2
  exit 1
fi
for i in "${!EXPECTED_MIGRATIONS[@]}"; do
  if [[ "${ACTUAL_MIGRATIONS[$i]}" != "${EXPECTED_MIGRATIONS[$i]}" ]]; then
    echo "ABORT: Unexpected or out-of-order migration file: found '${ACTUAL_MIGRATIONS[$i]}', expected '${EXPECTED_MIGRATIONS[$i]}'." >&2
    exit 1
  fi
done

# 3. Verify target database explicitly matches <STAGING_SUPABASE_REF> and NEVER <PROD_SUPABASE_REF>
: "${STAGING_DIRECT_URL:?Set STAGING_DIRECT_URL to staging direct (:5432) URL}"
if [[ "$STAGING_DIRECT_URL" != *"<STAGING_SUPABASE_REF>"* ]] || [[ "$STAGING_DIRECT_URL" == *"<PROD_SUPABASE_REF>"* ]]; then
  echo "ABORT: STAGING_DIRECT_URL does not match expected staging project reference." >&2
  exit 1
fi

psql "$STAGING_DIRECT_URL" -v ON_ERROR_STOP=1 -c "SELECT current_database(), current_user;"

# 4. Apply verified migrations sequentially (stops immediately on first SQL error)
for migration in "${EXPECTED_MIGRATIONS[@]}"; do
  echo "Applying staging migration: $migration"
  psql "$STAGING_DIRECT_URL" -v ON_ERROR_STOP=1 -f "supabase/migrations/$migration"
done

# 5. Apply ONLY Section 1 of supabase/seed.sql (lines 1-59: public.plans + public.entitlements).
#    Explicitly EXCLUDE Section 2 (lines 65-170) dummy auth.users / demo-seller@storeside.local rows.
sed -n '1,59p' supabase/seed.sql | psql "$STAGING_DIRECT_URL" -v ON_ERROR_STOP=1
```

### B. Staging-Only Admin Bootstrap & Controlled Audit-Preserving Recovery

- **Bootstrap Script ([bootstrap-first-admin.ts](../apps/api/src/scripts/bootstrap-first-admin.ts)):** Runs only via manual CLI (`admin:bootstrap`), never on runtime server boot, defaults to dry-run without `--confirm`, refuses execution if any `super_admin` exists, requires an active synced `public.users` row, and logs `platform.admin.bootstrapped`. Keep `DIRECT_URL` strictly in ephemeral CLI shells (never in Cloud Run).

```powershell
# Ephemeral PowerShell staging bootstrap (never store staging DB URLs in runtime .env)
$env:DATABASE_URL = "<STAGING_POOLER_DATABASE_URL>"
$env:DIRECT_URL   = "<STAGING_DIRECT_URL>"
pnpm --filter @storeside/api run admin:bootstrap -- --email "<STAGING_ADMIN_EMAIL>"
pnpm --filter @storeside/api run admin:bootstrap -- --email "<STAGING_ADMIN_EMAIL>" --confirm
Remove-Item Env:DATABASE_URL, Env:DIRECT_URL
```

- **Controlled Staging-Only Admin Recovery (Preserves Immutable Audit Trail):**
  - **Schema, trigger, and API invariants ([202612020002_identity_and_tenancy.sql](../supabase/migrations/202612020002_identity_and_tenancy.sql), [202612020009_audit_notifications_and_outbox.sql](../supabase/migrations/202612020009_audit_notifications_and_outbox.sql), [admin.dto.ts](../apps/api/src/modules/admin/dto/admin.dto.ts#L142-L152), [admin-users.service.ts](../apps/api/src/modules/admin/admin-users.service.ts#L309-L386), [bootstrap-first-admin.ts](../apps/api/src/scripts/bootstrap-first-admin.ts)):**
    - `PATCH /api/v1/admin/users/:userId/role` (`AdminUpdateUserRoleDto`) expects `platformRole` (`"super_admin"` or `"user"`) plus optional `reason`, rejects self-demotion, rejects promoting inactive users (`!isActive`), and blocks demoting or suspending the sole active `super_admin` (`409 CONFLICT`), while `admin:bootstrap` refuses whenever `existingSuperAdmins > 0`.
    - `public.users` maintains `updated_at` via trigger `trg_users_updated_at` (`private.set_updated_at()`).
    - `public.audit_logs` has columns `id`, `store_id`, `actor_id`, `action`, `resource_type`, `resource_id` (`uuid`), `before_data` (`jsonb`), `after_data` (`jsonb`), `ip_address`, `user_agent`, and `created_at` (there is no `entity_type`, `entity_id`, or `metadata` column), and enforces append-only immutability via trigger `trg_audit_logs_immutable` (`before update or delete`, raising SQLSTATE `42501` via `private.prevent_mutation()`). `admin-users.service.ts` writes `action = 'admin.user.role_updated'`, `resourceType = 'user'`, `resourceId = userId`, `beforeData = { platformRole }`, and `afterData = { platformRole, reason }`.
  - **Path 1 — Supported API Workflow (use whenever an active `super_admin` can sign in):**
    1. Have the replacement user register and sign in (`POST /api/v1/auth/sync`).
    2. Current active `super_admin` calls `PATCH /api/v1/admin/users/<REPLACEMENT_USER_ID>/role` with `{"platformRole":"super_admin","reason":"Staging admin handoff"}` (establishing `>= 2` active `super_admin` accounts).
    3. Replacement `super_admin` signs in and calls `PATCH /api/v1/admin/users/<UNINTENDED_USER_ID>/role` (`{"platformRole":"user","reason":"Demote previous staging admin"}`) or `POST /api/v1/admin/users/<UNINTENDED_USER_ID>/suspend`—completing the transition purely through the audited API.
  - **Path 2 — Break-Glass Staging Recovery (ONLY if the sole staging `super_admin` is inaccessible or mis-bootstrapped):**
    1. **Mandatory Preconditions:** Documented staging change/incident ticket (`<TICKET_ID>`); verified target DB host matches `<STAGING_SUPABASE_REF>` (never production); pre-change logical `pg_dump` snapshot taken (Section 8B); replacement account `<REPLACEMENT_ADMIN_EMAIL>` already registered/synced in staging with `is_active = true`; target UUIDs (`<REPLACEMENT_USER_ID>`, `<UNINTENDED_USER_ID>`) verified read-only before mutation.
    2. **Atomic Promotion-Only SQL Transaction (template aligned with `public.audit_logs` & `admin-users.service.ts`; staging only):** Connect briefly with ephemeral `DIRECT_URL`, execute the single `BEGIN; ... COMMIT;` transaction below to promote only the active replacement user and append an immutable `admin.user.role_updated` record (`trg_users_updated_at` refreshes `updated_at`; **never** attempt `UPDATE`/`DELETE` on `public.audit_logs`, preserving `platform.admin.bootstrapped`):

      ```sql
      -- Documentation-only break-glass template for <STAGING_SUPABASE_REF> (DO NOT run in production)
      BEGIN;

      WITH updated AS (
        UPDATE public.users
        SET platform_role = 'super_admin'::public.platform_role
        WHERE id = '<REPLACEMENT_USER_ID>'::uuid
          AND is_active = true
          AND platform_role = 'user'::public.platform_role
        RETURNING id, platform_role
      )
      INSERT INTO public.audit_logs (
        store_id,
        actor_id,
        action,
        resource_type,
        resource_id,
        before_data,
        after_data,
        user_agent
      )
      SELECT
        NULL,
        NULL,
        'admin.user.role_updated',
        'user',
        u.id,
        '{"platformRole":"user"}'::jsonb,
        jsonb_build_object(
          'platformRole', u.platform_role::text,
          'reason', 'break-glass staging recovery (<TICKET_ID>)'
        ),
        'psql-break-glass (<TICKET_ID>)'
      FROM updated u;

      COMMIT;
      ```

    3. **API Demotion & Postcondition Verification:** Sign into Staging UI/API as the newly promoted replacement `super_admin`, demote or suspend `<UNINTENDED_USER_ID>` through the normal API (`PATCH /api/v1/admin/users/<UNINTENDED_USER_ID>/role` with `{"platformRole":"user","reason":"..."}` or `POST .../suspend`), verify `SELECT count(*) FROM public.users WHERE platform_role = 'super_admin' AND is_active = true` equals `1`, confirm `/admin` returns `200` for the replacement admin and `403` for the unintended user, and immediately run `Remove-Item Env:DATABASE_URL, Env:DIRECT_URL`.

---

## 8. Staging Backups, Storage Media, & Recovery Procedures

### A. Supabase Free vs. Pro Backup Capabilities

| Capability | Supabase Free Tier | Supabase Pro Tier ($25/mo/project) |
|---|---|---|
| **Automated Daily DB Backups** | **Not included** | Included (7-day retention) |
| **Point-in-Time Recovery (PITR)** | **Not included** | Optional paid add-on |
| **Auto-Pause on Inactivity** | **Yes** — pauses after 7 consecutive days of zero traffic | **No** — always on |
| **Recommended Staging Strategy** | Logical `pg_dump` snapshots before schema tests; rebuild cleanly from `supabase/migrations/*.sql` + Section 1 plans seed | Automated daily backups + pre-release `pg_dump` checkpoints |

### B. Export, Restore, & Storage Media Procedures

```bash
# Export public schema + data from staging (store outside Git repository)
pg_dump "<STAGING_DIRECT_URL>" \
  --format=custom --no-owner --no-acl --schema=public \
  -f "<LOCAL_BACKUP_DIR>/storeside-staging-public-$(date +%Y%m%d-%H%M).dump"

# Restore in-place into the same Staging Supabase project (if GCP billing-approved deployment exists, pause async jobs first)
gcloud scheduler jobs pause "<STAGING_SCHEDULER_JOB>" --location="australia-southeast1" --project="storeside-staging-2026"
gcloud tasks queues pause "<STAGING_TASKS_QUEUE>" --location="australia-southeast1" --project="storeside-staging-2026"

pg_restore --dbname="<STAGING_DIRECT_URL>" \
  --clean --if-exists --no-owner --no-acl --single-transaction \
  "<LOCAL_BACKUP_DIR>/storeside-staging-public-<TIMESTAMP>.dump"

gcloud tasks queues resume "<STAGING_TASKS_QUEUE>" --location="australia-southeast1" --project="storeside-staging-2026"
gcloud scheduler jobs resume "<STAGING_SCHEDULER_JOB>" --location="australia-southeast1" --project="storeside-staging-2026"
```

- **Auth UUID Alignment:** If `<STAGING_SUPABASE_REF>` is deleted and recreated (empty `auth.users`), replay Section 7A migrations + Section 1 plans seed cleanly, re-register test users, and re-run `admin:bootstrap` rather than restoring orphaned `public.users` rows.
- **Storage Media Blobs:** Database backups cover `public.product_media` metadata, not `product-media` bucket object binaries; re-upload staging test images after any full project rebuild or sync bucket objects via Storage API.
- **Recovery Verification:** Confirm `plans` rows (`starter`, `growth`, `scale`), `refunds_active_order_uidx`, `GET /api/v1/health/ready` (`database: "up"`), Worker `/maintenance` `200`, and one end-to-end sign-in/image/refund test.

---

## 9. Phase-Gated Deployment Sequence & No-Billing Gate (Do Not Execute Automatically)

> [!CAUTION]
> **EXECUTION GATE — PHASE 7.0 READ-ONLY PREFLIGHT & NO-BILLING BLOCK:**
> - **Verified Baseline (`Phase 7.0`):** `storeside-staging-2026` (`323008723069`) is `ACTIVE` under `sivakumarelango10@gmail.com` (`roles/owner`), standalone (no folder/org), with **`billingEnabled: false`** and **`billingAccountName: ""`**. Core provisioning APIs (`run`, `cloudtasks`, `cloudscheduler`, `artifactregistry`, `secretmanager`, `cloudbuild`, `cloudasset`) are **disabled**.
> - **Blocked Steps (`Steps 4–10 & Step 12`):** Because **NO BILLING** is the user's standing instruction, **Steps 4 through 10 and Cloud Run/GCP verification in Step 12 remain strictly BLOCKED** and serve only as an approved reference blueprint. Do **not** link a billing account, enable billing-gated GCP APIs, create GCP resources, or subscribe to paid tiers unless the user explicitly revokes the NO-BILLING instruction and approves potential charges.

### Free / Non-Billing Alternatives While Billing Is Blocked

| Verification Need | Practical Zero-Billing Alternative | Boundary / Limitation |
|---|---|---|
| **Docker Build, Route Isolation, Rate Limiting, & Graceful Worker Shutdown** | Build `apps/api/Dockerfile` locally via Docker Desktop / BuildKit and run separate local `SERVICE_ROLE=api` + private `SERVICE_ROLE=worker` containers with local PostgreSQL 18 (`docker compose` / `pnpm --filter @storeside/api test:postgres`). | Validates container build, OIDC guard logic (`local_dev` or local mock JWKS), `TRUST_PROXY_HOPS`, and `SIGTERM` shutdown with `$0` cloud spend. |
| **Remote Sydney DB (`ap-southeast-2`), Auth, RLS, & `product-media` Storage** | If Free-tier slot #2 is available inside the Supabase org, run **Steps 1–3** only in **`ap-southeast-2` (Sydney)** (Personal/Non-Commercial evaluation; `$0`, `500 MB` DB, `1 GB` Storage, pauses after 7d idle) and exercise local API/Worker against that remote Postgres/Auth/Storage instance. | **Personal/non-commercial evaluation only**; Free-tier auto-pauses after 7 days and lacks automated daily backups (use Section 8B `pg_dump`). |
| **Frontend Build / Typecheck / Unit / Playwright Flows** | Run local Next.js (`apps/web`) against local API + local Worker (`LOCAL_QUEUE_AUTO_RUN=false` or local refund harness), or Vercel Hobby **only** for strictly personal non-commercial testing. | Commercial SaaS requires Vercel Pro (`$20/seat/mo`). |

---

### Steps 1–3 — Non-Billing Supabase Free-Tier Setup *(Optional Evaluation Only — Skip Unless Slot #2 Free Confirmed)*

### Step 1 — Provision Isolated Staging Supabase Project (`ap-southeast-2`)
- **Preconditions:** Confirm Supabase org stays within the 2-project **Free** cap (do **not** add a paid Pro project under NO-BILLING) and select **`ap-southeast-2` (Sydney)** — Supabase's AWS region identifier corresponding to GCP Sydney `australia-southeast1`.
- **Commands / Action:** Create `<STAGING_SUPABASE_NAME>` (`<STAGING_SUPABASE_REF>`). Capture `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, pooler `DATABASE_URL` (`:6543?pgbouncer=true&connection_limit=5`), and direct `DIRECT_URL` (`:5432`).
- **Expected Output:** Active Staging Supabase project reachable on pooler and direct ports; empty `public` schema.
- **Verification:** `psql "<STAGING_DIRECT_URL>" -c "SELECT current_database(), current_user;"` -> `postgres | postgres`.
- **Rollback:** Delete `<STAGING_SUPABASE_REF>` in Supabase Dashboard.
- **Cost / Security Impact:** $0 only within Free-tier org cap (2 projects max; 7-day idle auto-pause); completely separates Staging Postgres & Auth keys from Production.

### Step 2 — Configure Staging Auth Redirect Allowlist
- **Preconditions:** Step 1 complete; deterministic staging origin `https://<STAGING_FRONTEND_ORIGIN>` confirmed.
- **Commands / Action:** Set Staging Supabase Auth Site URL to `https://<STAGING_FRONTEND_ORIGIN>` and exact Redirect URLs (`https://<STAGING_FRONTEND_ORIGIN>/**`, `https://<STAGING_FRONTEND_ORIGIN>/reset-password`). Never add `*` or `*.vercel.app`.
- **Expected Output:** Recovery/confirmation emails redirect solely to staging frontend.
- **Verification:** Review Auth URL settings confirming zero wildcards or production hosts.
- **Rollback:** Revert Auth URL configuration in Staging Supabase Dashboard.
- **Cost / Security Impact:** $0; prevents open-redirect token hijacking.

### Step 3 — Apply Guarded Migrations & Section 1 Plan Seed
- **Preconditions:** Step 1 complete; `ap-southeast-2` region verified; `<STAGING_DIRECT_URL>` verified to point to `<STAGING_SUPABASE_REF>`.
- **Commands / Action:** Execute the guarded manifest verification + `psql -v ON_ERROR_STOP=1` sequence in **Section 7A** (applying 13 exact migrations + `sed -n '1,59p' supabase/seed.sql`, excluding Section 2 dummy `auth.users`).
- **Expected Output:** Schema, triggers, RLS policies, outbox index, `product-media` bucket, and `plans` rows (`starter`, `growth`, `scale`) created with `0` rows in `auth.users`.
- **Verification:** Query `public.plans`, `storage.buckets`, and `SELECT count(*) FROM auth.users;` (`0`).
- **Rollback:** Reset Staging DB via `supabase db reset` (linked strictly to `<STAGING_SUPABASE_REF>`) or recreate staging project.
- **Cost / Security Impact:** $0 within Free-tier storage bounds; stops on unexpected migration drift or SQL error and prevents dummy accounts.

---

### Steps 4–10 — Google Cloud Provisioning *(BLOCKED BY NO-BILLING INSTRUCTION — Reference Blueprint Only)*

> **DO NOT EXECUTE STEPS 4–10 UNDER NO-BILLING.** All commands below target `storeside-staging-2026` (`323008723069`) in `australia-southeast1` and require explicit prior written approval from the owner to link a GCP billing account and accept potential metered/Tier-2 charges.

### Step 4 — `[BLOCKED]` Enable APIs, Create Service Accounts, AR Repo, Build Bucket, & Secret Manager Secrets
- **Preconditions:** Explicit owner approval overriding NO-BILLING + billing account linked with budget alerts; `storeside-staging-2026` in `australia-southeast1` aligned with Supabase `ap-southeast-2`; `<INIT_PROVISIONING_OPERATOR>` holds setup roles (Section 5A).
- **Commands / Action:**
  ```bash
  gcloud services enable run.googleapis.com cloudtasks.googleapis.com cloudscheduler.googleapis.com \
    artifactregistry.googleapis.com secretmanager.googleapis.com cloudbuild.googleapis.com cloudasset.googleapis.com \
    --project="storeside-staging-2026"

  gcloud artifacts repositories create "<STAGING_AR_REPO>" \
    --repository-format=docker --location="australia-southeast1" --project="storeside-staging-2026"

  # Single-region Sydney source-staging bucket for explicit --gcs-source-staging-dir builds (set 7-day object lifecycle deletion)
  gcloud storage buckets create "gs://<STAGING_BUILD_BUCKET>" \
    --location="australia-southeast1" --project="storeside-staging-2026" --uniform-bucket-level-access

  for sa in <API_RUNTIME_SA_NAME> <WORKER_RUNTIME_SA_NAME> <TASKS_INVOKER_SA_NAME> <SCHEDULER_INVOKER_SA_NAME> <CLOUD_BUILD_SA_NAME>; do
    gcloud iam service-accounts create "$sa" --project="storeside-staging-2026"
  done

  # Pin encrypted secret replicas in Sydney (user-managed replication) rather than default automatic global replication
  printf "%s" "<STAGING_POOLER_DATABASE_URL>" | gcloud secrets create "<STAGING_DB_SECRET>" \
    --replication-policy="user-managed" --locations="australia-southeast1" --data-file=- --project="storeside-staging-2026"
  printf "%s" "<STAGING_SUPABASE_SECRET_KEY>" | gcloud secrets create "<STAGING_SUPA_SECRET_KEY>" \
    --replication-policy="user-managed" --locations="australia-southeast1" --data-file=- --project="storeside-staging-2026"

  gcloud secrets add-iam-policy-binding "<STAGING_DB_SECRET>" --project="storeside-staging-2026" \
    --member="serviceAccount:<API_RUNTIME_SA>" --role="roles/secretmanager.secretAccessor"
  gcloud secrets add-iam-policy-binding "<STAGING_DB_SECRET>" --project="storeside-staging-2026" \
    --member="serviceAccount:<WORKER_RUNTIME_SA>" --role="roles/secretmanager.secretAccessor"
  gcloud secrets add-iam-policy-binding "<STAGING_SUPA_SECRET_KEY>" --project="storeside-staging-2026" \
    --member="serviceAccount:<API_RUNTIME_SA>" --role="roles/secretmanager.secretAccessor"
  ```
- **Expected Output:** Required APIs enabled; 5 staging SAs (4 runtime/invoker + `<CLOUD_BUILD_SA>`), AR repo (`australia-southeast1`), regional build bucket (`australia-southeast1`), and 2 Sydney-replicated resource-scoped secrets created (`DIRECT_URL` excluded).
- **Verification:** `gcloud secrets get-iam-policy "<STAGING_SUPA_SECRET_KEY>" --project="storeside-staging-2026"` lists only `<API_RUNTIME_SA>`.
- **Rollback:** Delete created secrets, service accounts, build bucket, and AR repository.
- **Cost / Security Impact:** Requires linked billing; user-managed regional secrets count toward Secret Manager active versions + replica locations; least-privilege secret isolation prevents Worker and `<CLOUD_BUILD_SA>` from accessing `SUPABASE_SECRET_KEY`.

### Step 5 — `[BLOCKED]` Verify Cloud Build Identity & Build/Push Container Image + Retention Policy
- **Preconditions:** Step 4 complete; `<CLOUD_BUILD_SA>`, submitter (`<ROUTINE_DEPLOY_OPERATOR>`), and Google-managed Cloud Build service agent (`service-323008723069@gcp-sa-cloudbuild.iam.gserviceaccount.com`) verified per Section 6 (`artifactregistry.writer`, `logging.logWriter`, `storage.objectViewer` / `objectCreator`, `cloudbuild.serviceAgent`).
- **Commands / Action:**
  ```bash
  # Check push, bucket, and ActAs permissions BEFORE building (Section 6)
  gcloud artifacts repositories get-iam-policy "<STAGING_AR_REPO>" --location="australia-southeast1" --project="storeside-staging-2026"
  gcloud iam service-accounts get-iam-policy "<CLOUD_BUILD_SA>" --project="storeside-staging-2026"

  # Build in Sydney and push shared API+Worker image from repo root using explicit user-managed <CLOUD_BUILD_SA>
  gcloud builds submit --project="storeside-staging-2026" \
    --region="australia-southeast1" \
    --service-account="projects/storeside-staging-2026/serviceAccounts/<CLOUD_BUILD_SA>" \
    --gcs-source-staging-dir="gs://<STAGING_BUILD_BUCKET>/source" \
    --tag="australia-southeast1-docker.pkg.dev/storeside-staging-2026/<STAGING_AR_REPO>/api-worker:<IMAGE_TAG>" \
    -f apps/api/Dockerfile .
  ```
  Configure Artifact Registry cleanup policy on `<STAGING_AR_REPO>` (`australia-southeast1`: delete untagged/old digests >7 days; keep latest 3 tagged digests) and 7-day object lifecycle deletion on `gs://<STAGING_BUILD_BUCKET>`.
- **Expected Output:** Clean Linux image pushed (`~641 MB` uncompressed / `~147 MB` compressed content) containing `dist/main.js` and `dist/worker.main.js`.
- **Verification:** `gcloud artifacts docker images describe "australia-southeast1-docker.pkg.dev/storeside-staging-2026/<STAGING_AR_REPO>/api-worker:<IMAGE_TAG>"` succeeds.
- **Rollback:** Delete image tag via `gcloud artifacts docker images delete ...`.
- **Cost / Security Impact:** `0.5 GB` free Artifact Registry quota per billing account (`$0.10/GB/mo` above); cleanup policy bounds ongoing image storage cost.

### Step 6 — `[BLOCKED]` Deploy Private Staging Worker (`<STAGING_WORKER_SERVICE>`)
- **Preconditions:** Steps 3, 4, 5 complete.
- **Commands / Action:**
  ```bash
  gcloud run deploy "<STAGING_WORKER_SERVICE>" \
    --project="storeside-staging-2026" --region="australia-southeast1" \
    --image="australia-southeast1-docker.pkg.dev/storeside-staging-2026/<STAGING_AR_REPO>/api-worker:<IMAGE_TAG>" \
    --command="node" --args="apps/api/dist/worker.main.js" \
    --no-allow-unauthenticated \
    --service-account="<WORKER_RUNTIME_SA>" \
    --min-instances=0 --max-instances=2 --concurrency=20 --memory=512Mi --cpu=1 \
    --set-secrets="DATABASE_URL=<STAGING_DB_SECRET>:latest" \
    --set-env-vars="NODE_ENV=production,SERVICE_ROLE=worker,TRUST_PROXY_HOPS=1,SWAGGER_ENABLED=false,LOG_LEVEL=info,BACKGROUND_QUEUE_PROVIDER=gcp_cloud_tasks,LOCAL_QUEUE_AUTO_RUN=false,WORKER_TASK_AUTH_MODE=gcp_oidc,RESERVATION_EXPIRY_ENABLED=false,REFUND_POLLER_ENABLED=false,GOOGLE_CLOUD_PROJECT_ID=storeside-staging-2026,GOOGLE_CLOUD_LOCATION=australia-southeast1,GOOGLE_CLOUD_TASKS_QUEUE=<STAGING_TASKS_QUEUE>,GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT=<TASKS_INVOKER_SA>,GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT=<SCHEDULER_INVOKER_SA>,WORKER_BASE_URL=https://<INITIAL_TARGET_WORKER_URL>,WORKER_OIDC_AUDIENCE=https://<INITIAL_TARGET_WORKER_URL>"

  STAGING_WORKER_URL="$(gcloud run services describe "<STAGING_WORKER_SERVICE>" --project="storeside-staging-2026" --region="australia-southeast1" --format='value(status.url)')"
  gcloud run services update "<STAGING_WORKER_SERVICE>" \
    --project="storeside-staging-2026" --region="australia-southeast1" \
    --update-env-vars="WORKER_BASE_URL=${STAGING_WORKER_URL},WORKER_OIDC_AUDIENCE=${STAGING_WORKER_URL}"
  ```
- **Expected Output:** Private Worker `Ready` at `${STAGING_WORKER_URL}`; logs show `[WorkerBootstrap] StoreSide private worker listening on port 8080`.
- **Verification:** Unauthenticated `curl -i "${STAGING_WORKER_URL}/api/v1/health/ready"` returns HTTP `401`/`403` from Cloud Run IAM.
- **Rollback:** `gcloud run services delete "<STAGING_WORKER_SERVICE>" ...` or traffic-shift to prior revision.
- **Cost / Security Impact:** Tier-2 `australia-southeast1` Cloud Run pricing applies; `--min-instances=0` reduces idle compute; `--no-allow-unauthenticated` closes public access.

### Step 7 — `[BLOCKED]` Create Cloud Tasks Queue & Resource-Level IAM + Cloud Tasks Service-Agent Bindings
- **Preconditions:** Step 4 & Step 6 complete; project number `323008723069` confirmed.
- **Commands / Action:**
  ```bash
  gcloud tasks queues create "<STAGING_TASKS_QUEUE>" \
    --project="storeside-staging-2026" --location="australia-southeast1" \
    --max-attempts=10 --min-backoff=5s --max-backoff=300s \
    --max-dispatches-per-second=10 --max-concurrent-dispatches=5

  # 1. Verify Google-managed Cloud Tasks service agent holds roles/cloudtasks.serviceAgent at project level
  gcloud projects get-iam-policy "storeside-staging-2026" \
    --flatten="bindings[].members" \
    --filter="bindings.members:service-323008723069@gcp-sa-cloudtasks.iam.gserviceaccount.com" \
    --format="table(bindings.role,bindings.members)"

  # 2. CRITICAL: Grant Cloud Tasks service agent roles/iam.serviceAccountUser ONLY on <TASKS_INVOKER_SA>
  gcloud iam service-accounts add-iam-policy-binding "<TASKS_INVOKER_SA>" \
    --project="storeside-staging-2026" \
    --member="serviceAccount:service-323008723069@gcp-sa-cloudtasks.iam.gserviceaccount.com" \
    --role="roles/iam.serviceAccountUser"

  # 3. Grant runtime SAs resource-level enqueue on <STAGING_TASKS_QUEUE> and ActAs on <TASKS_INVOKER_SA>
  gcloud tasks queues add-iam-policy-binding "<STAGING_TASKS_QUEUE>" \
    --project="storeside-staging-2026" --location="australia-southeast1" \
    --member="serviceAccount:<API_RUNTIME_SA>" --role="roles/cloudtasks.enqueuer"
  gcloud tasks queues add-iam-policy-binding "<STAGING_TASKS_QUEUE>" \
    --project="storeside-staging-2026" --location="australia-southeast1" \
    --member="serviceAccount:<WORKER_RUNTIME_SA>" --role="roles/cloudtasks.enqueuer"

  gcloud iam service-accounts add-iam-policy-binding "<TASKS_INVOKER_SA>" \
    --project="storeside-staging-2026" \
    --member="serviceAccount:<API_RUNTIME_SA>" --role="roles/iam.serviceAccountUser"
  gcloud iam service-accounts add-iam-policy-binding "<TASKS_INVOKER_SA>" \
    --project="storeside-staging-2026" \
    --member="serviceAccount:<WORKER_RUNTIME_SA>" --role="roles/iam.serviceAccountUser"

  # 4. Grant Worker invocation ONLY to <TASKS_INVOKER_SA>
  gcloud run services add-iam-policy-binding "<STAGING_WORKER_SERVICE>" \
    --project="storeside-staging-2026" --region="australia-southeast1" \
    --member="serviceAccount:<TASKS_INVOKER_SA>" --role="roles/run.invoker"
  ```
- **Expected Output:** Queue created in `australia-southeast1`; Cloud Tasks service agent has `roles/iam.serviceAccountUser` strictly on `<TASKS_INVOKER_SA>`; runtime SAs cannot invoke Worker directly.
- **Verification:** `gcloud iam service-accounts get-iam-policy "<TASKS_INVOKER_SA>" --project="storeside-staging-2026"` and `gcloud run services get-iam-policy "<STAGING_WORKER_SERVICE>" --region="australia-southeast1" --project="storeside-staging-2026"`.
- **Rollback:** Delete queue and remove resource IAM bindings.
- **Cost / Security Impact:** Bounded retries cap storm billing; strict ActAs scoping prevents privilege escalation.

### Step 8 — `[BLOCKED]` Verify Cloud Scheduler Service Agent & Create Scheduler Job
- **Preconditions:** Step 6 & Step 7 complete; `australia-southeast1` confirmed to support Cloud Scheduler (Section 3C); operator creating the job holds `roles/cloudscheduler.admin` + `roles/iam.serviceAccountUser` on `<SCHEDULER_INVOKER_SA>` (Section 5A).
- **Commands / Action:**
  ```bash
  # 1. Verify Google-managed Cloud Scheduler service agent holds roles/cloudscheduler.serviceAgent at project level
  gcloud projects get-iam-policy "storeside-staging-2026" \
    --flatten="bindings[].members" \
    --filter="bindings.members:service-323008723069@gcp-sa-cloudscheduler.iam.gserviceaccount.com" \
    --format="table(bindings.role,bindings.members)"

  # 2. Grant Worker invocation ONLY to customer-managed <SCHEDULER_INVOKER_SA> (NOT to Google-managed service agent)
  gcloud run services add-iam-policy-binding "<STAGING_WORKER_SERVICE>" \
    --project="storeside-staging-2026" --region="australia-southeast1" \
    --member="serviceAccount:<SCHEDULER_INVOKER_SA>" --role="roles/run.invoker"

  # 3. Create single combined maintenance job in Sydney (Scheduler service agent mints OIDC token on behalf of <SCHEDULER_INVOKER_SA>)
  gcloud scheduler jobs create http "<STAGING_SCHEDULER_JOB>" \
    --project="storeside-staging-2026" --location="australia-southeast1" \
    --schedule="*/5 * * * *" \
    --uri="${STAGING_WORKER_URL}/api/v1/internal/worker/maintenance" \
    --http-method=POST \
    --oidc-service-account-email="<SCHEDULER_INVOKER_SA>" \
    --oidc-token-audience="${STAGING_WORKER_URL}"
  ```
- **Expected Output:** Scheduler in `australia-southeast1` triggers Worker `/maintenance` cleanly every 5 minutes using `<SCHEDULER_INVOKER_SA>` OIDC JWT.
- **Verification:** `gcloud scheduler jobs run "<STAGING_SCHEDULER_JOB>" --location="australia-southeast1" --project="storeside-staging-2026"` -> HTTP `200` in Worker logs.
- **Rollback:** `gcloud scheduler jobs pause ...` or `delete`.
- **Cost / Security Impact:** Keeps billing-account Scheduler jobs within 3 free jobs (if Prod + Staging <= 3; `$0.10/job/mo` above 3); Google service agent lacks Worker `run.invoker`.

### Step 9 — `[BLOCKED]` Deploy Public Staging API (`<STAGING_API_SERVICE>`) & Verify Exact CORS
- **Preconditions:** Steps 3–7 complete; deterministic `https://<STAGING_FRONTEND_ORIGIN>` confirmed.
- **Commands / Action:**
  ```bash
  gcloud run deploy "<STAGING_API_SERVICE>" \
    --project="storeside-staging-2026" --region="australia-southeast1" \
    --image="australia-southeast1-docker.pkg.dev/storeside-staging-2026/<STAGING_AR_REPO>/api-worker:<IMAGE_TAG>" \
    --allow-unauthenticated \
    --service-account="<API_RUNTIME_SA>" \
    --min-instances=0 --max-instances=2 --concurrency=80 --memory=512Mi --cpu=1 \
    --set-secrets="DATABASE_URL=<STAGING_DB_SECRET>:latest,SUPABASE_SECRET_KEY=<STAGING_SUPA_SECRET_KEY>:latest" \
    --set-env-vars="NODE_ENV=production,SERVICE_ROLE=api,TRUST_PROXY_HOPS=1,CORS_ORIGINS=https://<STAGING_FRONTEND_ORIGIN>,SWAGGER_ENABLED=false,LOG_LEVEL=info,SUPABASE_URL=https://<STAGING_SUPABASE_REF>.supabase.co,SUPABASE_PUBLISHABLE_KEY=<STAGING_PUBLISHABLE_KEY>,SUPABASE_JWKS_URL=https://<STAGING_SUPABASE_REF>.supabase.co/auth/v1/.well-known/jwks.json,SUPABASE_STORAGE_BUCKET_MEDIA=product-media,BACKGROUND_QUEUE_PROVIDER=gcp_cloud_tasks,LOCAL_QUEUE_AUTO_RUN=false,WORKER_TASK_AUTH_MODE=gcp_oidc,DEMO_REFUND_DELAY_MS=8000,REFUND_POLLER_ENABLED=false,RESERVATION_EXPIRY_ENABLED=false,GOOGLE_CLOUD_PROJECT_ID=storeside-staging-2026,GOOGLE_CLOUD_LOCATION=australia-southeast1,GOOGLE_CLOUD_TASKS_QUEUE=<STAGING_TASKS_QUEUE>,WORKER_BASE_URL=${STAGING_WORKER_URL},WORKER_OIDC_AUDIENCE=${STAGING_WORKER_URL},GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT=<TASKS_INVOKER_SA>"
  ```
- **Expected Output:** Staging API starts in `australia-southeast1` at `https://<STAGING_API_HOST>` (`/api/v1`); Worker endpoints return `404`.
- **Verification:** `curl -s "https://<STAGING_API_HOST>/api/v1/health/ready"` (`200`, `database: "up"`), `POST /api/v1/internal/worker/maintenance` (`404`), and CORS preflight tests (Section 10).
- **Rollback:** Route traffic back to previous revision or `gcloud run services delete "<STAGING_API_SERVICE>" ...`.
- **Cost / Security Impact:** Tier-2 `australia-southeast1` Cloud Run pricing applies; `--max-instances=2` bounds rate-limit amplification & unexpected scaling bills; `TRUST_PROXY_HOPS=1` blocks XFF spoofing; exact `CORS_ORIGINS` rejects unknown origins.

### Step 10 — `[BLOCKED]` Revoke Temporary Setup Roles, Verify Effective IAM, & Configure Vercel Preview Env Vars
- **Preconditions:** Steps 4–9 complete (once NO-BILLING gate is lifted).
- **Commands / Action:**
  1. Remove all temporary initial-provisioning roles (`serviceUsageAdmin`, `serviceAccountAdmin`, `securityAdmin`, `projectIamAdmin`, `secretmanager.admin`, `artifactregistry.admin`, `cloudtasks.admin`, `cloudscheduler.admin`, `run.admin`, `storage.admin`) from `<INIT_PROVISIONING_OPERATOR>` and downgrade ongoing deployers to `<ROUTINE_DEPLOY_OPERATOR>` least-privilege roles per Section 5B.
  2. Run **effective allow + ancestor allow/deny IAM verification** (`gcloud beta projects get-ancestors-iam-policy "storeside-staging-2026" --include-deny --format=json`, `gcloud asset get-effective-iam-policy`, `gcloud asset analyze-iam-policy`, and `gcloud asset search-all-iam-policies`) confirming no inherited `allUsers`, `editor`, `owner`, or operator roles grant Worker invocation or runtime elevation—noting that Cloud Asset Inventory effective-policy commands cover allow policies only (Section 10B).
  3. In Vercel Project Settings -> **Preview** scope, set `NEXT_PUBLIC_API_URL=https://<STAGING_API_HOST>/api/v1`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`, and verify `BACKEND_API_ORIGIN` is **unset**.
- **Expected Output:** Setup privileges removed; effective IAM checks clean; Vercel Preview strictly bound to Staging API & Staging Supabase (`ap-southeast-2`).
- **Verification:** `vercel env ls preview` plus Section 5B and Section 10B effective-IAM checks.
- **Rollback:** Restore prior Preview env vars and redeploy.
- **Cost / Security Impact:** Eliminates lingering broad IAM rights (direct or inherited) and ensures preview JS bundles never embed production hosts/keys.

### Step 11 — `[BLOCKED ON HOSTED API]` Deploy Staging Frontend & Bootstrap First Staging Admin (With Controlled Recovery)
- **Preconditions:** Steps 2, 3, 9, 10 complete (non-billing local frontend + local API/Worker verification remains available without Step 9).
- **Commands / Action:** Trigger Vercel Preview deploy on staging branch -> register & sign in `<STAGING_ADMIN_EMAIL>` at `https://<STAGING_FRONTEND_ORIGIN>/register` -> execute ephemeral `admin:bootstrap` CLI (Section 7B).
- **Expected Output:** `<STAGING_ADMIN_EMAIL>` promoted to `super_admin` with immutable `platform.admin.bootstrapped` audit row.
- **Verification:** Sign into `/admin` as `<STAGING_ADMIN_EMAIL>` (`200`), verify non-admin staging user gets `403`.
- **Rollback:** Follow **Section 7B** (**Path 1** supported API workflow whenever an active `super_admin` can act; **Path 2** break-glass atomic promotion + API demotion only when sole `super_admin` is inaccessible, preserving `public.audit_logs` immutability).
- **Cost / Security Impact:** Zero impact on production; preserves complete audit trail.

### Step 12 — `[BLOCKED ON GCP PROVISIONING]` Execute Final Acceptance & IAM Security Matrix
- **Preconditions:** Steps 1–11 complete.
- **Commands / Action:** Execute all functional and IAM/security checks in **Section 10**. (Local Docker + Postgres unit/integration equivalents remain runnable at `$0`.)
- **Expected Output:** Every functional, OIDC, IAM negative-isolation, CORS, and rate-limit test passes cleanly.
- **Verification:** Archive non-secret logs and `x-request-id` traces.
- **Rollback:** Pause `<STAGING_SCHEDULER_JOB>` & `<STAGING_TASKS_QUEUE>`, or roll back Cloud Run / Vercel revisions.
- **Cost / Security Impact:** Validates all security boundaries before promoting changes toward production.

---

## 10. Final Verification & Acceptance Test Matrix

### Part A — Functional & Direct-Routing End-to-End Matrix

| # | Area | Verification Case | Mode | Expected Pass Criteria |
|---|---|---|---|---|
| 1 | Auth & SSR Cookies | Sign up -> sign in -> `POST /api/v1/auth/sync` -> reload page | **Manual Browser** | Vercel SSR cookies persist; `GET /auth/me` calls Staging Cloud Run API directly with `Authorization: Bearer ...`, zero cookies sent to Cloud Run. |
| 2 | Password Recovery | Forgot password -> open `/reset-password?code=...` -> set password | **Manual Browser** | Redirects strictly to staging Vercel origin; password updates and login succeeds. |
| 3 | Store & Staff | Create store -> Starter plan auto-assigned -> invite & accept staff | **Manual Browser** | `owner` membership + Starter subscription created cleanly. |
| 4 | Catalog & Signed Upload | Create product & variant -> upload JPEG/PNG/WebP (`<= 5 MB`) | **Manual Browser** | `signing`/`registering` hit Staging API (`201`); binary upload hits Staging `product-media` bucket directly; image renders. |
| 5 | Storefront Browsing | Browse `/`, `/products`, `/products/[slug]`, `/stores/[handle]` | **Manual Browser** | Storefront reads target `https://<STAGING_API_HOST>/api/v1/...` directly. |
| 6 | Cart & Checkout | Guest cart -> login -> `/cart/merge` -> `/checkout` preview & submit | **Manual Browser** | Atomic stock reservation & demo payment work end-to-end. |
| 7 | +8s Demo Refund | Cancel paid order -> wait ~10s -> reload order & check Worker logs | **Manual Browser + Logs** | Order transitions `cancelled` -> `refunded` via Cloud Tasks -> Worker `/refunds/process` (`200`). |
| 8 | Seller Order Ops | Update fulfillment status (`packed` / `shipped` / `delivered`) | **Manual Browser** | Status history & audit log recorded; non-member blocked (`403`). |
| 9 | Admin & Audit IP | Bootstrapped staging `super_admin` opens `/admin/*` | **Manual Browser** | Audit log `ipAddress` captures true client IP (`TRUST_PROXY_HOPS=1`); regular user blocked (`403`). |
| 10 | Reservation Expiry | Let test reservation TTL expire -> run Scheduler `/maintenance` | **CLI / Infra** | Overdue reservation marked `expired`, inventory restored cleanly. |
| 11 | Outbox Reconciliation | Simulate failed dispatch / delayed row -> trigger Scheduler `/maintenance` | **CLI / Infra** | `OutboxReconciliationService` settles refund idempotently (`processedAt` set). |
| 12 | CORS Allow / Deny | `OPTIONS` & `GET` from staging origin vs `https://evil.example` vs random `*.vercel.app` | **Automated CLI (`curl`)** | Exact staging origin gets `204` + `Max-Age: 86400` + `ACAO` (no `ACAC`); disallowed origins receive no `ACAO`. |
| 13 | Cloud Run Rate Limit | Send 21 `POST /checkout` calls rotating leftmost XFF vs 2nd client IP | **Automated Script / `curl`** | Client 1 hits `429 TOO_MANY_REQUESTS` at #21; Client 2 retains full `20` quota. |
| 14 | Mobile UI & Logs | Check `375px`/`768px` layout + trigger `400` & match `x-request-id` in Cloud Run logs | **Manual Browser + Logs** | Clean responsive UI and correlated structured logs without secrets/JWTs. |

### Part B — Effective IAM, Service-Agent, & Least-Privilege Security Verification Matrix

> **Why Combined Ancestor + Effective Allow + Live Probe Checks Are Required:** Service-level `get-iam-policy` inspects only direct bindings on a resource and misses roles inherited from project, folder, or organization policies (`roles/owner`, `roles/editor`, inherited `roles/run.invoker`, or project-wide `allUsers`). `gcloud beta projects get-ancestors-iam-policy storeside-staging-2026 --include-deny --format=json` inspects project and parent ancestor allow **and deny** policies (note: Phase 7.0 confirmed `storeside-staging-2026` currently has no parent folder/org and `beta` is not installed locally), while Cloud Asset Inventory commands (`get-effective-iam-policy`, `analyze-iam-policy`, `search-all-iam-policies`) evaluate **effective allow policies only**—they **do not** evaluate IAM Deny policies or Principal Access Boundary (PAB) policies and are **not** a complete authorization proof on their own. Always combine ancestor inspection, Cloud Asset Inventory effective allow checks, and live HTTP/OIDC probes (`S4`–`S8`).

| # | Security Verification Check | Verification Method / Command *(Direct + Ancestor Allow/Deny + CAI Effective Allow + Live Probes)* | Expected Pass Criteria |
|---|---|---|---|
| S1 | **Cloud Tasks service-agent project role** | Direct project policy: `gcloud projects get-iam-policy "storeside-staging-2026" --flatten="bindings[].members" --filter="bindings.members:service-323008723069@gcp-sa-cloudtasks.iam.gserviceaccount.com"`<br>Ancestor allow/deny: `gcloud beta projects get-ancestors-iam-policy "storeside-staging-2026" --include-deny --format=json` | Holds `roles/cloudtasks.serviceAgent` on `storeside-staging-2026`; zero broad access to app secrets, DB, or Worker `run.invoker`. |
| S2 | **Cloud Tasks service-agent access to `<TASKS_INVOKER_SA>`** | Direct + CAI effective allow: `gcloud iam service-accounts get-iam-policy "<TASKS_INVOKER_SA>" --project="storeside-staging-2026"`<br>`gcloud asset get-effective-iam-policy --scope="projects/storeside-staging-2026" --names="//iam.googleapis.com/projects/storeside-staging-2026/serviceAccounts/<TASKS_INVOKER_SA>"` | `service-323008723069@gcp-sa-cloudtasks.iam.gserviceaccount.com` holds `roles/iam.serviceAccountUser` **only** on `<TASKS_INVOKER_SA>`. |
| S3 | **Cloud Scheduler service-agent project role** | Direct project policy: `gcloud projects get-iam-policy "storeside-staging-2026" --flatten="bindings[].members" --filter="bindings.members:service-323008723069@gcp-sa-cloudscheduler.iam.gserviceaccount.com"`<br>Check Worker effective allow policy (see `S4`) | Holds `roles/cloudscheduler.serviceAgent` on `storeside-staging-2026` (and does **not** hold direct or inherited `roles/run.invoker` on Worker). |
| S4 | **Effective Worker invoker allow set & ancestor guardrails** | Direct: `gcloud run services get-iam-policy "<STAGING_WORKER_SERVICE>" --region="australia-southeast1" --project="storeside-staging-2026"`<br>Effective allow: `gcloud asset get-effective-iam-policy --scope="projects/storeside-staging-2026" --names="//run.googleapis.com/projects/storeside-staging-2026/locations/australia-southeast1/services/<STAGING_WORKER_SERVICE>"`<br>Permission analysis: `gcloud asset analyze-iam-policy --scope="projects/storeside-staging-2026" --full-resource-name="//run.googleapis.com/projects/storeside-staging-2026/locations/australia-southeast1/services/<STAGING_WORKER_SERVICE>" --permissions="run.routes.invoke"`<br>Ancestor allow+deny: `gcloud beta projects get-ancestors-iam-policy "storeside-staging-2026" --include-deny --format=json`<br>Unauthenticated probe: `curl -i -X POST "${STAGING_WORKER_URL}/api/v1/internal/worker/maintenance"` | Effective allow invokers resolve to `<SCHEDULER_INVOKER_SA>` and `<TASKS_INVOKER_SA>` **only**; zero `allUsers` / `allAuthenticatedUsers` / runtime SAs; unauthenticated HTTP probe returns `401` / `403`. *(Note: CAI results cover allow policies only, confirmed live by probe.)* |
| S5 | **`<API_RUNTIME_SA>` cannot invoke Worker (effective allow + live)** | Effective allow: verify `get-effective-iam-policy` and `analyze-iam-policy` in `S4` show zero paths for `<API_RUNTIME_SA>`.<br>Live diagnostic probe *(temporary audited test only)*: `curl -i -X POST "${STAGING_WORKER_URL}/api/v1/internal/worker/maintenance" -H "Authorization: Bearer $(gcloud auth print-identity-token --impersonate-service-account=<API_RUNTIME_SA>)"` | Zero direct or inherited `run.invoker` allow path; Cloud Run enforces **`403 Forbidden`** at runtime. |
| S6 | **`<WORKER_RUNTIME_SA>` cannot invoke Worker (effective allow + live)** | Same `get-effective-iam-policy` / `analyze-iam-policy` absence check + impersonated identity-token probe using `<WORKER_RUNTIME_SA>` | Zero direct or inherited `run.invoker` allow path; Cloud Run enforces **`403 Forbidden`** at runtime. |
| S7 | **`<TASKS_INVOKER_SA>` rejected on Scheduler-only routes** | Send valid OIDC token for `<TASKS_INVOKER_SA>` (`aud=${STAGING_WORKER_URL}`) to `POST .../worker/maintenance`, `/reservations/expire`, `/outbox/reconcile` | IAM admits invoker -> `WorkerOidcGuard` rejects with HTTP **`403 FORBIDDEN`**. |
| S8 | **`<SCHEDULER_INVOKER_SA>` rejected on refund-only route** | Send valid OIDC token for `<SCHEDULER_INVOKER_SA>` (`aud=${STAGING_WORKER_URL}`) to `POST .../worker/refunds/process` | IAM admits invoker -> `WorkerOidcGuard` rejects with HTTP **`403 FORBIDDEN`**. |
| S9 | **Zero direct or ancestor-inherited operator allow roles on runtime SAs** | Ancestor allow/deny: `gcloud beta projects get-ancestors-iam-policy "storeside-staging-2026" --include-deny --format=json`<br>CAI policy search: `gcloud asset search-all-iam-policies --scope="projects/storeside-staging-2026" --query="policy:(<API_RUNTIME_SA> OR <WORKER_RUNTIME_SA> OR <TASKS_INVOKER_SA> OR <SCHEDULER_INVOKER_SA>)"`<br>CAI effective allow on targets: `gcloud asset get-effective-iam-policy --scope="projects/storeside-staging-2026" --names="//iam.googleapis.com/projects/storeside-staging-2026/serviceAccounts/<TASKS_INVOKER_SA>,//iam.googleapis.com/projects/storeside-staging-2026/serviceAccounts/<SCHEDULER_INVOKER_SA>,//artifactregistry.googleapis.com/projects/storeside-staging-2026/locations/australia-southeast1/repositories/<STAGING_AR_REPO>"` | Neither runtime nor invoker SAs hold direct or ancestor-inherited allow bindings for `owner`, `editor`, `run.admin`, `run.developer`, `serviceAccountAdmin`, `secretmanager.admin`, `cloudtasks.admin`, `cloudscheduler.admin`, `securityAdmin`, or `serviceUsageAdmin`. |
| S10 | **`<CLOUD_BUILD_SA>` & `<INIT_PROVISIONING_OPERATOR>` cleanup** | `gcloud asset get-effective-iam-policy --scope="projects/storeside-staging-2026" --names="//artifactregistry.googleapis.com/projects/storeside-staging-2026/locations/australia-southeast1/repositories/<STAGING_AR_REPO>,//iam.googleapis.com/projects/storeside-staging-2026/serviceAccounts/<CLOUD_BUILD_SA>"`<br>`gcloud asset search-all-iam-policies --scope="projects/storeside-staging-2026" --query="policy:<INIT_PROVISIONING_OPERATOR>"`<br>`gcloud projects get-iam-policy "storeside-staging-2026" --flatten="bindings[].members" --filter="bindings.members:service-323008723069@gcp-sa-cloudbuild.iam.gserviceaccount.com"` | `<CLOUD_BUILD_SA>` holds only `logging.logWriter` (project), `artifactregistry.writer` (`<STAGING_AR_REPO>`), and `storage.objectViewer` (`gs://<STAGING_BUILD_BUCKET>`); Cloud Build SA holds `roles/cloudbuild.serviceAgent` (providing `getAccessToken` for same-project `<CLOUD_BUILD_SA>`); zero temporary setup roles remain on `<INIT_PROVISIONING_OPERATOR>`. |

---

## 11. Conditional Cost Estimates, No-Billing Policy, & Billing Risks

> [!IMPORTANT]
> **NO-BILLING POLICY ACTIVE:** `storeside-staging-2026` currently has **no billing account linked**, and GCP staging provisioning (Steps 4–10) is **blocked** under the user's standing NO-BILLING instruction. The table below is strictly an informational estimate **if** billing is ever explicitly approved later—**free-tier usage is never a guarantee of zero charges** once billing is attached (overages, Tier-2 region compute rates in `australia-southeast1`, egress, commercial Pro tiers, or shared billing-account limits can trigger charges).

> **Important Disclaimer:** Estimates below are **conditional ranges** if provisioning is later authorized. `australia-southeast1` (Sydney) is a **Cloud Run Tier-2** pricing region. Final monthly spend depends on whether Production shares the same GCP Billing Account (Google Cloud free tiers apply once per billing account, not per project), actual traffic/egress volume, build frequency, and Vercel/Supabase plan choices.

| Service | Free-Tier Allowance (Conditional) | Low-Usage Reference Estimate *(if billing later approved; isolated free tier, `australia-southeast1`)* | Conservative Staging Estimate *(commercial Vercel Pro + Supabase Pro + Tier-2 Sydney / active QA)* | Primary Billing Drivers |
|---|---|---|---|---|
| **Vercel** | **Hobby:** $0 platform fee *(personal/non-commercial ONLY)* | **$0/mo** *(Hobby non-commercial eval only)* | **$20/mo** per Pro seat *(+ overages if exceeding limits)* | **Commercial SaaS requires Vercel Pro ($20/seat/mo).** |
| **Cloud Run (API + Worker, `australia-southeast1`)** | 180k vCPU-s, 360k GiB-s, 2M reqs/mo *(billing-account-wide; requires billing linked)* | **~$0.00–$2.50/mo** | **~$7.00–$20.00/mo** | **Tier-2 `australia-southeast1`** compute rates, request concurrency/duration, DB & external egress, shared billing-account free-tier consumption. |
| **Cloud Tasks** | 1M operations/mo per billing account *(requires billing linked)*; $0.40/1M ops above | **~$0.00/mo** | **~$0.00–$0.50/mo** | Task count + retries (`max-attempts=10` bounds retry cost). |
| **Cloud Scheduler** | **3 jobs/mo free per billing account** *(requires billing linked)*; $0.10/job/mo beyond 3 | **~$0.00/mo** | **~$0.00–$0.20/mo** | Total jobs across billing account (>3 billed at $0.10/job/mo). |
| **Artifact Registry & Cloud Build** | AR: 0.5 GB/mo free ($0.10/GB/mo above); Build: 120 free min/day *(requires billing linked)* | **~$0.00–$0.20/mo** | **~$0.25–$1.50/mo** | Retained `~641 MB` disk / `~147 MB` compressed images (>3 digests exceed 0.5 GB free tier) + GCS Sydney build staging bucket. |
| **Cloud Logging & Secret Manager** | Logging: 50 GiB/mo free; Secret Manager: 6 active version replicas + 10k accesses/mo free | **~$0.00–$0.25/mo** | **~$0.75–$4.00/mo** | Active secret versions across billing account ($0.06/version/mo) + `debug` logging bursts. |
| **Supabase (`ap-southeast-2`)** | **Free:** 2 active projects/org ($0; sleeps after 7d idle, no daily backups) | **$0.00/mo** | **$25.00/mo** *(Staging Pro)* | 2-project org cap, 500 MB DB / 1 GB Storage (Free), always-on + daily backups (Pro). |
| **Estimated Monthly Total** | *(Subject to billing approval, region tier, traffic, & tax/FX)* | **Blocked (`$0` unlinked)** / ~$0–$3/mo if approved | **~$53–$71+ / mo** *(commercial Pro + Supabase Pro + Tier-2 GCP overhead, excl. tax/FX)* | Commercial Vercel Pro + Supabase Pro + Tier-2 compute drive >80% of conservative baseline cost. |

### Artifact Registry & Billing Controls

1. **Artifact Registry & Cloud Build Cleanup:** Attach a cleanup policy on `<STAGING_AR_REPO>` (`australia-southeast1`) keeping only the latest `3` tagged `api-worker` digests and deleting untagged/older digests after `7` days; add a 7-day lifecycle deletion rule on `gs://<STAGING_BUILD_BUCKET>`.
2. **Billing Guardrails:** Do **not** link billing while NO-BILLING remains active. If billing is later approved, configure GCP Billing Budget Alerts (`$2`, `$5`, `$15`), maintain `--min-instances=0 --max-instances=2`, keep `LOG_LEVEL=info` outside brief debug sessions, and pause `<STAGING_SCHEDULER_JOB>` when staging is idle across weeks.

---

## 12. Rollback Overview

1. **Frontend Routing Rollback:** Set `BACKEND_API_ORIGIN=https://<STAGING_API_HOST>` and unset `NEXT_PUBLIC_API_URL` in Vercel Preview, then redeploy Preview (`TRUST_PROXY_HOPS` caveats documented in [VERCEL_DEPLOYMENT.md](./VERCEL_DEPLOYMENT.md#L46-L48)).
2. **Backend Service Rollback:** Shift 100% traffic to prior healthy Cloud Run revision (`gcloud run services update-traffic ... --to-revisions=<PREV_REV>=100`).
3. **Background Queue/Scheduler Pause:** Pause `<STAGING_SCHEDULER_JOB>` and `<STAGING_TASKS_QUEUE>` without losing durable `public.outbox_events` rows (`processed_at IS NULL`).

---

## 13. Current Decisions & Remaining Owner Approvals

### Confirmed Decisions (Locked as of Phase 7.0 Preflight)
1. **GCP Project & Identity:** `storeside-staging-2026` (Project Number `323008723069`, Google Account `sivakumarelango10@gmail.com` holding `roles/owner`; standalone project with no parent folder/org).
2. **Billing Policy:** **NOT LINKED — NO-BILLING STANDING INSTRUCTION.** Cloud provisioning remains blocked unless the user explicitly approves linking billing.
3. **Aligned Sydney Regions:** Supabase **`ap-southeast-2`** (Sydney) <-> Google Cloud **`australia-southeast1`** (Sydney; Cloud Run Tier-2 region).

### Remaining Approvals Required Before Provisioning
1. **Explicit NO-BILLING Override (Hard Gate):** Explicit written approval from the user before linking a billing account to `storeside-staging-2026`, enabling billing-required APIs, or starting Vercel Pro / Supabase Pro subscriptions.
2. **Cloud Build Execution Identity (`<CLOUD_BUILD_SA>`) & Resource Naming:** Confirm `<CLOUD_BUILD_SA>`, `<STAGING_AR_REPO>`, `<STAGING_BUILD_BUCKET>`, `<STAGING_API_SERVICE>`, `<STAGING_WORKER_SERVICE>`, `<STAGING_TASKS_QUEUE>`, `<STAGING_SCHEDULER_JOB>`, and the 4 runtime/invoker SA emails prior to Step 4 (once billing is approved).
3. **Vercel Plan & Deterministic Staging Origin:** Confirm personal/non-commercial evaluation vs. Vercel Pro, and specify exact `https://<STAGING_FRONTEND_ORIGIN>`.
4. **Supabase Staging Tier & Admin Test Identity:** Confirm Free slot #2 (non-commercial) vs. Staging Pro ($25/mo) in `ap-southeast-2`, plus `<STAGING_ADMIN_EMAIL>` for Step 11 bootstrap.
5. **Local `gcloud beta` Component (Optional):** If full ancestor allow/deny inspection (`gcloud beta projects get-ancestors-iam-policy --include-deny`) is required later, install the `beta` component via an Administrator Google Cloud SDK Shell.
