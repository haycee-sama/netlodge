# API-3 Source-Level Remediation — Batch B Findings

**Programme:** Consolidated API + Database Final Closure
**Batch:** B (API-3 source-level remediation)
**Inspection base:** `c81c7cb7f9939382a205451f574091edda285329`
**Status:** Partial remediation. One isolated defect fixed and verified; remaining items recorded as findings/recommendations requiring separate approval.

> This document records the API-3 closure audit and the single safe, isolated
> source fix applied in this batch. It does not certify API-3 or PROD. Items
> that require a live TEST environment, a material architecture change, or
> separate approval are recorded as BLOCKED / REQUIRES APPROVAL.

---

## 1. Audit scope and method

Read-only source inspection of `src/` at `c81c7cb`, covering the four concerns
flagged by the prior API-3 report:

1. The `svc.rpc(...).then(() => null).catch(() => null)` reconciliation concern.
2. Proxy/session failure behaviour and correlation-ID propagation.
3. Logging coverage and sensitive-data redaction.
4. Skipped-tests inventory.

Each finding cites `file:line` evidence. No claim of deployed TEST/PROD state
is made; only source files were inspected.

---

## 2. Concern 1 — Reconciliation `svc.rpc(...).then(() => null).catch(() => null)`

### Result: **FIXED (prior remediation), no longer reachable.**

- The exact pattern does not exist in any live code path. The only textual
  matches are a JSDoc comment in `src/app/api/cron/reconciliation/route.ts:8`
  documenting the removal, and a comment in
  `src/__tests__/app/api/cron/cron-routes.test.ts:67`.
- The reconciliation cron route
  (`src/app/api/cron/reconciliation/route.ts`) now reads
  `bookings`, `payment_attempts`, `financial_ledger_entries`, and
  `payout_requests` directly and explicitly checks each query's `.error`
  (lines 58, 71, 85, 105), returning a `500 reconciliation_query_failed`
  envelope with a correlation ID on failure.
- No `.then/.catch` chain exists on any `.rpc(` call anywhere in `src/`. All
  `*.catch(() => null)` matches are on `res.json()`/`request.json()` (HTTP
  body parsing), never on an RPC.

### Residual observation (minor, not a financial-integrity risk)
20 bare `await svc.rpc(...)` calls do not destructure/check the result. They
fall into two groups, neither of which can mask a payout/ledger failure:

- **Group A — `log_audit_event` (11 sites):** best-effort audit writes. A
  failed audit row would go unnoticed (minor observability gap). Several
  admin routes were previously hardened to check `{ error: auditErr }`
  (e.g. `admin/verification/cases/[id]/approve/route.ts:61,69`); the 11
  Group-A sites were not given the same treatment. **Recommendation RB-1**
  (§6) — not actioned here.
- **Group B — outbox/payment bookkeeping (9 sites):**
  `record_payment_failure`, `recover_stalled_outbox_events`,
  `complete_outbox_event`, `fail_outbox_event`. The notification-worker's
  `failEvent` intentionally swallows `fail_outbox_event` errors with a
  documented lease-expiry safety net — an outbox reliability mechanism, not a
  financial write.

### Critical financial writes are all error-checked
- `process_verified_payment` — `src/app/api/webhooks/paystack/route.ts:346-364`
  (`if (procErr) {... return 500}`).
- `approve_payout_request` / `reject_payout_request` —
  `admin/finance/payouts/[id]/{approve,reject}/route.ts:20-32,26`.
- `approve_refund_request` / `reject_refund_request` —
  `admin/finance/refunds/[id]/{approve,reject}/route.ts:42,36`.
- `create_booking` — `student/bookings/route.ts:193`.

**Conclusion:** the originally-flagged reconciliation defect is resolved. No
silent masking of payout-approved-but-ledger-write-failed is possible.

---

## 3. Concern 2 — Proxy/session failure + correlation-ID propagation

### 3.1 Correlation-ID propagation (HTTP/log path): sound
- `src/lib/api/correlation.ts` — `CORRELATION_ID_HEADER = "x-correlation-id"`
  (`:53`), `newCorrelationId()` via Web Crypto `randomUUID()` (`:48-50`),
  `isValidCorrelationId()` with strict validation rejecting empty, >128 chars,
  whitespace/control chars (`:82-88`), `resolveCorrelationId()`
  (`:106-108`), `readCorrelationId()` (`:114-122`), `stampCorrelationId()`
  (`:129-134`).
- `src/proxy.ts:86-90` resolves the id ONCE and re-stamps it onto the request
  header so the downstream handler inherits the same id.
- `src/lib/api/handler.ts:110-113` re-reads and re-sets the header so audit
  RPCs see the same value.
- Every response stamps the id (`proxy.ts:141`, cron/worker responses, etc.).
- The id is bound into every Pino log line as `correlationId`
  (`src/lib/api/logger.ts:509`).

### 3.2 Audit-DB correlation-ID divergence — **FIXED IN THIS BATCH**

**Defect (pre-fix):** `getRequestContext()` (`src/lib/api/request-context.ts`)
generated a **fresh** UUID per call via `randomUUID()` instead of reading the
`x-correlation-id` header that the proxy/handler had already resolved and
stamped. Consequently, the `correlation_id` written to the `audit_logs` table
by routes that pass `ctx.correlation_id` (payout/refund approve+reject, admin
users roles) did **not** match the `correlationId` emitted on the HTTP
response or in structured logs — breaking the audit-DB ↔ HTTP trace link.

**Fix applied:** `getRequestContext()` now resolves the correlation id from
the `x-correlation-id` header via `readCorrelationId(request.headers)` (which
preserves a valid client-suggested id or generates a fresh UUID), falling
back to `randomUUID()` only when `request` is null. The contract (always
returns a non-empty `correlation_id`) is preserved; the trace link is now
consistent end-to-end.

**Files changed:** `src/lib/api/request-context.ts` (1 file, ~30 lines).

**Verification:**
- `npm run typecheck` — PASS (exit 0).
- `npx vitest run src/__tests__/api/api2_batch4_admin_validation.test.ts` —
  29/29 PASS (the test mocks `getRequestContext` and still satisfies the
  contract).
- Full unit suite — 928 passed, 33 skipped, 0 failed (no regressions).

**Callers (5 routes) — behavior preserved, no caller changes required:**
- `src/app/api/v1/admin/finance/payouts/[id]/approve/route.ts:18`
- `src/app/api/v1/admin/finance/payouts/[id]/reject/route.ts:24`
- `src/app/api/v1/admin/finance/refunds/[id]/approve/route.ts:40`
- `src/app/api/v1/admin/finance/refunds/[id]/reject/route.ts:34`
- `src/app/api/v1/admin/users/[id]/roles/route.ts:159`

### 3.3 Session-failure handling: sound
- `src/proxy.ts:80-150` (`proxyApiV1`): for `/api/v1/*`, refreshes the Supabase
  session via `supabase.auth.getUser()`; if `!user`, returns a stable **401**
  envelope `{ error: { code: "unauthenticated", ... } }` with `x-correlation-id`
  stamped (`:131-142`). On Supabase unreachability it **fails open**
  (`:120-123`) so a transient outage doesn't lock out every API client; the
  per-route `requirePermission` + RLS remain authoritative.
- Page routes (`proxy.ts:252-257`): protected dashboard paths redirect to
  `/login` (fail closed for pages).
- `src/lib/supabase/auth-service.ts:322-391` (`getCurrentSession`): client-side;
  returns `null` on no user / suspended account / unresolvable role; the outer
  catch swallows and returns null (appropriate — surfaces "no session" to the
  React layer, which routes to `/login`).
- `withErrorHandling` (`src/lib/api/response.ts:86-118`) maps `AuthError`
  (carrying `.status` 401/403/404/400) to the structured `fail()` envelope with
  the shared correlationId.

**No swallowed session error in the API path.**

### 3.4 Proxy behaviour
- There is **no `next.config.ts` rewrites/proxy** — only `headers()` and
  `images` config.
- The "proxy" is `src/proxy.ts`, the Next.js middleware (named `proxy`). It is
  not an HTTP forwarding proxy; it runs in-process on matched requests.
- No `/api/proxy` or forwarding routes exist. The matcher excludes
  `api/public`, `api/webhooks`, `api/cron`, `api/internal`; only `/api/v1/*`
  and page routes are matched.
- Correlation-ID propagation through the proxy is correct (resolved once,
  stamped on request + 401 response + passthrough response).

---

## 4. Concern 3 — Logging coverage + sensitive-data redaction

### 4.1 Structured logger: robust
`src/lib/api/logger.ts` (Pino, server-only):
- `REDACT_PATHS` (`:111-327`) — ~150 paths censored to `"***"` (censor keeps
  the key visible): `authorization`, `cookie`/`set-cookie`, `password`/
  `secret`, `token`/`accessToken`/`refreshToken`/`jwt`/`session`,
  `api_key`/`apiKey`/`private_key`, `serviceRoleKey`/`SUPABASE_SERVICE_ROLE_KEY`,
  `paystackSecretKey`/`PAYSTACK_SECRET_KEY`, `connectionString`/`DATABASE_URL`,
  KYC (`bvn`, `nin`, `idNumber`, `documents.*.url`/`signedUrl`), PCI
  (`cardNumber`, `cvc`, `cvv`, `pan`), `signedUrl`/`privateUrl`.
- `serializeErr(err)` (`:347-378`) — emits only `error_name`, opaque `code`
  (SQLSTATE, ≤20 chars), `status`, `stack_summary` (first 5 `at ` frames);
  deliberately omits `message`/`details`/`hint`.
- Levels per tier: prod `info`, dev `debug`, test `fatal` (silent).

### 4.2 Gap — raw `console.*` bypasses redaction: **REQUIRES APPROVAL**
- **98 `console.*` calls in `src/app/api`** bypass the Pino redaction +
  `serializeErr` safety net. 89 are `console.error` interpolating raw
  `error.message`/`details`/`hint` (PostgREST/DB text) plus identifiers
  (`profileId`/`userId`/`caseId`/`attemptId`). 57 of those files do not import
  the structured logger at all.
- Representative: `src/app/api/v1/student/bookings/route.ts:250-257` logs the
  parsed booking `payload` (user-supplied unit_id, property_id, dates) via
  `console.error`; `src/app/api/v1/referrer/finance/{ledger,overview,payouts}/route.ts`
  log raw `error.code`+`error.message`+`profileId`.
- **No direct token/secret interpolation in logs** was found (no
  `authorization`/`cookie`/`password`/`Bearer` values logged).
- **Why not fixed here:** the `apiHandler` creates a per-request logger
  (`handler.ts:117`) but does **not** expose it to route handlers, so migrating
  the 98 sites requires either (a) changing the handler's route-context
  contract (a response-envelope/handler-contract change touching every route)
  or (b) adding a logger import+instantiation in 59 files. Both are broad
  changes that the programme scope explicitly excludes ("Do not rewrite all
  API routes", "Preserve the established response envelope"). Recorded as
  **Recommendation RB-2** (§6) — REQUIRES APPROVAL.

### 4.3 `src/lib` console calls
`src/lib/notifications/{notify,push,sms}.ts` and `src/lib/supabase/admin.ts`
have raw `console.*` interpolating `recipientId` and `notifError.message`.
Same gap class as §4.2; same recommendation.

---

## 5. Concern 4 — Skipped tests inventory

### Result: **34 skipped tests, all in one file, one reason.**

All 34 `it.skip(...)` live in `src/__tests__/integration/blocked.test.ts`.
The file header (`:1-18`) gives a single shared reason applying to all 34:
they require a live environment absent in the sandbox:

- A running Next.js dev server (`next dev -p 3001`).
- A live TEST Supabase project (`.env.local` with real TEST credentials).
- Paystack TEST mode (`sk_test_*`) for payment/webhook tests.
- Upstash Redis for rate-limit success-path tests.

A `BLOCKED_REASON` constant (`:24-26`) is referenced inside each test body
via `expect.unreachable(BLOCKED_REASON)`. The header explicitly states
"DO NOT mark these PASS. They are BLOCKED."

| Reason | Count |
|---|---|
| Missing live TEST environment (Next.js dev + TEST Supabase + Paystack TEST + Upstash Redis) | 34 |
| Missing fixture | 0 |
| Flaky | 0 |
| Pending implementation | 0 |

No `it.todo`/`test.todo`/`describe.skip`/`xit`/`xtest` anywhere in `src/` or
`e2e/`. (The runtime reports 33 skipped because one is a file-level skip.)

The blocked scenarios cover: authentication (401/403/404 concealment), RLS
ownership/assignment enforcement, booking state transitions + GiST exclusion,
payment idempotency + re-verification, ledger reversing entries, separation
of duties, root_admin protections + MFA, webhook signature/idempotency, and
rate limiting. These are **meaningful behavioural coverage** that cannot be
satisfied without a live TEST database — **GAP-7** remains blocked on the
isolated TEST database/read-only inspection setup, as previously reported.

---

## 6. Recommendations (require separate approval)

- **RB-1 — Harden the 11 unchecked `log_audit_event` RPCs.** Add
  `const { error: auditErr } = await svc.rpc("log_audit_event", ...)` and
  log (not throw) on failure, matching the pattern already used in the admin
  verification/refund/user-status routes. *Resolves the Group-A observability
  gap; an isolated, mechanical change across 11 files — but still a
  multi-file source change, presented for approval.*
- **RB-2 — Route the 98 raw `console.*` calls through the structured logger.**
  Requires exposing the per-request logger from `apiHandler` to route
  handlers (a handler-contract change) OR adding logger instantiation per
  file. *Material architecture change; REQUIRES APPROVAL. Not actioned.*
- **RB-3 — Provision an isolated TEST database / read-only inspection setup.**
  Unblocks the 34 skipped integration tests (GAP-7) and enables the
  schema/RLS verification that Batches C and D require for full closure.
  *Infrastructure dependency; REQUIRES APPROVAL.*

---

## 7. Summary

| Item | Status |
|---|---|
| Reconciliation `svc.rpc(...).then(() => null).catch(() => null)` | **PASS** — fixed prior, no longer reachable; verified |
| Correlation-ID HTTP/log propagation | **PASS** — sound end-to-end |
| Audit-DB correlation-ID divergence | **PASS** — fixed in this batch, verified (typecheck + 928 unit tests) |
| Session-failure handling | **PASS** — 401 with correlation ID; fail-open on Supabase outage is documented and RLS-backed |
| Proxy behaviour | **PASS** — middleware-only, correct correlation-ID propagation |
| Structured-logger redaction | **PASS** — ~150 redact paths + `serializeErr` |
| Raw `console.*` redaction gap | **REQUIRES APPROVAL** — 98 sites bypass redaction; fix is a material architecture change (RB-2) |
| Skipped tests | **BLOCKED** — 34 tests require live TEST env (GAP-7); correctly marked BLOCKED, not PASS |
| API-3 / PROD certification | **NOT VERIFIED** — cannot certify without the 34 integration tests passing against a live TEST env |

**Source change in this batch:** `src/lib/api/request-context.ts` (1 file).
**No API-route, response-contract, migration, RLS, grant, role, RPC, payment,
booking, refund, or payout changes.** No PROD access. No lockfile change
committed (the pre-existing lockfile drift at `c81c7cb` is recorded as a
finding for Batch F).
