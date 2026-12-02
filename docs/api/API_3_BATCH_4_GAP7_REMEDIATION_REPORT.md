# API-3 Batch 4 — GAP-7 security-drift cleanup remediation report

**Programme:** API-3 (Observability + middleware), Batch 4 of 5
**Scope:** Code-only remediation of the `security-drift` cron route (GAP-7). No migration, no RPC creation, no RLS/privilege change, no database write.
**Author:** Engineering (automated)
**Date:** 2026-12-02
**Branch:** `feature/api-programme-1a-1b-1c`
**Authority:** Chief Engineer Acceptance Remediation Batch directive §2.

---

## 1. Objective and authorization

The consolidated final acceptance audit (2026-12-02) ruled GAP-7 **FAIL**: the
`security-drift` cron route still contained the dead `information_schema.tables`
PostgREST query, the dead `get_active_config_value("nonexistent")` call, and an
uniterated `criticalTables` array — the route's stated purpose (RLS-drift
detection) was unimplemented.

The Chief Engineer authorized a **code-only** remediation: remove the dead
code, implement a meaningful RLS-drift check using existing safe capabilities,
handle failures explicitly, never expose raw DB errors, never report silent
success, preserve CRON authentication and response conventions. **No database
change** of any kind.

---

## 2. Approach

PostgREST (the Supabase client) cannot query `pg_catalog` / `information_schema`.
A SECURITY DEFINER introspection RPC is a database change, forbidden by the
no-migration boundary. The authorized path: use the existing `pg` dependency
(already used by read-only probe scripts) to issue a single read-only catalog
SELECT.

**New module:** `src/lib/api/rls-drift.ts` (server-only, `import "server-only"`).
- A fixed allowlist of 13 critical tables (`CRITICAL_TABLES`).
- A single parameterized catalog query: `SELECT relname, relrowsecurity FROM
  pg_catalog.pg_class JOIN pg_namespace ... WHERE relkind='r' AND relname =
  ANY($1::text[])`. No string interpolation; table names validated against
  the allowlist before being used as bind parameters.
- `checkRlsDrift()` always resolves (never rejects). On success returns
  `{ tables, checkRan: true }`. On any failure (no `DATABASE_URL`,
  connection failure, query failure) returns `{ tables: [], checkRan: false,
  failureReason }` with a stable non-sensitive reason code.
- `describeRlsDrift()` produces human-readable drift strings for disabled /
  missing tables.
- The connection string is never logged, returned, or echoed. Only boolean
  RLS-state per table leaves the module.

**Rewritten route:** `src/app/api/cron/security-drift/route.ts`.
- Dead code removed (the `information_schema` query, the `get_active_config_value`
  call, the uniterated `criticalTables` array, the misleading comments).
- The RLS-drift check now actually runs via `checkRlsDrift()`.
- **Failure handling:** if the RLS check could not run, the route returns
  HTTP 500 with a stable `check_failed` envelope (`{ status: "check_failed",
  check_failed_reason, rls_check_ran: false, ... }`) and logs server-side via
  the structured logger. It **never** reports `status: "completed"` when the
  security check did not run.
- The secondary checks (PAYOUTS_ENABLED, stuck outbox events, unallocated
  bookings) are each wrapped in try/catch with structured logging; a failure
  in a secondary check is reported as a drift issue ("... failed — state
  unverified") rather than crashing the route.
- Raw DB errors are never exposed in the HTTP body; only stable reason codes
  appear.
- CRON authentication preserved (unchanged convention).

---

## 3. What changed

| File | Change |
|---|---|
| `src/lib/api/rls-drift.ts` | NEW — server-only RLS-drift catalog checker (pg-based, read-only, no DB change). |
| `src/app/api/cron/security-drift/route.ts` | REWRITTEN — dead code removed; real RLS-drift check; structured failure handling; structured logging; no silent success. |
| `src/__tests__/app/api/cron/security-drift.test.ts` | NEW — 14 focused tests covering all 5 required scenarios. |

No migration, no RPC, no RLS policy, no privilege, no `database.types.ts`
change, no service-role bypass, no unrelated route touched.

---

## 4. Tests (14, all pass)

| Scenario | Tests |
|---|---|
| 4. authentication failure | 401 on missing CRON_SECRET; 401 on wrong bearer. |
| 1. correct RLS state (no drift) | status completed, rls_check_ran true, drift_count 0, info log emitted. |
| 2. missing/disabled RLS | drift reported for a disabled critical table; drift reported for a missing critical table; aggregation with payouts/stuck/unallocated. |
| 3. database query failure (no silent success) | 500 check_failed on no DATABASE_URL; 500 on connection failure; 500 on query failure; other checks still run and report; never "completed" when RLS check could not run. |
| 5. safe error responses | no raw DB error text / query text / connection string in body; only stable reason codes; secondary-check failure handled gracefully. |

---

## 5. Verification

| Gate | Command | Result |
|---|---|---|
| Focused tests | `vitest run src/__tests__/app/api/cron/security-drift.test.ts` | 14/14 pass |
| Full Vitest | `vitest run` | 756 pass / 33 skip (pre-existing blocked) / 0 fail |
| TypeScript | `tsc --noEmit` | 0 errors |
| ESLint | `eslint` on changed files | 0 errors |
| Production build | `next build` | exit 0; `/api/cron/security-drift` in manifest (ƒ dynamic) |
| `git diff --check` | — | clean |
| Secret scan | grep credential patterns in changed files | only SYNTHETIC fixtures (clearly fake); no real credentials |

---

## 6. Known limitations / deferred

- The RLS-drift check reads the live catalog at request time. It does not
  persist findings to an audit table or alert on drift — that is separate
  operational work (see `API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md` §10).
- The cron route's CRON_SECRET comparison is length-then-equality (not
  constant-time). Constant-time comparison across all cron routes is tracked
  as separate operational hardening work.
- Structured logging was added to `security-drift` only; the other 8 cron
  routes + the webhook + the internal worker remain without structured
  logging (see scope plan §10).

---

## 7. Conclusion

GAP-7 is **remediated** within the code-only boundary. The `security-drift`
cron route now performs a real RLS-enabled check against the critical tables,
handles failures explicitly without silent success, exposes no sensitive
information, and logs structured failures server-side. No database change was
required or made. The roadmap exit criterion "`security-drift` cron cleaned
up" is **met**.

*End of API-3 Batch 4 GAP-7 remediation report.*
