# Team Roles and Ownership

## Elango — Admin panel and integration lead

Owns:
- Super Admin interface and platform operations UI
- Seller/account management screens
- Plan and subscription administration UI
- Platform analytics and audit-log views
- Shared integration coordination, release checklist and deployment coordination

Coordinates shared UI conventions and ensures admin operations are protected by backend authorization. Does not implement privileged admin security only in the frontend.

## Dhakshatha — Customer-facing frontend

Owns:
- Marketing/landing pages
- Authentication and onboarding screens (coordinate auth flows with Gopi)
- Public seller storefront and responsive layouts
- Product listing and product detail experiences
- Cart and checkout user interface
- Frontend accessibility, SEO and performance

Uses documented API contracts and generated API types. Does not invent backend response shapes.

## Gopi — Backend and data platform

Owns:
- NestJS application and module boundaries
- Supabase project configuration and database conventions
- Supabase Auth token validation integration
- PostgreSQL schema, RLS policies and Supabase CLI migrations
- Prisma schema/client synchronization
- Store membership and tenant authorization
- Product, inventory, checkout, order, payment and subscription APIs
- OpenAPI specification and backend tests

Gopi coordinates every database migration. Migrations must be reviewed and tested against a local/staging Supabase environment before production application.

## Shared responsibilities

- All developers use strict TypeScript and shared lint/format rules.
- Agree API contracts before parallel implementation.
- Do not edit another owner's feature area without coordination.
- Keep shared package/config changes small and communicate before modifying.
- Every feature must include validation, error/loading/empty states and tests appropriate to its risk.
