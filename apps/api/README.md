# StoreSide Backend API (`apps/api`)

NestJS modular monolith backend for StoreSide.

## Setup

1. Copy `.env.example` to `.env` (never commit `.env`).
2. Install dependencies inside `apps/api`:
   ```bash
   pnpm install
   ```
3. Run checks and development server:
   ```bash
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build
   pnpm start:dev
   ```

## Conventions (Module 0 & Module 1)

- **Base path:** `/api/v1`
- **Database & Migrations:**
  - Canonical SQL migrations and RLS policies live in `supabase/migrations/`.
  - `apps/api/prisma/schema.prisma` mirrors the SQL schema for typed backend access (`pnpm prisma:validate`, `pnpm prisma:generate`). Never run `prisma migrate` against the Supabase database.
- **Health endpoints:**
  - `GET /api/v1/health` (liveness)
  - `GET /api/v1/health/ready` (readiness)
- **OpenAPI:** `/api/docs` and `/api/docs-json` (when `SWAGGER_ENABLED=true`), or export static spec via `pnpm openapi:export`.
- **Standard envelopes:**
  - Success: `{ "data": ... }` (or `{ "data": [...], "meta": { page, limit, total, totalPages } }`)
  - Error: `{ "error": { code, message, details?, requestId } }`
