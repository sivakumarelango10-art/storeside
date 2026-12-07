# StoreSide — Local Development Guide

## 1. Prerequisites

- **Node.js:** `>= 22` (matching root `package.json` `engines.node`)
- **Package Manager:** `pnpm@12.25.1` (`corepack enable` or installed globally)
- **Database:** Supabase hosted dev/staging project OR local PostgreSQL 17 / Supabase CLI
- **Git:** Preserving LF line endings cleanly (`git config core.autocrlf false` recommended on Windows)

---

## 2. Initial Setup

1. Install monorepo dependencies from the repository root:
   ```bash
   pnpm install --frozen-lockfile
   ```
2. Copy environment templates (never commit real `.env` files):
   - Backend: copy `apps/api/.env.example` to `apps/api/.env`
   - Frontend: copy `apps/web/.env.example` to `apps/web/.env.local`
3. Configure `apps/api/.env` with valid Supabase/PostgreSQL values (`DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`) and keep local queue settings:
   - `NODE_ENV=development`
   - `SERVICE_ROLE=api`
   - `PORT=4000`
   - `CORS_ORIGINS=http://localhost:3000`
   - `BACKGROUND_QUEUE_PROVIDER=local`
   - `LOCAL_QUEUE_AUTO_RUN=true`
   - `WORKER_TASK_AUTH_MODE=local_dev`
   - `DEMO_PAYMENTS_ENABLED=true` (only if exercising simulated checkout/refund flows locally)
4. Configure `apps/web/.env.local`:
   - `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`
   - `NEXT_PUBLIC_SITE_URL=http://localhost:3000`
   - `NEXT_PUBLIC_SUPABASE_URL=<your-dev-supabase-url>`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-dev-publishable-key>`

---

## 3. Running Locally

- **Generate Prisma Client (Backend):**
  ```bash
  pnpm --filter @storeside/api run prisma:generate
  ```
- **Start NestJS API (`http://localhost:4000/api/v1`, Swagger at `/api/docs` when `SWAGGER_ENABLED=true`):**
  ```bash
  pnpm --filter @storeside/api run start:dev
  ```
- **Optional Local Worker Process (`http://localhost:4001`):**
  ```bash
  pnpm --filter @storeside/api run start:worker:dev
  ```
- **Start Next.js Frontend (`http://localhost:3000`):**
  ```bash
  pnpm --filter web run dev
  ```

---

## 4. Verification Commands

### Frontend (`apps/web`)
```bash
pnpm --filter web run typecheck
pnpm --filter web run lint
pnpm --filter web run test
pnpm --filter web run build
```

### Backend (`apps/api`)
```bash
pnpm --filter @storeside/api run prisma:validate
pnpm --filter @storeside/api run format:check
pnpm --filter @storeside/api run typecheck
pnpm --filter @storeside/api run lint
pnpm --filter @storeside/api test
pnpm --filter @storeside/api run build
```

### PostgreSQL 17 Integration Tests (Requires Live Postgres 17 Instance)
Set `INTEGRATION_DATABASE_URL` pointing to an empty/dedicated ephemeral PostgreSQL 17 test database (`storeside_test`) plus `RUN_PG_INTEGRATION_TESTS=true`:
```bash
cd apps/api
npx tsx src/scripts/apply-migrations-with-verification.ts --bootstrap test/postgres/bootstrap-supabase-stubs.sql --target ../../supabase/migrations
pnpm --filter @storeside/api run test:pg
```
Never run `test:pg` against a staging or production database (`pg-safety-guard` blocks unsafe targets).
