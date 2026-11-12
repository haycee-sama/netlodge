# STAGE 1 — Review Architecture Audit

## Method
Source-code inspection of all review-related files in the Phase 9.1 commit
(`5061e5f`): migrations 0050, 0051, 0052, 0053; RPCs `submit_review`,
`respond_to_review`, `report_review`, `moderate_review`,
`resolve_review_report`; API routes under `/api/v1/student/reviews`,
`/api/v1/landlord/reviews`, `/api/v1/admin/reviews`,
`/api/v1/admin/review-reports`, `/api/public/reviews`; frontend pages under
`(app)/student/reviews`, `(app)/landlord/reviews`, `(app)/admin/reviews`,
`(app)/admin/review-reports`; shared components `review-section.tsx`,
`messaging-page.tsx`; existing tests; technical-debt register.

DB catalog verification is pending restoration of `.env.local` (sandbox
recycled). Source findings below are definitive where they reference
migration source files; runtime behavior findings are inferred from source
and will be verified at runtime in Stage 7 once DB access is restored.

## Architecture summary

### Tables (migration 0050)
- `reviews(id, property_id, booking_id, student_id, rating[1-5], title, body, status, created_at, updated_at)` — UNIQUE(booking_id)
- `review_responses(id, review_id UNIQUE, responder_id, body, created_at)` — 1:1 with reviews
- `review_reports(id, review_id, reporter_id, reason, status, reviewed_by, reviewed_at, resolution_note, created_at)` — moderation queue

### Enums
- `review_status`: draft | published | hidden | removed
- `review_report_status`: pending | reviewed | dismissed | actioned

### RLS policies (migration 0050 + 0051)
- `reviews_select_published_or_own` — published OR own-student OR owns-property OR admin.moderate (authenticated)
- `reviews_select_published_anon` — published only (anon, added 0051)
- `review_responses_select_inherit` — inherits review visibility (authenticated)
- `review_responses_select_published_anon` — inherits published review (anon, added 0051)
- `review_reports_select_admin` — admin.moderate only
- No INSERT/UPDATE/DELETE policies for authenticated — all writes via SECURITY DEFINER RPCs

### RPCs (migration 0050 + 0052 + 0053)
- `submit_review(p_property_id, p_booking_id, p_rating, p_title, p_body)` — student-self; booking must be `completed` or `checked_out`; booking.student_id must = actor; booking.property_id must = supplied; UNIQUE(booking_id) prevents duplicates.
- `respond_to_review(p_review_id, p_body)` — landlord-of-property only; one response per review.
- `report_review(p_review_id, p_reason)` (0052) — student.reviews.report permission; published-only; no self-report; partial-unique index prevents duplicate pending reports.
- `moderate_review(p_review_id, p_new_status, p_reason)` (0052, fixed 0053) — admin.moderate; published↔hidden↔removed; mandatory reason; preserves original content; audit log via `new_value` jsonb.
- `resolve_review_report(p_report_id, p_status, p_resolution_note)` (0052, fixed 0053) — admin.moderate; pending→reviewed|dismissed|actioned; audit log.

### API routes
- `GET /api/v1/student/reviews` — own reviews list
- `POST /api/v1/student/reviews` — submit
- `GET /api/v1/student/reviews/eligible` — eligible bookings
- `POST /api/v1/student/reviews/[id]/report` — report
- `GET /api/v1/landlord/reviews` — own-property reviews
- `POST /api/v1/landlord/reviews/[id]/respond` — respond
- `GET /api/v1/admin/reviews/queue` — moderation queue
- `GET /api/v1/admin/reviews/[id]` — detail with reports + history
- `POST /api/v1/admin/reviews/[id]/moderate` — moderate
- `GET /api/v1/admin/review-reports` — reports queue
- `POST /api/v1/admin/review-reports/[id]/resolve` — resolve
- `GET /api/public/reviews` — public published reviews (anon)

### Frontend
- `(app)/student/reviews/page.tsx` — student review list + submit dialog
- `(app)/landlord/reviews/page.tsx` — landlord review list + respond dialog
- `(app)/admin/reviews/page.tsx` — moderation queue
- `(app)/admin/reviews/[id]/page.tsx` — review detail + moderation action + reports + history
- `(app)/admin/review-reports/page.tsx` — reported reviews queue + resolve dialog
- `components/shared/review-section.tsx` — public property reviews + report

## Findings

| # | Severity | Evidence | Required correction |
| --- | --- | --- | --- |
| F-1 | HIGH | `src/app/api/v1/admin/reviews/[id]/route.ts:43` selects `details` column from `audit_logs`. Migration 0009 defines `audit_logs` with `previous_value` and `new_value` (jsonb) — there is NO `details` column. Migration 0053 inserts moderation audit payload into `new_value`, not `details`. | Change `.select(`actor_user_id, details, created_at, severity`)` to `.select(`actor_user_id, new_value, created_at, severity`)`. |
| F-2 | HIGH | `src/app/(app)/admin/reviews/[id]/page.tsx:53,194,199-208` reads `h.details?.action`, `h.details?.previous_status`, etc. The API returns `new_value` (after F-1 fix), not `details`. | Update frontend type and accessors to use `new_value` instead of `details`. |
| F-3 | MEDIUM | `src/components/shared/review-section.tsx:93-97` computes `avgRating` from the LOADED page of reviews only. If page 1 has 5 reviews averaging 4.0 but total is 50 reviews averaging 4.8, the UI shows "4.0 (50)" — misleading. The aggregate should be computed server-side from all published reviews. | Add aggregate (avg_rating, count) to the `/api/public/reviews` response meta, or add a dedicated `/api/public/reviews/aggregate?property_id=...` endpoint. Update frontend to use server-provided aggregate. |
| F-4 | MEDIUM | `src/app/(public)/properties/[slug]/property-detail-page.tsx:393` renders `<ReviewSection propertyId={property.id} />` WITHOUT passing `studentProfileId`. The Report button therefore never renders for authenticated students. | Pass `studentProfileId={session?.role === "student" ? session.userId : null}` to ReviewSection. |
| F-5 | LOW | `src/app/api/v1/landlord/reviews/route.ts:45-50` has dead code — a `.filter()` that returns `true` for every row, then a separate batch ownership check. The dead filter is harmless but confusing. | Remove the dead `visible` filter (lines 45-50); keep the batch ownership filter. |
| F-6 | LOW | `src/app/api/v1/admin/review-reports/route.ts:21` uses `reviews!inner` join. If a review is hard-deleted (cascade), its reports are also cascade-deleted, so `!inner` is safe. But if a future migration changes the FK to `on delete set null`, this would silently drop reports. | Document the cascade assumption in a comment, or use `reviews!left` to be defensive. Low priority. |
| F-7 | LOW | `submit_review` inserts with hardcoded `status='published'`. The `review_status` enum has a `draft` value that is never used. This is intentional (no draft state for reviews) but undocumented. | Add a comment in `submit_review` documenting that reviews are published immediately on submission (no draft/moderation queue step). |
| F-8 | INFO | Eligibility accepts `('completed', 'checked_out')`. The booking state machine has 10 statuses: draft, pending_payment, payment_processing, confirmed, checked_in, occupied, checked_out, completed, cancelled, expired. `occupied` and `checked_in` are NOT eligible — a student currently living there cannot review until checkout. This is a reasonable product rule (review after stay). | Document the eligibility rule explicitly in `submit_review` and the eligible endpoint. No code change. |
| F-9 | INFO | No review-editing functionality exists. Once submitted, a review's title/body/rating are immutable (no UPDATE policy on `reviews` for authenticated; no RPC to edit). This is a deliberate product decision (prevents post-moderation edit-and-republish). | Document as a product decision in the audit doc. No code change unless editing is later required. |
| F-10 | INFO | `report_review` notifies all active moderators via the outbox (one event per moderator). For a platform with many moderators this could create notification storms. Currently bounded by the small moderator count. | Document. No change for Phase 10. |

## What is genuinely implemented (verified)

- ✅ Review tables, enums, RLS policies, grants — all present in migration source.
- ✅ Five SECURITY DEFINER RPCs with correct `set search_path = public, auth`.
- ✅ Sender identity from `self_profile_id()` (auth.uid() → profiles.id) — not client-supplied.
- ✅ Booking eligibility checked inside `submit_review` with `for update` row lock.
- ✅ UNIQUE(booking_id) constraint prevents duplicate reviews per booking.
- ✅ Landlord response scoped via `owns_property` inside `respond_to_review`.
- ✅ Moderation RPC preserves original review content (only `status` and `updated_at` mutated).
- ✅ Mandatory moderation reason with length bound (10..2000 chars in API; 1..2000 in RPC).
- ✅ Audit log for every moderation action with moderator identity.
- ✅ Report flow with self-report prevention and duplicate-pending prevention.
- ✅ Public reviews endpoint excludes non-published reviews via `eq("status", "published")`.
- ✅ Anon RLS policy restricts to `status='published'` only.

## What is incomplete or defective (summary)

- ❌ F-1, F-2: admin moderation history is broken (wrong column name).
- ❌ F-3: aggregate rating is computed from loaded page only.
- ❌ F-4: Report button never renders on public property page.
- ⚠️ F-5: dead code in landlord reviews route.
- ℹ️ F-7, F-8, F-9, F-10: documentation gaps.

## Required Phase 10 work

1. Fix F-1 and F-2 (critical — moderation history is broken).
2. Fix F-3 (server-side aggregate rating).
3. Fix F-4 (pass studentProfileId to ReviewSection).
4. Fix F-5 (remove dead code).
5. Document F-7, F-8, F-9, F-10 in code comments or audit doc.
6. Add missing test coverage (Stage 8):
   - Eligibility for ALL booking statuses (not just completed/cancelled).
   - Different eligible booking at same property → both reviews succeed.
   - Invalid rating, empty body, HTML content.
   - Unrelated landlord denied response.
   - Agent denied response (agent doesn't have `landlord.reviews.respond`).
   - Hidden/removed review excluded from public list.
   - Aggregate rating accuracy.
   - Moderation history contents (not just array presence).
   - Concurrent moderation requests.
7. Verify all of the above at runtime against TEST DB (requires `.env.local`).

No new tables, RPCs, or duplicate components needed. Phase 10 is a
hardening + completion milestone on top of the existing Phase 9.1
architecture.
