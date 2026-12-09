# API_PHASE_0_REPOSITORY_AUDIT

**Phase:** API-0 — Repository Discovery & Existing API Audit
**Date:** 2026-11-26
**Repository:** github.com/haycee-sama/netlodge
**Branch:** main @ c2755b8
**Role:** Senior Backend Engineer → Chief Engineer

## Executive summary

NetLodge is **not** a greenfield API project. The repository already contains a mature, versioned REST API: **191 route handlers** under `/api/v1/`, `/api/public/`, `/api/cron/`, `/api/internal/`, and `/api/webhooks/`, all 21 mandated business domains covered, a centralized server-side authorization layer (11 typed helpers delegating to SQL SECURITY DEFINER functions), distributed rate limiting (Upstash Redis, fail-closed for mutations), stable error codes with correlation IDs, Zod validation, and an exemplary Paystack webhook with signature verification + server-side re-verification + atomic RPC. The database layer (80 tables, 109 functions/RPCs, 165+ RLS policies, 33 triggers) is the authoritative security boundary.

The API programme's job is therefore **not to build an API from scratch** — it is to harden, standardize, and close gaps in the existing surface. The most significant findings are: (1) zero test files despite Vitest + Playwright being configured; (2) no Next.js middleware for edge-level auth/session-refresh (all auth is per-route-handler, which is correct but means the 38 RLS-only routes have no application-layer backstop if an RLS policy is misconfigured); (3) 55 of 191 routes are "partial" solely because they skip Zod validation on query parameters (mostly GETs); (4) the `serviceClient()` admin client is used by cron/internal routes and must be audited to confirm every call site is independently authorized; (5) one cron route (`security-drift`) has dead/commented PostgREST code and should be cleaned up. No genuinely "unsafe" route was found — every non-public route has an explicit permission check, an ownership helper, or a SECURITY DEFINER RPC that authorizes internally.

## 1. Framework, language, runtime, package manager

| Aspect | Value | Evidence |
|---|---|---|
| Framework | Next.js 16.4.3 (App Router) | `package.json` |
| Language | TypeScript 5.9.3 | `package.json`, `tsconfig.json` |
| Runtime | Bun (primary, `bun.lock` present) + Node compatible | `bun.lock`, `package.json` scripts use `bun run` |
| Package manager | Bun + npm fallback (`package-lock.json` also present) | lock files |
| React | 19.3.1 | `package.json` |
| Build output | `output: "standalone"` (Docker/Vercel) | `next.config.ts` |
| Node engine | not pinned in `engines` | `package.json` |

## 2. Existing API route structure

The application uses Next.js App Router with route groups for pages and a flat `/api/` tree for endpoints:

```
src/app/
├── (auth)/              # auth pages (login, signup, callback)
├── (public)/            # public marketplace pages
├── (app)/               # authenticated dashboard pages
│   ├── student/ landlord/ agent/ admin/
├── api/
│   ├── public/          (8 routes)  — marketplace data, no auth
│   ├── v1/              (171 routes) — authenticated business API
│   │   ├── me/          (2)   — current user, permissions
│   │   ├── student/     (35)  — student domain
│   │   ├── landlord/    (42)  — landlord domain
│   │   ├── agent/       (24)  — agent domain
│   │   ├── referrer/    (4)   — referral/referrer finance
│   │   ├── admin/       (51)  — operations/finance/risk/super admin
│   │   ├── support/     (8)   — support staff operations
│   │   └── verification/ (6)  — verification officer
│   ├── cron/            (9 routes)  — scheduled jobs (CRON_SECRET)
│   ├── internal/        (1 route)   — notification worker
│   └── webhooks/        (1 route)   — Paystack webhook
```

- **112 `page.tsx`** files (UI pages), **4 `layout.tsx`** (route-group layouts).
- **0 Server Actions** (`'use server'` not found) — all business operations go through route handlers. This is good for API auditability and consistent with an API-first architecture.
- All v1 routes use `export const dynamic = "force-dynamic"` (no static caching of personalized data).

## 3. Authentication implementation

- **Provider:** Supabase Auth (`@supabase/ssr` 0.12.7 + `@supabase/supabase-js` 2.119.0).
- **Session strategy:** Cookie-based SSR sessions. The server client (`src/lib/supabase/server.ts`) reads cookies via `next/headers` and passes them to `createServerClient`, so `auth.uid()` resolves correctly inside RPCs and RLS policies.
- **No Next.js middleware:** There is no `src/middleware.ts`. Session refresh is handled inside route handlers (the `setAll` cookie callback is a no-op when called from a Server Component, which is documented as safe "if middleware refreshes sessions" — but no middleware exists). **Gap:** sessions are refreshed lazily on next request, not proactively at the edge. This is a known Supabase SSR pattern but worth confirming refresh works for long-lived sessions.
- **Identity resolution:** `requireAuth()` calls `supabase.auth.getUser()` then `self_profile_id()` RPC to map `auth.uid()` → `profiles.id`. **The profile id is never accepted from the request body** — it is always derived from the session.
- **MFA:** `has_verified_mfa()` RPC (migration 0072) checks `auth.mfa_factors`. `requireMfa()` and `requireMfaForRootAdminTarget()` enforce MFA for root_admin operations. The `assign_role` RPC refuses to assign root_admin without MFA (DB-level enforcement).
- **Account status:** `is_account_active()` RPC checks suspension/deactivation/ban status. `requireAccountActive()` is called by every permission/ownership helper.

## 4. Supabase client configuration

Four distinct clients with clear separation of concerns:

| Client | File | Key used | RLS | Use case |
|---|---|---|---|---|
| SSR server (untyped) | `lib/supabase/server.ts` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Enforced | Legacy route handlers |
| SSR server (typed) | `lib/supabase/typed-server.ts` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Enforced | New route handlers (typed against `database.types.ts`) |
| Browser | `lib/supabase/client.ts` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Enforced | Client components |
| Admin (service-role) | `lib/supabase/admin.ts` | `SUPABASE_SECRET_KEY` | **Bypassed** | Migrations, privileged admin ops, webhook verification |

- The admin client is `server-only` and throws if `SUPABASE_SECRET_KEY` is absent. It is never imported in client components.
- `database.types.ts` (103 KB) is generated via `supabase gen types` against the TEST schema — provides end-to-end TypeScript typing for new routes.

## 5. Server-side and browser-side database access patterns

- **Server-side (route handlers):** `createTypedClient()` or `createClient()` → Supabase JS client with user JWT. RLS enforces row visibility. Mutations that must be atomic or cross-tenant-safe call SECURITY DEFINER RPCs (e.g. `create_booking`, `process_verified_payment`, `approve_verification_case_atomic`).
- **Browser-side:** `createClient()` → Supabase JS client with the browser session. RLS enforces row visibility. Used for real-time subscriptions and direct reads (e.g. notifications list).
- **Admin (service-role):** `serviceClient()` (from `lib/api/service-client.ts`) or `createAdminClient()` → bypasses RLS. Used by cron jobs, the internal notification worker, and the Paystack webhook. **Every call site must independently authorize** — the directive's rule "never trust a client-supplied user ID" extends here: the service-role client trusts nothing, so the route must enforce its own guards.

## 6. Existing middleware

- **No Next.js middleware** (`src/middleware.ts` does not exist).
- **Security headers** are applied via `next.config.ts` `headers()` for all routes: HSTS, CSP (with `unsafe-eval` for Turbopack, frame-ancestors none, object-src none), X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, COOP/COEP/CORP.
- **Cache-Control: no-store** is set for `/api/`, `/student/`, `/landlord/`, `/manager/`, `/agent/`, `/admin/` paths.
- **Per-route auth middleware** is implemented as composable helpers (`requireAuth`, `requirePermission`, etc.) called at the top of each handler — see §5 of `API_AUTHORIZATION_GAP_ANALYSIS.md`.

## 7. Existing validation library

- **Zod 4.6.7** is the validation library.
- Shared schemas live in `src/lib/api/validation.ts`: `uuidSchema`, `uuidParam`, `paginationSchema`, `sortSchema`, `koboAmount` (non-negative integer), `nairaAmount`, `nairaToKobo`/`koboToNaira` converters, `propertyTypeSchema`, `unitTypeSchema`.
- Most mutation routes define an inline `z.object({...}).strict()` schema and call `safeParse`.
- **Gap:** 55 routes (mostly GETs) do not validate query parameters — see `API_EXISTING_ENDPOINT_INVENTORY.md`.

## 8. Existing logging and error handling

- **Error contract:** `src/lib/api/errors.ts` defines 19 stable `API_ERROR_CODES` (e.g. `unauthenticated`, `unauthorized`, `missing_permission`, `no_active_assignment`, `not_found`, `conflict`, `rate_limited`).
- **Response helpers:** `src/lib/api/response.ts` — `ok(data, meta)`, `created(data)`, `noContent()`, `fail(code, message, {details, correlationId})`. Every response includes a `correlationId` (UUID) for tracing.
- **Error wrapper:** `withErrorHandling(fn)` wraps a handler and converts thrown `AuthError` (carrying a numeric `.status`) into the matching structured error response. 404s return a generic "Resource not available" message to avoid leaking existence.
- **Never leaks:** stack traces, internal DB details, or whether another user's resource exists.
- **Logging:** No structured logging library (e.g. pino/winston) was found. Errors are surfaced via the response body; server-side `console.error` usage is minimal. **Gap:** production observability (structured logs, request tracing) is thin — the `correlationId` is the only tracing mechanism.

## 9. Rate-limiting implementation

- **Library:** `@upstash/ratelimit` 2.2.0 + `@upstash/redis` 1.41.0 (REST API, serverless/edge compatible, distributed).
- **Two tiers** (`src/lib/api/rate-limit.ts`):
  - **Mutation:** 10 requests/minute per `(profileId, endpoint)` — **fail-closed** (returns 503 if Redis unreachable). This is the secure default for sensitive mutations.
  - **Read:** 60 requests/minute per `(profileId, endpoint)` — **fail-open** (allows if Redis unreachable). Documented trade-off: reads are less sensitive; denying all reads during a Redis outage would take the API down.
- **Gap:** Rate limiting is applied per-route (only 4 landlord/finance routes were found importing it). It is **not universally applied** across all 191 routes. The `enforceRateLimit()` helper exists but adoption is incomplete.

## 10. Background job infrastructure

- **Cron routes** (9): `config-activate`, `notification-worker`, `process-agent-commissions`, `process-deletions`, `reconciliation`, `retention`, `risk-scan`, `saved-searches`, `security-drift`. Each is a GET handler authenticated by `CRON_SECRET` (constant-time comparison of `x-vercel-cron-auth` / `Authorization: Bearer` header).
- **GitHub Actions workflows** (3): `cron-config-activate.yml`, `cron-notification-worker.yml`, `cron-risk-scan.yml` — schedule the corresponding cron routes.
- **Internal worker** (1): `/api/internal/notification-worker` — POST, authenticated by a worker secret, drains the `notification_outbox` table with a processing lease to prevent duplicate delivery.
- **Notification outbox pattern:** `notification_outbox` table + `notification-worker` provides at-least-once delivery with idempotency. Stuck events (expired lease) are detected by the `security-drift` cron.

## 11. Payment provider integrations

- **Paystack** (`src/lib/paystack/server.ts`): `verifyTransaction`, `verifyWebhookSignature` (HMAC-SHA512, timing-safe), `initializeTransaction`.
- **Webhook** (`/api/webhooks/paystack`): the **only path** that transitions a booking to `confirmed`. Defense-in-depth: (1) raw body signature verification, (2) server-side `verifyTransaction` re-verification, (3) `process_verified_payment` SECURITY DEFINER RPC verifies amount/currency/booking-ownership/hold-validity/unit-availability inside a single transaction, (4) `webhook_events` table with `UNIQUE(event_type, reference)` for idempotency, (5) the RPC is granted to `service_role` only.
- **Payouts:** `PAYOUTS_ENABLED` env var gates payout execution (must be `false` until readiness verified — the `security-drift` cron alerts if it's `true`).

## 12. Email and SMS integrations

- **Email:** Resend (`resend` 6.37.0) — `src/lib/notifications/email.ts`.
- **SMS:** `src/lib/notifications/sms.ts` + `sms-categories.ts` (categorized SMS templates).
- **Push:** `src/lib/notifications/push.ts`.
- **Orchestration:** `src/lib/notifications/notify.ts` + `notification_outbox` table + `notification-worker` cron/internal route (at-least-once delivery).
- **Templates:** `notification_templates` table (provisioned by bootstrap) + `notification_preferences` table (per-user opt-in/out).

## 13. Existing test frameworks

- **Configured:** Vitest 5.1.0 (unit, `test:unit`), Playwright 1.64.1 (e2e, `test:e2e`), @testing-library, jsdom.
- **Test files found:** **0 unit tests, 0 e2e tests.** No `*.test.ts/tsx`, no `*.spec.ts`, no `__tests__/` directories.
- **Critical gap:** The entire API surface (191 routes) has **no automated test coverage**. This is the single biggest risk for the API programme — see `API_PHASE_0_TEST_BASELINE.md`.

## 14. Deployment environment and configuration

- **Deployment:** Vercel (`vercel.json` present) with `output: "standalone"` for Docker fallback.
- **Environment variables** (from `.env.example`, values redacted):
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_DB_PASSWORD`
  - `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
  - `PAYSTACK_SECRET_KEY`, `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY`
  - `PAYOUTS_ENABLED`, `NEXT_PUBLIC_SITE_URL`
  - (Cron/worker secrets, Upstash Redis credentials — not in `.env.example` but referenced in code)
- **Secrets hygiene:** No `.env` file is committed (`.gitignore` excludes it). The `.env.example` contains only key names, no values. No credentials were found in source code.

## 15. Other notable dependencies

- **Images:** Cloudinary 2.11.0 (uploads/transforms) + Supabase Storage (property documents, verification evidence).
- **Maps:** Leaflet 1.9.4 + react-leaflet 5.0.0 (property maps).
- **Charts:** Recharts 2.15.4 (admin dashboards).
- **PDF/DOCX:** jspdf 4.2.1, docx 9.15.2 (receipts, reports, exports).
- **Forms:** react-hook-form 7.91.0 + @hookform/resolvers 5.9.2 (client-side forms, server uses Zod directly).
- **Data fetching:** @tanstack/react-query 5.106.1 (client-side caching).
- **AI chat:** server-side OpenAI Responses API adapter at `src/app/api/chat/route.ts`; the legacy `z-ai-web-dev-sdk` dependency has been removed.

## 16. Critical findings (prioritized)

1. **CRITICAL — Zero test coverage.** 191 routes, 0 tests. Any refactor or hardening has no safety net. API-1 must establish a test baseline before changing behavior.
2. **HIGH — Incomplete rate-limit adoption.** Only 4 routes import `enforceRateLimit`. The other 187 routes are unprotected against abuse. The helper exists; adoption is the gap.
3. **MEDIUM — 38 RLS-only routes have no application-layer authz backstop.** If an RLS policy is misconfigured, these routes expose data with no defense-in-depth. Examples: `/api/v1/me`, `/api/v1/student/overview`, `/api/v1/landlord/verification-status`.
4. **MEDIUM — 55 routes skip query-parameter validation.** Mostly GETs. Risk: unexpected query shapes reach the DB layer.
5. **MEDIUM — No Next.js middleware.** Session refresh is lazy; there is no edge-level auth redirect for the `/api/` tree (each handler enforces auth). This is architecturally sound but means a missed `requireAuth()` call in a new route = an open endpoint.
6. **LOW — `security-drift` cron has dead/commented code.** PostgREST attempts that don't work are left as comments. Should be cleaned up.
7. **LOW — No structured logging.** `correlationId` is the only tracing mechanism. For a 191-route API, a structured logger (pino) + request logging middleware would improve observability.
8. **LOW — `serviceClient()` admin client usage not centrally audited.** Used by cron/internal/webhook routes. Each call site must independently authorize. A grep audit + documented allowlist is recommended.

## 17. Outstanding decisions requiring Chief Engineer approval

1. **Test strategy:** Should API-1 add Vitest unit tests per route, Playwright e2e for critical flows, or both? What coverage threshold is the gate for API-2?
2. **Rate-limit adoption:** Should `enforceRateLimit` be made mandatory (e.g. via a shared `apiHandler` wrapper that enforces it by default)?
3. **Middleware:** Should a Next.js middleware be added for session refresh + edge-level auth redirect, or is the per-handler pattern sufficient?
4. **Structured logging:** Adopt pino? What log fields are required?
5. **API versioning:** v1 is in the URL path. When/how to introduce v2? Header-based or path-based?
6. **Admin client allowlist:** Should `serviceClient()` calls be restricted to an audited allowlist of routes?

---

*This audit is read-only. No application, database, or production changes were made.*
