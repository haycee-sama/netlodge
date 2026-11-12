# 13 — Phase 4.2 Security Remediation

**Date:** 2026-11-09 (UTC)
**Scope:** Remediate the Phase 4.1 audit findings (H1, M1, M2, M3/M4/M5) without rebuilding the architecture or weakening existing protections.
**TEST project:** `mmepornkpjfuvsmbzrlg` (verified). **PROD untouched.**

---

## 1. Starting and final state

| | Before (Phase 4.1) | After (Phase 4.2) |
|---|---|---|
| Starting commit | `f5c2281b` | — |
| Final commit | — | (see §10) |
| Migrations tracked | 17 | **21** (+0015, 0016, 0017, 0018) |
| anon EXECUTE on SECDEF helpers | 9 functions callable | **0 callable (denied)** |
| audit_logs INSERT policy | `WITH CHECK (true)` | `actor_user_id = self_profile_id()` |
| authenticated DELETE grants | 31 tables | **2 tables** (favourites, notification_preferences) |
| storage.objects policies | 7 (weak) | **12** (tightened) |

---

## 2. H1 — Revoke anon EXECUTE (migration 0015)

**Finding:** anon could call all 8 authorization helpers + the profile-provisioning trigger function, probing any user's roles/permissions/ownership/status.

**Root cause:** 0014 revoked from PUBLIC but `anon` retained EXECUTE (Supabase base grants).

**Change (0015):** explicit `revoke execute on function ... from anon` for all 9 SECURITY DEFINER functions; re-revoked from PUBLIC (belt-and-braces); re-granted to authenticated + service_role (idempotent). Function bodies unchanged.

**Before/after (functional):**

| Caller | has_role | has_permission | owns_property | self_profile_id |
|---|---|---|---|---|
| anon (before) | callable, returned True | callable | callable | callable |
| anon (after) | **DENIED** (InsufficientPrivilege) | **DENIED** | **DENIED** | **DENIED** |
| authenticated (after) | works (True) | works | works | works (returns profile id) |
| service_role (after) | works (bypasses RLS) | works | works | works |

**Test evidence:** `remediation_test.py` H1 section — 8/8 PASS (anon denied on all 8 helpers); `audit_probe.py` — 4/4 PASS.

---

## 3. M1 — Trustworthy audit logging (migration 0016)

**Finding:** `audit_logs_insert_any` policy had `WITH CHECK (true)` — any authenticated user could forge an audit entry with a real (existing) `actor_user_id`, framing another user.

**Change (0016):** dropped `audit_logs_insert_any`; created `audit_logs_insert_self` with `WITH CHECK (actor_user_id = self_profile_id())`. A user can only insert audit events attributed to **themselves**. Trusted server-side events are written via `service_role` (bypasses RLS) — fully supported. Append-only triggers (prevent_update/prevent_delete) remain; no UPDATE/DELETE RLS policy for authenticated.

**Event attribution model:**
- Self-attributed user actions: writable by the authenticated user (actor = self).
- Privileged/administrative events: written server-side via service_role.
- System/background events: written via service_role.

**Test evidence:** `remediation_test.py` M1 — student CANNOT forge audit with another user's actor (PASS); student CAN insert self-attributed audit (PASS); student CANNOT UPDATE audit_logs (0 rows via RLS, PASS); student CANNOT DELETE audit_logs (PASS).

---

## 4. M2 — Least-privilege DELETE grants (migration 0017)

**Finding:** `authenticated` held DELETE on 31 tables where direct client DELETE is not a legitimate workflow.

**Change (0017):** revoked DELETE from `authenticated` on 29 sensitive tables. DELETE retained only on `favourites` and `notification_preferences` (legitimate self-service via RLS self policies). service_role unaffected (ALL on all tables). RLS policies unchanged.

**Per-table decision matrix (sensitive tables):**

| Table | DELETE before | DELETE after | RLS DELETE policy | Decision |
|---|---|---|---|---|
| profiles | yes | **revoked** | none | profiles tied to auth.users; never API-deleted |
| student/landlord/agent_profiles | yes | **revoked** | none | profile integrity |
| user_roles | yes | **revoked** | admin-only | admin operation |
| user_permissions | yes | **revoked** | admin-only | admin operation |
| user_status_history | yes | **revoked** | none | append-only intent |
| audit_logs | yes | **revoked** | none + trigger | append-only |
| verification_cases/decisions/documents | yes | **revoked** | none/admin-only | integrity / private evidence |
| property_ownerships | yes | **revoked** | admin-only | ownership integrity |
| property_agent_assignments | yes | **revoked** | admin-only | delegation integrity |
| referral_codes / referrals | yes | **revoked** | none/admin-only | attribution integrity |
| notifications | yes | **revoked** | none | server-managed |
| properties / units / facilities / images / documents | yes | **revoked** | admin-only | inventory integrity |
| states/lgas/cities/neighbourhoods/universities/campuses | yes | **revoked** | admin-only | directory integrity |
| roles/permissions/role_permissions | yes | **revoked** | admin-only | catalogue integrity |
| **favourites** | yes | **retained** | self-only | legitimate self-delete |
| **notification_preferences** | yes | **retained** | self-only | legitimate self-manage |

**Test evidence:** `remediation_test.py` M2 — authenticated CANNOT DELETE from profiles/user_roles/property_ownerships/verification_decisions/audit_logs/property_agent_assignments (6/6 PASS); authenticated CAN DELETE own favourites (PASS).

---

## 5. M3/M4/M5 — Storage policy remediation (migration 0018)

**Findings:** upload policies allowed `owner IS NULL`; room-photos had no ownership check; verification-evidence upload open to any authenticated user; no property-level ownership validation.

**Change (0018):** dropped all 7 legacy storage.objects policies; created 12 tightened policies:

| Bucket | SELECT | INSERT | DELETE |
|---|---|---|---|
| property-images | public (anon+auth) | authenticated: owner=auth.uid() AND (owns property OR has active assignment) | service_role only |
| room-photos | public (anon+auth) | authenticated: owner=auth.uid() AND owns property | service_role only |
| ticket-attachments | owner=auth.uid() (authenticated) | authenticated: owner=auth.uid() | service_role only |
| verification-evidence | owner=auth.uid() OR has_permission('verification.documents.read') | authenticated: owner=auth.uid() AND (own verification case OR verification officer) | service_role only |

**Key improvements:**
- `owner IS NULL` removed everywhere — `owner = auth.uid()` required.
- property-images/room-photos uploads require the uploader to be a property manager (owns or assigned).
- verification-evidence uploads restricted to applicants (own case) or verification officers.
- Private buckets (ticket-attachments, verification-evidence): no public SELECT; owner/officer/service_role only.

**Test evidence:** `remediation_test.py` M3/M5 — non-manager CANNOT upload to property-images (PASS); landlord CAN upload (PASS); non-applicant non-officer CANNOT upload to verification-evidence (PASS).

**Remaining (deferred to storage-using feature phase):** object-path-level property-id binding (e.g., `property-images/<property_id>/...` with per-property validation) — the current policy validates the uploader is *a* property manager but not that the object path matches *their* property. Server-side upload-URL generation should enforce the specific property match. Documented in `10-remaining-risks.md`.

---

## 6. FORCE RLS assessment (L1)

**Decision: NOT enabled globally.** Rationale:
- The table owner is `postgres` (superuser); service_role bypasses RLS by design (server-side).
- The SECURITY DEFINER helpers run as postgres and intentionally bypass RLS to read authorization tables across users — enabling FORCE RLS on those tables would break the helpers.
- Enabling FORCE RLS on tables referenced by the helpers (user_roles, role_permissions, profiles) would cause the helpers to fail (they'd be subject to RLS they're meant to bypass).
- FORCE RLS would only add defense-in-depth against accidental owner-context queries, which is not an active risk given the current access patterns.

**Tables that COULD benefit from FORCE RLS (low priority, not applied):** none identified where it wouldn't break the SECURITY DEFINER helper pattern. L1 remains a documented low-severity note; no action taken.

---

## 7. Regression test results

| Suite | Result |
|---|---|
| `scripts/db/schema_test.py` (Phase 3 regression) | **39 passed / 0 failed** |
| `scripts/db/security_test.py` (Phase 4 security) | **33 passed / 0 failed** |
| `scripts/db/audit_probe.py` (Phase 4.1 probes, post-fix) | **6 passed / 0 failed** |
| `scripts/db/remediation_test.py` (Phase 4.2 new) | **22 passed / 0 failed** |
| **Total** | **100 passed / 0 failed** |

All tests use `SET LOCAL role authenticated/anon` + JWT claims (not service-role alone). Negative tests verify denial (0 rows OR InsufficientPrivilege). No exceptions silently swallowed.

---

## 8. Remaining risks (verified outcomes)

- ✅ **H1 RESOLVED** — anon denied on all 9 helpers.
- ✅ **M1 RESOLVED** — audit forgery blocked; self-attributed + service_role paths work.
- ✅ **M2 RESOLVED** — DELETE revoked on 29 sensitive tables; self-service retained on favourites/notification_preferences.
- ✅ **M3/M4/M5 RESOLVED** (storage) — owner=auth.uid() enforced; property-manager validation for marketplace photos; applicant/officer restriction for verification-evidence.
- 🟡 **L1** (FORCE RLS) — not enabled (would break SECURITY DEFINER helpers); documented, low severity.
- 🟡 **Storage object-path property binding** — current policy validates the uploader is a property manager but not the specific property-to-path match; server-side upload-URL generation should enforce this. Deferred to the storage-using feature phase.
- 🟠 **R1** (public website data layer) — unchanged; `property-server.ts` still queries old table names (Milestone 1C).
- 🟠 **R3** — storage policies now re-aligned (M3-M5 fixed); remaining path-binding noted above.

---

## 9. PROD non-modification

TEST project `mmepornkpjfuvsmbzrlg` verified before, during, and after. No PROD credentials in the environment. `db_connect.py` safety guard enforced. All migrations applied only to TEST.

---

## 10. Git delivery

- **Branch:** `rebuild/phase-2-db-reset`
- **Migrations created & applied:** 0015, 0016, 0017, 0018
- **Final commit:** (see push output below)
- Secrets scan: 0 matches. No backup dumps/env files staged.

## 11. Final decision

**PASS — Security foundation acceptable for the next implementation phase.**

All confirmed High and Medium findings from the Phase 4.1 audit are remediated and verified by functional tests (100/0 across 4 suites). The core authorization model (agent↔property boundary, landlord ownership, suspension gate, self-escalation prevention, audit integrity, storage ownership) is enforced at the database level. No critical or high-severity vulnerabilities remain. Production readiness is NOT claimed (TEST-environment security foundation only).

**Phase 5 is not started.** Awaiting authorisation.
