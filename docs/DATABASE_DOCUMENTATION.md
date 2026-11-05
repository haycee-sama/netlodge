# NetLodge — Database Documentation

**Engine:** PostgreSQL 17 via Supabase
**Test project:** `mmepornkpjfuvsmbzrlg`
**Production project:** `psmjjypiulliudepiurx`
**Schema namespace:** `public` (with `netlodge_internal` for the `_migrations` tracker)
**Connection string:** Supabase pooler, transaction mode, port 6543

---

## 1. Overview

The NetLodge database is the source of truth for every business entity: users and their roles, properties and rentable units, bookings and payments, verification cases, support tickets, financial ledger, journal entries, notifications, security telemetry, and NDPA compliance records.

- **77 application tables** in the `public` schema (excluding the `netlodge_internal._migrations` tracker).
- **95 SECURITY DEFINER RPCs** — all functions are `security definer set search_path = public` to prevent search_path injection.
- **Row-Level Security enabled on every application table.** No table is anonymously readable except where explicitly intended (universities, neighbourhoods, verified properties via the `public_properties` view).
- **244+ RLS policies** across all migrations.
- **87 idempotent migrations** tracked in `netlodge_internal._migrations`.
- Money is stored as **integer kobo** (1 NGN = 100 kobo) in all `*_kobo` columns.

## 2. Key Tables by Domain

### 2.1 Profiles & Roles

| Table | Purpose | Key columns |
|---|---|---|
| `profiles` | User profile; references `auth.users(id)` | `id`, `email`, `first_name`, `last_name`, `phone`, `status`, `profile_completed`, `referral_code`, `login_locked_until` |
| `user_roles` | Multiple roles per user | `user_id`, `role` (enum), `assigned_by`, `assigned_at`, `reason` |
| `student_profiles` | Student extension | `user_id`, `university_id`, `matric_number`, `level`, `department`, `emergency_contact_*` |
| `landlord_profiles` | Landlord extension | `user_id`, `display_name`, `business_name`, `rc_number`, `can_publish` |
| `manager_profiles` | Manager extension | `user_id`, `employer_user_id`, `display_name`, `active` |
| `manager_permissions` | 5-granular-permission enum | `manage_inventory`, `manage_bookings`, `manage_availability`, `record_inspections`, `view_assigned_finances` |
| `agent_profiles` | Agent extension | `user_id`, `agency_name`, `display_name`, `referral_code`, `active` |
| `user_bank_accounts` | Universal bank accounts (all roles) | `user_id`, `bank_code`, `account_number`, `account_name`, `recipient_code`, `verified` |

### 2.2 Marketplace

| Table | Purpose |
|---|---|
| `universities` | University directory (slug, name, city, state, lat/lng, logo) |
| `neighbourhoods` | Neighbourhood directory scoped to universities |
| `properties` | Property listings (slug, landlord_id, type, status, verification_status, geo, total_floors, total_units, public_address_line, private_address_line) |
| `property_assignments` | Manager-to-property assignments |
| `property_images` | Cloudinary paths |
| `property_facilities` | 25-facility enum per property |
| `property_rules` | Per-property rules |
| `floors` | Floor organisation within properties |
| `rentable_units` | The bookable entity (room/self-contain/bed-space/apartment) |
| `unit_facilities` | Per-unit facilities |
| `unit_images` | Per-unit images (photo + video + panorama) |
| `additional_charges` | Per-unit one-time fees (legal fee, caution deposit) |
| `bookings` | Booking records (status, hold_expires_at, check_in, check_out, pricing snapshot) |
| `booking_status_history` | Append-only status transitions |
| `booking_modifications` | Date-change requests with approval workflow |
| `saved_properties` | Student favourites |
| `saved_searches` | Saved search filters |
| `reviews` | Property reviews + landlord responses |
| `move_in_out_records` | Move-in/out evidence |
| `maintenance_requests` | Per-booking maintenance tickets |

### 2.3 Financial

| Table | Purpose |
|---|---|
| `payments` | Payment records (reference, amount_kobo, currency, gateway_reference, status, confirmed_by_backend, confirmed_at) |
| `refunds` | Refund records with reviewer + completed_at |
| `refund_components` | Per-refund component split (principal, fee, commission reversal) |
| `payouts` | Landlord payouts with status, transfer_reference, two-person approval |
| `payout_approvals` | Approval history for two-person rule (> ₦1M) |
| `reconciliation_records` | Discrepancies flagged by reconciliation cron |
| `ledger_entries` | Append-only ledger (prevent-update/delete triggers); unique on `(entry_type, reference)` |
| `disputes` | Dispute cases with state machine |
| `dispute_transitions` | Append-only dispute state history (prevent-update/delete) |
| `dispute_evidence` | Student + landlord evidence submissions |
| `agent_commissions` | Per-booking agent commission with cooling-off + threshold + status |
| `agent_bank_accounts` | Legacy agent bank accounts (now superseded by `user_bank_accounts`) |
| `landlord_bank_accounts` | Legacy landlord bank accounts (now superseded by `user_bank_accounts`) |
| `student_property_fees_paid` | Track one-time fees paid per student per property |
| `chart_of_accounts` | Double-entry chart of accounts (restricted RLS) |
| `journal_entries` | Double-entry journal header (status: draft/posted/reversed) |
| `journal_lines` | Per-entry debit/credit lines (prevent-update/delete for posted entries) |
| `platform_settings` | Key-value platform configuration (fees, delays, thresholds) |
| `platform_settings_changes` | Two-person approval workflow for settings changes |
| `testimonials` | Public testimonials (reviewed by super admin) |

### 2.4 Verification

| Table | Purpose |
|---|---|
| `verification_cases` | KYC, landlord, property, room evidence cases |
| `verification_evidence` | Per-case evidence (Cloudinary paths) |
| `inspection_records` | Officer inspection reports |
| `internal_notes` | Officer-only notes on cases |
| `kyc_verifications` | Tier-2 KYC records (provider-integrated) |
| `kyc_provider_responses` | Raw provider API responses |

### 2.5 Support

| Table | Purpose |
|---|---|
| `support_tickets` | Student support tickets |
| `ticket_messages` | Ticket conversation messages |
| `ticket_attachments` | Cloudinary attachments |
| `conversations` | Unified inbox conversation grouping |
| `messages` | Per-conversation messages |
| `knowledge_base_articles` | KB articles |

### 2.6 Security

| Table | Purpose |
|---|---|
| `login_events` | Every login attempt (success/failure, IP, country, user_agent) |
| `login_alerts` | Alerts from rules R1–R4 (brute force, distributed, new country, impossible travel) |
| `fraud_signals` | Signals from 5 fraud rules + 2 anomaly rules |
| `audit_logs` | Append-only audit trail (prevent-update/delete triggers) |

### 2.7 Notifications

| Table | Purpose |
|---|---|
| `notifications` | In-app notifications (deduped on `(user_id, type, title, href)` within 24h) |
| `notification_preferences` | Per-user channel preferences (email_enabled, sms_enabled, push_enabled, urgent_alerts) |
| `push_subscriptions` | Web push subscription endpoints |
| `sms_log` | Outbound SMS log with provider response |
| `system_announcements` | Platform-wide announcements |
| `analytics_events` | Funnel + custom events |

### 2.8 NDPA & System

| Table | Purpose |
|---|---|
| `consent_records` | Per-user consent per type (data_processing, marketing, analytics, third_party_sharing) |
| `dsar_requests` | Data Subject Access Requests (access, export, rectification, erasure, objection) |
| `account_deletion_requests` | 14-day cooling-off account deletion workflow |
| `integration_health` | External integration status (Paystack, Cloudinary, etc.) |
| `referrals` | Referral attribution (referrer_id, referee_id, status) |
| `referral_clicks` | Anonymous click tracking before signup |

## 3. RLS Policy Summary

**RLS is enabled on every application table.** No exceptions. Policy patterns:

| Pattern | Example |
|---|---|
| Owner-only read/write | `profiles`, `student_profiles`, `landlord_profiles`, `consent_records`, `dsar_requests`, `user_bank_accounts` |
| Owner or admin read | `bookings`, `payments`, `notifications`, `support_tickets` |
| Public read (anon) | `universities`, `neighbourhoods`, verified `properties` via `public_properties` view |
| Role-restricted read | `audit_logs` (admin only), `journal_entries` (finance only), `verification_cases` (officer/super_admin) |
| Two-person workflow | `payout_approvals`, `platform_settings_changes` |
| Service-role bypass | `SUPABASE_SECRET_KEY` (service_role) bypasses RLS; used only in `createAdminClient()` |

Helper functions used in policies:

- `has_role(role)` — checks if `auth.uid()` has the specified role
- `is_admin()` — true if user is super_admin, finance_admin, support_staff, or verification_officer
- `property_owned_by(property_id)` — landlord ownership check
- `property_is_verified(property_id)` — verification status check
- `can_read_property(property_id)` — combined visibility check
- `can_access_property(property_id)` — manager assignment check
- `has_kyc_tier(user_id, tier)` — KYC tier check
- `guard_property_sensitive_columns()` — trigger to redact private_address_line for non-owners

## 4. Migration System

- **Location:** `supabase/migrations/`
- **Count:** 87 SQL files numbered `0001` through `0085` (plus a few lettered suffixes like `0010b`, `0061b`)
- **Tracker:** `netlodge_internal._migrations` table records applied migrations
- **Idempotency:** Every migration uses `create table if not exists`, `do $$ ... exception when duplicate_object then null end $$` for enums, `create or replace function`, `on conflict do nothing`
- **PostgREST cache refresh:** Most migrations end with `NOTIFY pgrst, 'reload schema';` to refresh the schema cache
- **Order:** Strict numeric ordering; some migrations explicitly depend on prior ones (e.g., `0003` depends on `0001` + `0002`)
- **Runner:** `scripts/apply-migrations.ts` — splits SQL respecting `$$` blocks, reports per-statement failures, continues on error, idempotent
- **Bootstrap:** `scripts/bootstrap-supabase.ts` — applies all migrations + creates 6 test accounts + verifies
- **Parity check:** `scripts/check-migration-parity.ts` — compares local files against `_migrations` table

### Key migrations

| Migration | Purpose |
|---|---|
| `0001_schema.sql` | Full initial schema (43 tables, enums, constraints, indexes) |
| `0002_functions_and_triggers.sql` | Initial RPCs + triggers |
| `0003_rls_policies.sql` | RLS on every table + initial policies |
| `0011_fix_create_booking_gen_random_bytes.sql` | Fix booking reference generation |
| `0013_fix_booking_overlap_constraint.sql` | Partial unique index `uq_bookings_one_active_per_unit` |
| `0017_security_hardening.sql` | Password + lockout hardening |
| `0019_booking_price_integrity.sql` | Pricing snapshot on booking |
| `0021_referral_tracking.sql` | Referrals + clicks tables |
| `0033_fix_all_rls_policies.sql` | RLS policy fixes (known problematic) |
| `0035_tier2_kyc.sql` | Tier-2 KYC schema |
| `0036_dispute_state_machine.sql` | Dispute state machine + transitions |
| `0037_platform_settings_changes.sql` | Two-person settings changes workflow |
| `0038_chargeback_handling.sql` | Chargeback webhook + `process_chargeback` RPC |
| `0039_ndpa_consent_registry.sql` | Consent registry |
| `0040_dsar_workflow.sql` | DSAR workflow |
| `0041_account_deletion.sql` | Account deletion with cooling-off |
| `0049_login_events_fraud_signals.sql` | Login events + fraud signals tables |
| `0063_financial_schema_foundation.sql` | Journal entries, chart of accounts, agent commissions |
| `0066_commission_engine.sql` | Commission engine RPCs |
| `0068_booking_modification_engine.sql` | Booking modification workflow |
| `0069_two_person_payout_approval.sql` | Two-person payout approval |
| `0070_journal_posting_engine.sql` | Double-entry journal posting |
| `0076_property_structure_lock.sql` | Prevent structural changes post-verification |
| `0081_referral_system_all_users.sql` | Universal referral codes |
| `0082_restrict_chart_of_accounts_rls.sql` | Tighten chart of accounts RLS |
| `0083_user_bank_accounts.sql` | Universal bank accounts table |
| `0084_file_retention_columns.sql` | File retention policy columns |
| `0085_align_fee_structure_to_official_policy.sql` | Consolidate to 6 official fees |

## 5. Key RPCs

### Booking & Pricing

- `create_booking(rentable_unit_id, check_in, check_out, ...)` — atomic creation with FOR UPDATE row lock
- `confirm_booking(booking_id)` — landlord confirmation
- `cancel_booking(booking_id, reason)` — configurable refund policy
- `request_booking_modification` / `approve_booking_modification` / `reject_booking_modification`
- `request_booking_renewal(booking_id)`
- `get_booking_pricing(booking_id)` — server-authoritative pricing computation
- `release_expired_holds()` — sweep expired holds
- `try_booking_lock(rentable_unit_id)` — advisory lock alternative

### Payments

- `confirm_payment(payment_id)` — idempotent, atomic, locks FOR UPDATE
- `create_refund(payment_id, amount_kobo, reason)`
- `review_refund(refund_id, decision, notes)`
- `mark_refund_completed(refund_id)` + `mark_refund_completed_webhook(refund_id)`
- `schedule_payout_for_payment(payment_id)` + `schedule_payout_after_confirm(booking_id)`
- `approve_payout(payout_id)` / `reject_payout(payout_id)` / `mark_payout_transfer_succeeded` / `mark_payout_transfer_failed`
- `process_chargeback(payment_id, ...)` — webhook-driven
- `run_reconciliation()` / `flag_reconciliation_discrepancy(...)` / `resolve_reconciliation(record_id, ...)`

### Finance

- `post_journal_for_payment(payment_id)` / `post_journal_for_refund(refund_id)` / `post_journal_for_chargeback(payment_id)`
- `reverse_journal_entry(entry_id)`
- `verify_journal_balance()` — periodic integrity check
- `create_commission_for_booking(booking_id)` / `reverse_commission(commission_id)`
- `get_finance_dashboard_metrics()` / `get_all_payouts_summary()` / `get_payout_details(payout_id)` / `get_payout_approval_status(payout_id)`

### Verification

- `submit_property_for_verification(property_id)`
- `review_verification_case(case_id, decision, notes)` — approve/reject/request_info/escalate
- `record_kyc_response(user_id, ...)` — Tier-2 KYC provider response

### Support

- `create_student_ticket(subject, body)` / `reply_to_ticket(ticket_id, body)` / `close_student_ticket(ticket_id)`
- `update_support_ticket(ticket_id, ...)`

### NDPA

- `grant_consent(user_id, type)` / `withdraw_consent(user_id, type, reason)`
- `submit_dsar(user_id, type, description)` / `start_dsar_processing(id)` / `fulfill_dsar(id, ...)` / `reject_dsar(id, reason)`
- `request_account_deletion(user_id, reason)` / `cancel_account_deletion(id)` / `process_account_deletion(id)`

### Notifications & System

- `create_notification(user_id, type, title, body, href)` — 24h dedup
- `record_audit(entity, action, ...)` — append-only audit log
- `set_user_role(user_id, role, reason)` / `set_user_active_status(user_id, status, reason)`
- `submit_setting_change(key, value)` / `approve_setting_change(change_id)` / `reject_setting_change(change_id, reason)`
- `transition_dispute(dispute_id, new_status, ...)`
- `review_testimonial(testimonial_id, decision)`
- `platform_metrics()` — super admin dashboard metrics
- `refresh_property_counters(property_id)` — sync total_floors/total_units
