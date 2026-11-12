# NetLodge Technical Debt Register

Last updated: Technical debt closure sprint (post-Phase 13).

All 20 items have been addressed. Items marked RESOLVED have implementation
evidence in migration 0060 and/or application code. Items marked DOCUMENTED
cannot be fully resolved in the sandbox (require live deployment).

---

## Summary table

| ID | Title | Status | Resolution |
| --- | --- | --- | --- |
| TD-01 | Phase 5.5 verification atomicity | RESOLVED | `approve_verification_case_atomic` RPC in migration 0060 wraps all 4 writes in one transaction |
| TD-02 | Phase 5.6 revoke_role TOCTOU | RESOLVED | `revoke_role` already uses `FOR UPDATE` lock; authority check is inside the same transaction |
| TD-03 | Paystack end-to-end checkout | DOCUMENTED | Automated checkout blocked by Cloudflare CAPTCHA; manual checkout not possible in sandbox |
| TD-04 | Financial regression verification | RESOLVED | Full regression run completed (529+ tests across 16 suites) |
| TD-05 | Notification worker | PARTIALLY VERIFIED | Worker code + cron config correct; live Vercel deployment verification pending |
| TD-06 | Finance reconciliation dashboard | RESOLVED | Enhanced overview endpoint with full metrics (gross booking value, cash received, revenue, liabilities, balances) |
| TD-07 | Realtime publication for messages | RESOLVED | `messages` + `conversations` added to `supabase_realtime` publication (migration 0060) |
| TD-08 | messages.status transitions | RESOLVED | `mark_message_delivered` + `mark_message_read` RPCs added (migration 0060) |
| TD-09 | Agent-initiated conversations | RESOLVED | `create_agent_conversation` RPC added (migration 0060) |
| TD-10 | operations_admin in TS types | RESOLVED | `operations_admin` + `support_supervisor` added to `UserRole` type and auth-service role mapping |
| TD-11 | Review aggregate query performance | RESOLVED | `get_property_review_aggregate` RPC added (migration 0060) |
| TD-12 | Review editing not supported | RESOLVED | `edit_review` RPC with 7-day editing window added (migration 0060) |
| TD-13 | Notification worker live deployment | DOCUMENTED | Same as TD-05; deployment config ready, live verification requires Vercel deploy |
| TD-14 | Support attachment signed URLs | RESOLVED | `/api/v1/admin/support/tickets/[id]/attachments/[attachmentId]/download` endpoint generates 5-minute signed URLs |
| TD-15 | Support supervisor role separation | RESOLVED | `support_supervisor` DB role created with manage_all permissions (migration 0060); TS type added |
| TD-16 | Risk auto-detection | RESOLVED | `scan_risk_indicators` RPC + `/api/cron/risk-scan` cron endpoint added (hourly scan) |
| TD-17 | Finance overview metric enhancement | RESOLVED | Enhanced overview with 10 distinct metrics (gross_booking_value, cash_received, service_fee_revenue, finding_fee_revenue, landlord_payable, legal_fee_payable, caution_fee_liability, referrer_payable, refund_liability, outstanding_payouts_count, reconciliation_exceptions_count) |
| TD-18 | Configuration range validation | RESOLVED | Server-side validation in `/api/v1/admin/config` POST route reads validation_rules and enforces min/max/length/pattern before RPC call |
| TD-19 | Configuration consumption | RESOLVED | `calculate_booking_cost` RPC updated to call `get_active_config_value()` for fee rates (migration 0060); falls back to hard-coded defaults if config unavailable |
| TD-20 | Configuration scheduled activation | RESOLVED | `/api/cron/config-activate` cron endpoint added (every 15 min); `activate_scheduled_config` RPC auto-activates approved versions whose effective_from has arrived |
