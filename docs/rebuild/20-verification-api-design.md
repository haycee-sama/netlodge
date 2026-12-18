# 20 — Verification API Design (Phase 5.4)

**Date:** 2026-11-10 (UTC)
**TEST project:** `mmepornkpjfuvsmbzrlg`. **PROD untouched.**

---

## 1. Schema findings

Verification tables verified from live TEST DB:

- **verification_cases**: id, entity_type (student/landlord/agent/property), entity_user_id, entity_property_id, status, submitted_at, reviewed_by/at, decision_notes. CHECK constraint: exactly one of entity_user_id/entity_property_id.
- **verification_documents**: id, verification_case_id, evidence_type, storage_path, uploaded_by, created_at.
- **verification_decisions**: id, verification_case_id, decision (approved/rejected/resubmission_required/additional_documents_required), decided_by, reason, decided_at.

**Statuses**: not_submitted, pending, under_review, approved, rejected, resubmission_required, expired.
**Evidence types**: identity, address, ownership, management_authority, incorporation, tax_clearance, inspection_report, student_id.

**RLS policies**:
- Cases SELECT: `entity_user_id = self_profile_id()` OR officer permission.
- Cases INSERT: `entity_user_id = self_profile_id()` (self only).
- Cases UPDATE: officer permission only (applicant cannot change status).
- Documents SELECT: `uploaded_by = self` OR case owner OR officer.
- Documents INSERT: `uploaded_by = self_profile_id()`.
- Documents DELETE: officer/admin only.
- Decisions: officer only (SELECT + INSERT).

**Storage**: `verification-evidence` bucket (private, not public). RLS policies enforce authenticated + ownership.

## 2. Endpoints implemented (8 handlers)

| Method | Path | Authorization |
|---|---|---|
| GET | `/api/v1/verification` | requireAccountActive |
| GET | `/api/v1/verification/requirements` | requireAccountActive |
| GET | `/api/v1/verification/cases` | requireAccountActive + pagination + filters |
| POST | `/api/v1/verification/cases` | requireAccountActive + Zod + duplicate check |
| GET | `/api/v1/verification/cases/[id]` | requireAccountActive + RLS (own only) |
| PATCH | `/api/v1/verification/cases/[id]` | requireAccountActive + ownership + status transition |
| GET/POST | `/api/v1/verification/cases/[id]/documents` | requireAccountActive + case ownership |
| GET/DELETE | `/api/v1/verification/cases/[id]/documents/[documentId]` | requireAccountActive + case + doc ownership |

## 3. Authorization model

- **Case ownership**: RLS `entity_user_id = self_profile_id()` — only own cases visible.
- **Case submission**: INSERT RLS enforces `entity_user_id = self`. Server checks for duplicate active case.
- **Resubmission**: only from `resubmission_required` or `rejected` status. Status update via service-role (after ownership verification) because RLS UPDATE requires officer permission.
- **Documents**: RLS `uploaded_by = self_profile_id()`. Storage path server-generated: `{caseId}/{uuid}`.
- **Signed download URLs**: 60-second expiry via service-role. Case + document ownership verified.
- **Private evidence**: `verification-evidence` bucket is private (not public). No public URLs.
- **Cross-user**: IDOR denied — student B gets 404 for student A's case/documents.

## 4. Upload lifecycle

1. POST /documents with `content_type` + `file_size` → server validates MIME + size, generates `{caseId}/{uuid}` path, creates Supabase Storage signed upload URL.
2. Client uploads directly to the signed URL.
3. POST /documents with `storage_path` → server verifies object exists via service-role, validates path starts with caseId, inserts metadata (RLS: uploaded_by = self).

## 5. HTTP integration test results (21/0)

Real HTTP with Next.js + Supabase auth + real Storage:
- Authentication: unauthenticated 401, non-student 200, student 200.
- Case submission: 201, duplicate 409.
- Case listing + detail: 200, cross-user 404.
- Documents: upload auth 200, file upload to Storage, register 201, list 200, cross-user 404.
- Signed download: 200, cross-user 404.
- Delete: 204.
- Invalid: SVG rejected, oversized rejected.
- Resubmission: pending case → 409.

## 6. Full regression (268 passed / 0 failed)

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
| http-verification-api (new) | 21 / 0 |
| **Total** | **268 / 0** |

39+33+7+23+36+13+17+6+7+20+17+15+21+21 = **268**. Typecheck clean. 30 migrations.

## 7. Remaining risks
- 🟡 Public website `property-server.ts` not migrated (Milestone 1C).
- 🟡 Resubmission uses service-role for status update (RLS UPDATE policy requires officer permission — a future migration could add an applicant-resubmit policy).


## 2026-12-11 implementation and workflow audit update

The original signed-URL upload design above is retained for API compatibility, but the current Student, Landlord and Agent web pages now upload files through the authenticated same-origin multipart endpoint. Current browser pages no longer depend on a cross-origin Supabase Storage PUT/CORS preflight.

- The server validates the authenticated case owner, case state, evidence type, MIME type and file size.
- The server writes to the private `verification-evidence` bucket and registers `verification_documents` metadata. If metadata registration fails, it removes the newly uploaded object.
- Applicant uploads are capped at 4 MB to remain within Vercel's 4.5 MB request-body limit including multipart overhead.
- Student, Landlord and Agent requirements advertise the same 4 MB maximum. The Agent page now loads real document metadata, supports download/removal, submits drafts and resubmits returned cases.
- The Landlord upload page uses the same authenticated multipart path. The applicant delete endpoint now prevents deleting evidence once a case is pending/under review or approved; editing is available only for drafts, rejected cases and cases returned for correction.
- Property verification is a separate property-owned flow: `submit_property_for_verification(uuid)` creates a property case and the property evidence requirement is currently satisfied by that workflow's database rule. The officer queue and case detail now display the property name/address instead of an unknown applicant.
- Verification Officer pages are supported by the database/API: dashboard, paginated queue and dynamic case detail. The officer can read/review/reject/request corrections, but final approval remains restricted to super/root admins. An explicit start-review RPC and endpoint records the pending → under_review transition.
- See `docs/api/VERIFICATION_OFFICER_WORKFLOW_AUDIT_2026-12-11.md` for the page/API/RLS/permission mapping and remaining release gates.
