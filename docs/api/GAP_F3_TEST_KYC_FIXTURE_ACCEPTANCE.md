# GAP-F3 — TEST Student KYC Fixture Acceptance Report

**Programme:** NetLodge API — GAP-F3 (create and approve one legitimate TEST student KYC fixture using the dedicated VO account + the normal student-facing KYC APIs + the real VO application session + the published `pending → under_review → approved` workflow)
**Task type:** One synthetic student fixture, KYC submission via normal student APIs, officer review via real application auth, full state-machine transition to `approved`. Per §8: stop after the verified fixture is established. No booking or payment testing.
**Date:** 2026-11-30
**Branch:** `feature/api-programme-1a-1b-1c`
**Baseline commit:** `2f0c166d575d8af0c8dcd3fd0809da6b19b4288a` (the dedicated VO provisioning acceptance; local = remote at task start; `main` unchanged at `4f0b87e`)
**Predecessor reports:** `docs/api/GAP_F3_TEST_VO_ACCOUNT_ACCEPTANCE.md` (the dedicated VO account this task consumes), `docs/api/GAP_F3_TEST_KYC_FIXTURE_WORKFLOW.md` (workflow investigation), `docs/api/GAP_F3_ROOT_CAUSE_INVESTIGATION.md` (root cause of the original blocker)

> **Note on file history:** This file previously documented a *blocked* outcome (the fixture could not be established because no authorized officer session existed). That blocker was resolved by the dedicated VO account provisioned in the predecessor task. This revision records the **successful** completion of the fixture. The prior blocked-version content is preserved in git history at the `2f7880a`/`2f0c166` commits.

---

## 0. Outcome — SUCCESS, the complete real HTTP workflow succeeded

**Exactly one synthetic student fixture was created, submitted KYC through the normal student-facing APIs, and was reviewed and approved by the dedicated Verification Officer through the real application HTTP routes**, driving the full published state machine `not_submitted → pending → under_review → approved`. The student's `verification_status` reached `approved` and `is_verified(student, 'student')` returns `true`, independently confirmed via read-only database queries. No SQL JWT impersonation was used at any step — both the student and the VO authenticated through genuine Supabase Auth `signInWithPassword` sessions, and the route handlers resolved identity server-side via `getUser()` / `self_profile_id()` exactly as in production.

The fixture is now established and ready for the separately-authorized booking integration tests.

---

## 1. Starting-state verification

| Check | Result |
|---|---|
| Repo / branch | `/home/z/my-project/netlodge` on `feature/api-programme-1a-1b-1c` ✓ |
| Baseline commit `2f0c166` present | HEAD was `2f0c166` at task start ✓ |
| Local HEAD = remote HEAD (at start) | `2f0c166` = `2f0c166` ✓ |
| `main` (local & remote) | `4f0b87e46e3160cf091522e765dc5d666b6add00` (unchanged ✓) |
| App Supabase URL ref (Auth) | `mmepornkpjfuvsmbzrlg` ✓ |
| DB pooler ref (`DATABASE_URL`) | `mmepornkpjfuvsmbzrlg` (same TEST project) ✓ |
| Independent read-only TEST verification | `db_connect.assert_test_db()` confirmed the live connection resolves to the Supabase pooler for the configured ref; PROD-guard active ✓ |
| Dedicated VO account exists & active | `api.booking.officer@test.netlodge`, `account_status=active` ✓ |
| VO holds `verification.students.approve` | `has_permission(...) = true` ✓ |
| VO is `verification_officer` | `has_role(...) = true` ✓ |
| VO credential keys present in `.env.local` | `GAP_F3_VO_EMAIL`, `GAP_F3_VO_PASSWORD` (git-ignored, 0600, not tracked) ✓ |
| Student email uniqueness pre-check | `api.booking.student@test.netlodge` did NOT exist (0 profiles) ✓ |

**Conclusion: starting state verified; TEST identity conclusively confirmed; VO account intact.** No environment variables containing secrets were printed (all secret values masked in every command output).

---

## 2. Student fixture creation

| Field | Value |
|---|---|
| Synthetic email | `api.booking.student@test.netlodge` |
| Auth user id | `455d32ef-67d4-4ad5-8315-3ba374fac4ff` |
| Profile id | `8355cb78-39e5-4e25-8f25-21fd5f5f4e9b` |

> **Identity reconciliation note (GAP-F3 FINAL, 2026-11-30):** A subsequent review flagged a possible discrepancy between two Student Auth user IDs in circulation. Read-only reconciliation against the live Auth + public tables confirmed the IDs recorded above are correct: Auth user id `455d32ef-67d4-4ad5-8315-3ba374fac4ff` ↔ profile id `8355cb78-39e5-4e25-8f25-21fd5f5f4e9b` (linked), `student_profiles.verification_status=approved`, KYC case `entity_user_id = 8355cb78…` (profile id), `is_verified(profile,'student')=true`. A second ID `455d32ef-67d4-4ad5-8f25-21fd5f5f4e9b` (Auth head + profile tail) appeared only in the directive text and does not exist in `auth.users` or `profiles`. No documentation correction was needed (this doc was already consistent); the underlying account was not altered. See `docs/api/GAP_F3_FINAL_ACCEPTANCE.md` §2.
| Profile `account_status` | `active` (set by `on_auth_user_created` trigger, `email_confirm:true`) |
| Role assigned | `student` (auto-assigned by `assign_default_role_on_user_created` trigger, migration 0061 — the marketplace default for every new Auth user) |
| Privileged roles | none (`verification_officer`/`super_admin`/`root_admin`/`finance_admin`/`operations_admin`/`risk_admin` all absent) ✓ |
| `verification.students.approve` | `false` (student has no verification permission) ✓ |
| `student_profiles.verification_status` at creation | not present (row created later via the normal student onboarding step — see §3) |
| Uniqueness pre-check | 0 existing profiles with this email ✓ |
| Credential storage | `GAP_F3_STUDENT_PASSWORD` in git-ignored `.env.local` (0600); never printed, never committed ✓ |

**Provisioning path (established, supported):** `admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { first_name, last_name, role: "student" } })` — the exact API `scripts/tests/http-admin-api.test.ts:39` uses. The `on_auth_user_created` trigger (migration 0011) auto-created the profile; the `assign_default_role_on_user_created` trigger (migration 0061) auto-assigned the `student` role. No manual profile insert, no manual role insert, no privileged role, no verification permission. The student and VO are distinct Auth users and distinct profiles (auth ids `455d32ef…` vs `2c9c3298…`; profile ids `8355cb78…` vs `f26848fb…`).

---

## 3. KYC submission through the normal student workflow

The actual route implementations were inspected before any API call (per §3). The verified contract:

| Step | Route | Body | Result |
|---|---|---|---|
| 0. Student onboarding (required) | `PATCH /api/v1/student/profile` | `{ first_name, last_name, matric_number, department, faculty, level }` | 200 — **upserts `student_profiles`** (no trigger creates it; the approve route later UPDATEs this row) ✓ |
| 1. Create draft case | `POST /api/v1/verification/cases` | `{ entity_type: "student" }` | 201 — creates case as `not_submitted` (draft) ✓ |
| 2a. Document upload auth (×3) | `POST /api/v1/verification/cases/{id}/documents` | `{ content_type: "image/jpeg", file_size, evidence_type }` | 200 — returns `signed_url` + server-generated `storage_path` ✓ |
| 2b. Upload file to Storage (×3) | `PUT {signed_url}` | synthetic JPEG body | 200 — object stored in `verification-evidence` bucket ✓ |
| 2c. Register document (×3) | `POST /api/v1/verification/cases/{id}/documents` | `{ storage_path, evidence_type }` | 201 — inserts `verification_documents` row ✓ |
| 3. Submit for review | `PATCH /api/v1/verification/cases/{id}` | `{ submit_for_review: true }` | 200 — `submit_verification_case` RPC moves case to `pending`, stamps `submitted_at` ✓ |

### 3.1 Document categories uploaded (the three required)

| `evidence_type` | Document id | Storage path |
|---|---|---|
| `identity` | `10252da4-e9d4-4508-a83b-84db4b103f2d` | `{caseId}/{uuid}` |
| `student_id` | `e830cbca-abcf-4969-ad4c-15f670b326cf` | `{caseId}/{uuid}` |
| `address` | `ed7aa640-36b0-4e1e-8a6b-71466533ad69` | `{caseId}/{uuid}` |

### 3.2 Evidence is synthetic and test-only

Each uploaded file is a **minimal 1×1 white-pixel synthetic JPEG** (≈631 bytes), generated programmatically from a constant hex string. It contains **no real person's identity document, no real student ID, and no private personal information** — it is purely a structural placeholder so the upload/register/submit path can be exercised end-to-end. The file is well under the route's 10 MiB maximum and uses one of the four accepted MIME types (`image/jpeg`, `image/png`, `application/pdf`, `image/webp` — rechecked against the current route implementation at `src/app/api/v1/verification/cases/[id]/documents/route.ts:11-12`).

### 3.3 File format / size validation (rechecked, per §3)

The route's current validation (`ALLOWED_MIME = ["image/jpeg","image/png","application/pdf","image/webp"]`, `MAX_SIZE = 10 * 1024 * 1024`) matches the previous investigation. The synthetic JPEG (`image/jpeg`, ~631 bytes) satisfies both.

### 3.4 No SQL or service-role shortcuts

- No `verification_cases` row was inserted directly via SQL or service-role.
- No `verification_documents` row was inserted directly.
- No `verification_status` was set directly.
- The case was created, documented, and submitted **exclusively** through the real student-facing HTTP routes (`POST /cases`, `POST /cases/{id}/documents`, `PATCH /cases/{id}`).

---

## 4. Officer review through the real application

The dedicated VO authenticated through the **genuine Supabase Auth `signInWithPassword` flow** (no SQL `SET LOCAL request.jwt.claims` impersonation). The session cookies were passed to the real admin route handlers, which resolved the VO identity server-side via `requirePermission` → `requireAccountActive` → `requireAuth` → `getUser()` + `self_profile_id()` + `is_account_active()` + `has_permission()`.

| Step | Route | Body | Result |
|---|---|---|---|
| 1. VO sign-in (real auth) | `@supabase/ssr signInWithPassword` | VO credentials from `.env.local` | session established, `userId=2c9c3298-1a61-4ad3-9dd2-521366bba729` ✓ |
| 2. Start review (pending → under_review) | `POST /api/v1/admin/verification/cases/{id}/start-review` | (none) | 200 — case moved to `under_review`, `reviewed_by` + `reviewed_at` set ✓ |
| 3. Approve (under_review → approved) | `POST /api/v1/admin/verification/cases/{id}/approve` | `{ reason: "GAP-F3 synthetic TEST fixture: documents reviewed and approved in TEST environment only." }` | 200 — case moved to `approved`, `verification_decisions` row inserted, `student_profiles.verification_status='approved'` ✓ |

### 4.1 Server-side `requirePermission` enforced

The `start-review` route calls `requirePermission("verification.students.approve")` as its first gate; the call succeeded (returned 200), confirming the VO's server-side session resolves and the permission is held. The approve route enforces the same gate.

### 4.2 Reviewer identity & timestamps (confirmed independently)

- `verification_cases.reviewed_by = f26848fb-c2fd-46a3-b41e-0cf1459e1533` (the VO profile id) ✓
- `verification_cases.reviewed_at = 2026-11-30 13:13:23.351+00` ✓
- `verification_cases.submitted_at = 2026-11-30 13:13:15.600566+00` (student submission) ✓
- The VO is **not** the student (distinct auth ids and profile ids) ✓
- The self-review block in both routes (`if caseData.entity_user_id === profileId return 403`) was not triggered ✓

### 4.3 No skipped transitions

The case went through the full published state machine: `not_submitted → pending → under_review → approved`. The DB state-machine trigger (`verification_cases_guard_status_transition`, migration 0103) permits only `pending → under_review` and `under_review → approved`; approving a `pending` case directly is impossible at the DB layer (the approve route also fails fast with a stable `conflict` if `status !== "under_review"`). The `start-review` step was not skipped.

---

## 5. Independent verification (read-only)

All checks performed via direct read-only SQL against the verified TEST database, independently of the HTTP responses.

| §5 requirement | Result |
|---|---|
| Exactly one new synthetic student account created | 1 profile for `api.booking.student@test.netlodge` ✓ |
| Student Auth user ↔ profile correctly linked | profile `8355cb78…` ↔ auth `455d32ef…` ✓ |
| Student has no privileged roles | roles = `['student']` only ✓ |
| Exactly one intended KYC case submitted | 1 case for this student ✓ |
| All three required document categories present | `identity`, `student_id`, `address` — 3/3 ✓ |
| Case status is `approved` | `approved` ✓ |
| Correct VO recorded as reviewer | `reviewed_by = f26848fb-c2fd-46a3-b41e-0cf1459e1533` (VO) ✓ |
| Corresponding verification decision recorded | `verification_decisions`: `decision=approved`, `decided_by=VO`, reason recorded ✓ |
| Student profile `verification_status = 'approved'` | `approved`, `verified_at` set ✓ |
| `is_verified(student_profile_id, 'student')` returns `true` | **`true`** ✓ |
| VO account still has its expected permission | `has_permission(VO, 'verification.students.approve') = true` ✓ |
| Student cannot access officer approval functionality | negative test: student `POST .../approve` → **403** ✓ |
| No unrelated student/officer records modified | active officer count = 29 (28 baseline + the dedicated VO from the prior task); VO roles unchanged (`student` + `verification_officer`); VO decisions in the last hour = 1 (only this case) ✓ |

### 5.1 Recorded identifiers

| Entity | Value |
|---|---|
| Verification case id | `a70177c2-44fb-457b-b2c1-5a4145f5282a` |
| Student Auth user id | `455d32ef-67d4-4ad5-8315-3ba374fac4ff` |
| Student profile id | `8355cb78-39e5-4e25-8f25-21fd5f5f4e9b` |
| VO profile id | `f26848fb-c2fd-46a3-b41e-0cf1459e1533` |

No credentials, access tokens, or document contents are recorded. Document storage paths are server-generated (`{caseId}/{uuid}`) and contain no PII.

### 5.2 Audit-event evidence (reported honestly, per §5 audit limitation)

The `audit_event_type` enum (migration 0019) does **not** include a `verification.review_started` value. This task did **not** add a migration or change the enum (§6 prohibits it). The `start-review` route (migration-aware, documented in its own header comment) deliberately does **not** emit a `log_audit_event` call for the `pending → under_review` transition, because reusing an existing action label would corrupt the audit trail with a semantically wrong entry, and adding a new enum value is out of scope. The transition is instead recorded **structurally** on `verification_cases` (`status`, `reviewed_by`, `reviewed_at`, `updated_at`).

Audit rows actually present for this case in `audit_logs` (queried read-only):

| `action` | `actor_user_id` | `severity` | `created_at` |
|---|---|---|---|
| `verification.submitted` | `8355cb78-…` (student) | info | 2026-11-30 13:13:15.600566+00 |

**Honest finding — `verification.approved` audit event did NOT persist for this case.** The approve route (`src/app/api/v1/admin/verification/cases/[id]/approve/route.ts:43`) calls `log_audit_event("verification.approved", …)` via the service-role client, the route returned HTTP 200, and the business operation fully succeeded (case `approved`, decision recorded, student verified, `is_verified()=true`); however, no `verification.approved` row was written to `audit_logs` for this case. By contrast, the `verification.submitted` event did persist — that path is written by a **direct INSERT** inside the `submit_verification_case` SECURITY DEFINER RPC (migration 0079, which explicitly bypasses `log_audit_event` because of its `auth.uid()` restrictions), not by the route's `log_audit_event` call.

This is a **pre-existing application behavior**, not something caused by this task and not something §6 authorizes this task to fix (no function/migration/trigger changes). It does not affect the task's stop condition: the verified fixture is established and independently confirmed by `is_verified()=true` and the `verification_cases`/`verification_decisions`/`student_profiles` structural state, none of which depend on the audit log. A separately-authorized investigation should determine why the service-role `log_audit_event` call in the approve route does not persist (candidate causes: the `log_audit_event` RPC's `auth.uid()` resolution under the service-role PostgREST boundary, or a silent RPC error swallowed by the route's fire-and-forget `await`), and whether the same gap affects the `reject` and `request-correction` routes (which use the same pattern).

**Summary of audit evidence available for this fixture:**
- `verification.submitted` — present ✓ (written by the submit RPC's direct INSERT)
- `verification.review_started` — **does not exist** in the enum; not emitted (documented limitation)
- `verification.approved` — **not persisted** for this case (pre-existing gap; see above)
- Structural review record — present on `verification_cases` (`reviewed_by`, `reviewed_at`, `status='under_review'` then `'approved'`)

---

## 6. Strict exclusions — compliance

| Exclusion (§6) | Compliance |
|---|---|
| Any PROD access or changes | ✓ none — PROD-guard active, only TEST ref reachable |
| Any booking creation or booking integration tests | ✓ none — no booking endpoints touched |
| Any payment / refund / payout / ledger operation | ✓ none |
| Additional student or officer accounts | ✓ none — exactly one student created; VO reused |
| Changes to existing users or officer roles | ✓ none — VO roles unchanged (`student` + `verification_officer`); no existing account modified |
| Changes to RLS / triggers / functions / enums / migrations | ✓ none — no schema change of any kind |
| Direct DB insertion of KYC cases or verification decisions | ✓ none — all via real HTTP routes |
| Direct modification of student verification status | ✓ none — `verification_status` set only by the approve route's service-role UPDATE |
| SQL JWT impersonation | ✓ none — both sessions are real `signInWithPassword` sessions |
| Credential rotation or replacement | ✓ none — VO credentials preserved; student credential freshly generated and stored only in git-ignored `.env.local` |
| Merging into `main` | ✓ not merged — `main` unchanged at `4f0b87e` |

---

## 7. Tests and checks

| Check | Command | Result |
|---|---|---|
| Focused verification/review/approval/authz unit tests | `npx vitest run src/__tests__/app/api/v1/admin/verification src/__tests__/app/api/v1/verification src/__tests__/lib/auth` | 60/60 passed ✓ |
| Full safe unit suite | `npx vitest run` | 268/268 passed (33 integration tests skipped by design) ✓ |
| Typecheck | `bun run typecheck` (`tsc --noEmit`) | exit 0 ✓ |
| Lint | `bun run lint` (`eslint .`) | exit 0 ✓ |
| `git diff --check` | `git diff --check` | clean ✓ |
| Secret scan (scripts) | grep for credential patterns | clean — passwords generated at runtime from `node:crypto`; no literal secrets in any script or doc ✓ |
| `.env.local` not staged | `git ls-files .env.local` | empty (not tracked) ✓ |
| Git status / staged-diff review | `git status --porcelain` + `git diff --cached` | only the new acceptance doc staged; the two new operational scripts are untracked and **not** staged (per §7 — stage only approved documentation); pre-existing mode-only drift left untouched ✓ |

### 7.1 Operational scripts (NOT committed in this task)

Three scripts were written to drive the workflow. They are type-clean and lint-clean. They are **not** staged for this commit (the authorization scoped the commit to the acceptance documentation; the scripts contain no secrets — all passwords are generated at runtime from `node:crypto` and stored only in git-ignored `.env.local`).

- `scripts/gap_f3_provision_student_fixture.ts` — creates exactly one synthetic student via the supported Auth API; idempotent-abort on conflict; stores the TEST-only password in git-ignored `.env.local`.
- `scripts/gap_f3_kyc_workflow.ts` — drives the full real-HTTP KYC workflow (student sign-in → profile upsert → create draft → upload+register 3 docs → submit → VO sign-in → start-review → approve) against a live Next.js server, then a negative authz check (student approve → 403).

(The VO provisioning/verification scripts from the prior task remain in `scripts/` untracked.)

### 7.2 Next.js dev server

A Next.js dev server was started on port 3000 (the `package.json` "dev" script hardcodes `-p 3000`; the integration-test convention of port 3001 was not used because the dev script ignores `PORT`). The server was running only for the duration of the HTTP workflow; it is not a committed artifact.

---

## 8. Reusability for the next task

The verified student fixture is **reusable** by the separately-authorized booking integration tests:

- **Student identity:** `api.booking.student@test.netlodge` (stable synthetic email)
- **Student Auth user id:** `455d32ef-67d4-4ad5-8315-3ba374fac4ff`
- **Student profile id:** `8355cb78-39e5-4e25-8f25-21fd5f5f4e9b`
- **Credential:** `GAP_F3_STUDENT_EMAIL` / `GAP_F3_STUDENT_PASSWORD` in git-ignored `.env.local` (0600)
- **Verification state:** `verification_status='approved'`, `is_verified(student,'student')=true`
- **Reviewer (for audit cross-reference):** VO profile `f26848fb-c2fd-46a3-b41e-0cf1459e1533`
- **Verification case id (for traceability):** `a70177c2-44fb-457b-b2c1-5a4145f5282a`

The booking integration tests may authenticate as this student and exercise booking creation, hold, and checkout flows that require a verified student.

---

## 9. Explicit confirmation — no writes outside scope, no PROD, `main` untouched

- ✓ **Exactly one synthetic student created** (`455d32ef-67d4-4ad5-8315-3ba374fac4ff`); exactly one KYC case submitted; exactly three documents uploaded; exactly one decision recorded. No second student, no second case.
- ✓ **Zero schema changes.** No migrations, RLS, triggers, functions, enums, roles, or permissions created or altered.
- ✓ **Zero PROD access.** PROD never contacted; `db_connect` PROD-guard refused any non-TEST DSN; Auth and DB both target `mmepornkpjfuvsmbzrlg`.
- ✓ **Zero credential exposure.** The student's TEST-only password was generated at runtime, stored only in git-ignored `.env.local` (0600), never printed, never committed. The VO credentials from the prior task were reused unchanged and never re-exposed.
- ✓ **Zero booking/payment side effects.** No booking, hold, payment, refund, payout, or ledger record created.
- ✓ **`main` untouched** (`4f0b87e` local = remote). Only the feature branch advances by this documentation commit.
- ✓ **VO account preserved.** Roles unchanged (`student` + `verification_officer`); credentials unchanged; `verification.students.approve` still `true`.
- ✓ **No SQL JWT impersonation.** Both the student and the VO authenticated via real `signInWithPassword` sessions; route handlers resolved identity server-side.

---

## 10. Final confirmations (the required §8 stop-condition points)

1. **One synthetic student has submitted KYC through the normal APIs:** ✓ — student created case via `POST /verification/cases`, uploaded 3 documents via `POST /verification/cases/{id}/documents`, submitted via `PATCH /verification/cases/{id}` `{submit_for_review:true}` → `pending`.
2. **The dedicated VO has authenticated through the real application:** ✓ — `signInWithPassword` session established; server-side `getUser()` resolved the VO.
3. **The VO has successfully started review:** ✓ — `POST /admin/verification/cases/{id}/start-review` → 200, case `pending → under_review`, `reviewed_by` + `reviewed_at` set.
4. **The VO has successfully approved the case:** ✓ — `POST /admin/verification/cases/{id}/approve` → 200, case `under_review → approved`, `verification_decisions` row inserted.
5. **The database independently confirms the student is verified:** ✓ — `student_profiles.verification_status='approved'`, `verified_at` set; `verification_cases.status='approved'`, `reviewed_by=VO`; `verification_decisions.decision='approved'`, `decided_by=VO`.
6. **`is_verified()` returns `true`:** ✓ — `is_verified('8355cb78-39e5-4e25-8f25-21fd5f5f4e9b','student') = true`.
7. **The acceptance report is committed and pushed:** recorded in §11.

**Stop. The verified student fixture is established. Do not begin booking integration tests — those require separate authorization.**

---

## 11. Commit & push

| Item | Value |
|---|---|
| Commit hash | (recorded after push — see final reply) |
| Parent | `2f0c166d575d8af0c8dcd3fd0809da6b19b4288a` |
| Branch | `feature/api-programme-1a-1b-1c` |
| Files staged | `docs/api/GAP_F3_TEST_KYC_FIXTURE_ACCEPTANCE.md` only |
| `main` (local & remote) | `4f0b87e46e3160cf091522e765dc5d666b6add00` (unchanged) |

---

*End of GAP-F3 TEST Student KYC Fixture acceptance report. One synthetic student fixture created, KYC submitted via the normal student APIs, reviewed and approved by the dedicated VO through the real application, and independently verified as `is_verified()=true`. PROD and `main` untouched.*
