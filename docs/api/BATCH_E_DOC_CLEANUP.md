# Batch E — Documentation Cleanup: Canonical Counts & Supersession Register

**Programme:** Consolidated API + Database Final Closure
**Batch:** E (Safe doc + dead-code cleanup)
**Inspection base:** `c81c7cb7f9939382a205451f574091edda285329` (+ Batches B/C/D fixes)
**Status:** One factual route-reference error corrected; canonical-counts
register published. No evidence/audit reports deleted; superseded docs are
**marked**, not removed (per programme rule §6: "Archive or mark superseded
documents rather than silently deleting useful historical decisions").

---

## 1. Purpose

Over the API programme's many phases, object/route/migration counts drifted
as the codebase grew (e.g. routes went 190 → 191 → 192 → 193). Per-phase docs
legitimately record the count as of their authoring date, but readers
cross-referencing multiple docs encounter conflicting figures with no
indication of which is current. This document establishes the **verified
current counts** (at `c81c7cb` + closure fixes) and registers which prior
docs are superseded for count purposes — without rewriting or deleting them.

This is the **canonical counts reference** for the closure programme. Per-
phase docs retain their point-in-time figures as historical record.

---

## 2. Verified current counts (at inspection base + closure fixes)

All figures independently recomputed in Batches A–D.

| Metric | Verified value | Source / method |
|---|---|---|
| API route handlers (`route.ts`) | **193** | `find src/app/api -name route.ts \| wc -l` |
| Forward migrations (excl. rollback) | **121** | `ls supabase/migrations/*.sql \| grep -v _rollback \| wc -l` |
| Raw migration files | **155** | `ls supabase/migrations/*.sql \| wc -l` (incl. 34 rollback companions) |
| Permission catalogue codes | **197** | Batch A independent recompute (quoted-code parser) |
| App-enforced permission codes (`requirePermission*`) | **69** | Batch A independent recompute (paren-balanced multiline scan) |
| Catalogue codes not app-enforced | 128 | 197 − 69 |
| Of which with `has_permission()` RLS evidence | 11 | Batch A |
| Of which unverified (category 5 — retain) | 117 | Batch A |
| Dead-enforced API codes (granted nowhere) | **0** | Batch A |
| Orphan grants (granted but not in catalogue) | **0** | Batch A |
| Tables | **79** | Phase 11 Orphaned Object Audit (2026-11-26), re-verified Batch D |
| Functions/RPCs | **346** | Phase 11 audit, re-verified Batch D |
| Views | 4 | Phase 11 audit |
| Enums | 54 | Phase 11 audit |
| Indexes | 344 | Phase 11 audit |
| Triggers | **29** | Phase 11 audit (note: API-0 docs cite 33 — see §4) |
| RLS policies | **165** | Phase 11 audit + `API_DATABASE_DEPENDENCY_MAP.md` |
| Frontend `Action` union | **56** | Batch A (corrects prior "57" claim) |
| Skipped integration tests | **34** | Batch B (all in `blocked.test.ts`, all on missing live TEST env) |

---

## 3. Supersession register (docs marked, not deleted)

Per programme rule §6, superseded docs are **marked** here, not removed.
They retain historical value (decisions, evidence, point-in-time state).

### 3.1 Migration / database counts
| Prior doc (point-in-time) | Stated figure | Current verified | Superseded by |
|---|---|---|---|
| `API_DATABASE_DEPENDENCY_MAP.md:5` | "116 forward migration files" | 121 forward / 155 raw | `BATCH_C_MIGRATION_REPLAY.md` |
| `API_DATABASE_DEPENDENCY_MAP.md:9` | "80 tables, 109 functions, 33 triggers" | 79 tables, 346 functions, 29 triggers | `BATCH_D_DATABASE_OBJECT_AUDIT.md` |
| `API_PHASE_0_REPOSITORY_AUDIT.md:11` | "80 tables, 109 functions/RPCs, 33 triggers, 191 route handlers" | 79 / 346 / 29 / 193 | `BATCH_D_DATABASE_OBJECT_AUDIT.md` + this doc |
| `API_PHASE_0_TEST_BASELINE.md:8` | "109 database RPCs, 191 route handlers" | 346 / 193 | this doc |
| `phase11_historical_migration_policy.md:121-124` | "116-migration chain installs cleanly" | 121 forward / 155 raw; fresh replay BLOCKED (Batch C) | `BATCH_C_MIGRATION_REPLAY.md` |
| `GAP_F3_ROOT_CAUSE_INVESTIGATION.md:163` | "125 migrations, highest 0113" | 121 forward / 155 raw; highest numeric prefix 0116 | `BATCH_C_MIGRATION_REPLAY.md` |

### 3.2 Route counts (drifted 190 → 191 → 192 → 193 over the programme)
The route count grew as `/api/health` and other routes were added. Per-phase
docs legitimately record their point-in-time denominator; the **current**
verified figure is **193**. Docs citing 190/191/192 are point-in-time, not
wrong-at-time-of-writing:
- `API_3_BATCH_5_ROUTE_COVERAGE_REPORT.md` — 190 (earliest)
- `API_1B_*`, `API_1C_*`, `API_4_IMPLEMENTATION_REPORT.md`,
  `API_EXISTING_ENDPOINT_INVENTORY.md`, `API_IMPLEMENTATION_ROADMAP.md`,
  `API_AUTHORIZATION_GAP_ANALYSIS.md`, `API_FINAL_ACCEPTANCE_REPORT.md` — 191
- `API_2_VALIDATION_CONSISTENCY_AUDIT.md`, `API_3_BATCH_3_*`,
  `API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md`, `API_PROGRAMME_STATUS.md` — 192
- **Current: 193** (this doc).

### 3.3 PBAC route count (conflicting metric — needs reconciliation)
The metric "routes using `requirePermission`" is cited inconsistently:
109 (`API_AUTHORIZATION_GAP_ANALYSIS.md`), 121 (`API_1C_*`,
`API_PROGRAMME_STATUS.md`), 107 (`API_FINAL_ACCEPTANCE_REPORT.md`), 126
(`API_1B_PILOT_REPORT.md`). These measure subtly different things (call
sites vs routes vs PBAC-first routes). **No single canonical figure is
designated here** — reconciliation requires a fresh per-route scan
(recommendation RE-1). The **69** figure in `API_4_3_PERMISSION_MAPPING.md`
is the distinct *permission-code* count (not route count) and is verified.

### 3.4 Permission-code counts
| Prior claim | Current verified | Status |
|---|---|---|
| "64 distinct API codes" (prior discovery report) | **69** | Corrected in `API_4_3_PERMISSION_MAPPING.md` (Batch A) |
| "194-code Phase-10 catalogue note" | **197** parser-found | Open issue O7 — 3-code delta needs TEST-DB reconciliation |
| "197 permission codes provisioned by bootstrap" (`API_AUTHORIZATION_GAP_ANALYSIS.md:46`) | **197** | Matches (catalogue count) |

### 3.5 Phase-audit PDFs (supersession chains)
- `NetLodge_Phase10_Orphaned_Object_Audit_Report.pdf` → **superseded by**
  `NetLodge_Phase11_Orphaned_Object_Audit_Report.pdf` (2026-11-26) →
  **re-verified by** `BATCH_D_DATABASE_OBJECT_AUDIT.md`.
- `NetLodge_Phase10_Migration_History_Reconciliation_Report.pdf` →
  **superseded by** `NetLodge_Phase11_Migration_History_Reconciliation_Report.pdf`.
- Phase 9 Production Readiness → **superseded by**
  `phase11_production_readiness_plan.md`.
- For every `.pdf`+`.docx` twin in `docs/phase-reports/`: the `.docx` is the
  editable canonical source; the `.pdf` is a rendered snapshot.

### 3.6 Per-stage acceptance reports (final vs interim)
- **GAP-F3 cluster:** `GAP_F3_FINAL_ACCEPTANCE.md` (2026-11-30) is FINAL;
  the four predecessors (`GAP_F3_ROOT_CAUSE_INVESTIGATION.md`,
  `GAP_F3_TEST_KYC_FIXTURE_WORKFLOW.md`,
  `GAP_F3_TEST_KYC_FIXTURE_ACCEPTANCE.md`,
  `GAP_F3_TEST_VO_ACCOUNT_ACCEPTANCE.md`) are interim — retained as
  historical record.
- **API-1C:** `API_1C_SECURITY_RISK_ASSESSMENT.md` is FINAL; the three
  `API_1C_BATCH_*_IMPLEMENTATION_REPORT.md` are interim batch reports.
- **API-2:** the six `API_2_BATCH_*_REPORT.md` are interim; no single final
  API-2 acceptance doc — `API_FINAL_ACCEPTANCE_REPORT.md` covers the closed
  stages overall.
- **API-3:** `API_3_FINAL_CLOSURE_REPORT.md` is FINAL; the five
  `API_3_BATCH_*_REPORT.md` are interim.
- `API_PROGRAMME_STATUS.md` is a rolling status rollup (2026-11-29);
  superseded-by-final-acceptance for closed stages, still the live tracker
  for API-3/API-4 in-flight work.

---

## 4. Factual corrections applied in this batch

### 4.1 Stale route-prefix reference — FIXED
`docs/api/API_4_3_PERMISSION_MAPPING.md:271` referenced
`GET /api/v1/public/universities`. The public universities route lives at
`/api/public/universities` (`src/app/api/public/universities/route.ts`);
there is **no** `/api/v1/public/` directory in the codebase (public routes
are intentionally outside the v1 namespace, per
`docs/rebuild/23-phase-5-7-public-discovery.md:177`).

**Fix applied:** corrected the path to `GET /api/public/universities`.
This is a factual error correction in an active doc (the API-4-3 mapping),
not an architecture change. The mapping's `no-backend` classification for
`admin:manage_universities` is unaffected (there is still no admin mutation
route).

### 4.2 No other doc edits applied
Per programme rule §6 ("Do not remove evidence, audit reports or historical
migration explanations merely because they are old"), the per-phase docs
with point-in-time counts are **not** rewritten. This register (§2/§3) is
the canonical reference; prior docs are marked superseded in §3.

---

## 5. Dead-code / dead-doc findings

### 5.1 Genuinely dead code found: none safely removable
No dead application code was identified that is safe to remove within this
programme's authorization. The candidates (`bank_accounts`,
`payment_methods` tables; 117 unverified permission codes; 16 redundant
index pairs) are all **category 5 (Unverified — retain)** per Batch D —
removal requires app-owner/engineer approval (RC-D2/D4).

### 5.2 Diagnostic files misplaced in migrations directory (carried from Batch C)
`supabase/migrations/phase2_verification_queries.sql` and
`phase3_security_tests.sql` are diagnostic query files, not schema
migrations. They sort last and would be executed by the runner (referencing
`$DATABASE_URL`, which errors in raw SQL). **Recommendation RC-3 (Batch C):**
move to `scripts/db/diagnostics/`. Not actioned here (repo-hygiene change
for separate approval).

### 5.3 `API_ARCHITECTURE_PROPOSAL.md`
`docs/api/API_ARCHITECTURE_PROPOSAL.md` is an unapproved proposal (pending
Chief Engineer approval). **Retained** — proposals are not dead docs; they
await a decision.

---

## 6. Production-readiness claims — audit

Per the programme requirement ("Claims of production readiness without
evidence"):

- **No API-programme doc makes an unevidenced "production ready" claim.**
  All API docs explicitly disclaim production-readiness with cited gating
  evidence (GAP-F3, 33 skipped + 24 unrun integration suites, deferred
  account-deletion schema, operator go-live authorization). Representative:
  `API_FINAL_ACCEPTANCE_REPORT.md:10,12,26,424-443` ("Production readiness
  is NOT declared" / "verdict: NOT READY").
- **Two PDFs assert "certification" in their titles:**
  `NetLodge_Phase8_Security_Certification_Report` and
  `NetLodge_Phase11_Final_Certification_Report`. The Phase 11 certification
  rests on static analysis — its underpinning fresh-install verification
  (Workstream A) is documented as **BLOCKED**
  (`phase11_workstream_a_blocker.md`; `BATCH_C_MIGRATION_REPLAY.md` §1).
  This register cross-references that caveat so readers understand the
  certification is conditional on the BLOCKED fresh-install.
- `phase11_production_readiness_plan.md` is a **plan** for review/approval,
  NOT a certification (header: "This plan is for review and approval before
  any PROD action"). Correctly not claiming certification.

**No cleanup action required** on production-readiness claims — they are
either correctly disclaimed (API docs) or correctly qualified (Phase 11
plan). The Phase 8/11 "certification" titles are flagged here for reader
awareness.

---

## 7. Recommendations (require separate approval)

- **RE-1 — Reconcile the PBAC route-count metric.** Run a fresh per-route
  scan to produce a single canonical "routes using `requirePermission`"
  figure, distinguishing call-sites vs routes vs PBAC-first. *Source
  analysis; safe, but a multi-doc update — for separate approval.*
- **RE-2 — Bulk-update per-phase docs' route/migration counts to current.**
  *Not recommended* — per-phase docs are point-in-time historical record;
  this register (§2) is the canonical current reference. Listed only to
  record that the option was considered and rejected per programme rule §6.
- **RE-3 — Reconcile the 194-vs-197 catalogue count (O7)** against the
  deployed `permissions` table. *Requires TEST-DB access; REQUIRES APPROVAL*
  (same as Batch A RC-7 / Batch D RC-D1).

---

## 8. Summary

| Item | Status |
|---|---|
| Stale route-prefix reference (`API_4_3:271`) | **PASS** — corrected to `/api/public/universities` |
| Canonical current-counts register | **PASS** — §2 of this doc |
| Supersession register (docs marked, not deleted) | **PASS** — §3 |
| Production-readiness claim audit | **PASS** — no unevidenced claims; Phase 11 cert qualified by BLOCKED fresh-install |
| Dead code safely removable | **NONE** — candidates are category 5 (retain) per Batch D |
| No evidence/audit reports deleted | **PASS** — all prior docs retained |
| `git diff --check` | **PASS** |

**Files changed in this batch:** `docs/api/API_4_3_PERMISSION_MAPPING.md`
(1-line factual route-path correction) + this findings doc. No source code,
migrations, schema, RLS, grants, roles, or RPC changes. No PROD access.
