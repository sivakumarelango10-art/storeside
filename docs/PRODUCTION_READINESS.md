# StoreSide — Production Readiness & Outstanding Engineering Plan

This assessment reflects the verified codebase state on `feature/phase2-stage2-payment-runtime` after completing environment standardization, frontend routing remediation, safe Phase 2 UI wiring, and CI/doc updates.

---

## 1. Current Verified Status Summary

| Area | Status | Notes |
|---|---|---|
| **Frontend API Routing & Configuration UX** | Fixed (Local Branch) | `ApiConfigurationError` prevents localhost/unconfigured `/api/v1` misuse in production; customers see safe non-technical notices while `/admin` and `/dashboard` surface actionable diagnostics. |
| **Environment Templates & Secrets Hygiene** | Standardized | Root `.env.example`, `apps/web/.env.example`, and `apps/api/.env.example` match validation schemas; secret scan across tracked files shows 0 leaked credentials. |
| **Frontend Integration (Customer / Seller / Admin)** | Integrated for Safe Stable APIs | Added `/stores` directory, customer payment ledger viewer, seller staff management tab (`staff.ts`), seller merchant refund initiation, and `/admin/payments` observability & webhook replay UI. |
| **Backend Stage 2 Runtime, Outbox, Webhooks, Refunds** | Remediated (Uncommitted Locally) | C-1, C-2, and H-1 through H-5 fixes implemented locally with 28/28 unit/mocked-E2E suites passing. |
| **Real Payment Providers (Razorpay / Stripe HTTP Adapters)** | **NOT READY (Unimplemented)** | Only `DemoPaymentGatewayService` (`demo`) is registered in `PaymentsModule` / `PaymentGatewayRegistry`. Real charges/refunds fail with `400 PAYMENT_PROVIDER_UNSUPPORTED`. |
| **Database Migration `0017` & Live PostgreSQL 17 Suite** | **UNVERIFIED LOCALLY** | No local PostgreSQL 17 server available; all 8 `.pg.spec.ts` files and migration `0017` require verification in CI or ephemeral Postgres 17. |
| **Branch Reconciliation (`origin/main` vs `dev` / feature branch)** | **Partially Ported (Needs Clean Git Integration)** | Safe PR #19/#21 fixes (`turbo.json`, CI `pnpm`, `site-header.tsx`, `env.ts`, `store-member.guard.ts`) ported cleanly; NestJS 10 -> 11 / Zod 3 -> 4 upgrade on `main` kept separate to avoid breaking Stage 2 tests mid-branch. |
| **GCP Infrastructure Provisioning (`storeside-staging-2026`)** | **BLOCKED (No-Billing Gate)** | GCP project billing remains disabled (`billingEnabled: false`). Live Cloud Run / Cloud Tasks / Cloud Scheduler deployment not yet provisioned. |

---

## 2. Known Remaining Backend & Integration Gaps

1. **Checkout-Session to Order Creation Bridge:**
   - Legacy `POST /api/v1/checkout` (`OrdersService.submitCheckout`) handles multi-store cart checkout and stock reservation/deduction, but invokes `DemoPaymentGatewayService` and blocks when `DEMO_PAYMENTS_ENABLED=false` (e.g., `NODE_ENV=production`).
   - Stage 2 `POST /api/v1/payments/initiate` validates checkout sessions and initiates payments idempotently via `PaymentRuntimeService`, requires JWT auth (blocking guest checkout sessions), and expects orders/sessions to be coordinated separately.
   - A unified Stage 3 checkout orchestrator is required to support real-provider order creation + payment intent initiation cleanly.

2. **Cloud Tasks Enqueue Coverage Beyond Demo Refunds:**
   - `BackgroundQueueService` and `WorkerController.processRefundTask` currently dispatch and execute `demo.refund.complete` tasks via Cloud Tasks.
   - Live `payment.initiate` and `payment.refund.process` outbox events are handled via inline phase-2 execution and `PaymentReconciliationService` sweeps, and should also be wired into Cloud Tasks dispatch when live providers launch.

---

## 3. Separate Implementation Plan — Real Razorpay & Stripe Payment Adapters

Do **not** enable live payments in production until the following adapter phase is implemented and verified:

1. **Provider Credentials & Env Schema:**
   - Add backend-only secrets (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `STRIPE_SECRET_KEY`, optional `STRIPE_API_VERSION`) to `apps/api/src/config/env.validation.ts` and `apps/api/.env.example`. Never expose under `NEXT_PUBLIC_*`.
2. **Gateway Adapters (`PaymentGatewayProvider`):**
   - Implement `RazorpayPaymentGatewayService` and `StripePaymentGatewayService` (`isSimulatedDemo = false`, `providerName = 'razorpay' | 'stripe'`) implementing `initiatePayment`, `fetchPaymentStatus`, `createRefund`, and `fetchRefundStatus` with strict timeouts (`gateway-execution.ts`) and minor-unit conversions (`currency-money.ts`).
   - Register conditionally in `PaymentsModule` via `ADDITIONAL_PAYMENT_GATEWAYS_TOKEN` so `PaymentGatewayRegistry` only exposes configured providers.
3. **Checkout & Frontend Payment Flows:**
   - Connect `OrdersService` / checkout endpoint to create `unpaid` / `pending` orders + `PaymentRuntimeService.initiatePayment`, returning provider client tokens (`clientSecret` for Stripe Elements / Razorpay `order_id`) to `apps/web/src/app/checkout`.
   - Rely strictly on signed webhooks (`/webhooks/payments/:provider`) and `PaymentReconciliationService` for capture settlement (never trust client return URLs).
4. **Verification Gate:**
   - Unit tests for adapter request/response mapping and error normalization (`retriable` vs permanent).
   - Mocked HTTP E2E tests for initiation, webhook capture, partial refund, and reconciliation.
   - Ephemeral PostgreSQL 17 integration tests covering concurrent captures, duplicate webhooks, and outbox fencing.
