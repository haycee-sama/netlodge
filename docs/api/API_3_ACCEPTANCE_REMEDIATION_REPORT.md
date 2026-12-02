# API-3 Acceptance Remediation Batch — consolidated report

**Programme:** API-3 (Observability + middleware)
**Scope:** Remediate the three outstanding API-3 acceptance blockers from the consolidated final acceptance audit (GAP-7, route coverage, GAP-1 adjudication) + retain operational follow-ups as outstanding.
**Author:** Engineering (automated)
**Date:** 2026-12-02
**Branch:** `feature/api-programme-1a-1b-1c`
**Authority:** Chief Engineer Acceptance Remediation Batch directive.

---

## 1. Preflight (verified before any edit)

| Check | Result |
|---|---|
| Branch | `feature/api-programme-1a-1b-1c` ✓ |
| HEAD local | `66e78a7f9d0402917692fcbed43f460ffceffd0e` (start of batch) |
| Remote feature tip | `66e78a7...` (parity) ✓ |
| `main` / `origin/main` | both `4f0b87e46e3160cf091522e765dc5d666b6add00` — unchanged ✓ |
| Working tree | clean; 0 staged, 0 unstaged; 3 pre-existing local-only scripts preserved ✓ |
| `.env*` | gitignored (`.gitignore:34`) ✓ |
| No credentials staged | verified — only SYNTHETIC test fixtures (clearly fake) in the diff ✓ |

---

## 2. Updated API-3 acceptance matrix

| # | Roadmap exit criterion | Pre-remediation (audit) | Post-remediation (this batch) | Evidence |
|---|---|---|---|---|
| 1 | Structured logging on all routes | PASS WITH CONDITIONS | **PASS WITH CONDITIONS** (unchanged — out of this batch's scope) | Foundation correct; 181/192 v1 routes have unexpected-error logging; 11 background-job routes + PII redaction gaps + correlation propagation remain outstanding (scope plan §10). |
| 2 | Next.js middleware active | PASS (source-level) | **PASS** (unchanged) | `src/proxy.ts` `/api/v1/` matcher; deployed validation still outstanding (33 blocked integration tests). |
| 3 | 0 RLS-only routes without app-layer check | PASS WITH CONDITIONS (adjudication required) | **PASS** (Chief Engineer adjudication applied) | `API_3_BATCH_3_AUTHORIZATION_INVENTORY.md` §12: own-row RLS protection is compliant; 0 genuinely unprotected routes; 5-pattern classification. |
| 4 | `security-drift` cron cleaned up | **FAIL** | **PASS** | `API_3_BATCH_4_GAP7_REMEDIATION_REPORT.md`: dead code removed, real RLS-drift catalog check via `pg`, no DB change, 14 tests. |
| 5 | 70% route test coverage | **NOT VERIFIED / FAIL** (routes excluded from coverage config) | **NOT MET — 60.00% measured** (honest gap) | `API_3_BATCH_5_ROUTE_COVERAGE_REPORT.md`: 114/190 = 60.00%, 19 short of 70%, denominator not manipulated. |

---

## 3. GAP-7 — remediated (PASS)

See `API_3_BATCH_4_GAP7_REMEDIATION_REPORT.md` for the full report. Summary:
- Dead `information_schema.tables` PostgREST query, dead `get_active_config_value`
  call, and uniterated `criticalTables` array removed.
- Real RLS-drift check implemented via the existing `pg` dependency
  (`src/lib/api/rls-drift.ts`): a single read-only `SELECT relrowsecurity`
  against `pg_catalog.pg_class` for the 13 critical tables. No migration, no
  RPC, no RLS/privilege change.
- The route returns HTTP 500 `check_failed` (never silent success) when the
  RLS check cannot run; logs structured failures server-side; exposes no raw
  DB errors / schema internals / credentials.
- 14 focused tests (all 5 required scenarios).

## 4. Route coverage — 60.00% measured, 70% NOT met (honest gap)

See `API_3_BATCH_5_ROUTE_COVERAGE_REPORT.md` for the full report. Summary:
- Defensible definition established (import the route module or a sibling in
  the same leaf directory + the route exports ≥1 handler; no exclusions).
- Baseline 83/190 = 43.68%; measured **114/190 = 60.00%** (+31 routes).
- All high-priority routes per the directive's ranking are now covered
  (cron, webhook, worker, payments, agent assignments, verification,
  dashboards, landlord properties/bookings, admin verification, support,
  student messaging).
- The 70% target (133) is **not met** — 19 routes short. Denominator NOT
  manipulated. The 33 blocked live-integration tests remain skipped.
- One deferred defect surfaced: `cron/reconciliation` line 34 has a latent
  destructure-of-null bug (the route 500s whenever it reaches line 34).

## 5. GAP-1 — adjudication applied (PASS)

See `API_3_BATCH_3_AUTHORIZATION_INVENTORY.md` §12 for the full adjudication.
Summary:
- Chief Engineer decision: legitimate own-row access protected by
  authenticated identity + self-scoped queries + verified RLS satisfies the
  security objective without redundant application-level ownership
  comparisons.
- A route is compliant when all five hold: (1) identity from the session;
  (2) self-scoped query; (3) RLS independently enforces; (4) no service-role
  bypass; (5) no trusted client identity/ownership.
- Five-pattern classification: A (own-row RLS, 25), B (explicit app
  ownership, 7), C (RPC-enforced, 7), D (mixed, 1), E (genuinely
  unprotected, 0).
- **0 genuine authorization gaps.** No redundant checks added. RLS not
  weakened or bypassed.
- Roadmap GAP-1 task + exit-criterion wording updated to record the
  adjudication.

## 6. Outstanding operational work (retained, NOT claimed complete)

Per directive §5, the following are explicitly retained as outstanding
operational work in `API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md` §10. Logging
alone does NOT constitute monitoring or operational reliability:

- Structured logging for cron, webhook, and internal-worker routes (0/11 use
  the pino logger; the webhook logs raw `e?.message`).
- PII redaction gaps (email, phone, DOB, full name, address, generic document
  numbers; `jwt` only at depth 0).
- Proxy-to-handler correlation propagation (proxy generates its own
  correlationId; handler generates a fresh one).
- Background-job correlation IDs (no cron/webhook/worker/outbox correlation
  ID).
- Automated monitoring and alerting (no Sentry/Datadog/Prometheus/OTel/SLO;
  `system-health` is a manual admin endpoint, not a monitor).
- Webhook retry/recovery (always returns 200; transient failure permanently
  loses the event) and worker partial-commit risks (notification
  insert+complete are separate transactions; retention cron has 3 independent
  write transactions).

## 7. Deferred defects (separate authorization required)

| # | Defect | Type | Fix requires | Tracked |
|---|---|---|---|---|
| 1 | Landlord approve/revoke silent-success + missing audit (same class as the pre-0116 agent bug) | functional / audit | DB change (SECURITY DEFINER RPC mirroring 0116) | `AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md` §16.7 |
| 2 | Missing account-deletion schema/RPC (`deletion-request` route is a 500-on-invoke dead endpoint) | schema | DB migration (table + RPCs + RLS) | `API_FINAL_ACCEPTANCE_REPORT.md` §9.1; `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §6 |
| 3 | `has_active_assignment` downstream regression coverage | verification | focused regression test | `AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md` §16.7 |
| 4 | TEST synthetic artifact accumulation (3 auth.users + 3 profiles + 2 audit rows per validation run) | operational debt | authorized maintenance cleanup | `AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md` §16.6 |
| 5 | Next.js moderate security advisory | dependency | advisory upgrade | pre-existing, tracked separately |
| 6 | `cron/reconciliation` line 34 destructure-of-null (route 500s when reached) | functional | source-only fix | **new (this batch)** — `API_3_BATCH_5_ROUTE_COVERAGE_REPORT.md` §8 |
| 7 | Proxy + logging deployed validation | verification | live HTTP integration (the 33 blocked tests) | outstanding |
| 8 | Background-job structured logging + monitoring/alerting | operational | separate observability phase | scope plan §10 |
| 9 | Remaining 19 routes to reach 70% coverage | test effort | focused tests on admin/landlord/student sub-resources | `API_3_BATCH_5_ROUTE_COVERAGE_REPORT.md` §7 |

None of these is silently converted to completed work.

---

## 8. Validation summary

| Gate | Command | Result |
|---|---|---|
| Focused GAP-7 tests | `vitest run src/__tests__/app/api/cron/security-drift.test.ts` | 14/14 pass |
| Focused coverage tests | `vitest run` (all new test files) | all pass |
| Full Vitest | `vitest run` | **756 pass / 33 skip (pre-existing) / 0 fail** (+138 new tests) |
| Route coverage | `python3 scripts/route_coverage_baseline.py` | 114/190 = 60.00% |
| TypeScript | `tsc --noEmit` | 0 errors |
| ESLint | `eslint` on changed files | 0 errors |
| Production build | `next build` | exit 0; `/api/cron/security-drift` in manifest |
| `git diff --check` | — | clean |
| Secret scan | grep credential patterns in changed files | only SYNTHETIC fixtures; no real credentials |

The 33 skipped tests are the pre-existing blocked live-integration tests
(requiring live server + TEST DB + Paystack + Redis). They remain skipped,
not passing.

---

## 9. Files changed this batch

| File | Change |
|---|---|
| `src/lib/api/rls-drift.ts` | NEW — server-only RLS-drift catalog checker (pg-based, read-only, no DB change). |
| `src/app/api/cron/security-drift/route.ts` | REWRITTEN — GAP-7 remediation. |
| `src/__tests__/app/api/cron/security-drift.test.ts` | NEW — 14 GAP-7 tests. |
| `src/__tests__/app/api/cron/cron-routes.test.ts` | NEW — 19 cron-route coverage tests. |
| `src/__tests__/app/api/webhooks/paystack.test.ts` | NEW — 6 webhook coverage tests. |
| `src/__tests__/app/api/internal/notification-worker.test.ts` | NEW — 7 worker coverage tests. |
| `src/__tests__/app/api/v1/student/financial-routes.test.ts` | NEW — 15 student-financial coverage tests. |
| `src/__tests__/app/api/v1/landlord/agents-routes.test.ts` | NEW — 12 landlord-agents coverage tests. |
| `src/__tests__/app/api/v1/verification-routes.test.ts` | NEW — 9 verification coverage tests. |
| `src/__tests__/app/api/v1/own-row-dashboard-routes.test.ts` | NEW — 14 own-row dashboard coverage tests. |
| `src/__tests__/app/api/v1/student-landlord-own-row-routes.test.ts` | NEW — 13 student/landlord own-row coverage tests. |
| `src/__tests__/app/api/v1/landlord/properties-bookings-routes.test.ts` | NEW — 14 landlord properties/bookings coverage tests. |
| `src/__tests__/app/api/v1/admin-support-student-routes.test.ts` | NEW — 15 admin/support/student coverage tests. |
| `docs/api/API_IMPLEMENTATION_ROADMAP.md` | UPDATED — GAP-1 task + exit-criterion wording (adjudication). |
| `docs/api/API_3_BATCH_3_AUTHORIZATION_INVENTORY.md` | UPDATED — §12 Chief Engineer adjudication + five-pattern classification. |
| `docs/api/API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md` | UPDATED — status, Batch 4/5 results, §10 outstanding operational work. |
| `docs/api/API_3_BATCH_4_GAP7_REMEDIATION_REPORT.md` | NEW — GAP-7 report. |
| `docs/api/API_3_BATCH_5_ROUTE_COVERAGE_REPORT.md` | NEW — route coverage report. |
| `docs/api/API_3_ACCEPTANCE_REMEDIATION_REPORT.md` | NEW — this report. |

**Local-only (NOT staged):** `scripts/route_coverage_baseline.py` (read-only
measurement tooling). The 3 pre-existing local-only scripts are unchanged.

---

## 10. Conclusion

This batch remediated **GAP-7** (PASS), applied the **GAP-1 adjudication**
(PASS), and raised route coverage from 43.68% to **60.00%** (honest gap to
70%). Two of the three blockers are closed; the third (70% coverage) is
**not met** and reported honestly. Operational follow-ups are retained as
explicit outstanding work.

**API-3 is NOT declared accepted by this batch.** A consolidated final
acceptance review is still required. Production certification remains
outstanding. No PROD access or change occurred.

*End of API-3 acceptance remediation batch consolidated report.*
