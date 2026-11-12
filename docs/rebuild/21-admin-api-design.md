# 21 — Admin API Design (Phase 5.5)

**Date:** 2026-11-10 (UTC)
**TEST project:** `mmepornkpjfuvsmbzrlg`. **PROD untouched.**

---

## 1. Administrative schema findings

**Roles** (from live TEST DB): support_admin, operations_admin, verification_officer, finance_admin, risk_admin, super_admin, root_admin. All have `is_administrative=true`. `root_admin` has `is_assignable_via_api=false`.

**Permission matrix** (key administrative permissions):
- `verification_officer`: verification.students.read/review/approve/reject, verification.landlords.approve, verification.agents.approve, verification.properties.approve, verification.documents.read
- `super_admin`: admin.users.read_all, admin.users.manage, admin.roles.assign/revoke, admin.platform.settings.manage, admin.finance.read_all, admin.audit.read
- `support_admin`: support.tickets.read/create, support.users.read_basic
- `operations_admin`: operations.properties.read_all/moderate, operations.users.read_basic

**RLS policies**:
- verification_cases SELECT: `entity_user_id = self` OR `has_permission(self_profile_id(), 'verification.students.read')` OR `admin.users.read_all`
- verification_cases UPDATE: officer permission only
- verification_decisions INSERT: officer permission (`verification.students.approve` etc.)
- audit_logs SELECT: `admin.audit.read` OR `actor_user_id = self`

## 2. Endpoints implemented (10 handlers)

| Method | Path | Permission |
|---|---|---|
| GET | `/api/v1/admin/overview` | admin.users.read_all |
| GET | `/api/v1/admin/users` | admin.users.read_all |
| GET | `/api/v1/admin/users/[id]` | admin.users.read_all |
| PATCH | `/api/v1/admin/users/[id]/status` | admin.users.manage |
| GET | `/api/v1/admin/verification/cases` | verification.students.read |
| GET | `/api/v1/admin/verification/cases/[id]` | verification.students.read |
| POST | `/api/v1/admin/verification/cases/[id]/approve` | verification.students.approve |
| POST | `/api/v1/admin/verification/cases/[id]/reject` | verification.students.approve |
| POST | `/api/v1/admin/verification/cases/[id]/request-correction` | verification.students.review |
| GET | `/api/v1/admin/verification/cases/[id]/documents/[documentId]` | verification.documents.read |
| GET | `/api/v1/admin/audit-logs` | admin.audit.read |

## 3. Verification review workflow

- **Approve**: require `verification.students.approve`; verify case is pending/under_review; prevent self-review (`entity_user_id === profileId` → 403); insert decision + update case status + update role-specific verification_status (approved + verified_at); audit.
- **Reject**: require same permission; require reason; update to `rejected`; update role profile to `rejected`; audit.
- **Request correction**: require `verification.students.review`; update to `resubmission_required`; update role profile to `resubmission_required`; audit.
- **Duplicate prevention**: decision insert uses unique constraint on `(verification_case_id, decision)` — duplicate → 409.
- **Self-review prevention**: `entity_user_id === profileId` → 403.
- **Decision history**: preserved in `verification_decisions` (append-only; RLS: officer+admin only).

## 4. Evidence access

Reviewers with `verification.documents.read` get a 60-second signed download URL from the private `verification-evidence` bucket. Document-to-case relationship verified.

## 5. Separation of duties

- Self-review prevented (entity_user_id === profileId → 403).
- Reviewer identity from authenticated session only.
- `user_roles` INSERT/UPDATE requires `admin.roles.assign` (RLS enforced).
- User status change requires `admin.users.manage`; self-suspension prevented.
- Audit logs are append-only (prevent_update/prevent_delete triggers + no UPDATE/DELETE policy).

## 6. HTTP integration test results (18/0)

Real HTTP with Next.js + Supabase auth:
- Authentication: unauthenticated 401; student 403; super_admin 200.
- User admin: listing 200; officer 403; detail 200.
- Verification review: cases 200; detail 200; student 403.
- Self-review: officer cannot approve own case → 403.
- Approve: 200; duplicate → conflict.
- Reject: 200; without reason → 400/422.
- Request correction: 200.
- Audit logs: super_admin 200; officer 403; student 403.

## 7. Full regression (286 passed / 0 failed)

| Suite | Result |
|---|---|
| schema_test | 39 / 0 |
| security_test | 33 / 0 |
| audit_probe | 7 / 0 |
| remediation_test | 23 / 0 |
| post_remediation_audit | 36 / 0 |
| api_authorization_test | 13 / 0 |
| http-student-api | 17 / 0 |
| favourites-concurrency | 6 / 0 |
| rate-limit | 7 / 0 |
| http-landlord-api | 20 / 0 |
| http-landlord-images | 17 / 0 |
| http-unit-images | 15 / 0 |
| http-agent-api | 21 / 0 |
| http-verification-api | 21 / 0 |
| http-admin-api (new) | 18 / 0 |
| **Total** | **286 / 0** |

39+33+7+23+36+13+17+6+7+20+17+15+21+21+18 = **286**. Typecheck clean. 30 migrations.

## 8. Remaining risks
- 🟡 Public website `property-server.ts` not migrated (Milestone 1C).
- 🟡 Decision endpoints use service-role for atomic case+decision+profile update (RLS UPDATE on verification_cases requires officer permission, which works via PostgREST after migration 0023, but the atomic multi-table update needs service-role).
- ✅ Self-review prevented.
- ✅ Audit integrity enforced (append-only + trusted log_audit_event).
