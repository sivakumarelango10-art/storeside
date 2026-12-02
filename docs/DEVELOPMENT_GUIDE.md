# Development Guide

## Prerequisites

- Node.js LTS compatible with the pinned Next.js/NestJS versions
- pnpm version pinned by `packageManager` in root package.json
- Git
- Docker Desktop (recommended for local Supabase services)
- Supabase CLI
- Access to the Storeside Supabase project (Gopi coordinates)

## Setup

1. Clone the repository.
2. Switch to `dev` and pull its latest changes.
3. Install dependencies with `pnpm install --frozen-lockfile` once the lockfile exists; during initial scaffold use `pnpm install`.
4. Copy the relevant `.env.example` to local environment files (never commit them).
5. Start local Supabase using the Supabase CLI after project configuration is added.
6. Apply committed migrations to the local database.
7. Run the web and API apps using documented workspace scripts.

## Environment boundaries

- Web client may receive only the Supabase URL and publishable key.
- API server may receive Supabase server credentials and database connection strings.
- Never put secret/service-role keys, database passwords, JWT signing secrets or payment secrets in `NEXT_PUBLIC_*` variables.
- Keep separate local, preview/staging and production credentials.

## Developer ownership

See [TEAM_ROLES.md](TEAM_ROLES.md). Gopi coordinates schema changes and migrations; Dhakshatha owns customer-facing frontend routes; Elango owns admin routes and integration coordination.

## Quality gate

Before pushing:
- Format and lint changed files.
- Run TypeScript checks.
- Run relevant unit/integration tests.
- Build affected applications.
- Verify no secrets or local artifacts are staged.
- Confirm tenant boundaries and authorization on backend changes.

## Supabase rules

- Supabase CLI SQL migrations are canonical.
- Enable RLS on exposed tables and write ownership/membership-aware policies.
- Keep service credentials backend-only.
- Test RLS with anon, authenticated users from different stores, and privileged server context.
- Do not use user-editable metadata for roles or authorization.
