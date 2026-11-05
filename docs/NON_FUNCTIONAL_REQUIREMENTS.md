# NetLodge — Non-Functional Requirements

**Last updated:** 2026-10-28
**Scope:** Performance, scalability, reliability, security, accessibility, maintainability and NDPA compliance targets.

---

## 1. Performance

- **NFR-PER-01** — Public pages (homepage, search, property detail) must achieve a Largest Contentful Paint (LCP) under **2.5 seconds** on a 4G mobile connection.
- **NFR-PER-02** — Server-rendered dashboards must respond in under **800 ms** at the 95th percentile for authenticated reads.
- **NFR-PER-03** — Payment initiation, refund and payout endpoints must respond in under **1.2 seconds** at the 95th percentile (includes Paystack round-trip).
- **NFR-PER-04** — Public data (universities, verified properties, neighbourhoods) is cached via Next.js `unstable_cache` with tag-based revalidation: universities 1 hour, featured properties 5 minutes, neighbourhoods 1 hour.
- **NFR-PER-05** — User-specific data (bookings, payments, notifications, tickets) is **never** cached — `Cache-Control: no-store` on all API routes and dashboard pages.
- **NFR-PER-06** — Database indexes: composite `(status, created_at)` on all queue tables; partial unique index on `(rentable_unit_id, status)` for active bookings; index on `hold_expires_at` for the expiry sweep.
- **NFR-PER-07** — Images are served from Cloudinary's global CDN with `f_auto, q_auto` transformations; original uploads are never served directly.

## 2. Scalability

- **NFR-SC-01** — The application is stateless and horizontally scalable. Session state lives in Supabase Auth (JWT cookies), not in process memory.
- **NFR-SC-02** — Distributed rate limiting via Upstash Redis when deployed across multiple replicas (Vercel with >1 instance, Cloud Run, ECS).
- **NFR-SC-03** — In-memory rate limiting fallback when Redis is not configured — acceptable for single-instance deployments.
- **NFR-SC-04** — Sensitive endpoints (payment init, refunds, payouts, reconciliation) **fail closed** if Redis is configured but unreachable.
- **NFR-SC-05** — Database connection pooling via Supabase's PgBouncer pooler (transaction mode).

## 3. Reliability

- **NFR-RL-01** — All booking, payment, refund and payout operations execute inside PostgreSQL ACID transactions with `FOR UPDATE` row locks.
- **NFR-RL-02** — Unique constraints provide a backstop against application bugs: `uq_bookings_one_active_per_unit`, `uq_payments_provider_txn_id`, `uq_ledger_entries_entry_type_reference`.
- **NFR-RL-03** — Webhook handlers are idempotent — replaying a webhook for an already-confirmed payment is a no-op.
- **NFR-RL-04** — Append-only audit log and ledger tables — database triggers block `UPDATE` and `DELETE`.
- **NFR-RL-05** — Daily reconciliation cron compares platform state against Paystack and surfaces discrepancies.
- **NFR-RL-06** — Health check endpoint at `/api/health` for container orchestration (used by Dockerfile `HEALTHCHECK`).
- **NFR-RL-07** — Payout 24-hour holding period provides a reversal window in case of fraud detection.

## 4. Security

- **NFR-SEC-01** — Row-Level Security (RLS) is enabled on every application table; policies are the source of truth for role-based access.
- **NFR-SEC-02** — High-risk operations (refund approval, payout approval, role changes, settings changes) require server-side role checks **and** audit logging — never trust the frontend.
- **NFR-SEC-03** — CSRF protection on all mutation routes via origin validation against `NEXT_PUBLIC_SITE_URL`. Preview deployments (`*.vercel.app`) are auto-allowed.
- **NFR-SEC-04** — Paystack webhooks verified with HMAC-SHA512 using `PAYSTACK_SECRET_KEY` (timing-safe comparison).
- **NFR-SEC-05** — Rate limiting: token bucket per IP + scope. Payment init burst 5 / sustained 0.2/s; refund and payout same; reconciliation burst 2.
- **NFR-SEC-06** — Login attempts tracked in `login_events` with fraud signal detection (impossible travel, repeated failures, new device).
- **NFR-SEC-07** — Account lockout after configurable failed attempts; lockout enforced server-side.
- **NFR-SEC-08** — `server-only` package guards against accidental client import of server modules.
- **NFR-SEC-09** — Secrets (`SUPABASE_SECRET_KEY`, `PAYSTACK_SECRET_KEY`, `CLOUDINARY_API_SECRET`) never have `NEXT_PUBLIC_` prefix.
- **NFR-SEC-10** — Security headers via `next.config.ts`: HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **NFR-SEC-11** — Bank account numbers encrypted at rest; only last 4 digits exposed to UI.
- **NFR-SEC-12** — 6-stage security audit complete: RLS, rate limiting, CSRF, HMAC webhooks, audit trail, NDPA.

## 5. Accessibility

- **NFR-A11Y-01** — All interactive elements are keyboard navigable with visible focus states.
- **NFR-A11Y-02** — shadcn/ui + Radix UI primitives provide ARIA-correct components out of the box.
- **NFR-A11Y-03** — Semantic HTML: `main`, `header`, `nav`, `section`, `article`, `footer`.
- **NFR-A11Y-04** — All images have descriptive `alt` text; decorative images use empty `alt=""`.
- **NFR-A11Y-05** — Color contrast meets WCAG AA (4.5:1 for body text, 3:1 for large text) in both light and dark themes.
- **NFR-A11Y-06** — Forms have associated `<label>` elements and inline error messaging.
- **NFR-A11Y-07** — Touch targets minimum 44×44 px on mobile.

## 6. Maintainability

- **NFR-MAINT-01** — TypeScript strict mode across the entire codebase.
- **NFR-MAINT-02** — Single source of truth for domain types in `src/lib/types/index.ts`; generated Supabase types in `src/lib/supabase/database.types.ts`.
- **NFR-MAINT-03** — Zod schemas in `src/lib/validators/index.ts` mirror the domain types and validate every form input.
- **NFR-MAINT-04** — Service modules in `src/lib/supabase/*` encapsulate all database access — Route Handlers stay thin.
- **NFR-MAINT-05** — 113 unit tests (Vitest) cover permissions, schema integrity, formatting and finance remediation.
- **NFR-MAINT-06** — 148 browser tests (Playwright) cover homepage, discovery, auth and booking flows.
- **NFR-MAINT-07** — Lint passes with 0 errors (`bun run lint`).
- **NFR-MAINT-08** — Migrations are numbered sequentially (`0001_*.sql` … `0085_*.sql`) and idempotent where possible.

## 7. NDPA Compliance

- **NFR-ND-01** — All personal data processing is logged in the consent registry.
- **NFR-ND-02** — Users can request data export (DSAR) and account deletion from their settings.
- **NFR-ND-03** — Data retention periods enforced per data category: financial records 7 years, KYC documents 5 years, marketing data until consent withdrawn.
- **NFR-ND-04** — File retention columns on attachment tables drive automated deletion via the `/api/cron/retention` job.
- **NFR-ND-05** — Privacy policy and terms of service published and accessible from the site footer.
- **NFR-ND-06** — Data Processing Agreement (DPA) terms documented for sub-processors (Supabase, Cloudinary, Paystack, Upstash, Resend).

## 8. Observability

- **NFR-OBS-01** — Structured error responses sanitised before reaching the client (`src/lib/utils/error-sanitize.ts`).
- **NFR-OBS-02** — All staff actions and sensitive operations recorded in the immutable audit log.
- **NFR-OBS-03** — Analytics events captured via `/api/analytics/track` for funnel reporting (anonymised for unauthenticated users).
- **NFR-OBS-04** — System health dashboard surfaces DB, Redis, Paystack and Cloudinary reachability to super-admins.
