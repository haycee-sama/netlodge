# Verification Officer Workflow Audit — 11 December 2026

## Scope and conclusion

Audited the verification officer dashboard, review queue, case detail page, verification APIs, role permission map, PostgreSQL RLS policies, evidence storage access and decision state machine.

The existing officer pages are supported by live APIs and database objects. No verification-officer page needed to be deleted. The current workspace should remain focused on:
- `/admin/verification` — dashboard and status metrics.
- `/admin/verification/queue` — paginated review queue.
- `/admin/verification/cases/[id]` — case evidence, applicant, review actions and decision history.
- `/admin/settings` — shared personal preferences page; not an officer-only configuration surface.

No separate `/admin/verification/settings`, `student-kyc` or `room-evidence` page is required or linked from the officer navigation.

## Permission boundary

The database's least-privilege model is retained:
- `verification_officer`: read student, landlord, agent and property cases; read private evidence; start review; reject; request corrections.
- `super_admin` and `root_admin`: retain final approval permissions in addition to their review permissions.
- `verification_officer` is **not** granted any `verification.*.approve` permission.
- Applicant-owned case/document access remains governed by ownership RLS.

The TEST role permission set was missing Student KYC read/review/reject and private-document read grants. The migration now grants only:
- `verification.students.read`
- `verification.students.review`
- `verification.students.reject`
- `verification.documents.read`

The decision-history SELECT policy now follows the case's entity-specific read permission instead of allowing only Student-case readers or full user administrators.

## Pages and API wiring

| Page / interaction | API | Database support |
|---|---|---|
| Dashboard counts | `GET /api/v1/admin/verification/cases?status=...` | `verification_cases`, entity-scoped RLS |
| Review queue and filters | `GET /api/v1/admin/verification/cases` | paginated `verification_cases`, entity-scoped RLS |
| Applicant/case detail | `GET /api/v1/admin/verification/cases/[id]` | `verification_cases`, `profiles`, `verification_documents`, `verification_decisions` |
| Evidence preview/download | `GET /api/v1/admin/verification/cases/[id]/documents/[documentId]` | private `verification-evidence` bucket; case visibility and document/case relationship checked before signed URL |
| Start review | `POST /api/v1/admin/verification/cases/[id]/start-review` | `start_verification_case_review(uuid)`, row lock, entity-specific review permission, audit event |
| Reject | `POST /api/v1/admin/verification/cases/[id]/reject` | `decide_verification_case_atomic`, entity-specific reject permission |
| Request correction | `POST /api/v1/admin/verification/cases/[id]/request-correction` | `decide_verification_case_atomic`, entity-specific review permission |
| Final approval | `POST /api/v1/admin/verification/cases/[id]/approve` | `decide_verification_case_atomic`, approval permission; UI shown only to super/root admins |

Profile details in the officer queue and case view are resolved with the service client only after the caller's case query has been restricted by RLS. The API fetches only profile IDs attached to those visible cases; it does not grant the officer general profile browsing.

## Workflow

1. Applicant creates a draft case (`not_submitted`), uploads required evidence and submits it.
2. The case enters `pending`; drafts are excluded from the officer queue.
3. An authorized reviewer starts the case: `pending → under_review`.
4. The verification officer may reject or request corrections. They cannot approve.
5. A correction request moves the case to `resubmission_required`; the applicant uploads corrections and uses the applicant resubmission RPC to return it to `pending`.
6. A super admin or root admin with the entity-specific approval permission can approve a case in `under_review`. The atomic decision RPC updates the case, role-specific verification status, decision history and audit trail.

The case detail UI no longer shows actions that cannot succeed for the current role or state. In particular, it does not show decisions while the case is `resubmission_required`, and it never shows Approve to a verification officer.

## Reliability and security fixes

- Case-detail API accepts the entity-specific read permissions, not only `verification.students.read`.
- Related evidence/history query failures return an error instead of being rendered as an empty evidence list.
- Applicant and reviewer names/emails are resolved server-side only for participants in the already-authorized case.
- Officer evidence download first verifies that the caller can read the case through RLS, then verifies the document belongs to that case.
- Queue supports pagination, displays total counts, excludes unsubmitted drafts and ignores stale responses from earlier filter requests.
- Dashboard now reports pending, under-review, approved, rejected and awaiting-correction counts.

## Verification evidence and remaining release gates

- TEST migration `20261211130000_verification_officer_student_review_workflow` applied successfully.
- Rollback-only TEST SQL smoke test assigned an existing TEST profile the officer role inside a transaction, started a pending Student case review and rejected it. The transaction was rolled back.
- HTTP integration tests now cover officer case detail, applicant identity, evidence listing/download and the start-review → reject path.
- Existing frontend permission tests assert that verification officers cannot approve and super/root admins can.
- A real authenticated HTTP run with a provisioned verification-officer account and fresh Preview browser test remain release gates. No verification-officer account was present in TEST during this audit.
- No Production migration, Production deployment, live applicant decision or real KYC approval was performed.


## Applicant-side evidence paths verified during the officer audit

The officer review workflow depends on applicants being able to submit usable evidence. The related marketplace verification pages were therefore checked as well:

- Student KYC, Landlord KYC and Agent verification now use the same authenticated multipart upload API. The browser no longer performs a cross-origin Supabase Storage upload.
- All three applicant roles receive a consistent 4 MB maximum from the requirements API and the upload endpoint.
- Agent verification was previously a broken screen: its file picker constructed a fake storage path without uploading file bytes, the API response did not contain the nested document list the page expected, and there was no submit-for-review action. The page has been rebuilt to create a draft, upload identity evidence, show actual uploaded metadata, download/remove documents, submit and resubmit.
- Landlord uploads now use the same-origin endpoint. Applicant evidence deletion is blocked after submission while the case is pending/under review or approved.
- Property verification is a separate property-owned workflow. The database submission function creates a property case; property evidence is not currently required by `has_required_verification_documents`. The officer queue and case detail now show the property name/address for these cases.

The existing officer navigation links only to the supported dashboard and review queue. The Agent Verification page is also a supported route and remains in navigation; it was repaired rather than removed.
