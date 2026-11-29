# GAP-F3 — TEST KYC Fixture Workflow Investigation

**Programme:** NetLodge API — GAP-F3 (establishing a legitimate verified-student fixture for booking integration tests)
**Task type:** Strictly read-only investigation. No database writes, no migrations, no code changes, no PROD access, no credential exposure.
**Date:** 2026-11-29
**Branch:** `feature/api-programme-1a-1b-1c`
**Baseline commit:** `d2b2f2bfb09f17977d8fb3564a13ef34d2af80f7` (local = remote; the published GAP-F3 KYC error-mapping correction is present; `main` unchanged at `4f0b87e`)
**Predecessor reports:** `docs/api/GAP_F3_ROOT_CAUSE_INVESTIGATION.md` (root cause), `docs/api/API_1B_GAP_F3_PART1_DIAGNOSTICS.md` (Part 1 diagnostics)

---

## 1. Executive summary and investigation conclusion

The student KYC verification workflow in NetLodge is a real, two-actor process: a **student** submits a verification case (with uploaded documents), and a **verification officer** approves it. Both halves exist as application code and database functions, with full RLS, a DB-enforced status state machine, append-only decision history, and audit logging.

**Conclusion — a legitimate TEST fixture *can* be established through the existing workflow, but only partially through the public API.** There is a concrete blocker:

- **Student submission** is fully drivable through the API (`/api/v1/verification/...`) by any authenticated, active student. No staff step is required to submit.
- **Officer approval** is gated by the `verification.students.approve` permission, which is seeded **only** to the `verification_officer` role (`supabase/migrations/0010_seed_roles_permissions.sql:64`). The approval route is `POST /api/v1/admin/verification/cases/[id]/approve` (`src/app/api/v1/admin/verification/cases/[id]/approve/route.ts`).
- **Blocker:** the approval route accepts a case in `pending` or `under_review` status, but the database state-machine trigger (`verification_cases_guard_status_transition`, migration 0103) **only permits the `under_review -> approved` transition**. There is **no application route or RPC that performs the required `pending -> under_review` transition.** A freshly submitted case is `pending`; approving it through the API would therefore fail at the DB trigger with `Invalid verification_cases status transition: pending -> approved`. The existing test suite (`scripts/audit/phase6_run_tests.py`) works around this by inserting cases directly as `under_review` via service-role SQL — i.e. it bypasses the API, which is not a legitimate fixture mechanism.

Additionally, **no bootstrap or seed creates any user account** — `fresh_install.sh` is zero-seed by design, and `supabase/bootstrap/reference_data.sql` only provisions roles, permissions, and catalogues (it explicitly must not create users; certified by `scripts/audit/phase11_workstream_f_bootstrap.py`). So neither a `verification_officer` account nor a student account is provisioned by the canonical install. The Phase 6 test identities (officer/student UUIDs) are real accounts that must already exist in the TEST DB, created out-of-band via Supabase Auth — not seeded by the repo.

**Recommended path forward (separately authorized, not implemented here):** introduce the smallest legitimate missing piece — an authorized officer action that moves a `pending` case to `under_review` (a "start review" endpoint or an extension of the existing approve route to perform the two-step transition atomically) — then drive the full flow through the API. Until that gap is closed, the only "legitimate" end-to-end path requires a privileged direct `UPDATE verification_cases SET status='under_review'`, which is a database write outside the application contract and is **not** an acceptable fixture mechanism per the task scope.

**Confirmed vs. recommended:** §2–§5 and §10 are confirmed facts grounded in source. §6 (the proposed procedure) is a **recommendation** that depends on the separately-authorized gap fix; it is not a verified-working procedure today.

---

## 2. Student KYC submission flow (with source references)

### 2.1 UI

- **Page:** `src/app/(app)/student/kyc/page.tsx` — client component `StudentKycPage`, routed at `/student/kyc`. All interaction is via `fetch` to `/api/v1/verification/...` (no server actions). Key client functions: `startSubmission()` (line 102), `uploadDocument()` (line 124), `submitForReview()` (line 224), `resubmitCase()` (line 207).

### 2.2 API routes (student-facing, all under `src/app/api/v1/verification/`)

| Route file | Method & path | Purpose |
|---|---|---|
| `requirements/route.ts` | GET `/api/v1/verification/requirements` | Returns required documents, accepted MIME, max size for the caller's role |
| `cases/route.ts` | POST `/api/v1/verification/cases` | Create a new case (draft, status `not_submitted`). Body `{ entity_type: "student" }`. Duplicate-active-case check (lines 54–61); INSERT (lines 70–78); audit `verification.case_created` (lines 82–88). |
| `cases/[id]/route.ts` | PATCH `/api/v1/verification/cases/{id}` | Submit for review (`{ submit_for_review: true }` → RPC `submit_verification_case`, lines 94–96) OR resubmit (`{ resubmit: true }` → RPC `resubmit_verification_case`, lines 112–114). |
| `cases/[id]/documents/route.ts` | POST `/api/v1/verification/cases/{id}/documents` | Dual-purpose: returns a signed upload URL (body `content_type`+`file_size`, lines 79–99) OR registers document metadata (body `storage_path`+`evidence_type`, lines 102–137). Status gate blocks upload unless status ∈ {`not_submitted`,`pending`,`resubmission_required`} (lines 71–73). |
| `cases/[id]/documents/[documentId]/route.ts` | GET / DELETE | Signed download URL (60s TTL) / delete document. |

All student-facing handlers use `requireAccountActive()` (`src/lib/auth/authorization.ts:81`) — not `requirePermission` — so **any active student can submit**. No staff step is needed to submit.

### 2.3 Required documents, fields, validation

- **Required documents** (student role, `requirements/route.ts:23–33`): `identity` (govt ID), `student_id` (student ID/admission letter), `address` (proof of address). Accepted MIME: `image/jpeg`, `image/png`, `application/pdf`, `image/webp`. Max size: 10 MiB.
- **Zod schemas:** `createCaseSchema` (`cases/route.ts:17–19`, `entity_type` ∈ {`student`,`landlord`,`agent`}); `uploadAuthSchema` / `registerSchema` (`cases/[id]/documents/route.ts:14–18, 103–106`, `evidence_type` enum incl. `identity`,`student_id`,`address`); `patchSchema` (`cases/[id]/route.ts:33–36`, `{ resubmit?, submit_for_review? }`).

### 2.4 Storage and tables

- **Storage bucket:** `verification-evidence`, **private** (`public=false`). Created migration **0071** (`0071_phase14_critical_schema_rls_fixes.sql:202–204`); hardened migration **0089** (10 MB size limit, MIME allow-list). Storage RLS in migration **0018** (`0018_storage_policies.sql:93–116`): owner-or-officer read/insert; service-role delete. The DB stores only `storage_path` (text), never binary.
- **Tables** (migration **0006**, `0006_verification_records.sql`):
  - `verification_cases` (lines 27–44): `id`, `entity_type`, `entity_user_id` (the applicant), `entity_property_id`, `status` (enum, default `pending` but API always inserts `not_submitted`), `submitted_at`, `reviewed_by`, `reviewed_at`, `decision_notes`, timestamps. CHECK exactly-one-entity.
  - `verification_documents` (lines 56–63): `verification_case_id`, `evidence_type`, `storage_path`, `uploaded_by`.
  - `verification_decisions` (lines 68–75): append-only decision history. `decision` enum ∈ {`approved`,`rejected`,`resubmission_required`,`additional_documents_required`}.
- **`student_profiles`** (migration **0002**, `0002_role_profiles.sql:14–26`): holds `verification_status` (enum, default `not_submitted`) and `verified_at`. This is the column `is_verified()` reads.

### 2.5 Submission RPCs

- **`submit_verification_case(p_case_id uuid)`** — migration **0079** (`0079_verification_submit_for_review.sql:21–93`), SECURITY DEFINER, granted to `authenticated`+`service_role`. Validates actor, ownership, status=`not_submitted`, ≥1 document; `UPDATE verification_cases SET status='pending', submitted_at=now()`; audit `verification.submitted`. The state-machine trigger validates `not_submitted -> pending`.
- **`resubmit_verification_case(p_case_id uuid)`** — migration **0028** (`0028_admin_role_management.sql:345–419`), SECURITY DEFINER, granted to `authenticated`+`service_role`. Requires status ∈ {`rejected`,`resubmission_required`}; resets to `pending`.

### 2.6 Status enum and state machine (the critical detail)

- **Enum** `verification_status` (migration **0002:9–11`): `not_submitted, pending, under_review, approved, rejected, resubmission_required, expired`.
- **State machine** enforced by trigger `verification_cases_guard_status_transition` — `BEFORE UPDATE OF status` on `verification_cases`, migration **0103** (`0103_verification_decision_history_and_state_machine.sql:79–113`). Legal transitions (lines 90–99):
  - `not_submitted -> pending` (submit)
  - **`pending -> under_review`** (officer starts review) ← **no API route performs this**
  - `under_review -> approved | rejected | resubmission_required` (officer decides)
  - `rejected -> pending`, `resubmission_required -> pending` (resubmit)
  - `pending -> expired`, `under_review -> expired`
  - `approved` and `expired` are terminal.

### 2.7 Usability in TEST

Submission is a normal authenticated student action and is fully usable in TEST without staff intervention. The approval step is the staff-gated half (§3).

---

## 3. Authorized approval flow (with exact role/permission/RPC evidence)

### 3.1 Admin route

- **`POST /api/v1/admin/verification/cases/[id]/approve`** — `src/app/api/v1/admin/verification/cases/[id]/approve/route.ts:12–39`. Body `{ reason: string (1..1000) }` (zod `.strict()`). Sibling routes: `reject/` (also requires `verification.students.approve`), `request-correction/` (requires `verification.students.review`), case GET (`verification.students.read`). Admin UI: `src/app/(app)/admin/verification/cases/[id]/page.tsx:71–90` (`doAction("approve")`).

### 3.2 EXACT permission and role (verified, not inferred)

- **Permission string:** `verification.students.approve`.
- **Enforcement:** `approve/route.ts:17` — `await requirePermission("verification.students.approve")`. `requirePermission` (`src/lib/auth/authorization.ts:99–112`) calls the SQL RPC `has_permission(profileId, 'verification.students.approve')` and throws `AuthError(403)` if false.
- **Permission catalogue definition:** `supabase/bootstrap/reference_data.sql:83`.
- **Role grant — the ONLY seeded grant of this permission:** `supabase/migrations/0010_seed_roles_permissions.sql:64` — `'verification_officer|verification.students.approve'` inserted into `role_permissions` by the loop at lines 97–106. Confirmed by exhaustive grep: `verification.students.approve` is granted to **no other role** (`super_admin`, `root_admin`, `operations_admin` receive only read permissions for verification). An individual `user_permissions` grant could theoretically grant it, but no seed/migration creates such a row.
- **Self-approval block (defense-in-depth, in route):** `approve/route.ts:26` — `if (caseData.entity_user_id === profileId) return fail("unauthorized", "Cannot review your own case")`.

**Verified approver role: `verification_officer` (only). Verified permission: `verification.students.approve`.**

### 3.3 RPCs

- **Defined but UNUSED by the app:** `approve_verification_case_atomic(p_case_id uuid, p_decision_notes text)` — migration **0060** (`0060_technical_debt_closure.sql:253–305`), rewritten **0103** (`0103...:220–272`), SECURITY DEFINER. Originally granted to `authenticated`; **revoked from `authenticated` and granted only to `service_role`** in migration **0061** (`0061_phase1_identity_authz_repairs.sql:252–255`), whose comment (lines 238–250) states the RPC "lacks an internal `has_permission('verification.students.approve')` check and a self-approval block" and is "currently UNUSED by any application route."
- **App path (what actually runs):** the route performs **direct service-role writes**, not the atomic RPC (see §3.5).
- **Audit RPC (used):** `log_audit_event(...)` — migration **0077** (`0077_audit_log_user_agent_correlation_id.sql:38–93`), SECURITY DEFINER, granted to `authenticated`+`service_role`.

### 3.4 Validation before approval (route layer, `approve/route.ts:14–30`)

1. UUID valid; 2. `requirePermission("verification.students.approve")`; 3. rate limit; 4. body `{ reason 1..1000 }`; 5. case exists (else 404); 6. self-approval block; 7. **status ∈ {`pending`,`under_review`}** (else 409). The route does **not** verify documents are present or that a `student_profiles` row exists.

### 3.5 What approval writes (app path, service client, bypasses RLS)

In order (`approve/route.ts:29–36`):
1. `INSERT verification_decisions` — `decision='approved'`, `decided_by=profileId`, `reason`, `decided_at=now` (line 29).
2. `UPDATE verification_cases` SET `status='approved'`, `reviewed_by=profileId`, `reviewed_at=now`, `decision_notes=reason` (line 31).
3. `UPDATE student_profiles` (or landlord/agent) SET `verification_status='approved'`, `verified_at=now` WHERE `user_id = case.entity_user_id` (line 34). **This is the flip that makes the student "verified."**
4. `log_audit_event('verification.approved', 'verification_case', <case_id>, 'info', actor=profileId)` (line 36).

These four writes are **separate Supabase client calls, not a single DB transaction** — a divergence from the unused atomic RPC. Actor recorded as approver across `audit_logs.actor_user_id`, `verification_decisions.decided_by`, and `verification_cases.reviewed_by`.

### 3.6 Dual-control / maker-checker

**None for student KYC.** A single `verification_officer` can approve any case (subject only to the self-approval block). The generic `admin_action_approvals` framework (migration 0081) is **not wired** into this flow. Separation of duties exists only by role design: the student submits (`student.verification.submit`), the officer approves (`verification.students.approve`) — a student cannot hold the officer permission by role.

### 3.7 THE BLOCKER — `pending -> under_review` has no API path

The route accepts `pending` at line 27, but the DB state-machine trigger (§2.6) only allows `under_review -> approved`. Therefore:
- A freshly submitted case is `pending`.
- `POST .../approve` on a `pending` case passes the route-layer check but the `UPDATE verification_cases SET status='approved'` (line 31) is **rejected by the trigger** with `Invalid verification_cases status transition: pending -> approved` (P0001).
- **No application route or RPC performs `pending -> under_review`.** Confirmed: the three decision routes (approve/reject/request-correction) all *accept* `pending` but none *write* `under_review`; the admin cases-listing route (`cases/route.ts`) is read-only; the case-detail GET is read-only. Grep for `under_review` writers in `src/app/api` and migrations returns only the state-machine definition and the unused atomic RPC's status check — never a writer.

This means the legitimate end-to-end approval flow through the public API is **currently broken for freshly-submitted cases**. The existing test suite (`scripts/audit/phase6_run_tests.py:188`) circumvents this by inserting cases directly as `under_review` via service-role SQL — a database write outside the application contract.

---

## 4. Database functions, triggers, RLS, and audit behavior

- **`is_verified(p_user uuid, p_type text)`** — migration **0021** (`0021_fix_has_permission_auth_uid.sql:106–128`), SECURITY DEFINER, stable. A student is verified iff `EXISTS (SELECT 1 FROM student_profiles sp JOIN profiles p ON p.id = sp.user_id WHERE (p.id = p_user OR p.auth_user_id = p_user) AND sp.verification_status = 'approved')`. Granted to `authenticated`+`service_role`.
- **Booking KYC trigger** `check_student_verified_for_booking()` + `bookings_verify_student_before_insert` — migration **0074** (`0074_phase6_verification_enforcement_audit_completeness.sql:42–62`). `BEFORE INSERT ON bookings`, raises `P0001 'Student verification required before booking...'` if `NOT is_verified(new.student_id, 'student')`. Granted to `service_role` only. (This is the trigger the GAP-F3 API correction now maps to HTTP 403 `verification_required`.)
- **State-machine trigger** `verification_cases_guard_status_transition` — §2.6.
- **Append-only trigger** `verification_decisions_no_mutate` — migration **0103:49–62**, blocks UPDATE/DELETE on `verification_decisions` for all roles including `service_role`/`postgres`.
- **`student_profiles` RLS** (migration **0013a**, `0013a_identity_catalogue_rls.sql:90–102`):
  - `student_profiles_insert_own` (line 100): a student may INSERT their own row (`user_id = self_profile_id()`).
  - `student_profiles_update_own` (line 95): `WITH CHECK` requires `verification_status = <current value>` — i.e. **a student cannot change their own verification_status via client SQL**. This is a critical safeguard: self-approval is impossible even at the RLS layer.
- **Profile provisioning** — migration **0011** (`0011_profile_provisioning.sql`): the `on_auth_user_created` trigger on `auth.users` creates a `profiles` row when a Supabase Auth user is created (account_status `pending_verification` until email confirmed, then `active`). It does **not** create a `student_profiles` row and does **not** assign a role — those are separate authorized steps.
- **Audit:** `audit_logs` (migration 0009) written via `log_audit_event`; `verification_decisions` is the append-only secondary trail.

---

## 5. Existing TEST fixture/bootstrap findings

- **`scripts/install/fresh_install.sh`** is **zero-seed by design**: it applies all migrations then runs `verify_zero_seed.py` to assert zero application records. It does not create any user, student, or officer account.
- **`supabase/bootstrap/reference_data.sql`** provisions only roles, permissions, role_permissions, financial accounts, config, notification templates — **no `auth.users`, no `profiles`, no `student_profiles`**. Certified by `scripts/audit/phase11_workstream_f_bootstrap.py` (asserts `auth_users == 0` after bootstrap, line 139).
- **No application signup route** exists in `src/app/api`. Signup is handled by Supabase Auth directly (the `on_auth_user_created` trigger then creates the `profiles` row). New students default to `verification_status = 'not_submitted'`.
- **`scripts/audit/phase6_run_tests.py`** references fixed test-identity UUIDs (an officer, a super_admin, two students) — but these UUIDs are **not seeded anywhere in the repo** (confirmed by grep). They are real accounts that must already exist in the TEST DB, created out-of-band. `scripts/audit/phase6_probe_identities.py` is a read-only *probe* of existing accounts, not a creator.
- **Why existing students are unverified:** the bootstrap creates no students at all; any students present in TEST were created out-of-band and were never driven through the submit→approve workflow (which, per §3.7, is currently broken for fresh cases anyway). This matches the GAP-F3 root-cause finding: **0 of 257** `student_profiles` are `approved` in TEST.
- **Reuse:** the current booking integration tests (`src/__tests__/...`) are unit tests with mocked Supabase clients — they do not require a real verified student. A real verified-student fixture would only be needed for *integration* tests against the live TEST DB, which the existing suite does not perform.

---

## 6. Proposed safe TEST fixture procedure (recommendation — depends on the §3.7 gap fix)

This is a **recommendation**, not a verified-working procedure. It assumes the separately-authorized gap fix in §6.1 is implemented first. It is not implemented in this task.

### 6.1 Prerequisite gap fix (separately authorized, smallest possible)

Add the missing `pending -> under_review` transition as an authorized officer action. Two options (pick one; do not implement here):

- **Option A (preferred):** extend the existing `approve` route to perform the transition atomically when the case is `pending` — i.e. `UPDATE verification_cases SET status='under_review'` then `status='approved'` in one DB transaction (or use the existing `approve_verification_case_atomic` RPC, re-enabled with an internal `has_permission` check). This keeps the public API as the only entry point.
- **Option B:** add a dedicated `POST /api/v1/admin/verification/cases/[id]/start-review` route gated by `verification.students.review` (already granted to `verification_officer`), performing `UPDATE verification_cases SET status='under_review'`. Then `approve` works as-is on the now-`under_review` case.

Either option preserves the state machine, RLS, triggers, and audit. It is a code change requiring separate authorization and its own tests.

### 6.2 Procedure (after the gap fix), TEST-only

1. **Environment safeguard:** assert the target is the TEST project (Supabase ref `mmepornkpjfuvsmbzrlg`) before any step; never run against PROD.
2. **Provision a verification_officer account** (if none exists): create the auth user via Supabase Auth (out-of-band, as today), then assign the `verification_officer` role via the existing `assign_role()` RPC by an authorized admin. This is the standard admin-onboarding path (migration 0082 documents the invitation model). Record the officer's `profileId`.
3. **Provision a student account** (if none exists): create the auth user via Supabase Auth; the `on_auth_user_created` trigger creates the `profiles` row; the student self-inserts their `student_profiles` row (allowed by `student_profiles_insert_own` RLS) and is assigned the `student` role.
4. **Submit KYC** as the student through the API: `POST /api/v1/verification/cases` `{ entity_type:"student" }` → upload the three required documents (`identity`, `student_id`, `address`) via the documents route → `PATCH /api/v1/verification/cases/{id}` `{ submit_for_review: true }`. Case is now `pending`.
5. **Approve** as the officer: `POST /api/v1/admin/verification/cases/{id}/approve` `{ reason:"TEST fixture — approved student for booking integration tests" }` (after the §6.1 gap fix handles the `pending -> under_review -> approved` transition). The route writes `verification_decisions`, flips `verification_cases` to `approved`, flips `student_profiles.verification_status` to `approved`, and writes `audit_logs`.
6. **Verify** read-only: `SELECT verification_status FROM student_profiles WHERE user_id = <student>` returns `approved`; `is_verified(<student>, 'student')` returns `true`.
7. **Reuse:** integration tests reference the student by its stable `profileId`/email (stored in a TEST-only fixture config, not in repo secrets). The fixture is not consumed or mutated by tests; tests that need a booking use this verified student as the actor.

### 6.3 Idempotency

- The submission+approval flow is naturally idempotent at the *outcome* level: re-running it on an already-approved student is a no-op (the case is terminal `approved`; `is_verified` already returns true). A re-run should first check `student_profiles.verification_status` and skip if already `approved`.
- Account provisioning (steps 2–3) should be guarded by "create if not exists" checks on email.

### 6.4 Safeguards

- TEST-only (assert project ref).
- No direct `UPDATE student_profiles SET verification_status` — the flip goes through the officer route, preserving RLS, the state machine, and the audit trail.
- No trigger disabling, no RLS bypass, no service-role shortcut around the application contract.
- No payment, booking, or financial side effects (the fixture is a verified student only; no booking is created).
- No student PII or document contents in logs/reports — only the stable `profileId` and the fact of approval. Document binaries live in the private `verification-evidence` bucket and are never read by the fixture procedure.

---

## 7. Required environment safeguards and idempotency approach

- **Environment verification:** every step must assert the Supabase project ref is `mmepornkpjfuvsmbzrlg` (TEST) before executing. The existing `scripts/db/reset_test_db.py` already demonstrates this assertion pattern (asserts TEST ref before/after). PROD must never be touched.
- **Read-only verification of fixture state:** use `BEGIN READ ONLY` + `SELECT` only (the same pattern as the GAP-F3 inspection scripts) to confirm `verification_status = 'approved'` and `is_verified(...) = true`. Never inspect document contents.
- **Idempotency:** check-before-act at each step (skip if account exists, skip if student already approved). The terminal `approved` status makes re-runs safe.
- **Audit trail:** the officer approval writes `audit_logs` (`verification.approved`) and `verification_decisions` automatically; no extra audit code is needed. The approver actor is the officer's `profileId`.

---

## 8. Blockers, uncertainties, and missing evidence

1. **PRIMARY BLOCKER — no `pending -> under_review` API path (§3.7).** Until this is closed via the separately-authorized §6.1 fix, the legitimate end-to-end approval flow through the public API cannot approve a freshly-submitted case. This is the single hard blocker to establishing a fixture purely through the application contract today.
2. **No seeded accounts.** Neither a `verification_officer` nor a student account is provisioned by the canonical install. Account creation is out-of-band (Supabase Auth) plus an authorized `assign_role` call. The repo does not document a canonical "create test officer" bootstrap script.
3. **Route-vs-RPC divergence.** The app uses direct service-role writes, not the atomic `approve_verification_case_atomic` RPC, so the four approval writes are not transactional. Not a blocker for the fixture, but a latent consistency risk noted for completeness.
4. **Uncaptured:** whether the TEST DB currently contains *any* active `verification_officer` account (the GAP-F3 read-only inspection counted `student_profiles` but did not enumerate officer assignments). This would need a read-only `SELECT` against `user_roles` to confirm before the procedure can run. Not performed in this task.
5. **Not verified live:** the entire procedure in §6 is a recommendation based on source tracing; it has not been executed or reproduction-tested, and cannot be until the §6.1 gap fix is authorized and implemented.

---

## 9. Confirmed facts vs. recommendations

**Confirmed (grounded in source, cited):**
- The student submission flow, routes, RPCs, tables, enums, state machine, storage, and RLS (§2, §4).
- The approver role is `verification_officer` and the permission is `verification.students.approve`, seeded only to that role (§3.2).
- The approval route's writes and audit behavior (§3.5).
- `is_verified()` reads `student_profiles.verification_status = 'approved'` (§4).
- `student_profiles` UPDATE RLS freezes `verification_status` (no self-approval) (§4).
- No bootstrap seeds user accounts; fresh_install is zero-seed (§5).
- **No API route performs `pending -> under_review`** (§3.7).

**Recommendations (not verified-working, depend on separate authorization):**
- The §6.1 gap fix (preferred Option A or Option B).
- The §6.2 end-to-end fixture procedure.

---

## 10. Explicit confirmation — no writes, no PROD, no code changes

- ✓ **Zero database writes.** No `INSERT`/`UPDATE`/`DELETE` against TEST or PROD. No RPC invoked. No `BEGIN READ ONLY` inspection was even required for this task — the entire investigation was source reading plus two read-only Explore subagents. No database connection was opened.
- ✓ **Zero migrations applied.** No schema objects created, altered, or dropped.
- ✓ **Zero code changes.** No application code, test, or fixture file was modified. No RLS, trigger, role, grant, or verification logic changed.
- ✓ **Zero PROD access.** PROD was never contacted.
- ✓ **Zero credential exposure.** No credentials, tokens, or DSNs were printed, copied, or rotated. (Note: a pre-existing script `scripts/audit/phase11_workstream_f_bootstrap.py` contains a hardcoded DSN; it was not executed, not modified, and its value was never printed. It is out of scope for this task.)
- ✓ `main` untouched (`4f0b87e` local = remote). Only the feature branch will advance by this documentation commit.

---

## 11. Verification performed in this task

- **Git state verified** (branch, local/remote HEAD, `d2b2f2b` ancestor check, `main`, working tree) — §1.
- **Source tracing** of submission flow, approval flow, state machine, RLS, RPCs, and bootstrap/seed scripts — §2–§5. Two read-only Explore subagents performed broad fan-out searches; their conclusions were re-verified against the primary source by direct Reads of `approve/route.ts`, `cases/route.ts`, `0011_profile_provisioning.sql`, `0013a_identity_catalogue_rls.sql`, and `0103_verification_decision_history_and_state_machine.sql`.
- **No tests/typecheck/lint run** — this is a documentation-only task with no code change; those gates are not applicable to a single new `.md` file (whitespace + secret scan are run before commit per §8 of the task brief).

---

*End of GAP-F3 TEST KYC fixture workflow investigation. Stop. Do not create or approve a TEST student — that requires separate explicit authorization.*
