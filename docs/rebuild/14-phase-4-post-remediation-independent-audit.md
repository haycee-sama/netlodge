# 14 — Phase 4.3 Post-Remediation Independent Audit

**Audit date:** 2026-11-09 (UTC)
**Mode:** Strictly read-only. No migrations, no writes, no policy/grant changes, no test modifications, no storage mutations. Read-only catalogue queries + functional probes in rolled-back transactions.
**TEST project:** `mmepornkpjfuvsmbzrlg` (verified). **PROD untouched.**

---

## 1. Starting point

| Item | Value |
|---|---|
| Branch | `rebuild/phase-2-db-reset` |
| HEAD | `6c3f69a8b4edc504af7ea18a101af1fa06c6be4b` (matches expected) |
| Working tree | 46 files show mode-only changes (100644→100755) — a sandbox-recycle artifact; **0 content changes** (0 insertions/0 deletions). Not committed. |
| Migrations applied | 21 (0000–0018) |
| TEST project | `mmepornkpjfuvsmbzrlg` |
| public tables | 34 |
| RLS-enabled | 34/34 |
| SECURITY DEFINER funcs | 9 |

No unexpected migrations or schema changes since Phase 4.2.

---

## 2. H1 — All 9 SECURITY DEFINER functions (independently verified)

Enumerated from `pg_proc`. All 9 are `SECURITY DEFINER`, owned by `postgres`, with `SET search_path` set (`public, auth`), no dynamic SQL.

| Function | Signature | Owner | search_path | EXECUTE: anon | authenticated | service_role |
|---|---|---|---|---|---|---|
| self_profile_id | () | postgres | ✅ | **DENIED** | works | works |
| is_account_active | (uuid) | postgres | ✅ | **DENIED** | works | works |
| has_role | (uuid, text) | postgres | ✅ | **DENIED** | works | works |
| has_permission | (uuid, text) | postgres | ✅ | **DENIED** | works | works |
| is_verified | (uuid, text) | postgres | ✅ | **DENIED** | works | works |
| owns_property | (uuid, uuid) | postgres | ✅ | **DENIED** | works | works |
| has_active_assignment | (uuid, uuid) | postgres | ✅ | **DENIED** | works | works |
| can_manage_property | (uuid, uuid) | postgres | ✅ | **DENIED** | works | works |
| handle_auth_user_change | () | postgres | ✅ | **DENIED** | not callable as SELECT (trigger fn) | EXECUTE granted (FeatureNotSupported on direct SELECT — expected for trigger fns) |

**Functional tests:** `post_remediation_audit.py` — 27 checks (9 functions × 3 roles), all PASS. anon raises `InsufficientPrivilege` on every helper. authenticated (with JWT) gets correct results. service_role works (or for the trigger fn, EXECUTE is granted — direct SELECT raises FeatureNotSupported, which is expected for trigger functions and distinct from a privilege denial).

**H1 discrepancy resolved:** Phase 4.2's `remediation_test.py` tested only 5 of 9 functions in its H1 section. This audit functionally tested **all 9** under all 3 roles. All 9 are confirmed anon-denied.

**Verdict: H1 RESOLVED.**

---

## 3. M1 — Audit-log authenticity (partially resolved)

### Policy state (verified)

`audit_logs` INSERT policy: `audit_logs_insert_self` — `WITH CHECK (actor_user_id = self_profile_id())`. No UPDATE/DELETE policy for authenticated. Triggers `prevent_update`/`prevent_delete` (BEFORE UPDATE/DELETE) raise on service_role path.

### Functional tests

| Scenario | Result |
|---|---|
| Authenticated inserts self-attributed event | ✅ permitted (actor=self) |
| Authenticated attributes event to ANOTHER user | ✅ DENIED (WITH CHECK fails) |
| Authenticated UPDATE audit_logs | ✅ blocked (0 rows via RLS — no UPDATE policy) |
| Authenticated DELETE audit_logs | ✅ blocked (0 rows via RLS + no DELETE grant) |
| Self-attributed fabricated `verification.approved` | ⚠ **PERMITTED** — action field is free text |
| Self-attributed fabricated `role.assigned` | ⚠ **PERMITTED** |
| Self-attributed fabricated `ownership.transferred` | ⚠ **PERMITTED** |
| Self-attributed fabricated `payment.confirmed` | ⚠ **PERMITTED** |

### Assessment

Cross-user forgery is **blocked** (actor must = self). UPDATE/DELETE are blocked. **However**, a user can insert self-attributed audit entries with **privileged-looking action strings** (e.g., `verification.approved`, `payment.confirmed`). These do NOT grant any privilege (verification/payment enforcement is separate), but they **pollute the audit trail** — an admin reviewing logs sees fabricated privileged-looking events attributed to a student. The `action` field is unconstrained free text; the policy only validates the actor, not the event semantics.

**Verdict: M1 PARTIALLY RESOLVED.** Cross-user forgery blocked; self-attributed audit pollution with fake privileged event types remains possible.

**Recommended remediation (not applied):** route audit writes through a SECURITY DEFINER `log_audit_event(action, resource_type, resource_id, severity, new_value)` function that derives `actor_user_id` from `auth.uid()` and validates `action` against a whitelist of permitted event types — or restrict INSERT to `service_role` only (all audit writes server-side). Either approach prevents self-attributed fabricated privileged events.

---

## 4. M2 — Least-privilege grants (verified)

### Full grants matrix (actual, from `information_schema.role_table_grants`)

| Table | anon | auth SELECT | auth INSERT | auth UPDATE | auth DELETE |
|---|---|---|---|---|---|
| profiles | - | S | I | U | **-** |
| student/landlord/agent_profiles | - | S | I | U | **-** |
| user_roles | - | S | I | U | **-** |
| user_permissions | - | S | I | U | **-** |
| user_status_history | - | S | I | - | **-** |
| audit_logs | - | S | I | U | **-** |
| verification_cases/decisions/documents | - | S | I | U | **-** |
| property_ownerships | - | S | I | U | **-** |
| property_agent_assignments | - | S | I | U | **-** |
| referral_codes / referrals | - | S | I | U | **-** |
| notifications | - | S | I | U | **-** |
| properties / units / facilities / images / documents | S (pub) | S | I | U | **-** |
| states/lgas/cities/neighbourhoods/universities/campuses | S | S | I | U | **-** |
| roles / permissions / role_permissions | S | S | - | - | - |
| **favourites** | - | S | I | U | **D** (retained — self-service) |
| **notification_preferences** | - | S | I | U | **D** (retained — self-service) |

- **anon:** SELECT only on 15 public-read tables; no INSERT/UPDATE/DELETE. ✅
- **authenticated DELETE:** retained on exactly 2 tables (`favourites`, `notification_preferences`) — both legitimate self-service via RLS self policies. The other 32 tables: DELETE revoked. ✅ **M2 DELETE remediation verified.**
- **service_role:** ALL on all tables (server-side only). ✅

### INSERT/UPDATE grant observation (medium, not an active hole)

authenticated holds INSERT+UPDATE on sensitive tables (`user_roles`, `user_permissions`, `verification_decisions`, `property_ownerships`, `property_agent_assignments`) where the RLS policy restricts writes to admins/officers/landlords. The grant is broader than least-privilege, but RLS blocks actual rows for unauthorized users (WITH CHECK fails). This is the same defense-in-depth pattern as the original M2 DELETE issue. **Not an active vulnerability** (RLS enforces), but INSERT/UPDATE on `user_roles`/`user_permissions`/`user_status_history`/`verification_decisions` could be tightened to service_role only (admin operations should go through server-side code). Low-medium; documented.

**Verdict: M2 RESOLVED** (DELETE remediation verified). Residual: broad INSERT/UPDATE grants on admin-only tables (low-medium, RLS-constrained).

---

## 5. Storage — object authorization (verified with residual gap)

### Buckets (4)

| Bucket | Public | SELECT | INSERT | DELETE |
|---|---|---|---|---|
| property-images | yes | anon+auth | auth: owner=auth.uid() AND manages property | service_role |
| room-photos | yes | anon+auth | auth: owner=auth.uid() AND owns property | service_role |
| ticket-attachments | no | auth: owner=auth.uid() | auth: owner=auth.uid() | service_role |
| verification-evidence | no | auth: owner=auth.uid() OR has_permission('verification.documents.read') | auth: owner=auth.uid() AND (own case OR officer) | service_role |

12 `storage.objects` policies (verified). `owner IS NULL` removed everywhere. Property-manager validation on marketplace photo uploads. Applicant/officer restriction on verification-evidence.

### Functional probes

- Non-manager CANNOT upload to property-images: ✅ DENIED
- Landlord (manager) CAN upload to property-images: ✅ permitted
- Non-applicant non-officer CANNOT upload to verification-evidence: ✅ DENIED

### Residual gap (medium) — object-path-to-property binding

The property-images/room-photos INSERT policies validate that the uploader **manages some property** (exists ownership/assignment), but do NOT validate that the uploaded object's **path** corresponds to a specific property the uploader manages. An agent assigned to Property A can upload an object under a path semantically naming Property B (e.g., `property-images/property-b/x.jpg`) — the policy passes because the agent manages *some* property (A). The object is owned by the agent (owner=auth.uid()), so they can later read/delete their own object, but it could be associated with the wrong property in application logic.

**What the policy enforces:** the uploader is a property manager; the object is owned by the uploader.
**What the application must enforce:** the object path's property-id matches a property the uploader manages (server-side upload-URL generation must validate `can_manage_property(user, path_property_id)`).
**What remains unverified:** the path-binding enforcement (deferred to the server-side upload flow when storage-using features ship).

**Cross-user object access:** `owner = auth.uid()` on SELECT for private buckets means a user can only read objects they uploaded. A landlord cannot read another landlord's verification evidence (different bucket; owner check). An applicant cannot read another applicant's evidence (owner mismatch unless they're an officer). ✅

**Verdict: M3/M4/M5 RESOLVED** (owner=auth.uid() enforced; manager/applicant/officer validation added). Residual: object-path property binding requires server-side enforcement (medium, deferred).

---

## 6. Test-suite diff assessment

Reviewed the Git diff of the 4 test scripts since Phase 4:

- `schema_test.py`: migration-count assertion updated 17→21 (factual, not weakening); profile-creation switched from manual INSERT to relying on the 0011 trigger (correct behavior change); added "profile provisioning trigger created profiles" check. **No substantive assertion removed or weakened.**
- `security_test.py`: unchanged in logic; expectations corrected for published-property public-readability (a genuine design clarification, not weakening). **No weakening.**
- `audit_probe.py`: string-match for anon denial fixed from `=="DENIED"` to `.startswith("DENIED")` (correct — the value is `DENIED:InsufficientPrivilege`). **Bug fix, not weakening.**
- `remediation_test.py`: new file (Phase 4.2); tests H1/M1/M2/M3-M5 remediation. Negative tests correctly accept 0-rows-OR-permission-error as denial. `expect_fail` for INSERT correctly requires an exception.

All tests use `SET LOCAL role authenticated/anon` + JWT claims (verified — not running as postgres/service_role for the authorization checks). `auth.uid()` resolves via the JWT `sub` claim. Zero-row RLS denials are distinguished from permission errors in the `expect_denied` helper (both treated as PASS for denial).

**No assertion was silently weakened to make a test pass.**

### Regression results (unmodified suites, re-run)

| # | Suite | Origin | Result |
|---|---|---|---|
| 1 | `schema_test.py` | Phase 3 (unmodified) | 39 / 0 |
| 2 | `security_test.py` | Phase 4 (unmodified) | 33 / 0 |
| 3 | `audit_probe.py` | Phase 4.1 (unmodified) | 6 / 0 |
| 4 | `remediation_test.py` | Phase 4.2 (unmodified) | 22 / 0 |
| 5 | `post_remediation_audit.py` | **new — written for this audit (Phase 4.3)** | 35 / 0 |
| | **Total** | | **135 / 0** |

**Reconciliation:** 39 + 33 + 6 + 22 + 35 = **135**. Suites 1–4 are the four
pre-existing suites re-run unmodified (subtotal **100**). Suite 5
(`post_remediation_audit.py`) is the new suite written for this independent
audit (subtotal **35**). The 27 helper-function checks (9 functions × 3 roles)
are **included within** suite 5's 35 — they are not a separate suite. The
remaining 8 checks in suite 5 cover M1 audit-forgery scenarios (7: 4
self-attributed fabricated events + 1 cross-user attribution + 1 UPDATE + 1
DELETE) and 1 storage upload probe.

**Independent verification scope:** suites 1–4 confirm no regression from prior
phases (re-run, not modified). Suite 5 is the new independent verification of
H1 (all 9 functions), M1 (audit forgery), and storage upload authorization.
The 135 total is the sum of all five suites run during this audit; the
independently-verified-for-Phase-4.3 portion is suite 5 (35 checks).

---

## 7. L1 — FORCE RLS per-table assessment

**FORCE RLS: 0/34 tables.** Per-table assessment:

| Table group | Owner reads it via SECURITY DEFINER? | Would FORCE RLS break helpers? | FORCE RLS beneficial? |
|---|---|---|---|
| profiles, user_roles, user_permissions, roles, permissions, role_permissions, property_ownerships, property_agent_assignments, student/landlord/agent_profiles | YES (helpers read these across users) | **YES** — helpers run as postgres (owner); FORCE RLS would subject them to RLS they must bypass | No (would break) |
| properties, units, facilities, images, documents, verification_cases/documents/decisions, favourites, referrals, audit_logs, notifications, notification_preferences, locations, universities, campuses | NO | No | Marginal — postgres is only used for migrations; service_role bypasses RLS regardless |

**Assessment:** the Phase 4.2 explanation ("FORCE RLS would break SECURITY DEFINER helpers") is **correct for the 13 helper-read tables**. For the other 21 tables, FORCE RLS is safe but provides only marginal defense-in-depth (the owner context is only used for migrations, not application queries). **Not enabling FORCE RLS is a reasonable decision.** L1 remains low-severity; no action required.

---

## 8. Remaining risks (independently established facts)

| Finding | Severity | Status |
|---|---|---|
| H1 (anon helper probing) | was HIGH | ✅ **RESOLVED** — all 9 functions anon-denied (functional proof) |
| M1 (audit forgery) | was MEDIUM | ⚠ **PARTIALLY RESOLVED** — cross-user forgery blocked; self-attributed privileged-looking event pollution remains |
| M2 (broad DELETE grants) | was MEDIUM | ✅ **RESOLVED** — DELETE on 2 tables only; residual: broad INSERT/UPDATE on admin-only tables (low-medium, RLS-constrained) |
| M3/M4/M5 (storage) | was MEDIUM | ✅ **RESOLVED** with residual: object-path property binding not enforced (medium, server-side enforcement deferred) |
| L1 (FORCE RLS) | LOW | 🟡 not enabled (correct for helper-read tables; marginal for others) |
| Storage path-binding | MEDIUM | ⚠ deferred to server-side upload flow |
| R1 (public website data layer) | 🟠 | unchanged carry-over (Milestone 1C) |

---

## 9. Severity classification of residual items

- **Medium — M1 audit pollution:** self-attributed fabricated privileged event types insertable. Does not grant privileges but pollutes audit trail. Recommend: route audit writes through a validating SECURITY DEFINER function or service_role-only INSERT.
- **Medium — storage path-binding:** object path not validated against the uploader's specific property. Recommend: server-side upload-URL generation validates `can_manage_property(user, path_property_id)`.
- **Low-medium — broad INSERT/UPDATE grants** on admin-only tables (user_roles, user_permissions, verification_decisions). RLS-constrained; could tighten to service_role.
- **Low — L1 FORCE RLS** not enabled (justified for helper-read tables).

**No critical or high-severity vulnerability remains.**

---

## 10. Final decision

**CONDITIONAL PASS — no critical/high vulnerability; specified medium items remain.**

The Phase 4.2 remediation genuinely resolved H1 (verified all 9 functions), M2 (DELETE verified), and M3/M4/M5 (storage ownership verified). M1 is **partially resolved** — cross-user forgery is blocked, but self-attributed audit pollution with privileged-looking event types remains possible and should be remediated before features that rely on audit integrity ship. The storage object-path binding gap should be enforced server-side when storage-using features ship.

The security foundation is **adequate to proceed to Phase 5** with the awareness that the two medium residuals (audit pollution, storage path-binding) must be addressed before the relevant features (audit review, storage uploads) are exposed to users. Neither blocks the next implementation phase, but both should be tracked and remediated in the appropriate feature phase.

**Production readiness: NOT claimed.** TEST-environment security foundation review only.

---

## Stop condition

Audit complete. No migrations applied, no DB writes, no policy changes, no test modifications, no storage mutations. Awaiting authorisation before Phase 5.
