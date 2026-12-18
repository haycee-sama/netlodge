# NetLodge — Document-by-document verification workflow

## Product decision

Verification is decided per evidence document, not as one blanket pass/fail. A case is approved only after every required document has a current approved version. A rejected document carries a specific reviewer reason and correction instruction. The applicant replaces only that evidence category; previously approved documents remain approved and do not need to be uploaded again.

This workflow applies to Student, Landlord and Agent identity/KYC. Property verification remains a separate property-owned evidence workflow and must be aligned before applying the same required-document matrix to property cases.

## Required evidence matrix

| Applicant | Required document | Acceptance checks |
|---|---|---|
| Student | Government-issued identity | Clear, valid, unexpired; full name/photo readable and matches profile |
| Student | Student ID or admission letter | Institution and student name readable and consistent with profile |
| Student | Proof of address | Name and residential address readable; document recent enough for the configured policy |
| Landlord | Government-issued identity | Clear, valid, unexpired; identity matches account |
| Landlord | Ownership evidence | Property/owner details and relevant pages readable; document supports ownership claim |
| Agent | Government-issued identity | Clear, valid, unexpired; identity matches account |

The requirements API remains the source for the accepted file types and maximum file size. The officer checklist should not silently invent additional required documents. Any future requirements change must be reflected in the API and applicant UI together.

## Lifecycle

1. Applicant creates a draft case and uploads each required evidence category.
2. Applicant submits the complete evidence set. The case enters `pending`.
3. Verification Officer starts review. The case enters `under_review`.
4. Officer opens each document separately and chooses:
   - **Approve document** — records the reviewer and timestamp; the document becomes approved.
   - **Request replacement** — requires a clear reason; the document becomes rejected and the exact reason is visible to the applicant.
5. If a document is rejected, the case remains reviewable while the applicant can upload a replacement only for the rejected evidence category. Uploading the replacement moves the case to `resubmission_required`.
6. Applicant resubmits. Previously approved evidence remains approved; the replacement is pending review. The case returns to `pending`.
7. Officer reviews the replacement. This may repeat until the current version is approved.
8. Once the latest version of every required evidence category is approved, an authorized Super Admin or Root Admin may approve the overall case. The database independently blocks final approval if any required latest document is missing, unavailable or not approved.

## Document states

- `pending`: uploaded and awaiting a reviewer decision.
- `approved`: this version was accepted.
- `rejected`: this version was returned with a mandatory reason.
- A replacement is a new immutable evidence version. The prior version and its decision remain in history; it is never overwritten.

## Role responsibilities

### Student
- Upload identity, student ID/admission evidence and address proof.
- See a status for each uploaded item.
- Read the exact reason a document was returned.
- Replace only the rejected item and resubmit the case.
- Keep already approved documents; do not repeat the whole application.

### Landlord
- Upload identity and ownership evidence.
- See per-document approval/rejection and the reviewer’s reason.
- Replace only the returned document; ownership and identity approvals are retained.
- Final landlord verification remains separate from property listing verification and payout enablement.

### Agent
- Upload identity evidence.
- See the document-level status and reason.
- Replace the identity document when returned.
- Agent verification does not grant property ownership, payout, refund or final verification approval privileges.

### Verification Officer
- See only cases permitted by entity-specific read permissions.
- Start review and inspect private evidence through short-lived authorized download URLs.
- Approve or reject each document separately. Rejection requires a meaningful reason.
- Cannot approve the overall applicant case.
- Cannot review their own case.
- Does not gain profile browsing, financial, payout, refund or marketplace ownership powers.

### Super Admin / Root Admin
- Retain the existing entity-specific final case approval permission.
- May approve the case only after all latest required documents have individual approved decisions.
- Final case approval updates the applicant profile verification status through the existing atomic case decision workflow.

## Data and security model

- Evidence binaries remain in the private `verification-evidence` Storage bucket.
- `verification_documents` stores metadata and the per-version review status, reason, reviewer and timestamp.
- `verification_document_decisions` is append-only decision history for each version.
- The per-document decision RPC locks the case/document, verifies entity-specific permissions, blocks self-review and superseded versions, checks the private object exists, and writes the decision and audit event atomically.
- Applicant upload authorization is restricted to the owner and to draft/rejected cases or the exact evidence category returned during review.
- A database trigger moves a case to `resubmission_required` when a replacement is uploaded during review.
- Submission completeness and final approval are separate checks: a case can be submitted with all required files present, but cannot be finally approved until every latest required file has been approved.
- Private evidence is never exposed through public URLs. Reviewers receive short-lived signed URLs only after case-level RLS visibility and document-to-case membership are checked.

## Frontend surfaces

- Student: `/student/kyc` — required-document checklist, per-document status, rejection reason, corrected upload and resubmit action.
- Landlord: `/landlord/verification` — identity/ownership checklist with the same per-document feedback and replacement behavior.
- Agent: `/agent/verification` — identity checklist, document status, correction reason and replacement behavior.
- Verification Officer: `/admin/verification/queue` and `/admin/verification/cases/[id]` — case queue plus per-document review controls, reason capture, secure preview/download and case history.
- Super Admin / Root Admin: final case approval appears only after the required latest documents are approved.

## Release gates still required

- Replay the migration on a clean local Supabase database and apply it to TEST only after replay passes.
- Run TypeScript, lint, unit tests and the authenticated HTTP lifecycle test.
- Exercise Student, Landlord and Agent cases independently, including one rejected document, targeted replacement, resubmission and approval.
- Verify officer cannot final-approve, cannot access another entity outside grants, cannot review their own case, and cannot sign/download unrelated evidence.
- Verify a final case approval is rejected by PostgreSQL when even one required latest document remains pending or rejected.
- Run browser checks for mobile upload, reason visibility, refresh behavior and resubmission.
- No Production migration, deployment or real applicant decision is authorized by this implementation task.
