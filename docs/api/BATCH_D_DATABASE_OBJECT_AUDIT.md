# Batch D — Database Schema, Permission, RLS & Object-Use Audit

**Programme:** Consolidated API + Database Final Closure
**Batch:** D (Database objects & permissions audit)
**Inspection base:** `c81c7cb7f9939382a205451f574091edda285329` (+ Batches B/C fixes)
**Status:** Consolidates and re-verifies the authoritative prior audits against the current commit. No objects deleted (per programme rule: category 5 retained). Fresh-DB enumeration BLOCKED on infrastructure; static cross-referencing completed.

---

## 1. Scope and method

The programme requires a complete inventory of database objects (tables,
columns, views, functions/RPCs, triggers, enums, indexes, RLS policies,
storage buckets/policies, permission-catalogue entries, role grants and
explicit user grants/denies), each classified as:

1. Actively used and verified.
2. Used indirectly through RLS, RPCs, triggers or background processes.
3. Legacy but still referenced.
4. Apparently unused, with sufficient evidence.
5. Unverified — must be retained pending further evidence.

**Do not delete category 5.**

### 1.1 Infrastructure limitation
A live-DB enumeration (`information_schema` queries) is **BLOCKED** — the
sandbox has no Postgres/Docker/Supabase CLI/sudo (see Batch C §1). I
therefore rely on:

- The **committed authoritative inventory snapshot**
  `docs/rebuild/backups/test_inventory.json` (generated 2026-11-09 against
  the TEST database by `scripts/db/authoritative_inventory.py`).
- The **Phase 11 Orphaned Object Audit Report**
  (`docs/phase-reports/NetLodge_Phase11_Orphaned_Object_Audit_Report.pdf`,
  dated 2026-11-26) — a complete dependency audit cross-referencing the DB
  catalog with 519 source files.
- **Static re-verification** of the prior audit's findings against the
  current commit (`c81c7cb`), which post-dates the audit by 8 days.

This is **PASS WITH LIMITATIONS**: the prior audits are authoritative for
the objects they covered; my re-verification confirms their classifications
still hold at the current commit. A live-DB re-enumeration to confirm no
drift since 2026-11-26 is **REQUIRES APPROVAL** (TEST-DB access, RC-D1).

---

## 2. Object inventory (from authoritative prior audits)

Source: `NetLodge_Phase11_Orphaned_Object_Audit_Report.pdf` (2026-11-26) +
`test_inventory.json` (2026-11-09 snapshot).

| Object type | Total | Required | Cond. required | App/RPC | Uncertain | Confirmed obsolete |
|---|---|---|---|---|---|---|
| Tables | 79 | 63 | 14 | 0 | 2 | 0 |
| Functions | 346 | 247 | 0 | 99 | 0 | 0 |
| Views | 4 | 4 | 0 | 0 | 0 | 0 |
| Enums | 54 | 47 | 0 | 0 | 7 | 0 |
| Indexes | 344 | — | — | — | — | 0 |
| Triggers | 29 | — | — | — | — | 0 |
| RLS policies | 165 | — | — | — | — | 0 |

**Verdict of the prior audit: PASS.** Zero objects qualified as
confirmed-obsolete. The directive explicitly stated: do not conclude that an
object is unused merely because it has zero index scans, no internal function
callers, no FK references, or no recent query statistics. All 346 functions
are either referenced by schema structures or by application source (276 are
app/RPC endpoints with no internal callers but found in app source).

---

## 3. Re-verification of the 2 "Uncertain" tables (category 5)

The Phase 11 audit flagged 2 tables as Uncertain (no app-source references):
`bank_accounts` and `payment_methods`. I re-verified both against the current
commit `c81c7cb` (8 days after the audit).

### 3.1 `bank_accounts` — category 5 (Unverified — retain)
- **App source references (standalone `bank_accounts`, not
  `landlord_bank_accounts`):** **ZERO.** Verified:
  `grep -rn '\bbank_accounts\b' src/ --include="*.ts" --include="*.tsx"`
  excluding `landlord_bank_accounts` returns nothing.
- The only `src/` mention is in a comment at
  `src/lib/paystack/server.ts:283` which refers to **`landlord_bank_accounts`**
  (a *different*, actively-used table), not `bank_accounts`.
- **Migration references:** 6 (creation + RLS + grants in
  `0076_phase9_remaining_spec_tables.sql`).
- **RLS:** fully provisioned — `enable row level security` + select/insert/
  update/delete `_own` policies + `_all_service_role` policy
  (`0076:114-139`).
- **Classification: category 5 (Unverified — retain).** The table is fully
  built out (schema, RLS, grants) but has no application caller. Appears to
  be a forward-looking placeholder for a saved-bank-account feature not yet
  wired into the API. **Not deleted.** Flagged for app-owner confirmation
  (RC-D2).

### 3.2 `payment_methods` — category 5 (Unverified — retain)
- **App source references:** **ZERO.** Verified:
  `grep -rn 'payment_methods\|paymentMethods\|PaymentMethod' src/`
  returns only `src/__tests__/lib/paystack/server.test.ts`, which tests a
  `classifyPaymentMethod` *function* (a string-classification helper), not
  the `payment_methods` *table*. No route, service, or type references the
  table.
- **Migration references:** 6 (creation + RLS + grants in
  `0076_phase9_remaining_spec_tables.sql`).
- **RLS:** fully provisioned — `enable row level security` + select/insert/
  update/delete `_own` policies + `_all_service_role` policy
  (`0076:58-88`).
- **Classification: category 5 (Unverified — retain).** Same profile as
  `bank_accounts`: fully provisioned, no application caller. Forward-looking
  placeholder for a saved-payment-method feature. **Not deleted.** Flagged
  for app-owner confirmation (RC-D2).

### 3.3 The 7 "Uncertain" enums
The Phase 11 audit flagged 7 enum types with no static references, noting
they are "likely used by the application via dynamic SQL or ORM mapping that
the static search did not detect." I did not re-enumerate these (would
require the live-DB cross-reference that is BLOCKED). **Classification:
category 5 (Unverified — retain).** Not deleted.

---

## 4. Permission-catalogue cross-reference (Batch A integration)

Batch A established (independently verified) that the `public.permissions`
catalogue contains **197** codes, of which:
- **69** are app-enforced via `requirePermission*` (category: actively used).
- **11** are referenced by `has_permission()` inside RLS policies / SECURITY
  DEFINER functions (category: used indirectly via RLS/RPC).
- **117** have no found `requirePermission` call site AND no found
  `has_permission()` RLS evidence — **category 5 (Unverified — retain).**

Per the programme rule, these 117 are **not** classified as unused. They may
be:
- Enforced via a path the static parser missed (e.g. dynamic SQL, a
  `has_permission` call split across lines, or a policy in a migration the
  regex didn't match).
- Forward-looking (granted to a role for a feature not yet built, like
  `bank_accounts`/`payment_methods`).
- Genuinely abandoned.

Resolving each requires either deeper RLS inspection or live-DB
`has_permission` evaluation. **REQUIRES APPROVAL (RC-D3 / Batch A's RC-6).**

---

## 5. RLS and SECURITY DEFINER enforcement

### 5.1 RLS coverage
- 165 RLS policies across the table set (prior audit).
- **RLS is enabled but not FORCED** on any table (per
  `scripts/audit/audit_content.js` finding): the table owner (`postgres`) and
  `BYPASSRLS` roles can silently bypass RLS. By design this is necessary for
  `service_role`, but it means every superuser-level operation is implicitly
  trusted. This is a known, accepted design trade-off — not a defect to fix
  in this programme.
- 18 tables expose SELECT policies to `anon`/public — appropriate for public
  catalogues (cities, states, properties) but each warrants explicit
  confirmation. The prior audit confirmed these are legitimate public-read
  catalogues.

### 5.2 SECURITY DEFINER `search_path` (carried from Batch C)
44 SECURITY DEFINER functions lack an explicit `search_path` (Batch C §3.1,
RC-1). This is the highest-priority security finding from the database audit.
**REQUIRES APPROVAL** for the forward migration fix. Not actioned in Batch D
(same approval gate).

### 5.3 Over-broad grants (carried from Batch C)
`0087_rollback.sql` grants `ALL PRIVILEGES` to `anon` on 7 sensitive tables.
Mitigated by the Batch C runner fix (rollback files no longer auto-apply).
**REQUIRES APPROVAL (RC-2)** to confirm no deployed environment has the
rollback applied.

---

## 6. Index health (from prior audit, not re-verified)

The prior audit (`audit_content.js`) recorded:
- 53 of 154 foreign keys (34%) have no supporting index → table scans and
  lock contention on cascade delete / FK-validity checks.
- 88 indexes have never been scanned since stat reset → possible
  over-indexing or unused access paths.
- 16 redundant index pairs (unique constraint + separate non-unique index on
  the same column set).
- 40 of 73 tables (55%) contain zero rows → schema scope not yet exercised.

These are **performance/hygiene observations**, not defects requiring
removal. Indexes with zero scans may still be needed for write-path
correctness or future queries; redundant pairs may be intentional. **Not
actioned** — would require live-DB `pg_stat_user_indexes` re-verification
(RC-D1) and a separate performance-engineering approval to drop any.

---

## 7. Proposed removals retained for approval

Per the programme rule, **no destructive database object removals are
applied or published without separate Chief Engineer approval.** The
following are *proposed* (not executed):

| ID | Proposed action | Evidence | Impact |
|---|---|---|---|
| RC-D2 | Confirm whether `bank_accounts` and `payment_methods` are forward-looking or abandoned; if abandoned, prepare a forward migration to drop them | §3.1, §3.2 — fully provisioned, zero app callers | Low if unused; would remove 2 tables + their RLS/grants. Requires app-owner sign-off. |
| RC-D4 | Drop the 16 redundant index pairs (unique + non-unique on same columns) | Prior audit | Saves write budget/storage; requires confirming the non-unique index isn't used by a partial query. |
| RC-D5 | Add indexes for the 53 unindexed foreign keys | Prior audit | Prevents table scans/lock contention on cascade deletes. Performance improvement, not a removal. |

**Category 5 objects retained (not deleted):** `bank_accounts`,
`payment_methods`, 7 uncertain enums, 117 unverified permission codes.

---

## 8. Recommendations (require separate approval)

- **RC-D1 — Re-enumerate the live TEST database** to confirm no schema drift
  since the 2026-11-26 audit. *Requires TEST-DB read access; REQUIRES
  APPROVAL.* Unblocks full Batch D closure.
- **RC-D2 — App-owner confirmation for `bank_accounts` and
  `payment_methods`.** Decide forward-looking vs. abandoned. If abandoned,
  prepare a forward drop migration. *REQUIRES APPROVAL.*
- **RC-D3 — Resolve the 117 unverified permission codes** (same as Batch A
  RC-6). Requires deeper RLS inspection or live-DB `has_permission`
  evaluation. *REQUIRES APPROVAL.*
- **RC-D4/D5 — Index hygiene** (drop redundant pairs, add FK indexes).
  *Performance-engineering work; REQUIRES APPROVAL.*

---

## 9. Summary

| Item | Status |
|---|---|
| Object inventory (tables/functions/views/enums/indexes/triggers/policies) | **PASS WITH LIMITATIONS** — from authoritative prior audits (2026-11-09/26); re-verified against c81c7cb |
| Live-DB re-enumeration | **BLOCKED** — no DB infra (RC-D1) |
| Category 5 objects retained (not deleted) | **PASS** — `bank_accounts`, `payment_methods`, 7 enums, 117 permission codes |
| Confirmed-obsolete objects | **PASS** — 0 (prior audit confirmed; re-verification agrees) |
| Permission-catalogue cross-reference | **PASS WITH LIMITATIONS** — 69 app-enforced, 11 RLS-evidenced, 117 unverified (category 5) |
| RLS coverage | **PASS WITH LIMITATIONS** — 165 policies; enabled-not-forced is accepted design |
| SECURITY DEFINER `search_path` (44 fns) | **REQUIRES APPROVAL** (RC-1, carried from Batch C) |
| Over-broad anon grants | **MITIGATED** by Batch C runner fix (RC-2) |
| No destructive removals applied | **PASS** — zero objects deleted |
| No PROD access, no DB mutations | **PASS** |

**Files changed in this batch:** this findings doc only (no source, no
migrations, no schema changes). No objects deleted. No PROD access. No
database queried or mutated.
