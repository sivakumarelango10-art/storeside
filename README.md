# Storeside

A multi-tenant ecommerce SaaS platform inspired by the general ecommerce-store-builder model. Storeside will use its own branding, original UI, code, and assets.

## Team

- **Elango** — Admin panel, integration coordination, and releases
- **Dhakshatha** — Customer-facing frontend and storefront
- **Gopi** — Backend, Supabase database, authentication integration, and business APIs

## Technology

- Next.js, React, TypeScript
- NestJS modular monolith
- Supabase PostgreSQL, Supabase Auth, Supabase Storage, PostgreSQL RLS
- Prisma for typed backend data access; Supabase CLI SQL migrations are canonical
- Redis and BullMQ when background processing is introduced
- Vitest, Supertest, Playwright
- GitHub Actions for CI

## Repository workflow

- `main`: protected production branch; release owner is Elango
- `dev`: shared integration branch
- `feature/admin-panel`: Elango
- `feature/frontend`: Dhakshatha
- `feature/backend`: Gopi

Developers push directly to their own feature branches. Integrate into `dev` only after the changes build and pass checks. Do not force-push shared branches or commit secrets.

## Getting started

The application scaffold is being established. Once workspace manifests are added:

```bash
pnpm install
pnpm dev
```

See [DEVELOPMENT_GUIDE.md](docs/DEVELOPMENT_GUIDE.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [TEAM_ROLES.md](docs/TEAM_ROLES.md), and [GIT_WORKFLOW.md](docs/GIT_WORKFLOW.md).

## Security essentials

- Enable RLS on every table in exposed schemas.
- Verify Supabase access tokens on the backend and enforce store membership server-side.
- Never expose Supabase secret/service-role keys to browser code.
- Use server-verified payment webhooks and idempotent processing.
- Never commit `.env` files or credentials.
