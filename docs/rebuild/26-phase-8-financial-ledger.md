# 26 — Phase 8 Financial Ledger, Referral Attribution, Commission Allocation & Payout Controls

**Status:** ✅ COMPLETE
**Implementation date:** 2026-11-11 (UTC)
**Target database:** NetLodge TEST — project ref `mmepornkpjfuvsmbzrlg`
**Starting commit:** `0108d5f3b7e7637ecd5fbbfaabc96ba6eaf40781` (Phase 7)
**Final commit:** *(populated by git push)*
**Branch:** `rebuild/phase-2-db-reset`

> **PROD was not modified.** `PAYOUTS_ENABLED` remains `false`. No Paystack
> transfers, refunds, or live payouts executed.

## Preflight results
- A. Successful payment completion: CONDITIONAL PASS (code path correct; real TEST card payment not completed via browser).
- B. Amount semantics: CONDITIONAL PASS (requested_amount || amount fallback; safe failure on mismatch).
- C. Payment uniqueness: PASS (idempotent RPC, FOR UPDATE locking, UNIQUE constraints).
- D. Notification reliability: CONDITIONAL PASS (best-effort; audit is transactional).
- E. TEST secrets: PASS (.env.local gitignored; no secrets committed; no LIVE key).

## Migrations introduced
- 0036: financial_accounts, financial_ledger_entries, booking_financial_allocations, payout_requests, referral_attribution_snapshots + enums + permissions + RLS + grants.
- 0037: SECURITY DEFINER RPCs (allocate_booking_finances, get_user_balance, request_payout, approve_payout_request, reject_payout_request, cancel_payout_request).
- 0038: Fix allocate_booking_finances to use gen_random_uuid() (uuid_generate_v4 is in extensions schema, not in RPC search_path).

## Chart of accounts
1000 Payment Clearing (asset) | 2000 NetLodge Service Fee (revenue) | 2100 NetLodge Finding Fee (revenue) | 3000 Landlord Payable (liability) | 3100 Legal Fee Payable (liability) | 3200 Caution Fee Liability (liability) | 4000 Referrer Payable (liability) | 5000 Payout Clearing (asset) | 6000 Refund Liability (liability) | 9000 Adjustment Account (equity)

## Key results
- Immutable double-entry ledger with balanced transactions enforced by DB constraints.
- Booking allocation engine reads immutable cost snapshot; creates balanced ledger entries.
- Service fee 5.5%, finding fee 10% with referral attribution.
- Payout request + two-person maker-checker approval (no execution).
- Reconciliation detects unallocated bookings, payment exceptions, pending reviews.
- Ledger UPDATE blocked by trigger (immutable).
- All financial data private (anon denied; cross-user RLS enforced).
- 33 finance HTTP tests + full regression 529/529 (39+33+7+23+36+13+17+20+17+15+21+21+18+6+7+63+71+44+25+33).
- Typecheck clean. Lint clean. PAYOUTS_ENABLED=false.
