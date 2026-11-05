# NetLodge — Functional Requirements

**Last updated:** 2026-10-28
**Scope:** All functional requirements, grouped by domain. Each requirement is enforced by a combination of Supabase RLS policies, SECURITY DEFINER RPCs, Next.js Route Handlers, Zod validators and the frontend permission matrix in `src/lib/auth/permissions.ts`.

---

## 1. Marketplace

- **FR-MK-01** — Any anonymous visitor can browse the homepage, university directory, search results, property detail pages and room detail pages.
- **FR-MK-02** — Search supports filters by university, neighbourhood, budget range, unit type (room / self-contain / bed-space / apartment), facilities, and sort by relevance, price or newest. Filters synchronise to the URL.
- **FR-MK-03** — Property listings are gated by `verification_status = 'verified'` for public visibility. Unverified properties are only visible to the owning landlord, assigned manager and verification officers.
- **FR-MK-04** — The bookable entity is the **rentable unit**, not the building. A two-bedroom apartment rented as a whole is one `RentableUnit` with `unitType: "apartment"`.
- **FR-MK-05** — Money is stored as integer kobo (1 NGN = 100 kobo) in all backend-facing models.
- **FR-MK-06** — Students can save properties and create saved searches with daily email alerts.
- **FR-MK-07** — Students can compare up to 4 rentable units side-by-side.
- **FR-MK-08** — Reviews are allowed only for bookings that have passed the `move_in` status. Landlords can respond once per review.
- **FR-MK-09** — Testimonials displayed on the homepage are curated by super-admin via the testimonial review queue.

## 2. Bookings

- **FR-BK-01** — A `create_booking` SECURITY DEFINER RPC locks the room row `FOR UPDATE`, checks availability and overlaps, creates the booking, marks the room as held, and records history — all in one transaction.
- **FR-BK-02** — A partial unique index `uq_bookings_one_active_per_unit` prevents two active bookings on the same rentable unit even if the RPC has a bug.
- **FR-BK-03** — Booking statuses: `pending` (held) → `confirmed` (paid) → `move_in` → `move_out` → `completed`, plus `cancelled` and `expired`.
- **FR-BK-04** — Held bookings expire after the configured hold window; the cron sweep releases the hold.
- **FR-BK-05** — Booking modification engine supports date changes, unit changes within the same property, and cancellation with refund per policy.
- **FR-BK-06** — Move-in/move-out inspections are recorded by managers or landlords with photo evidence uploaded to Cloudinary.

## 3. Payments

- **FR-PM-01** — Payment initiation calls Paystack's `transaction/initialize` with `sk_test_*` keys and returns a checkout URL.
- **FR-PM-02** — Payment verification calls Paystack's `transaction/verify` server-side; the redirect URL is **never** trusted as proof of payment.
- **FR-PM-03** — A Paystack webhook at `/api/paystack/webhook` verifies HMAC-SHA512 signatures using `PAYSTACK_SECRET_KEY` and processes `charge.success` / `charge.failed` events.
- **FR-PM-04** — A separate chargeback webhook at `/api/paystack/chargeback-webhook` handles dispute chargebacks.
- **FR-PM-05** — `confirm_payment` RPC locks payment + booking rows `FOR UPDATE`, flips statuses atomically, inserts a ledger entry, and writes an audit log row.
- **FR-PM-06** — Ledger entries are append-only; triggers block UPDATE/DELETE.
- **FR-PM-07** — A unique constraint on `ledger_entries(entry_type, reference)` prevents duplicate ledger entries.
- **FR-PM-08** — Refunds require finance_admin approval. The refund function refuses Paystack live keys as a safety guard.
- **FR-PM-09** — Payouts have a 24-hour holding period before settlement and require two-person approval above the configured threshold.
- **FR-PM-10** — Daily reconciliation cron at `0 2 * * *` calls Paystack verify per payment and surfaces discrepancies.

## 4. Fee Structure

- **FR-FE-01** — Student service fee: **5.5%** added to booking subtotal.
- **FR-FE-02** — Agent fee: **10%** of booking subtotal, paid via the commission engine.
- **FR-FE-03** — Legal fee: landlord-set, one-time, non-refundable.
- **FR-FE-04** — Caution fee: landlord-set, one-time, **refundable** at move-out subject to inspection.
- **FR-FE-05** — Landlord service fee: configurable by super-admin in finance settings (currently TBD).
- **FR-FE-06** — Payout holding period: **24 hours** before auto-settlement.
- **FR-FE-07** — All fees appear in the student's price breakdown before payment.

## 5. Verification

- **FR-VF-01** — Student KYC has Tier 1 (basic identity) and Tier 2 (document + selfie) levels.
- **FR-VF-02** — Landlord verification requires business documents + ID; property verification requires interior + exterior photos; room verification requires room-level photos.
- **FR-VF-03** — Verification officers see a queue with search, status filter, type filter, sorting and pagination. Cases auto-escalate after SLA breach.
- **FR-VF-04** — Officers can approve, reject (with reason), request more info, or escalate a case. Every transition is audit-logged.
- **FR-VF-05** — Property structure is locked once submitted for verification — landlords cannot add/remove rooms mid-review.
- **FR-VF-06** — Verification can only be approved by a `verification_officer` or `super_admin` — never by the landlord.

## 6. Support

- **FR-SP-01** — Students raise tickets with category, priority and optional Cloudinary attachment.
- **FR-SP-02** — Support staff see open/unassigned/urgent/overdue counts and average response time on the dashboard.
- **FR-SP-03** — Staff can reply, add internal notes, assign, escalate, and change ticket status. All actions are audit-logged.
- **FR-SP-04** — Customer directory shows bookings, payments, tickets, KYC status and login history in one view.
- **FR-SP-05** — Knowledge base articles are managed by support staff and surfaced publicly at `/help`.
- **FR-SP-06** — Conversations inbox unifies student messages across tickets and chat.

## 7. Finance & Accounting

- **FR-FN-01** — Double-entry journal: every payment, refund, payout and commission creates balanced debit/credit entries.
- **FR-FN-02** — Journal posting engine validates balances before commit.
- **FR-FN-03** — Reconciliation queue surfaces discrepancies with resolve/reject actions.
- **FR-FN-04** — Disputes follow a state machine: `opened → under_review → resolved / lost / won`.
- **FR-FN-05** — Commission engine runs daily via `/api/cron/process-agent-commissions`, credits agent accounts, and schedules payouts.
- **FR-FN-06** — Bank accounts are verified via Paystack resolve; account numbers are encrypted at rest and only last 4 digits shown in UI.
- **FR-FN-07** — Audit trail is append-only, timestamped, and tamper-evident.

## 8. Referrals

- **FR-RF-01** — Referral system is available to **all users** (students, landlords, agents, managers), not just agents.
- **FR-RF-02** — Each user has a unique referral code derived from their profile.
- **FR-RF-03** — Click tracking via `/api/referral/click` records the referrer, IP, user agent and timestamp.
- **FR-RF-04** — Commission is credited to the referrer after the referee's first successful payment.
- **FR-RF-05** — Commission rate is configurable per referrer role.

## 9. Notifications

- **FR-NF-01** — Notification channels: in-app bell, email (Resend), SMS, web push.
- **FR-NF-02** — Users configure per-category notification preferences (booking updates, payment receipts, verification decisions, support replies, marketing).
- **FR-NF-03** — SMS is opt-in and only sent for transactional events (booking confirmed, payment received).
- **FR-NF-04** — Notifications are never cached — always fresh from the database.

## 10. Administration

- **FR-AD-01** — 8 roles with deny-by-default permission matrix: student, landlord, agent, manager, verification_officer, support_staff, finance_admin, super_admin.
- **FR-AD-02** — Super-admin manages users, roles, staff, universities, locations, facilities, commissions, announcements, integrations.
- **FR-AD-03** — Platform settings changes require a two-step approval workflow (propose + approve by a second super-admin).
- **FR-AD-04** — Last-super-admin guard prevents demotion of the final super-admin.
- **FR-AD-05** — Integrations can be disabled with a reason, audit-logged.
- **FR-AD-06** — System health page shows reachability of DB, Redis, Paystack, Cloudinary.

## 11. NDPA Compliance

- **FR-ND-01** — Consent registry records per-user consent for marketing, analytics and data sharing.
- **FR-ND-02** — DSAR workflow: `submitted → in_review → fulfilled / rejected` with SLA tracking.
- **FR-ND-03** — Account deletion honours retention periods for financial records (7 years per Nigerian law).
- **FR-ND-04** — File retention columns enforce per-file retention and deletion schedules.
- **FR-ND-05** — All data access by staff is audit-logged with purpose and timestamp.
- **FR-ND-06** — Privacy policy and terms are published at `/privacy` and `/terms`.

## 12. Internationalisation

- **FR-I18N-01** — UI supports English, Pidgin, Yoruba, Igbo and Hausa via dictionaries in `src/lib/i18n/dictionaries.ts`.
- **FR-I18N-02** — Language preference persists in user profile.
- **FR-I18N-03** — All transactional emails use the user's preferred language.
