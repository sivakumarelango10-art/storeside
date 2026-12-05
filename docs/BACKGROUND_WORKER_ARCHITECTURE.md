# StoreSide External Background Worker Architecture

## 1. Architecture Overview

StoreSide separates user-facing traffic from asynchronous and periodic background jobs so `apps/web` can run on **Vercel Hobby** while the backend API and background jobs run cleanly on **Google Cloud Run**, **Google Cloud Tasks**, and **Google Cloud Scheduler**.

```mermaid
flowchart LR
    Browser["Browser / Next.js (Vercel Hobby)"] -->|"Direct HTTPS + Bearer JWT\nNEXT_PUBLIC_API_URL"| API["Public Cloud Run API\n(apps/api/dist/main.js)\nTRUST_PROXY_HOPS=1"]
    API -->|"1. Atomic TX:\norder cancel + refund pending +\noutbox_events (pending_dispatch)"| DB[("Supabase PostgreSQL")]
    API -->|"2. Post-commit delayed task\nscheduleTime = processAfter (+8s)\ndeterministic task ID: demo-refund-<id>\nOIDC token config"| CT["Google Cloud Tasks\n(storeside-refund-queue)"]
    CT -->|"3. POST /api/v1/internal/worker/refunds/process\nGoogle OIDC Bearer token\n+ Cloud Run IAM invoker"| Worker["Private Cloud Run Worker\n(apps/api/dist/worker.main.js)\n--no-allow-unauthenticated"]
    CS["Google Cloud Scheduler"] -->|"4. Periodic trigger (every 1-5m)\nPOST /api/v1/internal/worker/maintenance\nGoogle OIDC Bearer token\n+ Cloud Run IAM invoker"| Worker
    Worker -->|"5. FOR UPDATE SKIP LOCKED\nComplete refund / Expire reservations /\nReconcile failed/stale outbox events"| DB
```

### Shared Codebase & Entrypoints (`apps/api`)

Both the public API and private worker live cleanly in the existing NestJS workspace `apps/api` and compile into `apps/api/dist/` with a single `nest build`:

- **Public API entrypoint:** `apps/api/src/main.ts` -> `apps/api/dist/main.js` (`AppModule`)
  - Mounts customer, seller, catalog, cart, checkout, orders, admin, and health routes.
  - Does **not** expose `/api/v1/internal/worker/*` routes in production or OpenAPI.
- **Private Worker entrypoint:** `apps/api/src/worker.main.ts` -> `apps/api/dist/worker.main.js` (`WorkerAppModule`)
  - Mounts **only** `/api/v1/health`, `/api/v1/health/ready`, and `/api/v1/internal/worker/*`.
  - Shares `PrismaModule`, `AuditModule`, `PaymentsModule` (`RefundProcessorService`), `InventoryModule` (`ReservationExpiryScheduler`), and `BackgroundQueueModule` without code duplication or circular dependencies.
- **Workspace scripts (`apps/api/package.json`):**
  - `pnpm --filter @storeside/api run build` builds both entrypoints cleanly.
  - `pnpm --filter @storeside/api run start:prod` launches API (`node dist/main`).
  - `pnpm --filter @storeside/api run start:worker:prod` launches Worker (`node dist/worker.main`).

---

## 2. Asynchronous & Periodic Workflows

### A. Delayed Demo Refund Flow (+8 Seconds)

1. Customer (`POST /api/v1/orders/:orderId/cancel`) or seller (`PATCH /api/v1/stores/:storeId/orders/:orderId/status` / `POST .../cancel`) cancels an eligible paid order via `OrdersService.cancelOrderInternal`.
2. Inside one `PrismaService.$transaction`:
   - Order status claims cancellation atomically and restores variant inventory `onHand`.
   - `PaymentGatewayProvider.initiateRefund` creates a `refunds` row with status `pending`.
   - `tx.outboxEvent.create` inserts a durable outbox row (`aggregateType: 'refund'`, `eventType: 'demo.refund.complete'`, `processedAt: null`) with `payload.processAfter = now + DEMO_REFUND_DELAY_MS` (default `8000` ms) and `payload.dispatch.status = 'pending_dispatch'`.
3. **Post-commit dispatch:** Immediately *after* `$transaction` resolves cleanly:
   - `BackgroundQueueService.dispatchDemoRefundAfterCommit` calls `BackgroundQueueProvider.enqueueDemoRefundTask`.
   - In production (`BACKGROUND_QUEUE_PROVIDER=gcp_cloud_tasks`), Cloud Tasks creates a task with:
     - **Deterministic task name:** `projects/<project>/locations/<location>/queues/<queue>/tasks/demo-refund-<outboxEventId>`
     - **Schedule time:** `processAfter`
     - **Minimal payload:** `{ "outboxEventId": "<uuid>", "eventType": "demo.refund.complete" }` (contains zero customer PII, payment fields, or secrets)
     - **OIDC auth:** `oidcToken: { serviceAccountEmail: GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT, audience: WORKER_OIDC_AUDIENCE }`
   - On success (or HTTP `409 ALREADY_EXISTS` deduplication), `payload.dispatch` updates to `dispatched` only `WHERE processed_at IS NULL`.
   - On enqueue failure, `payload.dispatch` updates to `dispatch_failed` with a sanitized error string. The committed cancellation and pending refund are **never** rolled back.
4. **Worker execution (`POST /api/v1/internal/worker/refunds/process`):**
   - `RefundProcessorService.processOutboxEventById` reloads the outbox event from PostgreSQL (authoritative source of truth).
   - If `processedAt !== null` -> returns `{ outcome: 'already_processed' }` with HTTP `200 OK` (idempotent duplicate-delivery protection).
   - If `now < payload.processAfter` -> does **not** complete early; responds HTTP `503 Service Unavailable` with `Retry-After` so Cloud Tasks retries after the eligibility timestamp without marking the task failed in DB.
   - Otherwise enters `$transaction`, locks row via `SELECT id FROM public.outbox_events WHERE id = $1::uuid AND processed_at IS NULL FOR UPDATE SKIP LOCKED`, claims `tx.refund.updateMany({ where: { id, status: 'pending' } })`, transitions `payment -> refunded`, `order -> refunded`, appends `orderStatusHistory`, `paymentEvent`, `auditLog`, and sets `outbox_events.processed_at = now`.

### B. Outbox Schema & Recovery Strategy (No Migration Required)

Existing `public.outbox_events` (migration `202612020009_audit_notifications_and_outbox.sql`) and `outbox_events_unprocessed_idx ON public.outbox_events (created_at) WHERE processed_at IS NULL` already provide everything required for durable recovery:
- `id` provides an immutable UUID for deterministic Cloud Tasks task names (`demo-refund-<id>`).
- `processed_at IS NULL` partial index bounds reconciliation scans strictly to active/unprocessed rows.
- `payload` JSONB stores authoritative `processAfter` and `dispatch` state (`status`, `taskName`, `dispatchedAt`, `attempts`, `lastError`) while `attempts` and `last_error` track worker execution retries.
- Conditional updates (`WHERE processed_at IS NULL`) prevent dispatch status updates from clobbering concurrent completions.
- Result: **Zero schema drift** against hosted Supabase (migrations `0001..0013` remain unchanged and unapplied).

### C. Periodic Reservation Expiry & Outbox Reconciliation

Google Cloud Scheduler triggers the private worker (`@WorkerCaller('cloud_scheduler')`):
- `POST /api/v1/internal/worker/maintenance` (recommended single job staying well within Cloud Scheduler's 3 free jobs/month quota):
  1. `ReservationExpiryScheduler.runSweep()` expires active `stock_reservation_groups` past `expires_at` using `FOR UPDATE SKIP LOCKED` batches (`RESERVATION_EXPIRY_BATCH_SIZE`, `RESERVATION_EXPIRY_MAX_BATCHES_PER_RUN`).
  2. `OutboxReconciliationService.reconcilePendingOutbox()` recovers pending `outbox_events` (`OUTBOX_RECONCILE_BATCH_SIZE` bounded):
     - **Within-window `pending_dispatch` / `dispatch_failed` (`processAfter > now`):** re-enqueues to Cloud Tasks with deterministic ID `demo-refund-<id>`.
     - **Overdue `pending_dispatch` / `dispatch_failed` (`processAfter <= now`):** executes refund completion immediately via `RefundProcessorService.processOutboxEventById`.
     - **Stale `dispatched` events (`now - max(processAfter, dispatchedAt) >= OUTBOX_STALE_DISPATCH_GRACE_MS`):** recovers lost/retry-exhausted Cloud Tasks by processing directly via `processOutboxEventById`.
- Standalone scheduler endpoints (`POST /api/v1/internal/worker/reservations/expire` and `POST /api/v1/internal/worker/outbox/reconcile`) are also exposed if operators prefer separate cadences (e.g., reservations every 1 min, outbox reconciliation every 2–5 min).

---

## 3. Worker Security Architecture (Defense in Depth)

Worker routes use two independent authentication barriers:

1. **Infrastructure Edge (Cloud Run IAM):**
   - Deploy worker service with `--no-allow-unauthenticated` (never grant `allUsers` invoker permissions).
   - Grant `roles/run.invoker` **only** to `GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT` and `GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT`.
   - Grant API & Worker runtime service accounts `roles/cloudtasks.enqueuer` plus `roles/iam.serviceAccountUser` on `GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT` (least privilege; do not use `roles/editor` or `roles/owner`).
2. **Application Layer (`WorkerOidcGuard` + `GoogleOidcVerifierService`):**
   - Verifies `Authorization: Bearer <oidc-jwt>` signature cryptographically (`RS256`) using Google's public OIDC JWKS (`https://www.googleapis.com/oauth2/v3/certs`, with HTTP `max-age` caching and rotation miss refresh).
   - Enforces `iss` in `['https://accounts.google.com', 'accounts.google.com']`, exact `aud === WORKER_OIDC_AUDIENCE`, `exp`, `nbf`, `email_verified === true`.
   - Enforces endpoint-level caller separation:
     - `/internal/worker/refunds/process` accepts **only** `GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT`.
     - `/internal/worker/reservations/expire`, `/outbox/reconcile`, and `/maintenance` accept **only** `GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT`.
   - Spoofable HTTP headers (`X-CloudTasks-*`, `X-CloudScheduler-*`) are **never** accepted as authentication.
   - Public user/admin Supabase JWTs are rejected (`401`/`403`) by `WorkerOidcGuard`, and GCP OIDC tokens are rejected (`401`) by public API `JwtAuthGuard`.

---

## 4. Environment Profiles: Production vs. Local Development

| Setting | Production (`NODE_ENV=production`) | Local Dev (`NODE_ENV=development`) | Automated Tests (`NODE_ENV=test` / Vitest) |
|---|---|---|---|
| `BACKGROUND_QUEUE_PROVIDER` | `gcp_cloud_tasks` (mandatory; `local` throws startup error) | `local` | `local` |
| `LOCAL_QUEUE_AUTO_RUN` | `false` (mandatory; `true` throws startup error) | `true` (runs delayed task in-process after 8s) | `false` (deterministic manual flush/invocation) |
| `WORKER_TASK_AUTH_MODE` | `gcp_oidc` (mandatory; `local_dev` throws startup error) | `local_dev` (or `gcp_oidc` if testing OIDC locally) | `local_dev` (or `gcp_oidc` in worker security tests) |
| `RESERVATION_EXPIRY_ENABLED` | `false` (driven by Cloud Scheduler) | `true` (in-process interval) | `false` |
| `REFUND_POLLER_ENABLED` | `false` (driven by Cloud Tasks + reconciler) | `false` (`LocalQueueProvider` handles timers) | `false` |

In `production`, `validateEnv` and `WorkerOidcGuard.onModuleInit()` / `LocalQueueProvider.onModuleInit()` enforce fail-fast errors if `BACKGROUND_QUEUE_PROVIDER=local`, `WORKER_TASK_AUTH_MODE=local_dev`, `LOCAL_QUEUE_AUTO_RUN=true`, inline JWKS/token overrides, or non-HTTPS/localhost `WORKER_BASE_URL` are supplied.

---

## 5. Deployment Reference Commands (Not Executed Automatically)

1. Build container image from repository root (`apps/api/Dockerfile` compiles both `dist/main.js` and `dist/worker.main.js`):
   ```bash
   gcloud builds submit --tag <REGION>-docker.pkg.dev/<PROJECT_ID>/storeside/api-worker:latest -f apps/api/Dockerfile .
   ```
2. Deploy **Public API** Cloud Run service (`SERVICE_ROLE=api`, `--allow-unauthenticated`):
   ```bash
   gcloud run deploy storeside-api \
     --image <REGION>-docker.pkg.dev/<PROJECT_ID>/storeside/api-worker:latest \
     --region <REGION> \
     --allow-unauthenticated \
     --service-account storeside-api-runtime@<PROJECT_ID>.iam.gserviceaccount.com \
     --set-env-vars NODE_ENV=production,SERVICE_ROLE=api,BACKGROUND_QUEUE_PROVIDER=gcp_cloud_tasks,WORKER_TASK_AUTH_MODE=gcp_oidc,RESERVATION_EXPIRY_ENABLED=false,REFUND_POLLER_ENABLED=false,...
   ```
3. Deploy **Private Worker** Cloud Run service (`SERVICE_ROLE=worker`, `--no-allow-unauthenticated`, `node apps/api/dist/worker.main.js`):
   ```bash
   gcloud run deploy storeside-worker \
     --image <REGION>-docker.pkg.dev/<PROJECT_ID>/storeside/api-worker:latest \
     --command node --args apps/api/dist/worker.main.js \
     --region <REGION> \
     --no-allow-unauthenticated \
     --service-account storeside-worker-runtime@<PROJECT_ID>.iam.gserviceaccount.com \
     --set-env-vars NODE_ENV=production,SERVICE_ROLE=worker,BACKGROUND_QUEUE_PROVIDER=gcp_cloud_tasks,WORKER_TASK_AUTH_MODE=gcp_oidc,RESERVATION_EXPIRY_ENABLED=false,REFUND_POLLER_ENABLED=false,...
   ```
4. Create Cloud Tasks queue (`storeside-refund-queue`) and Cloud Scheduler job (`*/1 * * * *` -> `https://<WORKER_URL>/api/v1/internal/worker/maintenance` with `--oidc-service-account-email storeside-scheduler-invoker@<PROJECT_ID>.iam.gserviceaccount.com --oidc-token-audience https://<WORKER_URL>`).

---

## 6. Free-Tier Considerations, Risks & Operational Limitations

1. **Google Cloud Free Tier Quotas:**
   - **Cloud Run:** 2 million requests / 360,000 vCPU-seconds / 180,000 GiB-seconds per month free. Calling `/api/v1/internal/worker/maintenance` once per minute is ~43,200 invocations/month (~2.2% of free requests); adjust to `*/2 * * * *` or `*/5 * * * *` if optimizing container CPU-seconds when idle.
   - **Cloud Tasks:** 1 million billable operations per month free (each refund cancel is ~1 task creation).
   - **Cloud Scheduler:** Only **3 jobs per billing account per month** are free ($0.10/job/month beyond 3). Using the combined `/api/v1/internal/worker/maintenance` endpoint keeps StoreSide at **1 Scheduler job** within free tier.
2. **Cold Starts (`min-instances=0`):** When scaled to zero, the first delayed task or scheduler invocation incurs ~1–3s Node/Prisma cold start latency, adding minor jitter beyond the 8-second `processAfter` floor (`processAfter` guarantees refunds are *never* earlier than 8s; slight positive latency is normal).
3. **Cloud Tasks 1-Hour Name Tombstone:** Deterministic task IDs (`demo-refund-<id>`) prevent duplicate queued tasks while active and for ~1 hour after task deletion/completion. If a task is manually deleted from Cloud Tasks *before* `processAfter`, `OutboxReconciliationService` processes it directly once `processAfter <= now` rather than getting blocked on `ALREADY_EXISTS`.
4. **Supabase PgBouncer Connection Pool:** Both API and Worker share Supabase's Transaction/Session pooler; keep `connection_limit=5` (per container instance) and Cloud Run `--max-instances` bounded so total Postgres connections stay safely within Supabase plan limits.
5. **Cloud Run Probe Paths, Proxy Hops & CORS:** Cloud Run HTTP health probes hit `/api/v1/health` (liveness) and `/api/v1/health/ready` (DB readiness), which are decorated `@Public()` and exempt from rate limiting so Cloud Run infrastructure probes succeed without bearer tokens while all `/api/v1/internal/worker/*` paths stay OIDC-protected. Under the primary direct browser-to-Cloud-Run MVP topology (`NEXT_PUBLIC_API_URL` set on Vercel, `BACKEND_API_ORIGIN` unset), Express `trust proxy` defaults to `TRUST_PROXY_HOPS=1` in production (trusting only Google Frontend's single reverse-proxy hop) and `0` in development/test. **Never** set `TRUST_PROXY_HOPS=2` on an openly accessible `*.run.app` Cloud Run service (an attacker hitting `*.run.app` directly could spoof leftmost `X-Forwarded-For` values). Configure exact frontend origins in `CORS_ORIGINS` (separate staging API/CORS strategy for Vercel Previews; never use wildcard `*.vercel.app`). See [VERCEL_DEPLOYMENT.md](./VERCEL_DEPLOYMENT.md) for full frontend/CORS details.
6. **External Access Token Acquisition & Role-Scoped Invokers:** `GcpCloudTasksProvider` relies on GCE/Cloud Run metadata server tokens in production or `GOOGLE_APPLICATION_CREDENTIALS` locally; production explicitly rejects static `GOOGLE_CLOUD_ACCESS_TOKEN` or inline `GOOGLE_OIDC_JWKS` overrides. `GOOGLE_CLOUD_TASKS_SERVICE_ACCOUNT` is required on both API and Worker, whereas `GOOGLE_CLOUD_SCHEDULER_SERVICE_ACCOUNT` is required only on `SERVICE_ROLE=worker` when `WORKER_TASK_AUTH_MODE=gcp_oidc`.
