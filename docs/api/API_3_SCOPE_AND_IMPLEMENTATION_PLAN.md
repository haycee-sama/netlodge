# API-3 Scope and Implementation Plan

**Status:** Batches 1–2 (structured logging + middleware defense-in-depth) IMPLEMENTED, TESTED, COMMITTED, PUSHED (2026-12-01). Batch 3 (authorization inventory) INVENTORY COMPLETE — 0 genuine gaps found (2026-12-01); Chief Engineer GAP-1 adjudication applied 2026-12-02 (own-row RLS protection is compliant; see `API_3_BATCH_3_AUTHORIZATION_INVENTORY.md` §12). Batch 4 (GAP-7 `security-drift` cleanup) IMPLEMENTED 2026-12-02 — dead code removed, real RLS-drift catalog check added via the existing `pg` dependency (no migration/RPC/RLS/privilege change). Batch 5 (route-scoped coverage) PARTIAL 2026-12-02 — measured 114/190 = 60%. **Final Closure Programme (2026-12-02):** Workstreams A (single correlation-ID lifecycle + structured logging on all 11 background-job routes + hardened redaction incl. connection strings), B (monitoring signal classifier + public liveness endpoint; alert delivery NOT CONFIGURED), C (proxy matcher boundary + failure-semantics tests), D (reconciliation line-34 defect fixed + regression tests; security-drift `statement_timeout` bound; least-privilege read-only BLOCKED), E (route coverage raised to 134/190 = 70.53%, target MET), F (866 pass/33 skip/0 fail; tsc/eslint clean; build compiles; next upgraded 16.4.3→16.4.6 security). **Final Acceptance Conditions Remediation (2026-12-02):** Condition 1 (GAP-7 read-only DB privilege) BLOCKED — no TEST database exists (only DSN is production); `scripts/gap7_privilege_inspection.py` delivered (safe, read-only, credential-masking) for use once a TEST DB + read-only role are approved. Condition 2 (alert delivery) CONDITIONAL — NOT CONFIGURED; `API_3_CONDITION2_ALERT_DELIVERY_PROPOSAL.md` written (Tier-1 log-drain + free aggregator + 6 acceptance tests). Condition 3 (worker/webhook reliability) PASS — 16 new reliability tests covering all 8 scenarios. Condition 4 (production build) PASS — `next build` exit 0, BUILD_ID written, no TS weakening. Condition 5 (route coverage quality) PASS — 135/191 = 70.68% (denominator +1 for /api/health); ~6 routes partial (auth+UUID only, documented). Condition 6 (final evidence) PASS — closure report addendum + this roadmap updated. API-3 remains CONDITIONALLY ACCEPTED, not finally closed. See `API_3_FINAL_CLOSURE_REPORT.md` Addendum. API-3 NOT self-certified; final acceptance is the Chief Engineer's decision. This plan documents the authoritative scope found in the repository and the approvals required before each API-3 batch may begin.
**Author:** API programme agent (FC-3/FC-4 remediation turn, post-`dfebaba`; updated for Batches 1–3)
**Feature branch:** `feature/api-programme-1a-1b-1c`

---

## 1. API-3 objective and source of authority

### 1.1 The only formal definition in the repository

API-3 has exactly **one** formal definition in the repository: `docs/api/API_IMPLEMENTATION_ROADMAP.md` §"Phase API-3: Observability + middleware (1-2 weeks)". Its stated objective is:

> **Improve observability and add edge-level defense-in-depth.**

This is corroborated by:
- `docs/api/API_ARCHITECTURE_PROPOSAL.md` §15 item 3: *"API-3: Add Next.js middleware for edge-level session refresh + auth redirect. Clean up `security-drift` dead code. Standardize pagination params."*
- `docs/api/API_PHASE_0_TEST_BASELINE.md` §6 coverage target: *"API-3 (end) | 70% (134 routes) | 100% | 10 flows |"*.

### 1.2 Source documents

| Document | Role for API-3 |
|---|---|
| `docs/api/API_IMPLEMENTATION_ROADMAP.md` | Sole formal API-3 definition (goals, tasks, exit criteria, timeline, gates). Header: *"Status: Proposed sequence — pending Chief Engineer approval."* |
| `docs/api/API_ARCHITECTURE_PROPOSAL.md` §15/§16 | Migration-strategy restatement + Chief-Engineer decision asks (decision #4 is API-3-specific). |
| `docs/api/API_PHASE_0_TEST_BASELINE.md` §6 | Coverage target for API-3 end (70% routes). |
| `docs/api/API_FINAL_ACCEPTANCE_REPORT.md` §11 | "Recommended next programme phase" — a prioritized list that is **NOT labeled API-3** but is the de-facto next-work queue the executed programme points to. |
| `docs/api/API_PROGRAMME_STATUS.md` | Programme status; states "API-3 is not started" with no re-definition. |

### 1.3 Critical caveat — the proposal is unapproved and the programme has diverged

Two facts make API-3's scope **not unambiguously authorized**:

1. **The roadmap is an unapproved proposal.** `API_IMPLEMENTATION_ROADMAP.md` is dated 2026-11-26 (API-0) and explicitly states *"Status: Proposed sequence — pending Chief Engineer approval"* and *"No phase proceeds without Chief Engineer approval at the preceding gate."*

2. **The executed programme has diverged from the roadmap.** The roadmap's proposed API-2 was "validation + standardization + idempotency + audit logging extension + domain service functions + full pagination standardization". The actually-executed API-2 was narrower: validation/consistency/error-handling (Batches 1–6 + FC-1…FC-4). The 10 most recent docs (all API-2 batch + FC reports and `API_PROGRAMME_STATUS.md`) say only *"API-3 is not started"* with **no re-definition** of API-3's scope. The roadmap's API-3 definition is therefore a **historical proposal**, not a confirmed active plan.

---

## 2. Scope (per the roadmap proposal) and non-goals

### 2.1 In-scope deliverables (from the roadmap, pending approval)

| # | Deliverable | GAP | Description |
|---|---|---|---|
| 1 | Structured logging | GAP-4 | Add pino logger. Log request start/end with `correlationId`, `profileId`, `route`, `method`, `status`, `duration`. Log authz denials (401/403/404) with `permissionCode`. |
| 2 | Next.js middleware | GAP-5 | Add `src/middleware.ts` for session refresh (Supabase SSR pattern). Edge-level auth redirect for `/(app)/` pages. Return 401 for unauthenticated `/api/v1/` requests (except public routes) — defense-in-depth, not a replacement for per-route checks. |
| 3 | Defense-in-depth for RLS-only routes | GAP-1 | Add explicit `requirePermission` or `requireAccountActive` to the 38 RLS-only routes. |
| 4 | Account-active check for `requireAuth`-only routes | GAP-2 | Audit the 6 routes; add `requireAccountActive()` unless intentionally accessible to suspended users. |
| 5 | `security-drift` dead-code cleanup | GAP-7 | Remove the commented-out `information_schema` PostgREST query. Replace with a SECURITY DEFINER RPC that returns drift data, or simplify the route to the working checks. |

### 2.2 Exit criteria (from the roadmap)

- Structured logging on all routes.
- Next.js middleware active.
- 0 RLS-only routes without app-layer check.
- `security-drift` cron cleaned up.
- 70% route test coverage.

### 2.3 Non-goals (what API-3 is NOT)

- API-3 is **not** production go-live / production-readiness certification (separate authorization, repeatedly stated as NOT declared).
- API-3 is **not** the API-1 deferred items: `account_deletion_requests` schema migration, `verification.review_started` enum migration, `database.types.ts` regeneration, API-1B `apiHandler` expansion to ~177 routes, operator go-live. These remain separate authorizations.
- API-3 is **not** the out-of-scope route-confirmations (domains 4/8/10/12/15: availability, refund-request creation, payout-request creation, landlord/agent notifications) — these require product-owner confirmation per roadmap §"Out-of-scope".
- API-3 is **not** OpenAPI/docs (that is API-4 per the roadmap).
- No migrations, schema/RLS/role/grant changes, PROD access, or financial side effects — consistent with the programme's standing boundaries.

---

## 3. Existing code and routes to be reused

Per Part B §8 preflight (reuse existing helpers, preserve RLS as the authoritative security boundary, narrow service-role, preserve response contracts):

- **Auth/permission:** `@/lib/auth/authorization` (`requirePermission`, `requireAccountActive`, `requireAuth`, `requirePermissionAnyOf`, `requirePropertyManagement`, `AuthError`) — reused for GAP-1/GAP-2 defense-in-depth additions.
- **Response/rate-limit/logging:** `@/lib/api/response` (`withErrorHandling`, `ok`, `fail`, correlation-id), `@/lib/api/rate-limit` (`enforceRateLimit`). Structured logging (GAP-4) would extend the existing `withErrorHandling`/correlation-id infrastructure, not replace it.
- **Supabase:** `@/lib/supabase/typed-server` (`createTypedClient`), `@/lib/api/service-client` (`serviceClient`, `serviceClientUntyped`). RLS remains authoritative; middleware (GAP-5) is defense-in-depth only.
- **Validation:** `@/lib/api/validation` (`uuidSchema`, `paginationQuerySchema`, `koboAmount`, etc.) — already standardized in API-2 Batch 6.
- **Middleware:** No `src/middleware.ts` exists today (to be confirmed at implementation time); the Supabase SSR session-refresh pattern is the intended basis.
- **Test conventions:** Vitest + the existing `vi.mock` Supabase-mocking pattern (`wireFrom`/`makeChain`/`assertNoDbLeak`) used throughout API-2/FC tests; HTTP integration suites under `scripts/tests/`.

No new frameworks are proposed. Pino (GAP-4) would be a new dependency and is itself subject to Chief-Engineer decision #3 ("Approve structured logging via pino").

---

## 4. Dependencies and risks

### 4.1 Dependencies
- **Gate 2 approval** (roadmap): "Review validation coverage + standardization. Approve before API-3." — API-2 is complete (Batches 1–6 + FC-1…FC-4 all resolved), but **no document records Gate 2 as passed**. This is a hard prerequisite.
- **Chief-Engineer decision #4** (`API_ARCHITECTURE_PROPOSAL.md` §16): "Approve the Next.js middleware addition (API-3)." — outstanding.
- **Chief-Engineer decision #3**: "Approve structured logging via pino." — outstanding (GAP-4 depends on it).
- **GAP-1/GAP-2 route inventories**: the "38 RLS-only routes" and "6 `requireAuth`-only routes" counts come from the API-0 audit (`API_AUTHORIZATION_GAP_ANALYSIS.md`); they must be re-verified against the current route tree before implementation, since API-1C/API-2 added/changed routes.
- **`security-drift` cleanup (GAP-7)**: the "replace with a SECURITY DEFINER RPC" option is a **database change** — forbidden by the programme's no-migration boundary. The "simplify the route to the working checks" option is code-only and is the only authorized path without separate DB authorization.

### 4.2 Risks
- **Scope drift / divergence**: the executed programme already diverged from the roadmap once. Beginning API-3 without re-confirming scope risks building against a stale proposal.
- **Middleware regressions**: Next.js middleware runs at the edge for every request; a bug affects all routes. Must be defense-in-depth only (per-route checks remain authoritative) and tested with the existing HTTP integration suites.
- **Coverage target**: 70% route coverage (134 routes) is a material test-writing effort and may itself warrant sub-batching.
- **GAP-1 false sense of security**: adding `requirePermission` to RLS-only routes must not weaken RLS or imply RLS is optional.

---

## 5. Proposed implementation batches (CONDITIONAL on approval)

These batches are **proposed only**. None may begin until the decisions in §7 are granted. Each batch is sized to be small, reviewable, independently testable, and reversible.

| Batch | Deliverable | Scope | Tests | Acceptance |
|---|---|---|---|---|
| API-3 Batch 1 | Structured logging (GAP-4) — pino logger + request start/end + authz-denial logging, wired through existing `withErrorHandling`/correlation-id | **DONE (2026-12-01).** Shared logger (`src/lib/api/logger.ts`, pino 9.14.0 + pino-pretty 11.3.0) + integration into `withErrorHandling`/`apiHandler` + 4-route pilot (`me`, `admin/overview`, `public/properties`, `student/notifications`). NOT all routes — pilot only. | **DONE.** 30 logger tests (12 required scenarios) + 8 pilot route regression tests; full safe Vitest suite 553 passed / 33 skipped / 0 failed. | Decision #3 approved; pino added; logging on pilot routes; no response-contract change. See `API_3_BATCH_1_STRUCTURED_LOGGING_REPORT.md`. |
| API-3 Batch 2 | Next.js middleware (GAP-5) — `src/middleware.ts` session refresh + edge auth redirect + 401 for unauthenticated non-public `/api/v1/` (defense-in-depth) | **DONE (2026-12-01).** Next.js 16 `proxy.ts` (middleware.ts deprecated→renamed in v16); extended the pre-existing `src/proxy.ts` to add `/api/v1/*` defense-in-depth 401 (the core GAP-5 gap — previously all `/api/` was short-circuited with no auth check); refined matcher to exclude `api/public\|api/webhooks\|api/cron\|api/internal` while keeping `/api/v1` matched; preserved existing session refresh + protected-page redirect + CSP nonce + F-03 open-redirect validation. Node.js runtime (default; correct for Supabase SSR). | **DONE.** 40 new proxy tests (first-ever coverage) across 14 groups (unauth, auth, suspended, public, admin, callback, webhook/cron/internal exclusion, static exclusion, redirect-loop prevention, server-side authz still effective, F-03 preserved, Supabase-unreachable fail-open/closed, no sensitive-info exposure); full safe Vitest suite 593 passed / 33 skipped / 0 failed. | Decision #4 approved; proxy registered `nodejs` runtime + correct matcher in build manifest; no client-bundle leakage; no response-contract change. See `API_3_BATCH_2_MIDDLEWARE_REPORT.md`. |
| API-3 Batch 3 | GAP-1 (38 RLS-only) + GAP-2 (6 `requireAuth`-only) — re-verify inventories, add explicit app-layer checks | **INVENTORY DONE (2026-12-01).** Re-inventoried 192 routes from current source. GAP-1=38 (unchanged), GAP-2=**2 (not 6 — API-1C/API-2 remediated 4)**. All 38 GAP-1 routes have **legitimate** authorization (RLS self-scope / SECURITY DEFINER RPC / explicit in-app ownership check) — **0 genuine authz gaps**. Both GAP-2 routes are intentional (`me/permissions` = Phase 1 fix; `student/overview` = own-row reads). `student/account/deletion-request` is a **known non-functional schema gap** (table+RPCs absent — `API_FINAL_ACCEPTANCE_REPORT.md` §9.1), not a new defect. | **No authz remediation required.** Optional hardening + 7 non-auth findings (dead imports, agent-accept/reject RLS functional bug, deletion-request schema, verification-cases race, discover perPage/sort) documented for separate authorization. | Decision: inventory/planning only. See `API_3_BATCH_3_AUTHORIZATION_INVENTORY.md`. |
| API-3 Batch 4 | `security-drift` cleanup (GAP-7) — code-only simplification (NOT the SECURITY DEFINER RPC option, which is a DB change) | 1 route + cron | Unit: route returns working checks only; no `information_schema` query; no dead code. | `security-drift` cron cleaned up (code-only). |
| API-3 Batch 5 | Coverage push to 70% routes | Test-only | New unit/HTTP tests | 70% route coverage met (per `API_PHASE_0_TEST_BASELINE.md` §6). |

Batches are sequential and each is committed/pushed to `feature/api-programme-1a-1b-1c` only after its verification gates pass. No merge to `main`, no deploy.

---

## 6. Tests and verification strategy

- **Unit (Vitest):** extend the existing `src/__tests__/api/` pattern. Per-batch focused tests + full safe suite regression.
- **HTTP integration:** reuse `scripts/tests/run-*.sh` (student/landlord/agent/admin/public). Middleware batch must show no regression across all safe suites.
- **Typecheck / ESLint / `git diff --check` / staged secret scan:** mandatory per batch.
- **No live financial/provider side-effect suites** without separate authorization (standing rule).
- **No migrations / schema / RLS / role-grant / PROD access / DB writes** (standing rule).

---

## 7. Decisions and approvals required (BLOCKING)

The following are **not granted** by anything in the repository and must be provided before any API-3 implementation begins. Per Part B §9, this plan stops here and does not implement.

1. **Gate 2 approval (Chief Engineer):** "Review validation coverage + standardization. Approve before API-3." — API-2 is complete, but Gate 2 passage is not recorded anywhere. **Required before Batch 1.**
2. **Decision #4 (Chief Engineer, `API_ARCHITECTURE_PROPOSAL.md` §16):** "Approve the Next.js middleware addition (API-3)." — **Required before Batch 2.**
3. **Decision #3 (Chief Engineer):** "Approve structured logging via pino." — **Required before Batch 1** (pino is a new dependency).
4. **Scope re-confirmation:** given the executed programme diverged from the roadmap, confirm whether the roadmap's API-3 (observability + middleware + defense-in-depth) is still the intended API-3, or whether the de-facto next-work queue in `API_FINAL_ACCEPTANCE_REPORT.md` §11 (account-deletion migration, API-1B expansion, live integration, `database.types.ts` regen, P2-2/P2-3 hardening) is the intended next phase instead. **Required before any batch.**
5. **GAP-7 approach choice:** confirm the code-only "simplify the route" option is authorized (the SECURITY DEFINER RPC option is a DB change and is not authorized under the no-migration boundary). **Required before Batch 4.**

---

## 8. Acceptance criteria for the plan itself

This plan is accepted as a planning artifact when:
- It is committed and pushed to `feature/api-programme-1a-1b-1c`.
- It accurately reflects the repository's authoritative API-3 definition and approval state.
- It does NOT begin any implementation.

API-3 implementation acceptance criteria (per-batch) are defined in §5 and apply only after §7 decisions are granted.

---

## 9. Authorization state summary

- **API-2:** COMPLETE (Batches 1–6 + FC-1, FC-2, FC-3, FC-4 all resolved; commit `dfebaba`).
- **API-3 Batch 1 (structured logging):** COMPLETE — implemented, tested, committed, pushed (2026-12-01). Decision #3 (pino) granted. See `API_3_BATCH_1_STRUCTURED_LOGGING_REPORT.md`.
- **API-3 Batch 2 (middleware/proxy defense-in-depth):** COMPLETE — implemented, tested, committed, pushed (2026-12-01). Decision #4 (middleware) granted. Next.js 16 `proxy.ts` convention (not deprecated `middleware.ts`); `/api/v1/*` 401 defense-in-depth added; existing session refresh + page redirect + CSP + F-03 preserved. See `API_3_BATCH_2_MIDDLEWARE_REPORT.md`.
- **API-3 Batch 3 (authorization inventory):** INVENTORY COMPLETE — committed, pushed (2026-12-01). Re-inventoried 192 routes; GAP-1=38 (unchanged), GAP-2=**2 (not 6)**. **0 genuine authz gaps** — all 38 GAP-1 routes have legitimate RLS/RPC/ownership authorization; both GAP-2 routes are intentional. No remediation required. 7 non-auth findings (dead imports, agent-accept/reject RLS functional bug, deletion-request known schema gap, verification-cases race, discover perPage/sort) documented for separate authorization. See `API_3_BATCH_3_AUTHORIZATION_INVENTORY.md`.
- **API-3 Batches 4–5:** NOT STARTED. Batch 4 (GAP-7 `security-drift` cleanup) requires the code-only approach confirmation (scope plan §137); Batch 5 (coverage) is test-only.
- **API-3 Batch 4 (GAP-7 `security-drift` cleanup):** COMPLETE — implemented, tested, committed, pushed (2026-12-02). Code-only remediation per the no-migration boundary: removed the dead `information_schema.tables` PostgREST query and the dead `get_active_config_value("nonexistent")` call; implemented a real RLS-drift catalog check via the existing `pg` dependency (`src/lib/api/rls-drift.ts`) — a single read-only `SELECT relrowsecurity FROM pg_catalog.pg_class` against the critical tables, no migration/RPC/RLS/privilege change. The cron route now returns 500 `check_failed` (never silent success) when the RLS check cannot run, logs failures server-side via the structured logger, and exposes no raw DB errors/schema internals/credentials in the HTTP body. 14 new focused tests (correct RLS state, missing/disabled RLS, query failure, auth failure, safe error responses). See `API_3_BATCH_4_GAP7_REMEDIATION_REPORT.md`.
- **API-3 Batch 5 (route-scoped coverage):** PARTIAL — implemented, tested, committed, pushed (2026-12-02). Established a defensible route-coverage definition (a route handler is meaningfully covered when a `*.test.ts` imports the route module — or a sibling route in the same leaf directory sharing the mocking harness — and the route exports ≥1 HTTP handler; bare path-string references and lib-only tests do NOT count; no route excluded for being hard to test). Baseline was 83/190 = 43.68%; added focused tests for the highest-priority routes per the directive's ranking (cron, webhook, worker, payments, agent assignments, verification, dashboards, landlord properties/bookings, admin verification, support, student messaging). **Measured result: 114/190 = 60.0%** — 19 routes short of the 70% target. The remaining gap is reported honestly; the denominator was NOT manipulated. The 33 blocked live-integration tests remain skipped (not passing). See `API_3_BATCH_5_ROUTE_COVERAGE_REPORT.md`.
- **API-3 post-Batch-3 focused investigation (agent assignment accept/reject defect):** INVESTIGATION COMPLETE + FINAL DESIGN GATE COMPLETE (Option B) + **IMPLEMENTATION COMPLETE** — committed, pushed (2026-12-02). Investigation (`b8ab9df`) confirmed (current source + live TEST DB, read-only) that `POST /api/v1/agent/assignments/[id]/{accept,reject}` return HTTP 200 while updating 0 rows: only `assignments_update_landlord` exists (no agent-self UPDATE policy), routes check `if (error)` only (no affected-row count) → `ok(...)`; compounding: `log_audit_event` RPC fails (`assignment.accepted`/`rejected` absent from enum) and is swallowed → no audit row. Chief Engineer reviewed, selected **Option B** (atomic SECURITY DEFINER transition function), and authorized implementation. **Implemented:** migration `0116_agent_assignment_transition_rpc.sql` (+ `0116_rollback.sql`) — two `SECURITY DEFINER` functions `accept_assignment(uuid)`/`reject_assignment(uuid,text)`, `SET search_path='public','auth'`, schema-qualified refs, `self_profile_id()`+`is_account_active()` gates, `SELECT...FOR UPDATE` lock, explicit `agent_user_id=self_profile_id()` authorization, explicit `status='pending'` validation, atomic direct `INSERT INTO audit_logs` (free-text action `'assignment.accepted'`/`'assignment.rejected'`, no enum change, no `log_audit_event`, no service-role audit — mirrors `approve_verification_case_atomic` from `0103`), `GRANT TO authenticated` + `REVOKE FROM PUBLIC/anon`, no dynamic SQL; route rewrites call the RPC via the authenticated typed client (no service-role, no client-supplied identity/status, never HTTP 200 unless committed, SQLSTATE-based error mapping via shared `assignment-rpc-errors.ts` helper, no swallowed errors); typed RPC entries added to `database.types.ts`. **Zero** existing RLS/constraint changes (RLS policy count verified still 4 in TEST — no broad agent UPDATE policy, no service-role bypass; R39 verified direct agent UPDATE still 0 rows). **Verification:** tsc/eslint/build clean (both routes in manifest), full Vitest 614 pass/33 skip(pre-existing)/0 fail incl. new 21-unit `api3_agent_assignment_routes.test.ts`, live-DB `validate_0116_agent_assignment_rpc.py` 44/44 checks pass (structural + behavioral + concurrency + audit + RLS-unchanged + rollback), `git diff --check`/secret-scan clean. Migration `0116` applied to authorized TEST only (recorded in `schema_migrations`); rollback exercised + re-applied. **No PROD changes.** Awaiting Chief Engineer final acceptance. Follow-ups tracked (separate authorization): landlord approve/revoke no-op risk + missing audit; optional DB-level status trigger; `has_active_assignment` downstream regression.
- **Production readiness:** NOT declared (separate authorization).
- **API-1 deferred items:** unchanged, separate authorizations.

---

## 10. Outstanding operational work (NOT addressed by API-3; tracked for a future observability/operability phase)

API-3 delivered structured-logging *foundation* and proxy defense-in-depth.
It did **not** deliver a complete observable and recoverable operational
system. The following are explicitly retained as outstanding operational
work — they are NOT claimed as complete, and logging alone does NOT
constitute monitoring or operational reliability:

- **Structured logging for cron, webhook, and internal-worker routes.**
  0 of 11 background-job routes use the pino logger (the GAP-7 remediation
  added structured logging to `security-drift` only). The Paystack webhook
  logs raw `e?.message` to `console.error`, bypassing `serializeErr` and
  the redaction config.
- **PII redaction gaps.** The redaction config is auth/secret/PCI-strong
  but does NOT cover `email`, `phone`, `dob`, full name, address, or
  generic document-number keys. `jwt` is redacted only at depth 0, not
  nested. Routes logging user/conversation/review/ticket payloads emit
  raw PII.
- **Proxy-to-handler correlation propagation.** The proxy generates its
  own `correlationId` for 401 responses; `apiHandler`/`withErrorHandling`
  generate a fresh one. Trace continuity is broken at the proxy→handler
  boundary.
- **Background-job correlation IDs.** No cron/webhook/worker route
  generates or propagates a correlation ID; the notification outbox
  carries no correlation ID either. Trace continuity is lost for all
  asynchronous work.
- **Automated monitoring and alerting.** No Sentry/Datadog/Prometheus/
  OpenTelemetry/SLO/error-rate/latency monitoring exists. The admin
  `system-health` route is a manual admin dashboard endpoint, not an
  automated monitor. Application logs are NOT monitoring.
- **Webhook retry/recovery and worker partial-commit risks.** The Paystack
  webhook always returns 200 (even on internal DB errors), so a transient
  failure during `process_verified_payment` bookkeeping permanently loses
  the event (Paystack will not redeliver). The notification worker's
  per-event `notifications.insert` + `complete_outbox_event` are separate
  transactions — a crash between them duplicates in-app notifications.
  The `retention` cron issues 3 independent write transactions with no
  wrapping transaction and no compensating audit log.

These require a separate authorization and are out of scope for API-3.

*End of API-3 scope and implementation plan. Batches 1–4 complete; Batch 5 partial (60% measured, 70% target not met, gap reported honestly); post-Batch-3 agent-assignment defect remediation complete (TEST-verified); outstanding operational work retained in §10. A consolidated final acceptance review is still required.*
