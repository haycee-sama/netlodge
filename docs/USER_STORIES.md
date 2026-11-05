# NetLodge — User Stories

**Last updated:** 2026-10-28
**Scope:** All 8 roles — student, landlord, agent, manager, verification_officer, support_staff, finance_admin, super_admin.

Format: `US-### | As a [role], I want [action], so that [benefit]`. Each story lists status (Implemented / Planned) and acceptance criteria.

---

## Marketplace — Discovery & Booking

### US-001
**As a student**, I want to search for accommodation near my university by budget, unit type and facilities, **so that** I can quickly find a room that fits my needs and wallet.
- **Status:** Implemented
- **Acceptance criteria:**
  - Filters synchronise to the URL and are shareable.
  - Empty/loading/error states render correctly.
  - Results paginate and are sorted by relevance, price or newest.

### US-002
**As a student**, I want to view a rentable unit's detail page with photos, facilities, rules and pricing breakdown, **so that** I can decide before booking.
- **Status:** Implemented
- **Acceptance criteria:**
  - Tabs: overview, rooms, facilities, rules.
  - Price breakdown shows rent + 5.5% service fee + legal fee + caution fee.
  - Identity documents and exact room address are hidden until booking is confirmed.

### US-003
**As a student**, I want to compare up to 4 rooms side-by-side, **so that** I can pick the best value.
- **Status:** Implemented
- **Acceptance criteria:**
  - Comparison persists across navigation via URL params.
  - Differences in price, facilities and distance are highlighted.

### US-004
**As a student**, I want to book a room and pay through Paystack, **so that** my reservation is confirmed instantly.
- **Status:** Implemented
- **Acceptance criteria:**
  - Hold creates a `pending` booking with a hold expiry timestamp.
  - Paystack checkout redirect uses the test public key.
  - Booking only flips to `confirmed` after server-side payment verification or webhook signature check.

### US-005
**As a student**, I want to save properties and create saved searches with email alerts, **so that** I am notified when new matching rooms are listed.
- **Status:** Implemented
- **Acceptance criteria:**
  - Saved searches run daily via `/api/cron/saved-searches`.
  - Alerts sent via email + in-app notification.

### US-006
**As a student**, I want to leave a review after move-in, **so that** other students benefit from my experience.
- **Status:** Implemented
- **Acceptance criteria:**
  - Reviews only allowed for bookings past `move_in` status.
  - Landlord can respond once per review.

---

## Landlord

### US-007
**As a landlord**, I want to list a property using a 6-step wizard with draft saving, **so that** I can complete the listing over multiple sessions.
- **Status:** Implemented
- **Acceptance criteria:**
  - Draft persists server-side per landlord.
  - Wizard validates each step with Zod schemas.
  - Property cannot be published until floors + at least one rentable unit exist.

### US-008
**As a landlord**, I want to organise rooms by floor and set per-room pricing, **so that** I can manage large properties efficiently.
- **Status:** Implemented
- **Acceptance criteria:**
  - Floor defaults cascade to rooms; per-room overrides supported.
  - Bulk pricing endpoint updates multiple rooms in one transaction.
  - Property structure is locked once submitted for verification.

### US-009
**As a landlord**, I want to submit my property for verification, **so that** it appears in public search.
- **Status:** Implemented
- **Acceptance criteria:**
  - Only complete properties with at least one rentable unit can be submitted.
  - Status transitions: `draft → pending_verification → verified / rejected`.
  - Rejection includes officer notes visible to the landlord.

### US-010
**As a landlord**, I want to configure my bank account for payouts, **so that** I receive my rental income.
- **Status:** Implemented
- **Acceptance criteria:**
  - Bank details verified via Paystack resolve endpoint.
  - Account number is encrypted at rest; only last 4 digits shown in UI.
  - Two-person approval required before first payout to a new account.

### US-011
**As a landlord**, I want to set legal and caution fees per property, **so that** I comply with local tenancy norms.
- **Status:** Implemented
- **Acceptance criteria:**
  - Legal fee is one-time, non-refundable.
  - Caution fee is one-time, refundable at move-out subject to inspection.
  - Both appear in the student's price breakdown.

---

## Agent

### US-012
**As an agent**, I want to manage enquiries assigned to me, **so that** I can convert leads into bookings.
- **Status:** Implemented
- **Acceptance criteria:**
  - Enquiry inbox is filtered by assignment.
  - Reply sends in-app + email notification to the student.

### US-013
**As an agent**, I want to share referral links and track conversions, **so that** I earn commissions.
- **Status:** Implemented
- **Acceptance criteria:**
  - Referral link is unique per agent.
  - Click tracked via `/api/referral/click`.
  - Commission (10% of booking subtotal) credited after payment confirmation.

### US-014
**As an agent**, I want to view and verify my bank details for commission payouts, **so that** I receive my earnings.
- **Status:** Implemented
- **Acceptance criteria:**
  - Same bank verification flow as landlord.
  - Commissions accumulate and pay out via the daily `/api/cron/process-agent-commissions` job.

---

## Manager

### US-015
**As a manager**, I want to operate properties assigned to me without owning them, **so that** I can act on the landlord's behalf.
- **Status:** Implemented
- **Acceptance criteria:**
  - Manager sees only assigned properties (RLS-enforced).
  - Scoped permissions: `property:edit_assigned`, `booking:view_assigned`, `availability:manage`.
  - Landlord can revoke assignment at any time.

### US-016
**As a manager**, I want to record move-in and move-out inspections, **so that** caution fees are released or withheld correctly.
- **Status:** Implemented
- **Acceptance criteria:**
  - Inspection evidence uploads go to Cloudinary signed URLs.
  - Move-out inspection triggers caution fee refund workflow.

---

## Verification Officer

### US-017
**As a verification officer**, I want to review KYC submissions in a filterable queue, **so that** I can work through cases efficiently.
- **Status:** Implemented
- **Acceptance criteria:**
  - Queue supports search, status filter, type filter (student KYC, landlord, property, room), sorting and pagination.
  - Cases auto-escalate after SLA breach.

### US-018
**As a verification officer**, I want to approve, reject, request more info or escalate a case, **so that** verification decisions are auditable.
- **Status:** Implemented
- **Acceptance criteria:**
  - Every transition is logged in the immutable audit trail.
  - Rejection requires a reason note.
  - Escalation routes to a super-admin reviewer queue.

---

## Support Staff

### US-019
**As a support staff member**, I want to respond to student tickets from a unified inbox, **so that** I can resolve issues quickly.
- **Status:** Implemented
- **Acceptance criteria:**
  - Inbox shows open/unassigned/urgent/overdue counts and avg response time.
  - Internal notes are visible only to staff.
  - Tickets can be assigned, escalated, and status-changed with audit logging.

### US-020
**As a support staff member**, I want to access a customer's bookings, payments and tickets in one view, **so that** I have full context when helping.
- **Status:** Implemented
- **Acceptance criteria:**
  - Customer directory is searchable by email, name, phone.
  - Detail view shows timeline of all interactions.

### US-021
**As a support staff member**, I want to manage the knowledge base, **so that** students can self-serve common questions.
- **Status:** Implemented
- **Acceptance criteria:**
  - KB articles support rich text + categories.
  - Public `/help` page surfaces published articles.

---

## Finance Admin

### US-022
**As a finance admin**, I want to approve or reject refunds, **so that** money is not released without oversight.
- **Status:** Implemented
- **Acceptance criteria:**
  - Refunds require finance_admin approval.
  - Refund function refuses Paystack live keys — test mode only safety guard.
  - Approve/reject action logged in audit trail.

### US-023
**As a finance admin**, I want to approve payouts with two-person authorisation, **so that** large transfers are protected from a single bad actor.
- **Status:** Implemented
- **Acceptance criteria:**
  - Payouts have 24-hour holding period before settlement.
  - Two distinct finance_admins must approve transfers above the configured threshold.
  - Payouts can be reversed within the holding window.

### US-024
**As a finance admin**, I want to run daily reconciliation against Paystack, **so that** I detect discrepancies.
- **Status:** Implemented
- **Acceptance criteria:**
  - Cron job at `0 2 * * *` calls Paystack verify API per payment.
  - Discrepancies surface in the reconciliation queue with resolve actions.

### US-025
**As a finance admin**, I want to view the double-entry journal and immutable audit trail, **so that** I can produce financial reports for regulators.
- **Status:** Implemented
- **Acceptance criteria:**
  - Journal entries are append-only (triggers block UPDATE/DELETE).
  - Audit trail is timestamped and tamper-evident.

---

## Super Admin

### US-026
**As a super admin**, I want to manage all users, roles and permissions from a single dashboard, **so that** I control platform access.
- **Status:** Implemented
- **Acceptance criteria:**
  - Last-super-admin guard prevents the final super_admin from being demoted.
  - Role changes are audit-logged.
  - Users can be suspended/reactivated with reason.

### US-027
**As a super admin**, I want to configure platform-wide settings (fees, universities, facilities) via a change-approval workflow, **so that** critical changes are reviewed.
- **Status:** Implemented
- **Acceptance criteria:**
  - Settings changes go to a pending queue.
  - A second super_admin must approve before the change is applied.
  - All changes are audit-logged.

### US-028
**As a super admin**, I want to view system health, integrations status and security alerts, **so that** I can respond to incidents.
- **Status:** Implemented
- **Acceptance criteria:**
  - System health page shows DB, Redis, Paystack, Cloudinary reachability.
  - Login events + fraud signals surface in the security center.
  - Integrations can be disabled with a reason (audit-logged).

---

## Cross-cutting

### US-029
**As any user**, I want to refer friends and earn commissions, **so that** I am rewarded for growing the platform.
- **Status:** Implemented
- **Acceptance criteria:**
  - Referral system is available to **all users** (not just agents).
  - Click tracked via `/api/referral/click`.
  - Commission rate configurable per referrer role.

### US-030
**As any user**, I want to submit a Data Subject Access Request (DSAR) and have my data deleted, **so that** my NDPA rights are respected.
- **Status:** Implemented
- **Acceptance criteria:**
  - DSAR workflow with `submitted → in_review → fulfilled / rejected` states.
  - Account deletion honours retention periods for financial records.
  - All actions are audit-logged and visible to the user.

---

## Notes

- "Implemented" means the feature is wired to the live Supabase backend, not a fixture or mock.
- "Planned" items are documented in `docs/archive/planning/netlodge_roadmap.md`.
- Acceptance criteria are enforced by a combination of RLS policies, SECURITY DEFINER RPCs, Zod validators and the permission matrix in `src/lib/auth/permissions.ts`.
