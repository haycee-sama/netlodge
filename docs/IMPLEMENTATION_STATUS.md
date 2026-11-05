# NetLodge — Implementation Status

**Last updated:** 2026-11-05
**Scope:** Every major feature area, with status, evidence (file paths), remaining work, and priority.

Status legend: ✅ Completed · 🟡 In Progress · 🔒 Blocked (external) · 📋 Planned

---

## 1. Marketplace — Properties, Rooms, Bookings

### 1.1 Properties

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Property listing wizard | 6-step create-property flow with draft saving, map picker, CAC/ID/utility bill upload | ✅ | `src/app/(landlord)/landlord/properties/new/page.tsx`, `src/app/(landlord)/landlord/properties/[id]/edit/page.tsx` | None | — |
| Property detail page | Tabs: overview, rooms, facilities, rules; booking sidebar | ✅ | `src/app/(public)/properties/[slug]/page.tsx`, `src/app/(public)/properties/[slug]/property-detail-page.tsx` | None | — |
| Property images | Cloudinary signed uploads; multiple images per property | ✅ | `src/lib/cloudinary/server.ts`, `src/app/api/uploads/property-image/route.ts` | None | — |
| Property facilities | 25-facility enum (`wifi`, `power_backup`, `cctv`, etc.) | ✅ | Migration `0001_schema.sql` §C, `src/lib/supabase/property-service.ts` | None | — |
| Property rules | Per-property rules (visiting hours, smoking, pets, etc.) | ✅ | Migration `0001_schema.sql` `property_rules` table | None | — |
| Property structure lock | Prevent structural changes after verification (`property_structure_lock` migration) | ✅ | Migration `0076_property_structure_lock.sql` | None | — |
| Property counter sync | `total_floors`/`total_units` auto-updated via triggers | ✅ | Migration `0055_sync_property_counters.sql`, `refresh_property_counters` RPC | None | — |
| Submit for verification | Landlord submits property for VO review | ✅ | Migration `0057_submit_property_for_verification_rpc.sql`, `submit_property_for_verification` RPC | None | — |

### 1.2 Rooms (Rentable Units)

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Room creation | Per-floor room creation with type, bedrooms, bathrooms, facilities | ✅ | `src/app/(landlord)/landlord/rooms/new/page.tsx`, `src/app/(landlord)/landlord/properties/[id]/rooms/page.tsx` | None | — |
| Room detail page | Public room detail with booking initiator (hold + Paystack handoff) | ✅ | `src/app/(public)/rooms/[id]/page.tsx`, `src/app/(public)/rooms/[id]/room-detail-page.tsx` | None | — |
| Room media | Photos + video + panorama support | ✅ | Migration `0034_video_panorama_support.sql`, `src/app/api/uploads/room-media/route.ts` | None | — |
| Bulk pricing | Per-room price overrides + bulk edit | ✅ | `src/app/api/landlord/properties/[id]/bulk-pricing/route.ts` | None | — |
| Room comparison | Compare multiple rooms side-by-side | 🟡 | `src/app/api/rooms/compare/route.ts` | Frontend comparison page (`/search/compare`) not built | Medium |
| Additional charges | Per-room one-time fees (legal, caution deposit) | ✅ | Migration `0065_pricing_engine_one_time_fees.sql`, `additional_charges` table | None | — |

### 1.3 Bookings

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Booking creation | Atomic `create_booking` RPC with FOR UPDATE row lock on room | ✅ | Migration `0011_fix_create_booking_gen_random_bytes.sql`, `0013_fix_booking_overlap_constraint.sql`, `0027_one_active_booking.sql` | None | — |
| Booking hold | 15-min hold with `hold_expires_at`; `release_expired_holds` RPC | ✅ | `bookings.hold_expires_at`, `release_expired_holds` RPC | None | — |
| Booking confirmation | Landlord confirms after payment | ✅ | `confirm_booking` RPC | None | — |
| Booking cancellation | Configurable refund policy (cancellation windows) | ✅ | Migration `0047_cancellation_refund_policy.sql`, `cancel_booking` RPC | None | — |
| Booking modification | Date changes with landlord approval (`request_booking_modification`, `approve_booking_modification`, `reject_booking_modification`) | ✅ | Migration `0068_booking_modification_engine.sql`, `src/lib/supabase/booking-modification-service.ts` | None | — |
| Booking renewal grace | Grace period before expiry; `request_booking_renewal` RPC | ✅ | Migration `0026_booking_renewal_grace.sql` | None | — |
| Move-in / move-out | Evidence upload at move-in and move-out | ✅ | Migration `0048_saved_searches_move_inout.sql`, `src/app/api/bookings/[bookingId]/move-in-out/route.ts`, `move_in_out_records` table | Frontend uploader exists; full e2e tested at API level | Low |
| Booking status history | Append-only `booking_status_history` table | ✅ | Migration `0001_schema.sql` §E | None | — |
| Saved properties | Students save favourites | ✅ | `saved_properties` table | None | — |
| Saved searches | Save search filters for re-use | ✅ | `saved_searches` table, `src/app/api/saved-searches/route.ts`, cron at `/api/cron/saved-searches` | Digest email not yet built | Low |
| Pricing transparency | Full cost breakdown on booking detail (rent, service fee, agent fee, legal, caution) | ✅ | Migration `0085_align_fee_structure_to_official_policy.sql`, `get_booking_pricing` RPC | None | — |

---

## 2. Payments

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Paystack initialise | Server-side initialisation; amount from `booking.outstanding_kobo` | ✅ | `src/app/api/payments/initiate/route.ts`, `src/lib/paystack/server.ts:initializeTransaction` | None | — |
| Paystack verify | Server-side verify on both redirect + webhook | ✅ | `src/app/api/payments/verify/route.ts`, `verifyTransaction` | None | — |
| Webhook | HMAC-SHA512 signature verification, idempotent processing | ✅ | `src/app/api/paystack/webhook/route.ts`, `confirm_payment` RPC | None | — |
| Chargeback webhook | `process_chargeback` RPC + journal posting | ✅ | `src/app/api/paystack/chargeback-webhook/route.ts`, Migration `0038_chargeback_handling.sql` | None | — |
| Payment requery | Admin can requery Paystack from UI | ✅ | `src/app/api/admin/finance/payments/[paymentId]/requery/route.ts` | None | — |
| Refunds | `create_refund`, `review_refund`, `mark_refund_completed` | ✅ | `src/app/api/admin/finance/refunds/route.ts`, `refund_components` table | None | — |
| Payouts | Auto-scheduled on payment confirmation; two-person approval > ₦1M | ✅ | Migration `0058_confirm_payment_schedules_payout.sql`, `0069_two_person_payout_approval.sql`, `schedule_payout_for_payment`, `approve_payout`, `reject_payout` RPCs | None | — |
| Landlord bank details | Paystack Transfer Recipient creation on bank-detail save | ✅ | `src/app/(landlord)/landlord/bank-details/page.tsx`, `src/app/api/landlord/bank-details/route.ts`, `landlord_bank_accounts` table | None | — |
| Paystack live mode | Switch from `sk_test_*` to `sk_live_*` | 🔒 | `src/lib/paystack/server.ts:refundTransaction` blocks live keys | Paystack business approval | High |
| Transactions CSV export | Export finance transactions as CSV | 🟡 | `src/lib/utils/csv-export.ts` exists | Wire to admin finance pages | Medium |

---

## 3. Verification (KYC, Property Verification)

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Student KYC (Tier 1) | School ID + matric number + photo | ✅ | `src/app/(student)/student/kyc/page.tsx`, `verification_cases` table | None | — |
| Student KYC (Tier 2) | Address + guarantor + biometric (provider-integrated) | 🟡 | Migration `0035_tier2_kyc.sql`, `kyc_verifications` + `kyc_provider_responses` tables | KYC provider API account not configured | Medium |
| Landlord verification | Identity + business (CAC) + utility bill | ✅ | `src/app/(landlord)/landlord/verification/page.tsx`, `submit_property_for_verification` RPC | None | — |
| Property verification | Officer reviews evidence, approves/rejects/escalates | ✅ | `src/app/(admin)/admin/verification/[caseId]/page.tsx`, `review_verification_case` RPC | None | — |
| Room evidence | Photos + inspection reports per room | ✅ | `verification_evidence`, `inspection_records` tables | None | — |
| Officer can change status | Officer (not just super admin) can change property verification status | ✅ | Migration `0054_officer_can_change_property_verification_status.sql` | None | — |
| Verification notifications | Email + in-app notifications on submission, review, escalation | ✅ | `src/lib/supabase/admin-service.ts`, `notify()` service | None | — |
| VO evidence viewing | Signed Cloudinary URLs; inline for images, new tab for PDFs | ✅ | `src/app/(admin)/admin/verification/[caseId]/page.tsx` (ViewEvidenceButton), `src/app/api/uploads/signed-url/route.ts` | IDOR authorization gap on signed-url endpoint — add role check | High |

---

## 4. Support (Tickets, KB)

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Student ticket creation | Students open support tickets | ✅ | `src/app/api/student/support/tickets/route.ts`, `create_student_ticket` RPC | None | — |
| Student ticket reply | `reply_to_ticket` RPC | ✅ | `src/app/api/student/support/tickets/[ticketId]/reply/route.ts` | None | — |
| Ticket close | `close_student_ticket` RPC | ✅ | `src/app/api/student/support/tickets/[ticketId]/close/route.ts` | None | — |
| Admin ticket queue | Searchable, filterable, sortable queue | ✅ | `src/app/(admin)/admin/support/tickets/page.tsx` | None | — |
| Ticket attachments | Cloudinary signed uploads | ✅ | `src/app/api/support/ticket-attachment/route.ts`, `ticket_attachments` table | None | — |
| Conversations (unified inbox) | Cross-channel conversation view | ✅ | `src/app/(admin)/admin/support/conversations/page.tsx`, `conversations` + `messages` tables | None | — |
| Knowledge base | Articles, categories, search | ✅ | `src/app/(admin)/admin/support/knowledge-base/page.tsx`, `knowledge_base_articles` table, `src/app/api/admin/knowledge-base/route.ts` | None | — |
| Customer directory | Per-user view: bookings, payments, tickets | ✅ | `src/app/(admin)/admin/support/customers/[userId]/page.tsx` | Bookings panel inside customer detail not built | Medium |
| Escalations | Support ticket escalations queue | ✅ | `src/app/(admin)/admin/support/escalations/page.tsx` | None | — |

---

## 5. Finance (Commissions, Reconciliation, Disputes)

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Double-entry journal | `journal_entries` + `journal_lines`; immutable (prevent-update/delete triggers) | ✅ | Migration `0063_financial_schema_foundation.sql`, `0070_journal_posting_engine.sql`; `post_journal_for_payment`, `post_journal_for_refund`, `post_journal_for_chargeback`, `reverse_journal_entry` RPCs | None | — |
| Chart of accounts | `chart_of_accounts` table with restricted RLS | ✅ | Migration `0063`, `0082_restrict_chart_of_accounts_rls.sql` | None | — |
| Commission engine | `create_commission_for_booking`, `reverse_commission` | ✅ | Migration `0066_commission_engine.sql` | None | — |
| Agent commissions | Per-booking commission with cooling-off + threshold | ✅ | `agent_commissions` table, `/api/cron/process-agent-commissions` | None | — |
| Reconciliation | Daily cron compares local payments with Paystack verify | ✅ | `/api/cron/reconciliation`, `flag_reconciliation_discrepancy`, `resolve_reconciliation` RPCs | None | — |
| Disputes | Full state machine: open_investigation → request_evidence → resolve_student/landlord → escalate | ✅ | Migration `0036_dispute_state_machine.sql`, `transition_dispute` RPC, `src/app/(admin)/admin/finance/disputes/[disputeId]/page.tsx` | None | — |
| Dispute evidence | Student + landlord can submit evidence | ✅ | `dispute_evidence` table | None | — |
| Audit trail integrity | Audit logs immutable; integrity repair migration | ✅ | Migration `0067_audit_trail_integrity_repair.sql` | None | — |
| Refund accounting | Refund components split (principal, fee, commission reversal) | ✅ | `refund_components` table | None | — |
| Fee configuration | 6 official fees aligned to policy (migration 0085) | ✅ | Migration `0085_align_fee_structure_to_official_policy.sql` | Edit UI not wired | High |
| Fee editing UI | Super admin edits fees via `submit_setting_change` + `approve_setting_change` | 🟡 | RPCs exist (migration `0037`); `/admin/finance/settings` is read-only | Add edit dialog | High |
| Bank account management | Landlord + agent + user bank accounts; verification via Paystack resolve | ✅ | Migrations `0071_agent_bank_accounts_payout_hardening.sql`, `0079_finance_admin_bank_account_access.sql`, `0083_user_bank_accounts.sql` | None | — |
| Custom report builder | Saved reports with CSV export | 📋 | Not started | Build `saved_reports` table + UI | Low |

---

## 6. Referral System

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Universal referral codes | Every user gets `NL-XXXXXXXX` on signup | ✅ | Migration `0081_referral_system_all_users.sql`, `handle_new_user` trigger | None | — |
| Referral click tracking | Anonymous `/api/referral/click` endpoint | ✅ | `src/app/api/referral/click/route.ts`, `referral_clicks` table | None | — |
| Referral attribution | Secure attribution with eligibility checks | ✅ | Migration `0021_referral_tracking.sql` + `8ded395` commit | None | — |
| Agent commission earnings | Only users with `agent` role earn commission | ✅ | `create_commission_for_booking` RPC checks role | None | — |
| Referral payouts | Via agent bank accounts + threshold + cooling-off | ✅ | `/api/cron/process-agent-commissions`, `agent_bank_accounts` table | None | — |
| Referral dashboard | Per-user referral metrics | ✅ | `src/app/(student)/student/referrals/page.tsx`, `src/app/(landlord)/landlord/referrals/page.tsx`, `src/app/(agent)/agent/referrals/page.tsx`, `src/components/shared/referrals-content.tsx` | None | — |

---

## 7. Notifications (Email, SMS, Push)

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Centralised `notify()` service | Single entry point; preference-aware; non-blocking | ✅ | `src/lib/notifications/notify.ts` | None | — |
| In-app notifications | `create_notification` RPC with 24h dedup | ✅ | `notifications` table, `create_notification` RPC | None | — |
| Notification bell (realtime) | Realtime bell with unread count | ✅ | `src/components/shared/notification-bell.tsx` | None | — |
| Email | Resend; 6+ templates | ✅ | `src/lib/notifications/email.ts`, `src/lib/notifications/email-templates.ts` | Email template i18n (ig, yo, ha) | Low |
| SMS (Termii) | 8 categories; SMS log + admin viewer | 🟡 | `src/lib/notifications/sms.ts`, `sms_categories.ts`, `sms_log` table, `src/app/(admin)/admin/sms-log/page.tsx` | Termii account not provisioned | Medium |
| Web push | VAPID + `push_subscriptions` | 🟡 | `src/lib/notifications/push.ts`, `push_subscriptions` table, `src/app/api/notifications/push/subscribe/route.ts` | VAPID keys not generated | Low |
| Notification preferences | Per-user channel preferences | ✅ | `notification_preferences` table | None | — |
| Trigger coverage | 11 trigger points: booking, payment, refund, dispute, ticket, review, payout, payment fail, delegation, verification, security alert | ✅ | See `docs/archive/NETLODGE_NOTIFICATION_MATRIX.md` | None | — |

---

## 8. Security (Auth, RLS, Fraud Detection)

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Supabase Auth + cookie sessions | SSR-compatible, refreshed in middleware | ✅ | `src/proxy.ts`, `src/lib/supabase/server.ts` | None | — |
| Google OAuth (PKCE) | Server-side callback handler | ✅ | `src/app/(auth)/auth/callback/route.ts` | Credentials misconfigured in Supabase Auth | Medium |
| Password policy | Enforced by Supabase Auth (min 8 chars, mixed case, number) | ✅ | Supabase Auth settings | None | — |
| Brute-force lockout (R1) | ≥5 failures in 10 min → 15-min lock + email | ✅ | `src/lib/security/login-rules.ts:ruleR1BruteForce`, `login_events` + `login_alerts` tables | None | — |
| Distributed failure (R2) | ≥3 failures in 24h from 3+ countries | ✅ | `src/lib/security/login-rules.ts:ruleR2DistributedFailure` | None | — |
| New-country alert (R3) | Successful login from new country | ✅ | `src/lib/security/login-rules.ts:ruleR3NewCountry` | None | — |
| Impossible travel (R4) | 2 logins <2h apart, >5000km | ✅ | `src/lib/security/login-rules.ts:ruleR4ImpossibleTravel` | None | — |
| Fraud rules (5) | velocity_holds, amount_anomaly, repeated_chargebacks, identity_mismatch, shared_device | ✅ | `src/lib/security/fraud-rules.ts`, `fraud_signals` table | None | — |
| RLS on all tables | 76+ application tables with RLS enabled | ✅ | Migration `0003_rls_policies.sql` + per-migration policies | None | — |
| SECURITY DEFINER functions | All RPCs use `security definer set search_path = public` | ✅ | All migrations | None | — |
| MFA for admin roles | Supabase Auth MFA enrollment flow | 📋 | Not started | Build enrollment + enforcement UI | Medium |
| `securityCheck` on all routes | Rate limiting + CSRF origin validation | ✅ | `src/lib/security/api-security.ts`, applied across all 122 API routes | None | — |
| Timing-safe comparison | For CRON_SECRET + webhook signature | ✅ | `src/lib/security/timing-safe.ts` | None | — |

---

## 9. NDPA Compliance

| Feature | Description | Status | Evidence | Remaining | Priority |
|---|---|---|---|---|---|
| Consent registry | `consent_records` table; `grant_consent`, `withdraw_consent` RPCs | ✅ | Migration `0039_ndpa_consent_registry.sql`, `src/lib/supabase/ndpa-service.ts`, `src/app/api/account/consent/route.ts` | None | — |
| DSAR workflow | `dsar_requests` table; `submit_dsar`, `start_dsar_processing`, `fulfill_dsar`, `reject_dsar` RPCs | ✅ | Migration `0040_dsar_workflow.sql`, `src/app/(admin)/admin/dsar/page.tsx`, `src/app/(admin)/admin/dsar/[id]/page.tsx` | None | — |
| Account deletion (right to erasure) | 14-day cooling-off + active-booking check + PII anonymisation | ✅ | Migration `0041_account_deletion.sql`, `request_account_deletion`, `cancel_account_deletion`, `process_account_deletion` RPCs, `/api/cron/process-deletions` | None | — |
| Retention policy | File retention columns + retention cron | ✅ | Migration `0084_file_retention_columns.sql`, `/api/cron/retention` | None | — |
| Privacy policy / Terms | Public legal pages | ✅ | `src/app/(public)/privacy/page.tsx`, `src/app/(public)/terms/page.tsx`, `src/app/(public)/cookies/page.tsx` | Legal review by Nigerian lawyer | High |

---

## 10. Admin Dashboards (8 Roles)

### 10.1 Verification Officer (`/admin/verification/*`)

| Feature | Status | Evidence |
|---|---|---|
| Dashboard with pending/assigned/overdue/escalated counts | ✅ | `src/app/(admin)/admin/verification/page.tsx` |
| Review queue (searchable, filterable, sortable, paginated) | ✅ | `src/app/(admin)/admin/verification/queue/page.tsx` |
| Student KYC / Landlord / Property / Room evidence filtered queues | ✅ | `src/app/(admin)/admin/verification/{students,landlords,properties,rooms}/page.tsx` |
| Case detail with Approve/Reject/Request-info/Escalate/Internal-note | ✅ | `src/app/(admin)/admin/verification/[caseId]/page.tsx` |
| Escalations, Decision history, Notifications, Profile, Settings | ✅ | `src/app/(admin)/admin/verification/{escalations,history,notifications,profile,settings}/page.tsx` |

### 10.2 Support Staff (`/admin/support/*`)

| Feature | Status | Evidence |
|---|---|---|
| Dashboard with open/unassigned/urgent/overdue counts + avg response time | ✅ | `src/app/(admin)/admin/support/page.tsx` |
| Ticket queue | ✅ | `src/app/(admin)/admin/support/tickets/page.tsx` |
| Ticket detail with staff reply, internal notes, assign, escalate, status changes | ✅ | `src/app/(admin)/admin/support/tickets/[ticketId]/page.tsx` |
| Customer directory + detail | ✅ | `src/app/(admin)/admin/support/customers/page.tsx`, `src/app/(admin)/admin/support/customers/[userId]/page.tsx` |
| Conversations (unified inbox), Escalations, Knowledge base, Reports | ✅ | Respective pages under `/admin/support/` |

### 10.3 Finance Admin (`/admin/finance/*`)

| Feature | Status | Evidence |
|---|---|---|
| Dashboard with gross volume, platform revenue, pending/settled payouts, refund totals, success rate | ✅ | `src/app/(admin)/admin/finance/page.tsx`, `get_finance_dashboard_metrics` RPC |
| Payments list + requery | ✅ | `src/app/(admin)/admin/finance/payments/page.tsx` |
| Refunds (approve/reject) | ✅ | `src/app/(admin)/admin/finance/refunds/page.tsx`, `src/app/(admin)/admin/finance/refunds/[refundId]/page.tsx` |
| Payouts list + detail (approve/reject/reverse) | ✅ | `src/app/(admin)/admin/finance/payouts/page.tsx`, `src/app/(admin)/admin/finance/payouts/[payoutId]/page.tsx` |
| Commissions | ✅ | `src/app/(admin)/admin/finance/commissions/page.tsx`, `src/app/(admin)/admin/finance/commissions/list/page.tsx` |
| Reconciliation (run + resolve) | ✅ | `src/app/(admin)/admin/finance/reconciliation/page.tsx` |
| Disputes (resolve) | ✅ | `src/app/(admin)/admin/finance/disputes/page.tsx`, `src/app/(admin)/admin/finance/disputes/[disputeId]/page.tsx` |
| Reports + Fee reports | ✅ | `src/app/(admin)/admin/finance/reports/page.tsx`, `src/app/(admin)/admin/finance/reports/fees/page.tsx` |
| Audit trail (immutable) | ✅ | `src/app/(admin)/admin/finance/audit/page.tsx` |
| Accounting (journal entries + lines) | ✅ | `src/app/(admin)/admin/finance/accounting/page.tsx` |
| Bank accounts | ✅ | `src/app/(admin)/admin/finance/bank-accounts/page.tsx` |
| Booking modifications approval | ✅ | `src/app/(admin)/admin/finance/modifications/page.tsx` |
| Fee settings (read-only currently) | 🟡 | `src/app/(admin)/admin/finance/settings/page.tsx` | Edit UI needed | High |

### 10.4 Super Admin (`/admin/*`)

| Feature | Status | Evidence |
|---|---|---|
| Platform overview with metrics | ✅ | `src/app/(admin)/admin/page.tsx`, `platform_metrics` RPC |
| Users list + detail (role change, suspend/reactivate, last-super-admin guard) | ✅ | `src/app/(admin)/admin/users/page.tsx`, `src/app/(admin)/admin/users/[userId]/page.tsx`, `set_user_role`, `set_user_active_status` RPCs |
| Roles & permissions matrix | ✅ | `src/app/(admin)/admin/roles/page.tsx`, `src/app/(admin)/admin/permissions/page.tsx` |
| Staff management | ✅ | `src/app/(admin)/admin/staff/page.tsx` |
| Properties / Rooms / Bookings oversight (read-only) | ✅ | `src/app/(admin)/admin/{properties,rooms,bookings}/page.tsx` |
| Universities, Locations, Facilities | ✅ | `src/app/(admin)/admin/{universities,locations,facilities}/page.tsx` |
| Commissions configuration | ✅ | `src/app/(admin)/admin/finance/commissions/page.tsx` |
| Announcements (create/publish) | ✅ | `src/app/(admin)/admin/announcements/page.tsx` |
| Reports + funnel + landlord performance | ✅ | `src/app/(admin)/admin/reports/page.tsx`, `src/app/(admin)/admin/reports/funnel/page.tsx`, `src/app/(admin)/admin/reports/landlords/page.tsx` |
| Audit logs (immutable) | ✅ | `src/app/(admin)/admin/finance/audit/page.tsx`, `src/app/api/admin/audit-logs/route.ts` |
| Security center (fraud signals, login alerts, login events) | ✅ | `src/app/(admin)/admin/security/page.tsx`, `src/app/(admin)/admin/security/{fraud,login-alerts,login-events}/page.tsx` |
| Integrations (enable/disable) | ✅ | `src/app/(admin)/admin/integrations/page.tsx` |
| System health | ✅ | `src/app/(admin)/admin/system-health/page.tsx`, `/api/health` |
| Platform settings + changes workflow | ✅ | `src/app/(admin)/admin/settings/page.tsx`, `submit_setting_change` + `approve_setting_change` + `reject_setting_change` RPCs |
| DSAR oversight | ✅ | `src/app/(admin)/admin/dsar/page.tsx`, `src/app/(admin)/admin/dsar/[id]/page.tsx` |
| Verifications cross-link | ✅ | `src/app/(admin)/admin/verifications/page.tsx` |
| SMS log viewer | ✅ | `src/app/(admin)/admin/sms-log/page.tsx` |
| Testimonials review | ✅ | `src/app/(admin)/admin/testimonials/page.tsx`, `review_testimonial` RPC |
| Sidebar hierarchy + analytics group | 🟡 | `src/components/shared/role-shell.tsx`, super admin sidebar implemented | Repetitive labels + cross-role switching fix needed | High |
| Platform-wide escalations page | 📋 | Not built | Aggregate verification + support + dispute + fraud + login-alert escalations | Medium |
| Override verification decision (force-approve after VO) | 📋 | Not built | Super admin override UI | Medium |

---

## Summary

| Status | Count |
|---|---|
| ✅ Completed | ~75 |
| 🟡 In Progress | 6 |
| 🔒 Blocked (external) | 4 (Paystack live, Google OAuth, Termii, VAPID, KYC provider) |
| 📋 Planned | 5 |

**High-priority remaining work:** Super admin sidebar fixes, fee editing UI, signed-url IDOR role check, migration integrity test on fresh DB, legal review of Terms/Privacy.
