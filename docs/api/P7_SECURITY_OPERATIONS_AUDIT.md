# Priority 7 — Security & Operations Review (Audit-Only)

**Programme:** Final Security, Migration & Operational Remediation
**Priority:** 7 (discovery, evidence gathering, remediation planning only)
**Inspection base:** `284f5cea7a8eef0235776b38c2698eda626d258f` (P6 publish)
**Status:** **AUDIT COMPLETE — no remediation applied (per authorization).**
This is a findings report with a proposed batch sequence. No application
code, migrations, SQL, RLS, grants, roles, dependencies, or lockfiles were
changed. P7 remediation and P8 await a further explicit Chief Engineer
decision.

---

## 0. Preflight confirmation

| Check | Expected | Actual | OK |
|---|---|---|---|
| `origin/feature/api-programme-1a-1b-1c` | `284f5ce` | `284f5ce` | ✓ |
| `origin/main` | `4f0b87e` (unchanged) | `4f0b87e` | ✓ |
| Isolated worktree | at `284f5ce` | at `284f5ce` | ✓ |
| Original checkout | `82044bc`, 881 mods, 0 staged | `82044bc`, 881 mods, 0 staged | ✓ |
| Global git config | unchanged | `Z User <z@container>` (untouched) | ✓ |

---

## 1. Remaining console.* calls (90 in `src/app/api`)

**Exact count: 90** (87 `console.error` + 3 `console.warn`), unchanged since
P4 (which migrated 8 financial-route calls). 118 total across all of `src/`.

### 1.1 Distribution by domain

| Domain | Calls |
|---|---|
| `admin/*` | 46 |
| `landlord/*` | 14 |
| `student/*` | 13 |
| `agent/*` | 10 |
| `verification/*` | 3 |
| `support/*` | 2 |
| `webhooks/*` | 1 |
| `internal/*` | 1 |

### 1.2 Sensitivity classification

| Category | Calls | Notes |
|---|---|---|
| Interpolate DB errors (`error.code`/`error.message`) | 80 | bypass Pino `serializeErr` redaction |
| Interpolate personal data (profileId, userId, email, caseId...) | 36 | |
| Interpolate financial data (amount, payout, bookingId, attemptId) | 10 | |
| Interpolate request payloads (body, parsed.data) | 15 | |
| No sensitive marker | 15 | |

### 1.3 Confirmed defect (P7-F1)

**File:** `src/app/api/internal/notification-worker/route.ts:297`
**Call:** `console.error(\`[worker] Email delivery failed for event ${event.id}: ${sanitizeError(emailErr)}\`)`
**Impact:** The worker route correctly uses `createJobLogger` everywhere
else (binding correlationId), but this single call bypasses the job logger.
`sanitizeError` strips DB internals, but the call still (a) lacks the
correlationId that every other worker log line carries, and (b) writes to
stdout instead of the structured Pino stream. An operator correlating a
failed email delivery to a cron run would miss this line.
**Severity:** LOW (sanitizeError mitigates the data leak; gap is
correlation/structure, not exposure).
**Status:** Confirmed source defect.
**Smallest remediation:** replace with `logger.error("worker.email_delivery_failed", { err: emailErr, eventId: event.id })` (the `logger` is in scope at that point). One-line change.
**Acceptance:** the `api_final_silent_error_remediation.test.ts` `useLogger` pattern (from P4) can cover it; add a redaction assertion.

### 1.4 Remaining 89 calls — NOT remediated in this batch

Per the directive ("No broad console-to-Pino migration"), the remaining 89
calls are inventoried but not changed. They are candidates for **RP-4a/b**
(subsequent domain-grouped batches: admin→landlord→student→agent), each
isolated and reviewable. The P4 `withErrorHandling(logger)` change (commit
`7da4260`) already provides the migration path.

---

## 2. Correlation-ID propagation

### 2.1 Coverage (good)

| Entry point | Reads `x-correlation-id`? | Binds to logger? | Echoes in response? |
|---|---|---|---|
| `src/proxy.ts` (edge) | ✓ `resolveCorrelationId` | stamps onto request headers | ✓ (401 path) |
| `withErrorHandling` | ✓ `bindings?.correlationId` | ✓ `createRequestLogger` | ✓ `fail(..., {correlationId})` |
| `apiHandler` | ✓ `readCorrelationId` | ✓ | ✓ |
| 8 of 9 cron routes | ✓ `request.headers.get(CORRELATION_ID_HEADER)` | ✓ `createJobLogger` | ✓ response header |
| `webhooks/paystack` | ✓ | ✓ `createJobLogger` | ✓ |
| `internal/notification-worker` | ✓ | ✓ `createJobLogger` | ✓ |

### 2.2 Confirmed defect (P7-F2) — security-drift cron

**File:** `src/app/api/cron/security-drift/route.ts:65`
**Call:** `const logger = createRequestLogger({ route: "cron/security-drift" });`
**Impact:** Unlike the other 8 crons, this route does **not** read the
`CORRELATION_ID_HEADER` or pass `correlationId` to `createRequestLogger`.
Its 3 `NextResponse.json` responses (lines 62, 160, 181) also omit the
`CORRELATION_ID_HEADER`. Result: every log line from this cron lacks a
correlationId, and the cron response can't be linked to a Vercel cron
invocation id. An operator investigating a security-drift alert cannot
trace the specific run.
**Severity:** LOW-MEDIUM (operational traceability; the cron is
authenticated + its checks still run, but observability is degraded for the
single most security-relevant cron).
**Status:** Confirmed source defect.
**Smallest remediation:** align with the other 8 crons — `const logger = createJobLogger("cron/security-drift", request.headers.get(CORRELATION_ID_HEADER));` and add `CORRELATION_ID_HEADER` to the 3 response headers. ~5-line change.
**Acceptance:** a unit test asserting the response carries the header + a log entry carries the correlationId.

---

## 3. Error handling & failure semantics

### 3.1 Webhook (paystack) — SOLID

`src/app/api/webhooks/paystack/route.ts`: handles invalid signature (200
ignored), invalid JSON (200 ignored), missing fields (200 ignored),
duplicate delivery (23505 → 200 duplicate, idempotent), unknown reference
(200 + audit), provider verification failure (200 + audit), and the
critical **late-success-after-cancellation** guard (marks attempt success,
emits `critical` audit, queues manual refund, notifies student — does NOT
resurrect the cancelled booking). The `process_verified_payment` RPC is
transactional in the DB. **No defect found.**

### 3.2 Reconciliation cron — SOLID

`src/app/api/cron/reconciliation/route.ts`: each of 4 query steps (unallocated
bookings, reconciliation exceptions, ledger balance, pending payouts) returns
a distinct 500 with the failed step named + correlationId. Ledger balance
coerces nulls with `|| 0` to prevent NaN poisoning. **No defect found.**

### 3.3 Notification worker — one stray console (P7-F1, §1.3)

Otherwise solid: claims events with a lease, marks delivered/failed/suppressed,
fails events on unhandled exceptions, returns structured counts.

### 3.4 Cron failure semantics — consistent

All 8 `createJobLogger` crons return 500 with a stable `error` envelope +
correlationId on failure; 200 with `status` + counts on success. The
security-drift cron (P7-F2) is the exception (no correlationId).

---

## 4. Rate limiting & abuse controls

### 4.1 Coverage — STRONG

- **178 routes** call `enforceRateLimit` (read tier fail-open 60/min,
  mutation tier fail-closed, expensive_read, public_read).
- All admin financial routes (refunds, payouts, transactions, commissions,
  reconciliation) have rate limiting.
- All verification-case admin routes have rate limiting.

### 4.2 Design observation (P7-D1) — no custom auth endpoints

There is **no custom login/signup/password-reset/OTP route** in `src/app/api`.
Authentication is delegated to Supabase Auth (the `@supabase/ssr` client calls
`signInWithPassword`/`signUp`/`verifyOtp` against the Supabase hosted auth
endpoint directly). Credential-stuffing and OTP-brute-force protection is
therefore **Supabase's responsibility** (Supabase Auth has built-in rate
limiting + CAPTCHA + LEAN protection). This is a sound design decision, not a
defect — but it means the NetLodge rate-limiter does not govern auth attempts.
**Status:** design risk (low) — documented; no action unless Supabase Auth
limits prove insufficient in production (would need PROD metrics to assess,
which are out of scope).

---

## 5. Service-role usage & authorization boundaries — STRONG

### 5.1 Helper discipline

`src/lib/api/service-client.ts` documents a 4-step rule: (1) authenticate
user via user-scoped client, (2) verify account/permission/scope, (3) only
then use service-role, (4) write audit event. `server-only` import prevents
client bundling.

### 5.2 Authorization-boundary verification — ZERO GAPS

- **All 15 admin routes** using `serviceClient`/`serviceClientUntyped` have a
  preceding `requirePermission`/`requirePermissionAnyOf`/`requireAuth` call.
- **All tenant-scoped routes** (student/landlord/agent) using service-role
  have a preceding permission/account-active/property-management check.
- The payment route (`student/bookings/[id]/payment`) calls
  `requirePermission("student.bookings.create")` before any service-role use.
- The webhook is the legitimate exception (auth via HMAC signature, no user
  session — by design).

**No defect found.** This is the strongest area of the codebase.

---

## 6. Security-drift checks & execution path

### 6.1 Authentication (P7-F3) — non-constant-time comparison

**File:** `src/app/api/cron/security-drift/route.ts:43-57`
**Code:** `authenticate()` uses length-then-`===` for the `CRON_SECRET`,
with an explicit comment deferring constant-time comparison to "separate
operational hardening work."
**Impact:** A timing oracle over the bearer header could theoretically leak
the secret length/characters. The cron is invoked by Vercel's scheduler over
TLS, so the practical attack surface is negligible.
**Severity:** LOW.
**Status:** Confirmed (code-acknowledged) — design risk, not a defect.
**Smallest remediation:** `crypto.timingSafeEqual` on equal-length buffers. ~5-line change, applies to all 9 cron routes' `authenticate()` (they share the pattern).
**Acceptance:** unit test asserting `timingSafeEqual` is used.

### 6.2 Checks (comprehensive)

The cron checks: (1) RLS-enabled state of critical tables via
`checkRlsDrift()`, (2) `PAYOUTS_ENABLED` gate, (3) stuck notification-outbox
events with expired lease, (4) confirmed bookings without financial
allocation. If the RLS check can't run, it returns 500 `check_failed` (never
mistakes "could not check" for "no drift"). **Good design.**

### 6.3 Alert delivery (P7-F4) — NONE (the critical gap)

**Finding:** security-drift detects drift but **delivers no alert**. Drift
issues appear only in the HTTP response (read by Vercel's cron logger) and
the structured log. No `security_events` row is written; no email/Slack/
PagerDuty is fired. An operator would only learn of detected drift by
actively grepping Vercel logs.

This is **not unique to security-drift** — see §7 (the alert-delivery gap is
project-wide).

---

## 7. Monitoring, alert delivery & ownership — CONFIRMED OPERATIONAL GAP

### 7.1 The gap (P7-F4, project-wide)

Cross-referenced with the existing `docs/api/API_3_CONDITION2_ALERT_DELIVERY_PROPOSAL.md`
(2026-12-02), which already documents this comprehensively. My audit confirms
it remains **unimplemented**:

| Check | Result |
|---|---|
| Observability SDK in `package.json` (Sentry/Datadog/OTel/Bugsnag/Logflare) | **None** |
| Source calling an alert API (Slack/PagerDuty/Opsgenie/Teams webhook) | **None** |
| Alert env vars in `.env.local` | **None** |
| `vercel.json` log-drain config | **None** |
| `src/app/error.tsx` | aspirational comment only ("In production this would log to Sentry / Datadog") — no SDK call |
| `classifySignal()` in `src/lib/api/monitoring.ts` | exists, unit-tested, **never called outside its definition** |
| `record_security_event` DB function | exists (migration 0104), **0 app-code callers** |

### 7.2 Signals emitted but never delivered

| Signal | Emitted (log)? | Delivered (alert)? |
|---|---|---|
| `cron.execution_failure` (8 crons) | ✓ | ✗ |
| `webhook.signature_failure` / `processing_failure` | ✓ | ✗ |
| `worker.failure` (notification-worker) | ✓ | ✗ |
| `security_drift.check_failure` / drift detected | ✓ | ✗ |
| `api.5xx` (withErrorHandling internal_error) | ✓ | ✗ |
| `payment.reconciliation_failure` | ✓ | ✗ |

**Impact:** A critical webhook processing failure, a security-drift
detection, a stuck worker, or a reconciliation imbalance does **not** reach
an accountable operator automatically. An operator would only learn of it by
happenstance or a user report. This is the single highest-impact operational
gap in the programme.
**Severity:** HIGH (operational — a critical failure could go unnoticed for
hours/days).
**Status:** Confirmed operational gap. A proposal already exists
(`API_3_CONDITION2_ALERT_DELIVERY_PROPOSAL.md`); implementation awaits Chief
Engineer approval (involves choosing + provisioning a paid alerting service).
**Smallest remediation:** per the existing proposal — wire `classifySignal()`
to a single alert sink (e.g. a Slack incoming-webhook, no paid SDK needed),
call it from the 6 signal-emission sites, add a `MONITORING_ALERT_WEBHOOK_URL`
env var. Alternatively, configure a Vercel log drain + alerting rules
(project setting, no code).
**Acceptance:** an integration test that triggers each signal and asserts the
alert sink is called; an operational runbook naming the alert owner.

### 7.3 Alert ownership

**No alert owner is documented.** The proposal doc does not assign
ownership. This is an operational-configuration gap: even if alerts were
delivered, no on-call rotation / owner is defined.
**Severity:** MEDIUM (process gap).
**Status:** Confirmed operational-configuration gap.

---

## 8. Known limitations (unchanged from P3/P5)

| Limitation | Status | Evidence |
|---|---|---|
| 33 live integration tests skipped | BLOCKED | `src/__tests__/integration/blocked.test.ts` (33 `it.skip`); vitest confirms 33 skipped; requires live Next.js + TEST Supabase + Paystack TEST + Upstash |
| Fresh isolated TEST DB replay | BLOCKED | no Postgres/Docker/Supabase CLI/sudo; `.env.local` absent; migrations require Supabase platform deps (auth.uid(), authenticated/service_role roles) |
| API-3 PROD certification | NOT VERIFIED | cannot certify without PROD access (out of scope) |
| API-4-3 acceptance | PASS | per `CONSOLIDATED_CLOSURE_FINAL_REPORT.md` |
| API-4-4 | NOT STARTED | per closure report |

These limitations are **not defects** — they are honestly-reported
infrastructure blockers. Mocked unit tests (930 passing) cover the logic
layer but are not proof of live DB/payment/webhook behavior.

---

## 9. Findings summary

### 9.1 Confirmed source defects (3)

| ID | File | Severity | One-line fix? |
|---|---|---|---|
| P7-F1 | `internal/notification-worker/route.ts:297` | LOW | ✓ stray `console.error` → `logger.error` |
| P7-F2 | `cron/security-drift/route.ts:65` (+3 responses) | LOW-MED | ✓ align with other 8 crons (createJobLogger + header) |
| P7-F3 | `cron/security-drift/route.ts:43-57` (all 9 crons) | LOW | ✓ `timingSafeEqual` for CRON_SECRET |

### 9.2 Design risks requiring a decision (2)

| ID | Topic | Severity | Decision needed |
|---|---|---|---|
| P7-D1 | No custom auth endpoints (Supabase Auth owns credential rate-limiting) | LOW | accept, or add a proxy-level auth rate-limit if PROD metrics show abuse |
| P7-D2 | 89 remaining console.* calls (RP-4a/b) | LOW | approve domain-grouped migration batches |

### 9.3 Infrastructure-blocked verification (2)

| ID | Topic | Blocker |
|---|---|---|
| P7-B1 | 33 live integration tests | isolated TEST Supabase + Paystack TEST + Upstash + Next.js dev |
| P7-B2 | Fresh-DB migration replay | isolated Supabase-compatible DB (Docker/CLI or fresh project) |

### 9.4 Operational-configuration gaps (2)

| ID | Topic | Severity | Action |
|---|---|---|---|
| P7-F4 | No alert delivery (project-wide) | HIGH | wire `classifySignal` to a sink; proposal exists |
| P7-F5 | No alert owner / on-call documented | MEDIUM | assign ownership in runbook |

---

## 10. Proposed remediation batch sequence

Each batch is independently reviewable. **No batch is started without
explicit Chief Engineer approval** (per directive).

### Batch P7-R1 — Low-risk source fixes (P7-F1, F2, F3)
- **Scope:** 3 confirmed defects; ~15 lines total across 2-3 files.
- **Dependencies:** none (self-contained).
- **Acceptance:** typecheck + lint + vitest (930 unchanged) + a new test
  asserting security-drift response carries `CORRELATION_ID_HEADER` + a test
  asserting `timingSafeEqual` is used.
- **Risk:** minimal — behavior-preserving (logging/auth-mechanism only).
- **Requires approval:** yes (touches cron auth + a worker log line).

### Batch P7-R2 — Alert delivery wiring (P7-F4, F5)
- **Scope:** wire `classifySignal()` to a single alert sink; call from 6
  signal sites; add `MONITORING_ALERT_WEBHOOK_URL` env var; document alert
  owner.
- **Dependencies:** Chief Engineer chooses the sink (Slack webhook
  recommended — no paid SDK); ops team provides the webhook URL.
- **Acceptance:** integration test per signal asserting sink called;
  runbook commit naming the owner.
- **Risk:** low (additive — no existing behavior changed; alerts are
  best-effort and must not block the request path).
- **Requires approval:** yes (new external dependency + ops decision).

### Batch P7-R3 — Console migration continuation (RP-4a/b, P7-D2)
- **Scope:** migrate the 89 remaining console.* calls in domain-grouped
  tranches (admin → landlord → student → agent) using the P4
  `withErrorHandling(logger)` pattern.
- **Dependencies:** none (P4 laid the groundwork).
- **Acceptance:** per-tranche typecheck + lint + vitest + redaction tests;
  console count drops to 0 in `src/app/api`.
- **Risk:** low per tranche (isolated); high total volume → review carefully.
- **Requires approval:** yes (broad but mechanical).

### Batch P7-R4 — Infra unblock (P7-B1, B2)
- **Scope:** provision isolated TEST Supabase + Paystack TEST + Upstash; run
  fresh-DB replay; un-skip + run the 33 integration tests.
- **Dependencies:** infrastructure provisioning (REQUIRES APPROVAL — outside
  code scope).
- **Acceptance:** fresh-DB replay succeeds; 33 tests pass against isolated
  fixtures; no real payment/booking/payout side effects.
- **Risk:** none to code; operational (ensure TEST env is truly isolated).
- **Requires approval:** yes (infrastructure).

---

## 11. Validation performed (read-only, audit-only)

| Check | Result |
|---|---|
| `git status` (worktree) | clean (no source changes) |
| `git diff --check` | clean |
| No migrations/SQL/RLS/grants touched | ✓ |
| No dependencies/lockfiles touched | ✓ |
| No application behavior changed | ✓ |
| Secret scan of this report | clean (no credentials) |

---

## 12. Conclusion

P7 audit is complete. The codebase is **architecturally sound** in its
highest-risk areas: service-role authorization boundaries have zero gaps,
the webhook confirmation path has the critical late-success guard, the
reconciliation cron has per-step failure semantics, and 178 routes have rate
limiting. The **single highest-impact gap is operational**: no alert
delivery (P7-F4) — critical failures across crons, webhooks, workers,
security-drift, and reconciliation are logged but never delivered to an
operator. This was already proposed in
`API_3_CONDITION2_ALERT_DELIVERY_PROPOSAL.md` and remains unimplemented.

Three low-severity source defects (P7-F1/F2/F3) are confirmed and
independently fixable in ~15 lines. The 33 live integration tests and the
fresh-DB replay remain infrastructure-blocked.

**This P7 audit does NOT close the remediation programme.** P7 remediation
(Batches P7-R1 through R4) and P8 (dead-code cleanup) await a further
explicit Chief Engineer decision. No PROD access. `main` unchanged. Original
checkout preserved.
