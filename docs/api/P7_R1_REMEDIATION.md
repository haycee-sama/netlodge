# P7-R1 — Small Security and Logging Fixes (Completed)

**Programme:** Final Security, Migration & Operational Remediation
**Batch:** P7-R1 (the three low-severity source defects from the P7 audit)
**Base:** `0ccdcfa` (P7 audit publish)
**Status:** **COMPLETE — published.** P7-R2/R3/R4 and P8 await a further
explicit Chief Engineer decision.

This document records exactly what changed, why, the validation results, and
the residual items that remain out of scope for this batch.

---

## 1. Scope delivered

Three confirmed source defects from the P7 audit (`P7_SECURITY_OPERATIONS_AUDIT.md`
§9.1) were remediated. No other work was performed.

### F1 — Notification worker logging (`P7-F1`)

**File:** `src/app/api/internal/notification-worker/route.ts`

The stray `console.error` in `processEvent`'s email-delivery catch block was
replaced with the structured job logger.

- `processEvent` now receives the `JobLogger` instance (created in `POST`) so
  the email-failure line carries the batch correlation id and goes through
  Pino's redaction path.
- The log line emits only `eventId` + the sanitized error message
  (`sanitizeError` strips secrets, DB internals, and schema details). The
  recipient email, subject, and message body are never logged.
- Email failure remains non-fatal — in-app delivery already succeeded, so the
  outbox event is still marked `delivered`. Failure/retry behavior is
  unchanged.

### F2 — Security-drift correlation IDs (`P7-F2`)

**File:** `src/app/api/cron/security-drift/route.ts`

The route was aligned with the correlation-id convention used by the other
eight cron routes.

- `createRequestLogger({ route })` (no correlation id) was replaced with
  `createJobLogger("cron/security-drift", correlationId)`, where
  `correlationId` is resolved from the incoming `x-correlation-id` header (or
  freshly generated) via `resolveCorrelationId` — the same helper the other
  crons use.
- The `CORRELATION_ID_HEADER` is now set on **every** response path: 401
  (unauthorized), 500 (check_failed), and 200 (completed). A `correlationId`
  field is also included in each JSON body.
- Response bodies, status codes, check behavior, and cron authentication
  semantics are preserved.

### F3 — Constant-time cron secret comparison (`P7-F3`)

**File:** `src/app/api/cron/security-drift/route.ts`

The length-then-`===` comparison in `authenticate()` was replaced with
`crypto.timingSafeEqual` from `node:crypto`.

- A missing or empty configured `CRON_SECRET` never authenticates a request
  (returns `false` before any comparison).
- A missing or empty supplied token is rejected.
- A supplied token whose length differs from the configured secret is
  rejected before the comparison (unavoidable: `timingSafeEqual` cannot
  compare unequal-length buffers; this leaks only the secret *length*, not
  its content).
- Equal-length buffers are compared in constant time inside a `try/catch`
  guard.
- The unauthorized response contract (401, `{ error: "Unauthorized" }`) is
  preserved. The secret is never logged.
- **Next.js 16 compatibility:** `node:crypto` is available in the Node.js
  runtime that backs server-side route handlers and the middleware/proxy
  edge. `timingSafeEqual` is a stable Node API (no experimental flag).

---

## 2. Files changed

| File | Change |
|---|---|
| `src/app/api/internal/notification-worker/route.ts` | F1: `processEvent` accepts `logger`; stray `console.error` → `logger.error` |
| `src/app/api/cron/security-drift/route.ts` | F2: `createJobLogger` + correlation id on all response paths; F3: `timingSafeEqual` |
| `src/__tests__/app/api/cron/security-drift.test.ts` | F2/F3 regression tests (11 new); mock updated to `job-logger`; a leftover debug `console.log` removed |
| `src/__tests__/app/api/internal/notification-worker-email-logging.test.ts` | F1 regression tests (4 new, new file) |

No migrations, SQL, RLS, grants, functions, roles, permissions, dependencies,
or lockfiles were changed. No other cron routes were touched. No application
behavior outside the three approved fixes was changed.

---

## 3. Validation results

| Gate | Command | Result |
|---|---|---|
| Typecheck | `tsc --noEmit` | **exit 0** |
| Lint | `eslint .` | **exit 0** |
| Unit tests | `vitest run` | **945 passed, 33 skipped, exit 0** |
| Production build | `next build` | **exit 0** |

The 33 skipped tests are the live integration tests in
`src/__tests__/integration/blocked.test.ts`, which require a live Next.js
server + isolated TEST Supabase + Paystack TEST + Upstash. They remain
explicitly skipped and are **not** represented as passed.

### New regression coverage (15 tests)

- **F1** (4 tests): email-delivery failure logs via `logger.error` (not
  `console.error`); carries the correlation id; logs only sanitized error +
  event id (no recipient email/subject/body/raw secret); preserves delivery
  semantics (event still marked delivered).
- **F2** (4 tests): correlation id echoed as header + in body on 401, 500,
  and 200; logger bound with the resolved id.
- **F3** (7 tests): valid secret authenticates; wrong same-length secret
  rejected; wrong different-length secret rejected; missing configured secret
  rejected; empty configured secret rejected; no bearer token rejected; no
  secret material logged on rejection.

---

## 4. Residual items (out of scope for R1)

These were **not** addressed in this batch and remain as recorded in the P7
audit:

1. **Other 8 cron routes still use non-constant-time `CRON_SECRET`
   comparison.** F3 fixed only `security-drift` per the approved scope. The
   other 8 crons (`reconciliation`, `notification-worker`, `risk-scan`,
   `saved-searches`, `process-agent-commissions`, `process-deletions`,
   `retention`, `config-activate`) share the identical length-then-`===`
   pattern. A shared `authenticate` helper would let a future batch apply
   `timingSafeEqual` to all crons at once — flagged for Chief Engineer
   decision.
2. **89 remaining `console.*` calls** in `src/app/api` (P7-D2 / proposed
   batch P7-R3).
3. **Alert delivery** (P7-F4, HIGH) — proposed batch P7-R2.
4. **33 skipped integration tests + isolated TEST DB** (P7-B1/B2) — proposed
   batch P7-R4.

---

## 5. Publication

- Staged: only the 2 source files + 2 test files + this document.
- Committed and pushed to `feature/api-programme-1a-1b-1c`.
- `origin/main` unchanged.
- Original checkout preserved.

See the commit message for the exact hash and verification details.

---

# P7-R1 Acceptance Corrections (follow-up)

**Review of:** commit `b68f9a3` (P7-R1 publish)
**Base for corrections:** `8f09511` (the feature branch had advanced 11 benign
parallel commits — DB migrations 0117–0121, API/proxy fixes — on top of
`b68f9a3`; none touched this scope).
**Status:** **COMPLETE — published.** Two narrowly scoped corrections only.

## What changed

### F2 correction — restore response body compatibility

In `src/app/api/cron/security-drift/route.ts`:

- The `correlationId` JSON body field was **removed** from all three response
  paths (401, 500, 200). The bodies now match the exact pre-P7 shapes:
  - 401: `{ error: "Unauthorized" }`
  - 500: the original `check_failed` envelope (status, check_failed_reason,
    drift_issues, drift_count, payouts_enabled, stuck_notifications,
    unallocated_bookings, rls_check_ran)
  - 200: the original `completed` envelope.
- `CORRELATION_ID_HEADER` (`x-correlation-id`) is **kept** on every response
  path (401, 500, 200) as a response HEADER. The correlation id is still
  resolved from the incoming header (or freshly generated) and bound to the
  structured logger.
- Status codes, authentication semantics, and security-drift check behavior
  are unchanged. No other API response contracts were touched.

### F3 correction — fixed-length constant-time comparison

The length-then-`timingSafeEqual` design in `authenticate()` had a
length-dependent early exit (`token.length !== expected.length`), so it was
**not** fully constant-time. It was replaced with a fixed-length design:

1. Reject a missing or empty configured `CRON_SECRET`.
2. Reject a missing or empty supplied value.
3. Derive a fixed-size 32-byte SHA-256 digest from **both** the supplied
   value and the configured secret (`createHash("sha256")`).
4. Compare the two equal-length (32-byte) digest buffers with
   `crypto.timingSafeEqual`.

**Why fixed-length (digest-based) and not length-guarded raw buffers:**
`crypto.timingSafeEqual` throws on unequal-length inputs, which forces a
length guard before it can be used on raw secrets of unknown length — and
that length guard leaks the configured secret's *length* to a timing
attacker. Hashing both sides to a fixed 32 bytes first eliminates the
length-dependent branch entirely, so the comparison that decides
authentication is fully constant-time. The SHA-256 computation itself is not
constant-time, but its timing depends only on each input's own length (which
the attacker controls for their own value and which is a fixed deployment
property for the configured secret) — it reveals nothing about the secret's
*content*. No secret, digest, or derived material is ever logged.
`createHash` and `timingSafeEqual` are stable `node:crypto` APIs available in
the Node.js runtime backing server route handlers and the proxy edge under
Next.js 16.

**A length-guarded raw-buffer `timingSafeEqual` is deliberately NOT described
as fully constant-time, and is not used.**

## Files changed (corrections)

| File | Change |
|---|---|
| `src/app/api/cron/security-drift/route.ts` | F2: `correlationId` removed from all 3 JSON bodies (header kept); F3: digest-based fixed-length `timingSafeEqual` |
| `src/__tests__/app/api/cron/security-drift.test.ts` | F2 tests assert original body shapes + header on every path; F3 tests cover all 7 required cases + no-leak |

The F1 (notification-worker) fix was **not** modified — no regression was
found. No other cron routes were touched. No shared authentication helper was
created. No database, migration, SQL, RLS, grant, role, permission,
dependency, or lockfile changes.

## Validation (corrections)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `tsc --noEmit` | **exit 0** |
| Lint | `eslint .` | **exit 0** |
| Unit tests | `vitest run` | **946 passed, 33 skipped, exit 0** |
| Production build | `next build` | **exit 0** |

The 33 live integration tests remain explicitly skipped and are not
represented as passed.

### F3 test coverage (all 7 required cases)

Correct secret authenticates; incorrect same-length secret rejected;
incorrect different-length secret rejected; missing supplied secret rejected;
empty supplied secret rejected; missing configured secret rejected; empty
configured secret rejected; plus a no-leak test asserting no secret or digest
material appears in any log line.

## Publication (corrections)

- Committed and pushed to `feature/api-programme-1a-1b-1c`.
- Local/remote parity verified.
- `origin/main` unchanged (`4f0b87e`).
- Original checkout preserved.

See the correction commit message for the exact hash and verification details.

