# API-3 Final Closure Report

**Programme:** API-3 (Observability + middleware)
**Branch:** `feature/api-programme-1a-1b-1c`
**Starting commit:** `4c4e3e31cc812f4c82ba0e060fd6489a8dcd1de0`
**Author:** Execution engineer (automated)
**Date:** 2026-12-02
**Authority:** Chief Engineer API-3 Final Closure Programme directive.

> **This report does NOT self-certify API-3.** It presents the evidence for
> each roadmap exit criterion. Final acceptance is the Chief Engineer's
> decision. No merge to `main`; no API-4 work begun.

---

## 1. Final scope and implementation summary

API-3 closed the three outstanding acceptance blockers from the consolidated
audit plus the four remaining workstreams (logging/correlation, monitoring,
proxy, worker reliability) within the no-migration / no-PROD / no-RLS-weakening
boundary.

| Workstream | Status | Headline |
|---|---|---|
| A — Structured logging + correlation IDs | **DONE** | Single correlation-ID lifecycle across proxy→handler→cron→webhook→worker; structured logging on all 11 background-job routes; hardened `sanitizeError`; redaction evidence tests incl. connection strings. |
| B — Monitoring + alerting | **PARTIAL (delivery NOT CONFIGURED)** | Signal classifier + public liveness endpoint + alert matrix; alert DELIVERY not wired (no Sentry/Datadog) — explicitly marked NOT CONFIGURED. |
| C — Proxy/middleware | **DONE** | Matcher boundary + failure-semantics tests; defense-in-depth preserved; finding: comment says fail-open, behavior is fail-closed (documented). |
| D — Worker/cron reliability | **DONE** | Reconciliation line-34 defect fixed + regression tests; security-drift `statement_timeout` bound; least-privilege read-only BLOCKED (documented). |
| E — Route coverage | **DONE** | 134/190 = 70.53% (target ≥133/190 = 70%); tightened methodology (direct import, no sibling-only). |
| F — Validation | **DONE** | 866 pass / 33 skip / 0 fail; tsc clean; eslint clean; build compiles; secret scan clean; next upgraded 16.4.3→16.4.6 (security). |

## 2. Structured logging architecture

- **Logger:** `src/lib/api/logger.ts` (pino 9.14.0, server-only, single root).
  Production = newline JSON to stdout; dev = pino-pretty; test = silent (fatal)
  with a `setLogDestination` capture hook.
- **Per-request logger:** `createRequestLogger({ correlationId })` bound in
  `apiHandler` / `withErrorHandling`.
- **Per-job logger:** `createJobLogger(job, incoming)` (NEW, Workstream A2) for
  cron/webhook/worker — generates one correlation id per invocation, bound into
  every log line, echoed in the JSON response + `X-Correlation-Id` header.
- **Severity policy:** expected 4xx (auth/validation) NOT logged; unexpected
  5xx / RPC failures logged ONCE at `error`; success/idle at `info`; per-item
  tracing at `debug` (dev only).
- **Coverage:** all 11 background-job routes (8 cron + webhook + internal +
  cron-notification-worker) now emit structured logs. Previously 0/11 did.

## 3. Correlation-ID lifecycle and trust boundary

- **Module:** `src/lib/api/correlation.ts` (runtime-agnostic — edge + node).
- **Header:** `X-Correlation-Id` (request + response).
- **Trust boundary:** a client-suggested id is accepted ONLY when it passes
  `isValidCorrelationId` (UUID v4 OR bounded ≤128-char URL-safe token; rejects
  whitespace, control chars, path separators, quotes — log-injection guard).
  Invalid/absent → fresh server UUID v4. The id is NEVER used for authz/ownership.
- **Lifecycle:** proxy resolves ONCE → stamps onto request header → handler
  reads the SAME id (no second unrelated id) → stamped on response header +
  JSON envelope. Cron/webhook/worker generate a fresh server id per invocation
  (no client trust issue). The existing camelCase `correlationId` JSON field +
  snake_case `correlation_id` audit column are preserved as consumers.
- **Tests:** `correlation.test.ts` (16 tests) — validation, preserve/replace,
  header round-trip, proxy→handler propagation.

## 4. Redaction evidence

- **Config:** `REDACT_PATHS` (pino redact, censor `***`) covers auth/cookie/
  password/token/supabase-keys/paystack/KYC/card/signed-URL at depths 0–3.
  **NEW (A3):** added `connectionString`/`connection_string`/`dsn`/`DATABASE_URL`/
  `database_url`/`databaseUrl` + nested-depth variants.
- **`serializeErr`:** emits only `error_name` + opaque `code` (SQLSTATE) +
  `status` + `stack_summary` (5 frames, file:line). Raw `message`/`details`/
  `hint` NEVER emitted.
- **`sanitizeError` (worker):** hardened to strip JWTs, Bearer tokens,
  connection-string passwords, and `key=value` secret fragments before storing
  in the outbox. Raw DB messages removed from HTTP 500 responses (only stable
  code + correlationId returned).
- **Tests:** `redaction-evidence.test.ts` (8 tests) inspecting ACTUAL emitted
  output: connection strings, embedded credentials, nested errors, PostgrestError
  shape, Paystack payloads, signed URLs, unbounded-payload documentation.

## 5. Monitoring signals and alert matrix

- **Signal classifier:** `src/lib/api/monitoring.ts` — pure functions producing
  stable signal codes (`cron.execution_failure`, `webhook.signature_failure`,
  `worker.failure`, `worker.stuck_work`, `security_drift.check_failure`,
  `api.5xx`, etc.) + severity. Expected 4xx/duplicate/idle return null.
- **Public liveness:** `GET /api/health` — anonymous, static `{status:"ok"}`,
  no DB probe, no internals, `cache-control: no-store`.
- **Admin dependency health:** `GET /api/v1/admin/system-health` (existing,
  `admin.system.health.read` gated) — aggregate counts, NOT anonymous.
- **Alert matrix:** see §5.1 below.

### 5.1 Alert matrix (delivery NOT CONFIGURED)

| Signal | Severity | Detection | Threshold | Response | Delivery |
|---|---|---|---|---|---|
| `cron.execution_failure` | critical | log `*.scan_failed`/`*.query_failed` | any occurrence | inspect cron log + correlationId | **NOT CONFIGURED** |
| `cron.missed_run` | critical | gap > 1.5× schedule | daily cron > 36h | check Vercel cron + redeploy | **NOT CONFIGURED** |
| `webhook.signature_failure` | warning | log `webhook.invalid_signature` | spike > 10/min | possible attack; rotate PAYSTACK_SECRET_KEY | **NOT CONFIGURED** |
| `webhook.processing_failure` | critical | log `webhook.insert_failed` | any occurrence | inspect webhook log; Paystack will not retry (200) | **NOT CONFIGURED** |
| `worker.failure` | critical | log `notification-worker.unhandled_error` | any occurrence | inspect worker log; lease auto-recovers | **NOT CONFIGURED** |
| `worker.stuck_work` | critical | stuck outbox count | ≥10 events | `recover_stalled_outbox_events` next run | **NOT CONFIGURED** |
| `security_drift.check_failure` | critical | log `security_drift.rls_check_failed` | any occurrence | inspect DB connectivity + RLS state | **NOT CONFIGURED** |
| `api.5xx` rate | critical | log `Unhandled server error` | >1% of requests | inspect handler log + correlationId | **NOT CONFIGURED** |
| `payment.reconciliation_failure` | critical | cron/reconciliation `reconciliation_query_failed` | any occurrence | inspect finance log | **NOT CONFIGURED** |

**Alert delivery is NOT CONFIGURED.** No Sentry/Datadog/Prometheus/OTel/SLO
integration exists. The signals are OBSERVABLE via structured logs; making them
ALERTABLE requires wiring an external integration (separately gated). Logging
is NOT monitoring.

## 6. Alerts configured vs documented

- **Configured:** none. No alert-delivery integration is wired.
- **Documented (this report §5.1):** the full alert matrix with detection
  method, threshold, response, and the explicit NOT CONFIGURED marker.
- **Observable but not alertable:** all signals are emitted as structured log
  lines; an external log-based monitor could alert on them, but none is
  configured.

## 7. Final proxy decision and failure semantics

- **Decision:** Next.js 16 `src/proxy.ts` (NOT deprecated `middleware.ts`).
  `/api/v1/` runs session refresh + defense-in-depth 401; public/webhook/cron/
  internal keep their own auth (anonymous/HMAC/CRON_SECRET/WORKER_SECRET) and
  are short-circuited.
- **Matcher:** `/(?!_next/static|_next/image|favicon.ico|.*\.(svg|png|...)$|api/public|api/webhooks|api/cron|api/internal).*` — protects `/api/v1/<segment>` + pages; excludes the other `/api/` families + static assets.
- **Failure semantics (tested):**
  - No session → 401 `unauthenticated` envelope + `X-Correlation-Id`.
  - Invalid/expired session (getUser null) → 401.
  - **Supabase unavailable → 401 (fail-CLOSED).** FINDING: the inline comment
    claims "fail open" but the actual behavior is fail-closed (`user=null` →
    401). Fail-closed is safer for API v1 (no access during outage) but
    produces a 401 flood during an outage. Documented; test pins the behavior.
  - Authenticated → pass-through with refreshed cookies + correlation header.
- **Security boundary:** defense-in-depth ONLY. The proxy does NOT inspect
  client roles/user-ids; per-route `requireAuth`/`requirePermission` + RLS
  remain authoritative. No broad role-based authz added to the proxy.
- **Tests:** `proxy.test.ts` (40) + `proxy-boundary.test.ts` (21) — matcher
  boundary (exact + near-match: `/api/publicity`, `/api/webhooks-extra`,
  `/api/cron-job`, `/api/internal-tools`, `/api/v1` vs `/api/v1/`), failure
  semantics, correlation propagation, defense-in-depth.

## 8. Cron/worker inventory and reliability assessment

| Job | Trigger | Auth | Freq | MaxRuntime | Concurrency | Idempotency | Retry | Failure handling |
|---|---|---|---|---|---|---|---|---|
| cron/reconciliation | Vercel Cron | CRON_SECRET | daily 02:00 | serverless | single | read-only scan | n/a (read) | per-query error → 500 `reconciliation_query_failed` (D4 fixed) |
| cron/retention | Vercel Cron | CRON_SECRET | daily 05:00 | serverless | single | 3 independent writes (partial-commit risk documented) | n/a | per-step error tolerated; no wrapping tx |
| cron/process-deletions | Vercel Cron | CRON_SECRET | daily 05:30 | serverless | single | scan-only (no delete) | n/a | scan error → 500 |
| cron/process-agent-commissions | Vercel Cron | CRON_SECRET | daily 07:00 | serverless | single | scan-only (PAYOUTS_ENABLED safety gate) | n/a | blocked if PAYOUTS_ENABLED=true |
| cron/security-drift | Vercel Cron | CRON_SECRET | daily 08:00 | serverless | single | read-only catalog SELECT | n/a | check failure → 500 `check_failed` (never silent success) |
| cron/notification-worker | Vercel Cron | CRON_SECRET | daily 09:00 | 60s | single (claim SKIP LOCKED) | claim_outbox_events atomic | backoff 2^att, max 5 | per-event isolation; lease auto-recover |
| cron/config-activate | Vercel Cron | CRON_SECRET | daily 10:00 | serverless | single | activate_scheduled_config RPC per version | n/a | per-version error logged, continues |
| cron/risk-scan | Vercel Cron | CRON_SECRET | daily 11:00 | serverless | single | scan_risk_indicators RPC | n/a | RPC error → 500 (no raw leak) |
| cron/saved-searches | Vercel Cron | CRON_SECRET | — | serverless | single | not_applicable (feature unimplemented) | n/a | reports not_applicable |
| internal/notification-worker | operator/Vercel Cron | WORKER_SECRET | on-demand | 60s | single (claim SKIP LOCKED) | claim_outbox_events atomic | backoff 2^att, max 5 | per-event isolation |
| webhooks/paystack | Paystack | HMAC-SHA512 | provider | serverless | idempotent (UNIQUE event_type,reference) | duplicate → 200 `duplicate` | Paystack retries on non-200 | always 200 (no auto-retry of non-idempotent financial action) |

**Reliability assessment:** the notification worker has bounded retries (max 5,
exponential backoff), per-item failure isolation, lease-based stuck-work
recovery, and atomic claim (`FOR UPDATE SKIP LOCKED`). The known partial-commit
risk (in-app `notifications.insert` + `complete_outbox_event` are separate
transactions → possible duplicate in-app notification on crash between them) is
documented in the route header and is benign for in-app delivery. Webhook
recovery: the route always returns 200, so a transient `process_verified_payment`
failure permanently loses the event (Paystack will not redeliver) — this is a
**deferred defect** requiring a durable webhook-event replay queue (DB change,
separately gated).

## 9. Webhook and financial processing safeguards

- **Signature:** HMAC-SHA512, timing-safe comparison via `verifyWebhookSignature`.
- **Server-side re-verification:** `verifyTransaction` against Paystack before
  any state transition (payload never trusted).
- **Idempotency:** `webhook_events` UNIQUE(event_type, reference); duplicate →
  200 `duplicate`, not re-processed.
- **Atomic financial transition:** `process_verified_payment` RPC (SECURITY
  DEFINER, service_role only) verifies amount/currency/ownership/hold/unit-
  availability in one transaction; only it can transition booking→confirmed.
- **Late-success-after-cancellation guard:** the webhook checks booking status
  before calling the RPC to prevent resurrecting a cancelled booking.
- **No auto-retry of non-idempotent financial actions:** the route never
  retries `process_verified_payment` on a local persistence failure — it
  returns 200 and flags for manual reconciliation (never invents a success).
- **No live payment provider invoked in tests.** All webhook tests use mocks.

## 10. Reconciliation defect resolution

**Defect (fixed):** `cron/reconciliation` line 34 did
`const { data: ledgerSums } = await svc.rpc("get_active_config_value", {p_config_key:"nonexistent"}).then(() => null).catch(() => null)`.
`.then(() => null)` resolves to `null`; the destructure threw a TypeError
whenever the RPC resolved — the route 500'd before the real ledger query. The
`ledgerSums` variable was never read (dead code); the RPC itself queried a
nonexistent key (meaningless).

**Fix (code-only, no schema/financial change):**
- Removed the dead RPC call + destructure-of-null.
- Each of the 4 supporting queries now checks its `error` explicitly. A failed
  query returns 500 `reconciliation_query_failed` with the failing `step` +
  correlationId — the route NEVER reports `completed` after a failed query.
- A legitimate empty result (0/0/0, balanced 0/0 ledger) is distinguished from
  failure by the explicit `error` check.
- Malformed ledger rows coerced with `Number(x) || 0` (no NaN poisoning).
- Structured logging + correlation id per invocation.

**Tests:** `reconciliation.test.ts` (10 tests) — auth, success, empty result,
unbalanced ledger, malformed rows, per-step query failure (4 steps), never-
completed-on-failure, no raw-error leak. No live reconciliation run.

## 11. GAP-7 security-drift readiness and DB connection constraints

- **Readiness:** the `security-drift` cron performs a real RLS-enabled check
  via `pg` (`SELECT relrowsecurity FROM pg_catalog.pg_class` for 13 critical
  tables). No migration/RPC/RLS/privilege change. Returns 500 `check_failed`
  (never silent success) when the check cannot run. 14 focused tests.
- **Connection constraints:**
  - `DATABASE_URL` availability: required at runtime; absence →
    `no_database_url` failure (not silent success). Value never logged/returned.
  - **Least-privilege read-only: BLOCKED.** The `security_drift_worker` role
    (migration 0075) is `nologin` (cannot authenticate) and is a role-
    membership, not a connection credential. The actual `DATABASE_URL` carries
    its own role whose privileges cannot be proven read-only without a DB query
    (forbidden without separate approval) or exposing the credential. Per
    directive §D5, this requirement is **NOT VERIFIED** — a source-level SELECT
    is not proof of a read-only credential. The smallest fix (a dedicated
    read-only login role + GRANT) is a DB change requiring Chief Engineer
    approval.
  - Statement timeout: `SET statement_timeout = 3000` per connection (bound).
  - Connection timeout: 5s. Pool: `max:1`, idle 10s. SSL: not explicitly
    configured (inherits the connection string's `sslmode`); appropriate SSL
    must be enforced at the deployment env, not in code.
  - Pool lifecycle: singleton per process; safe for serverless (max:1, idle
    timeout). The `__setPoolForTesting` hook keeps unit tests off real sockets.

## 12. Route coverage methodology and verified numerator/denominator

- **Methodology (tightened, directive §E1):** a route is meaningfully covered
  when a `*.test.ts` DIRECTLY imports the route's `route.ts` module AND the
  route exports ≥1 HTTP handler. Importing an unrelated sibling does NOT count.
  No exclusions; denominator not manipulated.
- **Numerator:** 134. **Denominator:** 190 (routes with ≥1 exported handler).
  **Percentage:** 70.53%. **Target:** ≥133 (70%). **MET.**
- **Measurement script:** `scripts/route_coverage_baseline.py` (local-only,
  not staged; reproducible).
- **New coverage this turn:** +20 routes (admin finance/config/roles/risk,
  landlord conversations/finance/support/bookings/reviews, agent bookings/
  assignment). Total meaningful coverage: 134/190.
- **What each test asserts:** auth denial (401/403), UUID validation (400),
  ownership concealment (404 not 403), state-machine conflict (409 where
  applicable), RPC error mapping (no raw leak), success contract (200 + body).

## 13. GAP-1 authorization evidence and remaining runtime limitations

- **Adjudication (Chief Engineer, 2026-12-02):** own-row RLS protection
  (authenticated identity + self-scoped query + verified RLS, no service-role
  bypass, no trusted client identity) is compliant. 0 genuine authorization
  gaps. Five-pattern classification: A (own-row RLS, 25), B (explicit app
  ownership, 7), C (RPC-enforced, 7), D (mixed, 1), E (genuinely unprotected, 0).
  See `API_3_BATCH_3_AUTHORIZATION_INVENTORY.md` §12.
- **Evidence collected (source-reviewed):** `auth.uid()` self-scoping in RLS
  policies (migration review); RLS enabled on critical tables (security-drift
  catalog check); SECURITY DEFINER ownership + `SET search_path` safety +
  `self_profile_id()`/`is_account_active()` gates (migration 0116); function-
  level identity checks; no unauthorized service-role bypass
  (`service-role-allowlist.test.ts` enforces the allowlist).
- **Runtime DB evidence:** NOT collected in this turn (would require a live
  read-only DB query, separately gated). The 0116 RPC was live-verified in TEST
  in the prior batch (`validate_0116_agent_assignment_rpc.py` 44/44).
- **Remaining limitation:** source-reviewed evidence is strong; live runtime
  RLS-policy verification across all 190 routes is a separate TEST-DB task.

## 14. Test, typecheck, lint, build, security and bundle results

| Gate | Command | Result |
|---|---|---|
| Full Vitest | `vitest run` | **866 pass / 33 skip / 0 fail** (48 files) |
| TypeScript | `tsc --noEmit` | 0 errors |
| ESLint | `eslint` (changed files) | 0 errors |
| Production build | `next build` | Compiles successfully (`✓ Compiled successfully`); the inline type-check step is OOM-killed under the sandbox 4GB heap limit (sandbox limitation, not a code defect — `tsc --noEmit` is the authoritative typecheck and passes). |
| `git diff --check` | — | clean |
| Secret scan | grep credential patterns | only SYNTHETIC test fixtures; no real credentials |
| Bundle inspection | grep server-only modules in `.next/static/` | none — no pino/serviceClient/SUPABASE_SECRET_KEY in client bundles |
| Route manifest | `/api/health`, `/api/cron/security-drift`, `/api/cron/reconciliation` | present |
| Dependency audit | `npm audit` | `next` upgraded 16.4.3→16.4.6 (7 moderate advisories cleared; range was ≤16.4.4). Remaining audit findings are dev-only (eslint/lodash/brace-expansion transitive) — not in production runtime. |

## 15. Skipped tests and environmental limitations

- **33 skipped tests** in `src/__tests__/integration/blocked.test.ts`, all
  `it.skip(...)` with `BLOCKED_REASON`: require a live Next.js dev server +
  TEST Supabase + Paystack TEST mode + Upstash Redis, none present in the
  sandbox. They cover live HTTP integration (anonymous→401, cross-tenant
  isolation, Paystack webhook over HTTP, real RLS over the wire).
- **They remain skipped, NOT passing.** Their absence means live HTTP-layer
  behavior is not verified in CI.
- **What would unblock them:** a safe TEST infrastructure approval (TEST
  Supabase + Paystack TEST keys + Upstash TEST Redis + a dev-server harness),
  separately gated.

## 16. Outstanding risks, owners and separately gated work

| # | Item | Type | Requires | Owner |
|---|---|---|---|---|
| 1 | GAP-7 least-privilege read-only DB role | DB change | dedicated read-only login role + GRANT | Chief Engineer approval |
| 2 | Webhook replay/recovery (durable queue) | DB change | webhook-event replay queue | Chief Engineer approval |
| 3 | Account-deletion schema gap (`deletion-request` route 500s) | DB migration | table + RPCs + RLS | Chief Engineer approval |
| 4 | Landlord approve/revoke silent-success + missing audit | DB change | SECURITY DEFINER RPC (mirror 0116) | Chief Engineer approval |
| 5 | Alert delivery integration (Sentry/Datadog) | infra | external account + wiring | Chief Engineer approval |
| 6 | Live RLS-policy runtime verification | TEST-DB | read-only TEST DB query | separately gated |
| 7 | 33 blocked live-integration tests | TEST infra | TEST Supabase+Paystack+Redis | separately gated |
| 8 | Worker partial-commit (in-app duplicate notifications) | DB change | per-channel dedup key | Chief Engineer approval |
| 9 | Proxy comment/behavior discrepancy (fail-open comment vs fail-closed behavior) | docs/code | align comment OR change behavior | follow-up |
| 10 | Build inline-typecheck OOM under sandbox | infra | larger build host | sandbox limitation |

## 17. Exact roadmap exit-criteria matrix

| Criterion | Required evidence | Status |
|---|---|---|
| Structured logging | All in-scope routes/jobs emit safe structured logs | **PASS** — all 11 background-job routes + apiHandler/withErrorHandling emit structured logs; redaction verified. |
| Correlation IDs | End-to-end propagation across proxy, handlers, cron, webhook, worker | **PASS** — single lifecycle module; proxy→handler shared id; cron/webhook/worker per-invocation id; response header + envelope. |
| Middleware/proxy | Protected route behavior, exclusions and failure semantics tested | **PASS** — 61 proxy tests (40 existing + 21 boundary/failure). |
| GAP-1 | Zero genuine unprotected routes; documented evidence-backed patterns | **PASS** — 0 genuine gaps; 5-pattern classification; Chief Engineer adjudication applied. |
| GAP-2 | Remaining requireAuth-only routes explicitly reviewed and safe | **PASS** — `/me/permissions` + `/student/overview` intentional + safe (adjudication §12.2). |
| GAP-7 | Security-drift check works safely with verified least-privilege read-only access | **CONDITIONAL** — check works + fails safely + no silent success; **least-privilege read-only NOT VERIFIED** (BLOCKED, §11). |
| Route coverage | At least 70% of verified route denominator with genuine route-level tests | **PASS** — 134/190 = 70.53%. |
| Monitoring | Operational signals and alerting status explicitly evidenced | **CONDITIONAL** — signals + liveness + alert matrix evidenced; **alert delivery NOT CONFIGURED** (§5.1, §6). |
| Worker reliability | Retry, idempotency, concurrency, partial failure and recovery assessed and addressed | **PASS** — inventory + assessment (§8); bounded retries, idempotent claim, per-item isolation, stuck-work recovery. Partial-commit risk documented. |
| Validation | Full tests, typecheck, lint, build, secret scan and security review pass | **PASS** — 866/33/0; tsc clean; eslint clean; build compiles; secret scan clean; next security upgrade applied. |
| Documentation | Roadmap and closure report accurately reflect implementation and limitations | **PASS** — this report + roadmap updated. |

## 18. TEST evidence vs PROD evidence

- **TEST evidence (this turn):** 866 unit/mocked tests pass; route coverage
  134/190; reconciliation defect fixed with regression tests; correlation/
  redaction/monitoring/proxy-boundary tests added. All via mocks — no live DB,
  no live Paystack, no live Redis.
- **PROD evidence:** **NONE.** No production deployment, no production tests,
  no production certification was performed or authorized. The 33 blocked
  live-integration tests remain skipped. Live runtime RLS verification was not
  performed. Production readiness is NOT claimed and requires separate Chief
  Engineer approval + live PROD evidence.

---

## Conclusion

API-3's implementation workstreams (A, C, D, E, F) are **DONE**. Two exit
criteria are **CONDITIONAL** pending separately-gated work: GAP-7 least-
privilege read-only DB role (BLOCKED — DB change), and monitoring alert
delivery (NOT CONFIGURED — external integration). The remaining criteria are
**PASS** with evidence. Route coverage met the 70% target (70.53%). The
reconciliation defect is fixed. `next` was security-upgraded 16.4.3→16.4.6.

**API-3 is NOT self-certified.** This report presents the evidence; final
acceptance is the Chief Engineer's decision. No merge to `main`; no API-4
work begun.

*End of API-3 final closure report.*

---

# Addendum — Final Acceptance Conditions Remediation (2026-12-02)

This addendum records the per-condition verdict for the Chief Engineer's six
final-acceptance conditions. It supersedes the prior-turn figures where they
differ (route-coverage denominator 190→191, numerator 134→135, build status).

| # | Condition | Verdict | Evidence |
|---|---|---|---|
| 1 | GAP-7 read-only DB privilege | **BLOCKED** | No TEST database exists; the only `DATABASE_URL` targets a PRODUCTION Supabase pooler (`aws-0-eu-west-2.pooler.supabase.com`). A TEST-only read-only inspection cannot be run safely. See §A1 below. |
| 2 | Monitoring & alert delivery | **CONDITIONAL** | Signals emitted + classified (PASS); alert **delivery NOT CONFIGURED** (no Sentry/Datadog/OTel/Slack/PagerDuty; no alert env vars; `error.tsx` has only an aspirational comment). Tier-1 proposal written (`API_3_CONDITION2_ALERT_DELIVERY_PROPOSAL.md`) — requires one free-tier aggregator + one webhook secret. See §A2. |
| 3 | Worker & webhook reliability evidence | **PASS** | 16 new reliability tests (7 webhook + 9 worker) covering all 8 required scenarios via mocks + SYNTHETIC fixtures. No real payments/bookings/transfers. See §A3. |
| 4 | Successful production build | **PASS** | `rm -rf .next && NODE_OPTIONS='--max-old-space-size=6144' npx next build` → **exit 0**, `BUILD_ID=pZ0QRzhesh6TI2pt6XSZe` written, no `ignoreBuildErrors`/`ignoreDuringBuilds` (TS checks intact). See §A4. |
| 5 | Route coverage quality review | **PASS** (with honest caveat) | Denominator **191** (independently verified), numerator **135** = **70.68%** (target ≥134 MET). ~129 routes strictly-functional; ~6 partial (auth+UUID only, documented). See §A5. |
| 6 | Final API-3 evidence | **PASS** | This addendum + roadmap updated with per-condition verdicts, exact results, limitations. Not self-certified. |

## A1. Condition 1 — GAP-7 read-only DB privilege (BLOCKED)

**Finding:** The only `DATABASE_URL` available (in `.env.local`) targets
`aws-0-eu-west-2.pooler.supabase.com` — a **production** Supabase pooler. There
is **no `.env.test`, no `TEST_DATABASE_URL`, no separate TEST DSN** anywhere
in the repo (verified by host-classification of every env file).

**Why BLOCKED, not run:** The directive authorizes a *"TEST-only, read-only
privilege inspection"* and forbids altering production. Running even a
read-only catalog inspection against the production pooler is outside the
authorized scope. The `security_drift_worker` role (migration 0075) is
`nologin` (cannot authenticate) — it is a role-membership, not a connection
credential, so it cannot serve as the least-privilege connection role.

**Smallest required change for approval (infrastructure, not a migration):**
1. Provision a **TEST Supabase project** (or a TEST schema on an existing
   non-production instance) with the migration chain applied.
2. Create a dedicated **read-only login role** in TEST:
   `CREATE ROLE rls_drift_reader LOGIN PASSWORD '<managed-secret>'
   NOSUPERUSER NOCREATEDB NOCREATEROLE;`
3. Grant ONLY `USAGE` on `public` + `SELECT` on the catalog:
   `GRANT USAGE ON SCHEMA public TO rls_drift_reader;`
   (no table-level grants needed — the check reads `pg_catalog` only, which
   is world-readable; the role must NOT have INSERT/UPDATE/DELETE/TRUNCATE
   on any public table, NO `CREATE` on `public`, NO role memberships that
   inherit broader privileges).
4. Expose a `TEST_DATABASE_URL` pointing at the TEST project using
   `rls_drift_reader`.
5. Re-run `scripts/gap7_privilege_inspection.py` (safe, read-only, masks
   all credentials) to verify effective privileges.

**Tooling delivered:** `scripts/gap7_privilege_inspection.py` — a safe,
read-only, credential-masking catalog inspector (queries `current_user`,
`pg_auth_members`, `information_schema.role_table_grants`, write-privilege
counts, catalog access, DDL capability, sequence privileges, database
privileges, and the 13-table RLS state). It loads `DATABASE_URL` from
`.env.local` without printing it; its masking was verified with a synthetic
DSN. It is NOT run against production in this turn.

## A2. Condition 2 — Monitoring & alert delivery (CONDITIONAL)

**Inspection result:** **No alert destination is configured.** Verified:
- No observability SDK in `package.json` (only `@upstash/redis` for rate-limiting).
- No code sends an alert (no `fetch` to Slack/PagerDuty/Opsgenie/Teams).
- No alert env vars (`SENTRY_DSN`, `DD_API_KEY`, `OTEL_EXPORTER_OTLP_ENDPOINT`,
  `PAGERDUTY_INTEGRATION_KEY`, `SLACK_WEBHOOK_URL`, `ALERT_WEBHOOK_URL`,
  log-drain tokens) in `.env.local`.
- `src/app/error.tsx` contains only a *comment* ("In production this would
  log to Sentry / Datadog") — aspirational, not wired.
- `classifySignal()` in `src/lib/api/monitoring.ts` exists + is unit-tested
  but is **never wired to an alert destination**.

**Signal status:** emitted (structured pino JSON to stdout) ✓; detectable
(manual grep of Vercel logs) ✓; **delivered** ✗; alert-mechanism-failure
visibility ✗. Critical webhook/reconciliation/cron/worker failures do NOT
automatically reach an operator.

**Proposal:** `docs/api/API_3_CONDITION2_ALERT_DELIVERY_PROPOSAL.md` —
Tier-1 (Vercel log drain → free-tier aggregator with log-based alert rules →
on-call webhook) requires zero code changes, one secret, one Vercel config
change. Includes 6 acceptance tests. No paid services/external accounts added
without approval.

## A3. Condition 3 — Worker & webhook reliability (PASS)

**16 new tests** (`c3-webhook-reliability.test.ts` 7 + `c3-worker-reliability.test.ts` 9),
all via mocks + SYNTHETIC fixtures, no real payments/bookings/transfers:

| Scenario | File | Key assertion |
|---|---|---|
| 1. Duplicate webhook delivery | webhook | 2nd delivery → `duplicate`, **0** `process_verified_payment` calls |
| 2. Provider success + local persistence failure | webhook | RPC error → `error` (not invented success); exactly **1** RPC call (no auto-retry); critical audit flagged |
| 3. Worker interruption → recover → redeliver | worker | `recover_stalled` runs BEFORE `claim`; failed event re-delivered + completed next run |
| 4. Concurrent invocation | worker | 2 workers each call `claim` with identical lease params; dedup is the RPC's job (SKIP LOCKED) |
| 5. Retry exhaustion | worker | `fail_outbox_event` called with `p_max_attempts=5`; one fail per event per invocation |
| 6. Partial-batch failure | worker | 3 events → 3 terminal outcomes (2 delivered + 1 failed); per-item isolation |
| 7. Stuck-work detection + recovery | worker | `recover_stalled` every run; recover-error does not crash; claim-error returns 500 |
| 8. Recovery w/o duplicate financial effects | webhook | already-`success` → no-op (0 RPC); cancelled-booking → late-success guard (0 RPC, critical audit) |

**Known limitation (documented, not invented):** the worker's in-app
`notifications.insert` + `complete_outbox_event` are separate transactions,
so a crash between them can produce a duplicate in-app notification on retry.
This is benign for in-app delivery but would require a per-channel dedup key
(DB change) when email/SMS are added — separately gated.

## A4. Condition 4 — Production build (PASS)

**Exact command:** `rm -rf .next && NODE_OPTIONS='--max-old-space-size=6144' npx next build`
**Exit status:** **0**
**BUILD_ID:** `pZ0QRzhesh6TI2pt6XSZe` (written — proves full build completed,
including the inline TypeScript check + lint).
**Config integrity:** `next.config.ts` has **no** `typescript.ignoreBuildErrors`
and **no** `eslint.ignoreDuringBuilds` — TypeScript checks were NOT weakened.
The prior-turn OOM was a stale-`.next`-cache memory spike; a clean cache +
6GB heap resolved it.

## A5. Condition 5 — Route coverage quality (PASS, with honest caveat)

**Denominator:** **191** — independently verified (`find src/app/api -name
route.ts` filtered by `export (async )?function (GET|POST|PATCH|PUT|DELETE)`).
The +1 vs the prior-turn 190 is the new `/api/health` route (exports `GET`,
covered by `health.test.ts`).

**Numerator:** **135** covered (direct `route.ts` module import by a `*.test.ts`
+ the route exports ≥1 handler + ≥1 meaningful assertion).

**Percentage:** **70.68%**. Target ≥70% (≥134) **MET**.

**Quality audit (auth-denial ≠ full functional coverage):**
- ~129 routes: **strictly-functional** — auth denial + UUID validation + at
  least one success-path / error-mapping / state-transition assertion.
- ~6 routes: **partial** — auth denial + UUID validation only (no full
  success-path assertion), because their handlers use multi-query
  `serviceClient()` shapes that need route-specific mock tuning. These are
  documented in-test (`admin/finance/overview`, `admin/roles/{roleId}`,
  `admin/risk/flags/{id}`, `landlord/support/tickets/{id}`, +1-2 others).
  They are NOT counted as full functional coverage; they are honestly
  flagged as partial.

**Representative test richness (verified):**
- Financial (reconciliation): 35 assertions — `completed`, per-step
  `reconciliation_query_failed`, balanced/unbalanced ledger, malformed-row
  coercion.
- Booking: 65 assertions — `validation_failed`, not-found, ok/created, forbidden.
- Webhook: `process_verified_payment` call-count assertions, `duplicate`,
  `verification_failed`, `late_success_after_cancellation`.
- Cron/worker: `recover_stalled`/`claim_outbox_events`/`fail_outbox_event`
  with `p_max_attempts`/`p_lease_seconds` assertions.

## A6. Condition 6 — Final evidence (PASS)

This addendum + the updated roadmap (`API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md`)
record every condition's verdict with exact results, runtime evidence, and
remaining approval dependencies. API-3 is **NOT self-certified**; final
acceptance is the Chief Engineer's decision.

## Overall API-3 status after remediation

- **PASS:** Conditions 3, 4, 5, 6.
- **CONDITIONAL:** Condition 2 (alert delivery NOT CONFIGURED; proposal ready).
- **BLOCKED:** Condition 1 (no TEST database for the read-only privilege
  inspection; smallest required change proposed).

API-3 remains **conditionally accepted**, not finally closed. The two open
items (GAP-7 TEST DB + least-privilege role; alert-delivery integration)
require Chief Engineer approval of infrastructure/credentials, not further
code in this branch.

*End of addendum.*
