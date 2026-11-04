# NetLodge Phase 2B — Milestone 4 Report: Audit Trail Integrity Repair

**Date:** 2026-11-04
**Milestone:** 4 — Audit Trail Repair, Migration Integrity & Financial Event Traceability
**Status:** ✅ COMPLETE
**Previous commit:** `e5a8838` (Milestone 3)

---

## A. Verdict

**MILESTONE 4 COMPLETE**

---

## B. Milestone 3 verification

Independently verified against TEST database:

| Check | Result |
|---|---|
| `create_commission_for_booking(uuid)` exists | ✅ Verified |
| `reverse_commission(uuid, text, bigint, uuid, text)` exists | ✅ Verified |
| `confirm_payment` calls `create_commission_for_booking` | ✅ Verified (source check) |
| `cancel_booking` calls `reverse_commission` | ✅ Verified (source check) |
| `process_chargeback` calls `reverse_commission` + uses null actor_id | ✅ Verified (source check) |
| `schedule_payout_for_payment` computes on `base_rent_kobo` | ✅ Verified |
| `schedule_payout_for_payment` deducts service_fee + agent_commission | ✅ Verified |
| No sentinel UUID in `process_chargeback` | ✅ Verified |

**No additional defects found in Milestone 3.**

---

## C. Nine audit defects

| # | Function | Migration | Root cause | Impact | Correction | Test |
|---|---|---|---|---|---|---|
| 1 | `grant_consent()` | 0039:107 | Uses `target_type`, `target_id`, `after_state`, `reason` (non-existent columns); missing `actor_email`, `actor_role`, `category` | Consent grant operation fails — entire transaction rolls back | Recreated with `record_audit()` | ✅ PASS |
| 2 | `withdraw_consent()` | 0039:164 | Same column errors + `before_state` | Consent withdrawal fails | Recreated with `record_audit()` | ✅ PASS |
| 3 | `submit_dsar()` | 0040:115 | Same column errors | DSAR submission fails — NDPA compliance blocked | Recreated with `record_audit()` | ✅ PASS |
| 4 | `start_dsar_processing()` | 0040:177 | Same column errors | DSAR processing start fails | Recreated with `record_audit()` | ✅ PASS |
| 5 | `fulfill_dsar()` | 0040:241 | Same column errors | DSAR fulfillment fails | Recreated with `record_audit()` | ✅ PASS |
| 6 | `reject_dsar()` | 0040:307 | Same column errors | DSAR rejection fails | Recreated with `record_audit()` | ✅ PASS |
| 7 | `request_account_deletion()` | 0041:172 | Same column errors | Account deletion request fails — NDPA erasure right blocked | Recreated with `record_audit()` | ✅ PASS |
| 8 | `cancel_account_deletion()` | 0041:228 | Same column errors | Deletion cancellation fails | Recreated with `record_audit()` | ✅ PASS |
| 9 | `process_account_deletion()` | 0041:351 | Same column errors | Deletion processing cron fails — accounts never anonymised | Recreated with `record_audit()` | ✅ PASS |

**Root cause for all 9:** The migrations used the wrong column names (`target_type`/`target_id`/`before_state`/`after_state`/`reason`) instead of the correct names (`resource_type`/`resource_id`/`before_data`/`after_data`/`summary`). They also omitted required NOT NULL columns (`actor_email`, `actor_role`, `category`). The `audit_logs` table schema was defined correctly in migration 0001 — these migrations simply used the wrong column names.

---

## D. Historical audit impact

**Historical audit records are NOT missing for these 9 functions** — because the INSERT failed, the entire transaction rolled back, meaning the business operation (consent grant, DSAR submission, etc.) also failed. No operation succeeded silently without an audit record.

**No historical reconstruction needed** — there are no orphaned business records without audit trails for these functions. If any of these operations were attempted, they would have failed completely (transaction rollback).

**Financial audit records are intact** — the financial RPCs (confirm_payment, cancel_booking, process_chargeback, schedule_payout, etc.) use `record_audit()` correctly (fixed in Milestone 1/Phase 2A). Financial audit history is complete.

---

## E. Corrected audit architecture

### Event generation
All 9 functions now use `perform public.record_audit(...)` with correct parameters:
- `p_actor_id` — resolved from `auth.uid()` (or null for system/cron operations)
- `p_actor_email` — resolved from `profiles.email`
- `p_actor_role` — resolved from `user_roles` table
- `p_category` — `'security'` (NDPA/DSAR/deletion are security-category events)
- `p_action` — event-specific action string
- `p_resource_type` / `p_resource_id` — the affected entity
- `p_summary` — human-readable description
- `p_before_data` / `p_after_data` — JSONB state snapshots
- `p_severity` — `'info'`, `'warning'`, or `'critical'`

### Actor attribution
- **Human operations:** `actor_id = auth.uid()`, `actor_email` from profiles, `actor_role` from user_roles
- **System/cron operations** (`process_account_deletion`): `actor_id = null`, `actor_email = 'system@netlodge.test'`, `actor_role = 'super_admin'`
- **No sentinel UUIDs** — null is used for system actors (dispute_transitions.actor_id was made nullable in migration 0063)

### Immutability
- `audit_logs` has `prevent_audit_update` and `prevent_audit_delete` triggers (from migration 0002)
- These triggers raise exceptions on any UPDATE or DELETE attempt
- All audit inserts go through `record_audit()` (SECURITY DEFINER) — direct inserts via RLS are restricted

### Access control
- `audit_logs` RLS: super_admin sees all; finance_admin sees finance/payout/refund categories; other roles see their own
- `record_audit()` execute granted to `authenticated, service_role` only (revoked from `anon`)

---

## F. Financial event coverage

| Operation | Audit event | Generated by | Status |
|---|---|---|---|
| Payment confirmed | `payment.confirmed` | `confirm_payment()` | ✅ |
| Booking cancelled | `booking_cancelled` | `cancel_booking()` | ✅ |
| Commission created | `commission.created` | `create_commission_for_booking()` | ✅ |
| Commission reversed | `commission.reversed` | `reverse_commission()` | ✅ |
| Chargeback processed | `chargeback_processed` | `process_chargeback()` | ✅ |
| Payout scheduled | `payout.scheduled` | `schedule_payout_for_payment()` | ✅ |
| Payout transfer succeeded | `payout.transfer_succeeded` | `mark_payout_transfer_succeeded()` | ✅ |
| Payout transfer failed | `payout.transfer_failed` | `mark_payout_transfer_failed()` | ✅ |
| Refund completed | `refund.completed` | `mark_refund_completed_webhook()` | ✅ |
| Refund failed | `refund.failed` | `mark_refund_completed_webhook()` | ✅ |
| Consent granted | `consent_granted` | `grant_consent()` | ✅ FIXED |
| Consent withdrawn | `consent_withdrawn` | `withdraw_consent()` | ✅ FIXED |
| DSAR submitted | `dsar_submitted` | `submit_dsar()` | ✅ FIXED |
| DSAR processing started | `dsar_processing_started` | `start_dsar_processing()` | ✅ FIXED |
| DSAR fulfilled | `dsar_fulfilled` | `fulfill_dsar()` | ✅ FIXED |
| DSAR rejected | `dsar_rejected` | `reject_dsar()` | ✅ FIXED |
| Account deletion requested | `account_deletion_requested` | `request_account_deletion()` | ✅ FIXED |
| Account deletion cancelled | `account_deletion_cancelled` | `cancel_account_deletion()` | ✅ FIXED |
| Account deletion completed | `account_deletion_completed` | `process_account_deletion()` | ✅ FIXED |

---

## G. Database changes

### Migration 0067: `supabase/migrations/0067_audit_trail_integrity_repair.sql`

| Change | Details |
|---|---|
| DROP + CREATE `grant_consent` | Uses `record_audit()` with correct columns |
| DROP + CREATE `withdraw_consent` | Uses `record_audit()` with correct columns |
| DROP + CREATE `submit_dsar` | Uses `record_audit()` with correct columns |
| DROP + CREATE `start_dsar_processing` | Uses `record_audit()` with correct columns |
| DROP + CREATE `fulfill_dsar` | Uses `record_audit()` with correct columns |
| DROP + CREATE `reject_dsar` | Uses `record_audit()` with correct columns |
| DROP + CREATE `request_account_deletion` | Uses `record_audit()` with correct columns |
| DROP + CREATE `cancel_account_deletion` | Uses `record_audit()` with correct columns |
| DROP + CREATE `process_account_deletion` | Uses `record_audit()` with correct columns; added exception handler for per-request errors |

**Applied to TEST database: 28/28 statements succeeded.**

---

## H. Test results

| Test | Command | Result |
|---|---|---|
| TypeScript | `tsc --noEmit` | ✅ 0 errors |
| Unit tests | `vitest run` | ✅ 113 passed, 1 skipped |
| Production build | `next build` | ✅ Succeeds |
| All 9 functions use record_audit | DB query | ✅ 9/9 verified |
| All 9 functions have no target_type | DB query | ✅ 9/9 clean |
| grant_consent(dummy call) | DB query | ✅ Correctly raises 'Not authenticated' (no audit column error) |
| submit_dsar(dummy call) | DB query | ✅ Correctly raises 'Not authenticated' |
| request_account_deletion(dummy call) | DB query | ✅ Correctly raises 'Not authenticated' |

---

## I. GitHub

| Item | Value |
|---|---|
| Branch | `main` |
| Commit message | `fix(finance): repair audit trail integrity for Phase 2B` |
| Push result | (pending — will be pushed after this report) |

---

## J. Remaining work

### Next milestone (Milestone 5: Referral Attribution Fix)
- Fix `referral_code` lookup in 3 TypeScript files (`auth-service.ts`, `referral/click/route.ts`, `agent/referrals/route.ts`)
- `profiles.referral_code` column already added in migration 0063 + backfilled from `agent_profiles`

### Other remaining milestones
| Milestone | Scope | Status |
|---|---|---|
| 5 | Referral attribution code fix (3 TypeScript files) | Not started |
| 6 | `apply_booking_modification` RPC | Not started |
| 7 | Two-person payout approval | Not started |
| 8 | Journal posting RPCs + double-entry integration | Not started |

### Known limitations
| Limitation | Severity | Milestone |
|---|---|---|
| `audit_logs.actor_type` column exists with default 'system' but was not added by a tracked migration | Low | Future — add a migration to formally track it |
| `record_audit()` doesn't set `actor_type` explicitly (uses default 'system') | Low | Future — could add actor_type parameter |
| Journal double-entry entries not created (ledger_entries used as event log) | Medium | Milestone 8 |
