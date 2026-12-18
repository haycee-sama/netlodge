# Student workspace acceptance readiness

Last audited: 10 December 2026  
Repository branch: `feature/agent-delegated-operations`

## Student surfaces in scope

- Dashboard and onboarding
- Profile and security
- Bookings, booking details, cancellation and payment callback
- Payments and payment retry
- Refunds, refund destination and bank resolution
- Referrals, commission ledger and payout history
- Favourites and discovery
- KYC and verification documents
- Complaints and complaint evidence
- Maintenance and maintenance evidence
- Messages and message attachments/reporting
- Notifications and notification preferences
- Reviews
- Support tickets
- Bank details information page
- Account deletion request

## Defensive behavior rules

1. A genuine empty collection is rendered as an empty state.
2. A missing nullable field is rendered with a safe placeholder; it is not fabricated as a zero-value financial record.
3. A malformed API payload or failed request is an error state with a retry path where appropriate.
4. A 401/403 remains an authentication/authorization failure. It must never be converted into an empty collection or bypassed with service-role access.
5. Financial amounts are shown only when the underlying amount is present and valid.
6. Date values are checked before formatting.
7. User-owned reads and writes use the authenticated Supabase client and RLS wherever possible. Service-role access is reserved for narrowly scoped server-side operations after an authenticated ownership check.

## Changes included in the current work

- Null-safe Student dashboard, bookings, payments, refunds, referral, KYC, reviews, complaints, maintenance, onboarding, profile, settings, notifications, security and support states.
- Independent error handling for referral ledger and payout history.
- Favourites reads use the authenticated RLS context; exact property/unit duplicate checks are used.
- Student payment retry preflight now requires the same Student booking permission as payment initialization and reports booking lookup failures distinctly.
- Referral code creation no longer falls back to service-role access when an authenticated insert fails; a concurrent unique insert is resolved with an authenticated re-read.
- Referral payout history selects only the fields required by the account holder.
- Booking fallback errors no longer expose raw database messages to the client.

## Current validation

- GitHub Actions run #717 passed TypeScript, lint, unit tests, production build and a fresh local Supabase migration replay at commit `53855419c8c9802a2cf9c8c65341281620cd5e9c`.
- A newer run is checking the subsequent changes. Its result must be checked against the exact current branch head before declaring the batch green.
- No exact-head browser acceptance has been claimed.

## TEST environment blockers

The connected `netlodge-test` database is not currently a usable Student end-to-end fixture:

- The repository has 220 migration files; the TEST database ledger has 216 entries.
- The following four repository migrations are not yet recorded in TEST:
  - `20261210120000_student_refund_destinations.sql`
  - `20261210123000_student_refund_finance_link.sql`
  - `20261210140000_tenant_complaint_attachments.sql`
  - `20261210150000_student_refund_read_own_permission.sql`
- The TEST database currently has no `student_profiles`, bookings, payment attempts, units or universities. It has four properties, but no units.
- The Student role permission `student.refunds.read_own` is absent in TEST, while `student.refunds.request_own` is present and granted to the Student role.

These facts explain why the refund read currently fails in TEST and why full booking/payment/complaint/refund acceptance cannot be completed against the present dataset.

## Required next acceptance gate

1. Prepare isolated synthetic TEST identities and reference data (Student profile, university, property/unit, and a booking fixture) without touching Production or moving real money.
2. Apply the four outstanding migrations to TEST only after the required authenticated regression plan is ready and approved.
3. Verify Student ownership isolation: another Student cannot read, mutate, cancel, download or attach evidence to the first Student's records.
4. Verify each empty, null, malformed-response, 401/403, 404, 409, 429, 5xx and network-failure state.
5. Verify booking creation/cancellation and payment initialization with Paystack test mode only; test webhook idempotency and reconciliation without a live transfer.
6. Verify refunds, per-request destination encryption, finance-only destination reveal and audit logging.
7. Verify referral attribution, commission ledger visibility and payout authorization without requesting or transferring real funds.
8. Complete desktop and mobile browser testing on a deployment built from the exact accepted commit.

Production migrations, Production deployment and PR merge remain separate approval gates.
