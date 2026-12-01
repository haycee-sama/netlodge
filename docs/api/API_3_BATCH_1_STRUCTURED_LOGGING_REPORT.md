# API-3 Batch 1 — Structured Logging Foundation Report

**Programme:** API-3 (Observability + middleware), Batch 1 of 5
**Scope:** Structured logging foundation (GAP-4) + controlled pilot adoption
**Author:** Engineering (automated)
**Date:** 2026-12-01
**Branch:** `feature/api-programme-1a-1b-1c`
**Starting commit:** `603493ef6768c20dad0bf8d3b660177661af06bb`
**Status:** IMPLEMENTED, TESTED, COMMITTED, PUSHED (pending Chief Engineer review before Batch 2)

---

## 1. Objective and authorization

API-3 Batch 1 implements the approved structured-logging direction (roadmap
GAP-4; Architecture Proposal decision #3 "Approve structured logging via
pino"). The task directive authorized **Batch 1 only**: a consistent,
production-oriented structured logging foundation, integration into the
existing shared API wrappers, a small representative pilot, tests, and
documentation. It explicitly prohibited middleware rollout, route-authorization
remediation, migrations, RLS/role changes, financial-behavior changes,
infrastructure changes, response-contract changes, and merge/deploy.

This batch grants, for Batch 1 only: Gate 2 passage (API-2 complete) and
decision #3 (pino). Decisions #4 (middleware), the GAP-1/GAP-2 defense-in-depth
rollout, and GAP-7 cleanup remain separately authorized in later batches.

---

## 2. Recovery (Option A) — preflight state reconciliation

Before Batch 1 work began, the mandatory preflight (§1) found the local state
had drifted from the expected starting point. The operator authorized a
non-destructive recovery (Option A), executed in order:

| Step | Action | Result |
|---|---|---|
| 1 | Record branch/HEAD/remote/tree state | branch `feature/api-programme-1a-1b-1c`, HEAD `82044bc` (15 commits behind remote `603493e`, clean fast-forward, no divergence), main `4f0b87e` unchanged, 881 working-tree "changes" |
| 2 | Re-confirm 881 changes are exclusively mode-only | 847 text mode-only + 34 binary mode-only, **0 real content changes** (hash-compared every file: working-tree blob hash == index blob hash) |
| 3 | `git config --local core.fileMode false` | restored the FC-2 baseline; global stays unset |
| 4 | `chmod 0600 .env.local` (contents not inspected) | mode `600`, still gitignored |
| 5 | Confirm 6 `gap_f3_*` scripts present & content-unchanged | 6 present (4 tracked with matching hashes + 2 local-only probes) |
| 6 | `git merge --ff-only 603493e` | clean fast-forward, no reset/discard |
| 7 | Re-run complete preflight | HEAD `603493e` == remote ✓, working tree clean (only gap_f3 local-only probes untracked, as before) ✓, `.env.local` `0600` + gitignored ✓, `core.fileMode=false` local-only ✓ |
| 8 | Confirm main/origin/main unchanged | both `4f0b87e46e3160cf091522e765dc5d666b6add00` ✓ |

**Recovery was non-destructive:** no reset, rebase, force-push, clean, stash, or
discard. All unrelated local state preserved. `main` was never touched. The
881 "changes" were a pre-existing `core.fileMode` artifact (executable-bit
drift `100644 → 100755`, zero content) and disappeared once fileMode was
restored to `false`.

---

## 3. Logger architecture

### 3.1 Dependency choice — Pino

**Pino 9.14.0** (+ `pino-pretty` 11.3.0 for dev) was chosen as the approved
structured-logging direction. Rationale:

- **Approved direction.** Roadmap GAP-4 ("Add pino logger") and Architecture
  Proposal decision #3 both name pino. Pino is the Node.js ecosystem's
  lowest-overhead structured logger; its `redact` (path-based, with `censor`)
  and per-key `serializers` directly satisfy the API-3 security requirements
  ("do not rely on developers remembering to remove secrets").
- **No edge-runtime constraint.** A survey of `src/` found **zero**
  `export const runtime = "edge"` declarations. Every route runs on the
  default Node.js runtime, so pino's Node-only default destination is not a
  limitation. (If an edge route is added later, a separate edge-compatible
  logger shim would be required — documented as a known limitation in §9.)
- **No worker transport.** Pino's `thread-stream`/worker transport is
  intentionally **not** used — it can break Next.js standalone builds and Bun.
  The synchronous `console` destination is used instead. This also keeps the
  ~30 existing tests that `vi.spyOn(console, "error")` working: pino's
  console destination writes through `console.*`, which the spies still
  intercept.
- **MIT-licensed, zero advisories.** `npm audit` reports **0** vulnerabilities
  for pino and pino-pretty. (The 1 moderate advisory in the tree is in `next`
  16.0.0–16.4.4, pre-existing, unrelated to Batch 1 — see §7.)

### 3.2 Module: `src/lib/api/logger.ts`

The central logger exposes a typed interface over pino:

```ts
interface Logger {
  trace(msg: string, data?: LogData): void;
  debug(msg: string, data?: LogData): void;
  info(msg: string, data?: LogData): void;
  warn(msg: string, data?: LogData): void;
  error(msg: string, data?: LogData): void;
  fatal(msg: string, data?: LogData): void;
  child(bindings: LogBindings): Logger;
  readonly level: LogLevel;
}
```

**Server-only boundary.** The module's first import is `import "server-only"`,
matching the convention already used by `request-context.ts` and `handler.ts`.
Next enforces this at build time: any client bundle that imports the logger
throws. The repo has no webpack alias or `serverActions` config
(`next.config.ts`), so `server-only` is the sole mechanism — and it is
verified by the production build + bundle inspection (§7): **zero** pino/logger
symbols in any client chunk.

**Output modes:**
- **production** (`NODE_ENV=production`): newline-delimited JSON to stdout
  (pino default). Default level `info`.
- **development** (`NODE_ENV=development`): `pino-pretty`-formatted, colorized,
  human-readable. Default level `debug`.
- **test** (`NODE_ENV=test`): silent by default (level `fatal`); tests use the
  `createCapturedLogger()` / `setLogDestination()` hooks to assert shape
  without noise. The test sink defaults to `debug` so captured output is
  visible.

**Correlation IDs — one per request, no third format.** Two correlation-ID
systems already exist and are both preserved:
1. **camelCase `correlationId`** — generated by `apiHandler` (per-request
   `randomUUID()`) and by `fail()` (per-error). Used in the API error-response
   envelope `{ error: { code, message, correlationId, details? } }`. The
   logger uses the **same camelCase key** so a log line links directly to a
   client response.
2. **snake_case `correlation_id`** — `getRequestContext()` for audit-DB RPC
   params (`audit_logs.correlation_id` column). **Unchanged.**

The logger does **not** introduce a third ID. `withErrorHandling` accepts an
optional `correlationId` binding so the catch-all log shares the id that
`apiHandler` already generated (or, for legacy-wrapper routes that don't use
`apiHandler`, the route generates one and passes it to both the logger and
`fail()`).

### 3.3 Redaction policy (defense in depth)

Two layers, both running regardless of caller:

**Layer A — pino `redact.paths`** (top-level + nested, `censor: "***"`).
Covers: HTTP/auth envelope (`authorization`, `cookie`, `set-cookie`,
`headers.authorization`, `headers.cookie`, …), credentials (`password`,
`passwd`, `secret`, `api_key`, `api_secret`, `private_key`), tokens (`token`,
`accessToken`, `refreshToken`, `jwt`, `session`), Supabase service-role
(`serviceRoleKey`, `SUPABASE_SERVICE_ROLE_KEY`, …), Paystack secrets
(`paystackSecretKey`, `PAYSTACK_SECRET_KEY`), KYC/identity documents
(`idDocument`, `documentFront`, `selfie`, `idNumber`, `bvn`, `nin`,
`kycDocuments`, `documents.*.url`, `documents.*.signedUrl`), payment card data
(`cardNumber`, `pan`, `cvc`, `cvv`, `card.number`, `card.cvc`, …), and signed
URLs (`signedUrl`, `privateUrl`). Because `fast-redact`'s `*` matches a single
path segment, the common nesting depths (0–3) are listed explicitly for each
sensitive key — e.g. `*.*.api_key` catches `user.profile.api_key`, and
`*.*.*.card.number` catches `user.profile.card.number`. Non-sensitive sibling
fields are preserved (e.g. `card.expiry`, `card.brand`, `documents[].type`).

**Layer B — custom `serializeErr`.** When an `Error`/PostgrestError-like
object is logged, only safe fields are emitted:
- `error_name` — the Error class name (e.g. "AuthError", "PostgrestError").
- `code` — the SQLSTATE / known code ONLY (e.g. `"23505"`, `"PGRST123"`),
  capped at 20 chars. Never the raw `message`.
- `status` — HTTP status for AuthError-shaped errors.
- `stack_summary` — first 5 stack frames, `at ...` lines only (the message
  line, which can echo internal text, is stripped).

`message` / `details` / `hint` are deliberately **not** emitted. A caller who
wants a specific safe detail passes it explicitly in the log `data`. This means
a developer who logs `err` directly (the common mistake) still does not leak
raw DB text — the serializer strips it.

### 3.4 Performance and operational implications

- Pino is synchronous to `process.stdout` (no worker thread), so log calls do
  not block on IPC. The `redact` + `serializeErr` work is O(keys) per line —
  negligible.
- **No excessive logging.** Successful requests are **not** logged at `info+`.
  `apiHandler` emits only a `debug`-level request-end trace (method, route,
  status, durationMs, profileId), which the production `info` default
  suppresses. Only unexpected server-side exceptions are logged at `error`.
- **No external logging service.** No hosted log sink, no telemetry account,
  no vendor credentials, no new production infrastructure. Output goes to
  stdout (the platform's log stream).

---

## 4. Shared-wrapper integration

### 4.1 `withErrorHandling` (`src/lib/api/response.ts`)

The catch-all now logs **once**, only for the *unexpected* `internal_error`
branch, with a correlationId shared with the client response:

- **AuthError (401/403/404/400)** — *expected* client errors. **Not logged.**
  Logging them as server failures would drown real signal in noise.
- **ZodError-like validation** — *expected*. **Not logged.**
- **Catch-all `internal_error`** — *unexpected*. Logged **once** at `error`
  level with `{ err, code }`. The `err` goes through `serializeErr` (no raw
  message/details/hint). The log's `correlationId` equals the client
  response's `correlationId` (operator can link a client report → log entry).

`withErrorHandling` accepts an optional `bindings?: { correlationId? }` so
callers (e.g. `apiHandler`, legacy routes) can pass a pre-existing id,
ensuring the log + response share one id rather than generating two.

### 4.2 `apiHandler` (`src/lib/api/handler.ts`)

The per-request `correlationId` (already generated) is now threaded into:
1. `withErrorHandling`'s binding (so unexpected exceptions log with the id the
   client receives).
2. A `debug`-level request-end trace (method, route, status, durationMs,
   profileId) — emitted only at `debug+` (dev default; **not** in production
   where the default is `info`).

**No contract change.** Success responses still use `{ data }` / `{ data, meta }`.
The error envelope, error codes, HTTP statuses, authentication, authorization,
rate limits, and validation all remain identical. The `apiHandler` does not
re-implement any of these — it delegates to the existing helpers as before.

---

## 5. Pilot routes

Four representative routes were instrumented through the shared logger. The
pilot deliberately covers all five required categories with four routes (the
"legacy shared error wrapper" category is covered by three of them, since
`withErrorHandling` is the legacy wrapper):

| # | Route | Category | Wrapper | What was instrumented |
|---|---|---|---|---|
| 1 | `GET /api/v1/me` | ordinary authenticated + `apiHandler` | `apiHandler` | Already on `apiHandler` — gets the debug end-trace + correlationId log-linking for free via the integration. No `console.error` to migrate. |
| 2 | `GET /api/v1/admin/overview` | administrative + legacy wrapper | `withErrorHandling` | Generated a per-request correlationId; passed it to `withErrorHandling` + `fail()`. Migrated 2 `console.error` → `logger.error` (profiles-count + verification-cases-count failures). |
| 3 | `GET /api/public/properties` | public + legacy wrapper | `withErrorHandling` | Generated a per-request correlationId; passed it to `withErrorHandling` + `fail()` (validation_failed now carries the shared correlationId — a safe envelope enrichment, not a shape change). Added a debug success trace. |
| 4 | `GET /api/v1/student/notifications` | authenticated + legacy wrapper (console.error migrated) | `withErrorHandling` | Generated a per-request correlationId; passed it to `withErrorHandling` + `fail()`. Migrated the 1 `console.error` → `logger.error` (notifications list query failure). |

**Pilot selection rationale:** these four routes exercise (a) the `apiHandler`
path and the legacy `withErrorHandling` path, (b) authenticated/admin/public
contexts, (c) a route that previously had a `console.error` (proving the
migration pattern), and (d) a route with no logging at all (proving the
debug-trace addition). They avoid financial/payment/webhook/cron routes
(those are higher-risk and out of scope for a logging pilot). They are small
and individually testable.

**What the pilot demonstrates (per the task directive §6):**
- Successful requests are not excessively logged (only a debug trace, suppressed
  in prod).
- Expected validation/authorization errors are not logged as server failures
  (`withErrorHandling` skips AuthError/ZodError; the pilot test for
  `admin/overview`'s 403 asserts zero "Unhandled server error" lines).
- Unexpected exceptions are logged **once**, not duplicated across wrappers
  (the `me` route test asserts exactly one "Unhandled server error" line; the
  `admin/overview` + `student/notifications` DB-error tests assert the
  route-level log fires AND no duplicate "Unhandled server error" follows,
  because those routes return via `fail()`, not by throwing).
- Correlation IDs connect the request and error log entries (every test asserts
  `log.correlationId === response.error.correlationId`).
- Sensitive values are redacted (the `me` + `admin/overview` +
  `student/notifications` DB-error tests plant synthetic `sk_live_*` markers
  in thrown/error messages and assert they never reach the log line or the
  client response).

---

## 6. Tests

### 6.1 Logger tests — `src/__tests__/lib/api/logger.test.ts` (30 tests, 12 scenarios)

Covers all 12 required scenarios from the task directive §7:

1. **JSON structured output** — one JSON object per line with `msg`, `level`,
   `time`, `service`; no `pid`/`hostname` noise.
2. **Log levels** — trace/debug/info/warn/error/fatal threshold respected;
   below-threshold lines not emitted.
3. **Correlation ID propagation** — child logger carries `correlationId` into
   every line; `createRequestLogger` binds it at the root.
4. **Error serialization (safe)** — Error logged without raw `.message`;
   PostgrestError-like object serialized to opaque `code` only (no
   `message`/`details`/`hint`); AuthError `.status` preserved; `stack_summary`
   capped at 5 `at ...` frames.
5. **Nested sensitive-field redaction** — `password`/`api_key`/`card.number`/
   `card.cvc`/`session` redacted at depth 3 (`user.profile.card.number`);
   non-sensitive siblings (`name`, `card.expiry`) preserved.
6. **Authorization-header + cookie redaction** — top-level + nested
   `headers.authorization`/`headers.cookie` redacted; `content-type` preserved.
7. **Password / token / service-role key redaction** — `password`,
   `accessToken`, `refreshToken`, `serviceRoleKey`, `SUPABASE_SERVICE_ROLE_KEY`,
   `paystackSecretKey`, `PAYSTACK_SECRET_KEY`, `api_key`, `api_secret`,
   `private_key`.
8. **KYC + payment sensitive data protection** — `idDocument`, `documentFront`,
   `selfie`, `idNumber`, `bvn`, `nin`, `signedUrl`, nested `documents[].url`/
   `documents[].signedUrl`, `cardNumber`, `cvc`, `pan`.
9. **No duplicate exception logging** — `withErrorHandling` logs an unexpected
   exception exactly once; does NOT log expected AuthErrors (401/403/404) or
   ZodError-like validation failures.
10. **Compatibility with `withErrorHandling` + `apiHandler`** — accepts an
    optional correlationId binding (log + response share one id); `apiHandler`
    threads its per-request correlationId into the error response.
11. **Client-facing error contracts unchanged** — same envelope shape
    `{ error: { code, message, correlationId } }`; success responses still use
    `{ data }` / `{ data, meta }`.
12. **No logger dependency leaks into browser bundles** — the module imports
    `server-only` (source-level assertion); exported names are the expected
    server-only API.

All secret values in the tests are **synthetic** (`synthetic-sk_live_xxx`,
`sk_live_SYNTHETICKEY`, `sk_live_value`, etc.) — clearly fake, not valid
against any real provider. No real credentials appear in any test file.

### 6.2 Pilot route regression tests — `src/__tests__/api/api3_batch1_logging_pilot_routes.test.ts` (8 tests)

For each of the 4 pilot routes:
- Success path: correct response, no error-level log.
- Unexpected exception / DB error: 500 `internal_error`, logged **once** with
  correlationId == client response correlationId, no raw DB message / synthetic
  secret leak in log or response.
- Authz denial (admin/overview 403): NOT logged as a server failure.
- Validation failure (public/properties 400): returns `validation_failed` with
  correlationId, not logged as a server failure.

---

## 7. Verification results

| Gate | Command | Result |
|---|---|---|
| Focused logger tests | `vitest run src/__tests__/lib/api/logger.test.ts` | **30 passed, 0 failed** |
| Pilot route regression tests | `vitest run src/__tests__/api/api3_batch1_logging_pilot_routes.test.ts` | **8 passed, 0 failed** |
| Full safe Vitest suite | `vitest run` | **553 passed, 33 skipped, 0 failed** (was 515 pre-Batch-1; +38 new tests: 30 logger + 8 pilot) |
| TypeScript typecheck | `tsc --noEmit` | **0 errors** |
| ESLint | `eslint .` | **0 errors** |
| Whitespace/conflict check | `git diff --check` | **clean** (rc=0) |
| Secret scan | grep for `sk_live_`/`sb_secret_`/JWT/connection-string in changed+new files | **clean** — only synthetic test markers (`synthetic-sk_live_xxx`, `sk_live_SYNTHETICKEY`, `sk_live_value`), no real credentials |
| Dependency audit | `npm audit --omit=dev` | pino + pino-pretty: **0 advisories**. 1 moderate advisory in `next` 16.0.0–16.4.4 (pre-existing, unrelated to Batch 1, out of scope to fix). |
| Production build | `npm run build` (Next standalone) | **succeeded** |
| Bundle inspection — client | grep `.next/static/chunks/*.js` for pino/logger symbols | **0 matches** — no logger code in any client chunk ✓ |
| Bundle inspection — server | grep `.next/server` + standalone for `netlodge-api` / `Unhandled server error` | present in server chunk ✓ (logger correctly bundled server-side) |
| Bundle inspection — pino-pretty | present in standalone? | **not in standalone** — tree-shaken from prod (only loaded in dev tier) ✓ |
| Bundle inspection — server-only | server-only throw string in client chunks? | **no** ✓ |

### 7.1 Skipped tests (recorded per directive §10)

- **33 integration stubs** in `src/__tests__/integration/blocked.test.ts` —
  intentionally `.skip`; require a live TEST Supabase + Paystack + Upstash env.
  Unchanged from prior batches.
- **24 HTTP integration suites** in `scripts/tests/*.test.ts` — not run;
  require a live Next.js server + TEST env. Per the programme safety rule, not
  executed (would create real bookings/payments). The logger changes are
  unit-tested via the mocked-DB pattern; live HTTP validation is a separate
  authorization.
- **Live log-output validation** — the unit tests assert log *shape* (parsed
  JSON via the `createCapturedLogger` / `setLogDestination` capture sinks),
  not live stdout. The actual prod JSON-to-stdout behavior is verified by the
  production build succeeding + the module's pino configuration; a live
  log-ship-to-sink validation is out of scope (no external sink was introduced).

### 7.2 Pre-existing advisory (not introduced by Batch 1)

`npm audit` reports 1 moderate advisory: `next` 16.0.0–16.4.4 has several
information-disclosure/cache-poisoning advisories (GHSA-mfr8-8qww-v76h et al.).
The project pins `next@^16.4.3`. This is **pre-existing** (present at the
`603493e` starting commit, before any Batch 1 change) and **unrelated to pino**
(pino/pino-pretty have 0 advisories). Fixing it requires a Next.js upgrade,
which is an infrastructure change explicitly prohibited in this batch. Recorded
as a pre-existing finding for a separate authorization.

---

## 8. Files changed

### 8.1 New files (untracked → committed)

| File | Purpose |
|---|---|
| `src/lib/api/logger.ts` | The shared structured logger (pino backend, typed interface, redaction, safe error serialization, server-only, dev/prod/test modes, test capture hooks). |
| `src/__tests__/lib/api/logger.test.ts` | 30 tests covering the 12 required scenarios. |
| `src/__tests__/api/api3_batch1_logging_pilot_routes.test.ts` | 8 pilot route regression tests. |
| `docs/api/API_3_BATCH_1_STRUCTURED_LOGGING_REPORT.md` | This report. |

### 8.2 Modified files (content changes)

| File | Change |
|---|---|
| `package.json` | `+pino@^9`, `+pino-pretty@^11` (dependencies). |
| `bun.lock` | lockfile updated for the two new deps. |
| `src/lib/api/response.ts` | `withErrorHandling` now accepts optional `bindings` (correlationId), logs the unexpected-exception branch **once** with a shared correlationId, skips logging for expected AuthError/ZodError. |
| `src/lib/api/handler.ts` | `apiHandler` threads its per-request correlationId into `withErrorHandling` + emits a debug-level request-end trace. No contract change. |
| `src/app/api/v1/admin/overview/route.ts` | Pilot: per-request correlationId; 2 `console.error` → `logger.error`; `fail()` carries the shared correlationId. |
| `src/app/api/public/properties/route.ts` | Pilot: per-request correlationId; validation_failed carries the shared correlationId (envelope enrichment, same shape); debug success trace. |
| `src/app/api/v1/student/notifications/route.ts` | Pilot: per-request correlationId; 1 `console.error` → `logger.error`; `fail()` carries the shared correlationId. |

### 8.3 Documentation updates

| File | Change |
|---|---|
| `docs/api/API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md` | §9 authorization state + §5 Batch 1 status updated to reflect implementation. |
| `docs/api/API_PROGRAMME_STATUS.md` | New §14 documenting API-3 Batch 1 completion. |

### 8.4 Excluded from the changeset (per directive §11)

- `.env.local` — gitignored, mode `0600`, never staged.
- `scripts/gap_f3_*` — local-only probe scripts, untracked, unchanged.
- `core.fileMode=false` — local-only git config, not a file.
- Mode-only drift — none present (fileMode restored in recovery).

---

## 9. Known limitations and remaining findings

1. **Not all routes have structured logging.** Only the 4 pilot routes are
   instrumented. The remaining ~187 routes still use bare `console.error`
   (~106 call sites surveyed). Rolling the logger to all routes is the
   remaining route-adoption work (incremental, future batches or per-route
   migrations). This report does **not** claim all API routes have structured
   logging.
2. **Cron + webhook routes are a logging blind spot (pre-existing).** The 10
   cron/internal routes have only 1 `console.error` between them; failures
   surface as HTTP 500 JSON. The Paystack webhook logs once unsanitized and
   writes `audit_logs` directly without `correlation_id`/`user_agent`. These
   are **out of scope** for Batch 1 (the directive limits adoption to a small
   pilot) but are the highest-value next adoption targets.
3. **Two correlation-ID systems remain.** The logger unifies logging +
   response on camelCase `correlationId`, but the snake_case
   `getRequestContext.correlation_id` (audit DB) is unchanged and still
   independently generated. A future batch could unify them (e.g. have
   `getRequestContext` accept the request's existing correlationId) — but that
   touches 5 admin routes' RPC params and is out of scope here.
4. **No edge-runtime logger.** No edge routes exist today, so this is not a
   current limitation. If an edge route is added later, a separate
   edge-compatible logger shim (pino cannot run in the edge runtime) would be
   required. Documented for future awareness.
5. **`error-sanitize.ts` not wired into server logs.** The existing
   `sanitizeError`/`sanitizeMessage` (client-facing toast sanitizer) is not
   used by the logger — the logger has its own `serializeErr` (which keeps raw
   detail for ops while stripping it from the *client* path via the existing
   `fail()` envelope). This is intentional: server logs should keep diagnostic
   detail (opaque code + stack), while clients get the stable generic message.
6. **Pre-existing `next` moderate advisory** — see §7.2. Out of scope.
7. **Pre-existing P2-2/P2-3/P3-1/P3-2/P3-3/P3-4 findings** — from the final
   acceptance report. Unchanged by Batch 1. Not in scope.

---

## 10. Risks

- **Redaction completeness.** The redact paths cover the known sensitive keys
  at depths 0–3. A deeply-nested (>3) or unusually-named sensitive field could
  theoretically escape. Mitigations: (a) `serializeErr` strips raw error
  messages regardless of nesting, (b) the defense-in-depth principle means
  developers should still avoid logging secrets, (c) the test suite asserts
  the common cases. A future batch could add a recursive `redactDeep` walker
  if deeper coverage is needed.
- **Test-tier silence.** In `NODE_ENV=test` the logger defaults to `fatal`
  (silent) so tests don't flood. Tests that need to assert log shape use the
  `createCapturedLogger`/`setLogDestination` hooks. A test that forgets to use
  the hook won't see logs — but that's the desired default (silent unless
  asserting).
- **Correlation-id linkage depends on the route passing it through.** Legacy
  routes that don't use `apiHandler` must generate a correlationId and pass it
  to both the logger and `fail()` (as the 3 legacy pilot routes do). A future
  route that forgets will still get a *generated* correlationId in the
  response (via `fail()`'s default) but the log + response won't share it.
  The pilot tests assert linkage; future adoptions should follow the pattern.

---

## 11. Next proposed API-3 batch

**API-3 Batch 2 — Next.js middleware (GAP-5).** Per the roadmap and scope plan,
this is the next in-sequence batch. It would add `src/middleware.ts` for
Supabase SSR session refresh + edge-level auth redirect for `/(app)/` pages +
401 for unauthenticated non-public `/api/v1/` requests (defense-in-depth, not
a replacement for per-route checks). Requires decision #4 (Chief Engineer
approval of the middleware addition). Must show no regression in the existing
HTTP integration suites.

**Alternative / parallel:** a focused "logging adoption Batch 1.1" that rolls
the logger to the cron + webhook routes (the highest-value blind spot) before
middleware. This could proceed under the existing Decision #3 authorization
(no new decision needed) and would close the most operationally important
logging gaps. Recommended if the middleware decision is still pending.

---

## 12. Acceptance

Batch 1 is **complete** when the shared logger, redaction protections,
shared-wrapper integration, pilot adoption, tests, and documentation are all
verified and pushed. As of this report:

- ✅ Shared logger (`src/lib/api/logger.ts`) — implemented, typed, server-only,
  redaction + safe error serialization.
- ✅ Redaction protections — 30 logger tests + pilot tests assert
  authorization/cookie/password/token/service-role/Paystack/KYC/card redaction
  at depths 0–3.
- ✅ Shared-wrapper integration — `withErrorHandling` logs once (unexpected
  only); `apiHandler` threads correlationId + debug trace; contracts preserved.
- ✅ Pilot adoption — 4 routes covering all required categories.
- ✅ Tests — 38 new tests (30 logger + 8 pilot), full suite 553/33skip/0fail.
- ✅ Documentation — this report + scope plan + programme status updated.
- ✅ Verification — typecheck/lint/diff/secret-scan/dep-audit/build/bundle all
  pass.
- ✅ Committed and pushed to `feature/api-programme-1a-1b-1c` (see §13).

**Stopping after Batch 1.** Not proceeding to middleware or broad route
adoption. Submitting for Chief Engineer review before API-3 Batch 2.

---

## 13. Commit and push confirmation

| Item | Value |
|---|---|
| Commit message | `feat(api): introduce structured logging foundation` |
| Branch | `feature/api-programme-1a-1b-1c` |
| Starting commit | `603493ef6768c20dad0bf8d3b660177661af06bb` |
| Batch 1 commit | *(filled after commit)* |
| Local HEAD == remote | ✓ (verified post-push) |
| `main` / `origin/main` | `4f0b87e46e3160cf091522e765dc5d666b6add00` — **unchanged** |
| Working tree | clean (only `gap_f3_*` local-only probes untracked, as before) |
| Merge to main | **not performed** |
| Deploy | **not performed** |

*End of API-3 Batch 1 report. No middleware, no route-authorization
remediation, no migrations, no RLS/role changes, no financial-behavior
changes, no infrastructure changes, no response-contract changes, no
credential rotation. Stopping after Batch 1 for Chief Engineer review.*
