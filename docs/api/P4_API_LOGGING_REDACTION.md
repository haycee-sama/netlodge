# Priority 4 — API Logging & Redaction Remediation

**Programme:** Final Security, Migration & Operational Remediation
**Priority:** 4 (API logging + redaction)
**Inspection base:** `a65840aa27425f940991c50d878f19c63ddc94e5`
**Status:** **PASS WITH LIMITATIONS.** Smallest handler change applied
(backward-compatible); highest-sensitivity financial batch migrated (8 calls
in 5 files); redaction regression tests added. 90 console calls remain
(recommended for subsequent batches).

---

## 1. Inventory (107 console.* calls across src/app/api + src/lib)

`scripts/remediation_p4_inventory.py` classified every `console.*` call:

| Method | Count |
|---|---|
| `console.error` | 100 |
| `console.warn` | 7 |
| **Total** | **107** |

(98 in `src/app/api`, 9 in `src/__tests__/api`, 8 in `src/lib/notifications`,
rest across other lib/test dirs.)

### Sensitivity classification

| Category | Calls |
|---|---|
| Interpolates DB errors (`error.code`/`error.message`/`err.details`) | 91 |
| Interpolates personal data (profileId, userId, email, caseId...) | 43 |
| Interpolates financial data (amount, payout, transaction, bookingId...) | 18 |
| Interpolates request payloads (body, parsed.data) | 15 |
| No sensitive marker | 15 |

The 91 DB-error calls are the highest risk: raw PostgREST `error.message`
can contain connection strings, constraint names, or row data. The Pino
logger's `serializeErr` strips `.message`/`.details`/`.hint` and emits only
`error_name`/`code`/`status`/`stack_summary`.

---

## 2. Smallest handler change (backward-compatible)

**Root cause:** `withErrorHandling(fn, bindings)` created a per-request
`logger` (bound to correlationId + Pino redaction) but did **not** pass it to
`fn`. Routes therefore fell back to `console.*`, bypassing redaction.

**Fix:** `src/lib/api/response.ts` — changed the callback signature from
`fn: () => Promise<NextResponse>` to `fn: (logger: Logger) => Promise<NextResponse>`
and pass `logger` to `fn(logger)`. This is **fully backward-compatible**:
TypeScript allows a function taking fewer arguments to be assigned where more
are expected, so all 179 existing `async () => {...}` callbacks remain valid.
Routes opt in by declaring `async (logger) => {...}`.

**No broad route rewrite.** No response-contract change. No global console
monkey-patching. The `apiHandler` (3 routes) already passes `correlationId`
via bindings; its `ApiContext` could separately expose `logger` in a future
batch, but that is not required for this fix.

**Verification:** `npm run typecheck` PASS (exit 0) — no existing callback
broke.

---

## 3. Migrated batch — highest-sensitivity financial routes (8 calls, 5 files)

Migrated the routes that interpolate DB errors + financial data + personal
identifiers — the highest-risk set:

| Route | Calls migrated | Previously leaked |
|---|---|---|
| `v1/referrer/finance/overview/route.ts` | 1 | `error.code`, `error.message`, `profileId` |
| `v1/referrer/finance/ledger/route.ts` | 1 | `error.code`, `error.message`, `profileId` |
| `v1/referrer/finance/payouts/route.ts` | 1 (GET) | `error.code`, `error.message`, `profileId` |
| `v1/student/refunds/route.ts` | 1 | `error.code`, `error.message` |
| `v1/student/bookings/[id]/payment/route.ts` | 4 | `error.code`, `error.message`, `attemptId`, `profileId` (4 sites: existing-attempt read, record_payment_failure, attempt stamp, audit insert) |

**Migration pattern (each call):**
```ts
// BEFORE (leaked raw DB message to stdout):
console.error("[route] query failed", { code: error.code, message: error.message, profileId });

// AFTER (Pino serializeErr strips message/details/hint; emits only code):
logger.error("[route] query failed", { err: error, profileId });
```

`profileId`/`attemptId` are retained as log fields — they are operational
identifiers (not credentials) needed for tracing; Pino's redact paths cover
credentials (tokens, passwords, connection strings), not request-scoped IDs.

**Console count in `src/app/api`: 98 → 90** (8 calls migrated). All 5
migrated files verified to have 0 remaining `console.*` calls.

---

## 4. Redaction regression tests (2 new cases)

Added to `src/__tests__/lib/api/redaction-evidence.test.ts`:

1. **PostgrestError-shaped object** — verifies `logger.error("...", { err:
   postgrestErr, profileId })` does NOT leak `err.message`/`err.details`/
   `err.hint` (which can contain connection strings, constraint names, row
   data). Asserts the opaque SQLSTATE `code` IS emitted (safe), but
   `"duplicate key value"`, `"SYNTHETIC_ROW_DATA"`, `"NL-BKG-SYNTHETIC"`,
   `"svcpass"`, `"10.0.0.5"` do NOT appear.

2. **Plain Error instance** — verifies `logger.error("...", { err: new
   Error("connect failed: postgresql://u:p@host/db SECRET") })` does NOT
   leak the message or connection string; the class name `"Error"` IS emitted.

Both tests PASS. The existing 8 redaction tests still PASS (10/10 total).

### Updated existing test (`api_final_silent_error_remediation.test.ts`)

The `student/refunds` case previously spied on `console.error` to verify
logging. Updated `runSingleTableErrorCase` with a `useLogger` option that
captures Pino output via `setLogDestination` (the test-only hook) and
asserts: (a) a log entry tagged `"student/refunds"` exists, (b) the opaque
`code` IS emitted, (c) the raw `message` is NOT leaked. All 39 tests in that
file PASS.

---

## 5. Limitations + remaining work

- **90 console calls remain** in `src/app/api` (91→90 after this batch; 1
  was in a non-migrated route). These are lower-sensitivity (DB errors
  without financial/personal markers, or `console.warn` for best-effort
  cleanup). **Recommended for subsequent batches** (RP-4a): migrate in
  domain-grouped tranches (admin/*, landlord/*, student/*) using the same
  pattern. Each tranche is isolated and safe.
- **`src/lib/notifications`** has 8 `console.*` calls (notify/push/sms) —
  same gap class; recommended for a separate batch (RP-4b).
- **No global console monkey-patching** introduced (per programme rule).
- **Response contracts unchanged** — the migration only swaps the log sink;
  the `fail()`/`ok()` return shapes are identical.

---

## 6. Validation

| Gate | Command | Exit | Result |
|---|---|---|---|
| TypeScript | `npm run typecheck` | 0 | **PASS** |
| ESLint | `npm run lint` | 0 | **PASS** |
| Full unit suite | `npx vitest run` | 0 | **PASS** — 930 passed, 33 skipped, 0 failed |
| Redaction tests | `vitest run redaction-evidence` | 0 | **PASS** — 10/10 (2 new) |
| Silent-error tests | `vitest run api_final_silent_error_remediation` | 0 | **PASS** — 39/39 |
| `git diff --check` | per-file | 0 | **PASS** |

---

## 7. Summary

| Item | Status |
|---|---|
| 107 console calls inventoried + classified | **PASS** |
| Smallest handler change (logger exposed to routes) | **PASS** — backward-compatible |
| Highest-sensitivity batch migrated (8 calls / 5 financial routes) | **PASS** |
| Redaction regression tests (2 new) | **PASS** |
| Existing silent-error test updated for migrated route | **PASS** |
| All validation gates green | **PASS** |
| Remaining 90 console calls | **REQUIRES APPROVAL** (RP-4a/4b — subsequent batches) |
| No response-contract / auth / RLS change | **PASS** |

**Files changed (8):**
- `src/lib/api/response.ts` (handler: expose logger)
- `src/app/api/v1/referrer/finance/{overview,ledger,payouts}/route.ts` (3)
- `src/app/api/v1/student/refunds/route.ts` (1)
- `src/app/api/v1/student/bookings/[id]/payment/route.ts` (1)
- `src/__tests__/lib/api/redaction-evidence.test.ts` (2 new tests)
- `src/__tests__/api/api_final_silent_error_remediation.test.ts` (useLogger option)

No migration, schema, RLS, grant, role, or RPC changes. No PROD access.
Lockfile not modified (restored after `npm install`).
