# NetLodge Financial Operations Runbook

**For authorised finance administrators and Super Admins.**

---

## Overview

This runbook explains how to investigate and manage NetLodge financial operations using the available database RPCs and API endpoints. All operations require `finance_admin` or `super_admin` role.

---

## 1. Review financial transactions

### View all payments
```sql
SELECT reference, booking_id, amount_kobo, fee_kobo, status, confirmed_by_backend, initiated_at, confirmed_at
FROM payments
ORDER BY initiated_at DESC
LIMIT 50;
```

### View payments by status
```sql
SELECT * FROM payments WHERE status = 'successful' ORDER BY confirmed_at DESC;
```

---

## 2. Investigate failed payments

### Find failed payments
```sql
SELECT reference, booking_id, amount_kobo, failure_reason, initiated_at
FROM payments
WHERE status = 'failed'
ORDER BY initiated_at DESC;
```

### Check if payment was confirmed by backend
```sql
SELECT reference, status, confirmed_by_backend, gateway_reference, failure_reason
FROM payments
WHERE reference = 'NLG-PAY-XXXXXX';
```

If `confirmed_by_backend = false` but `status = 'successful'`, the payment may need manual verification via Paystack dashboard.

---

## 3. Investigate refunds

### View refund requests
```sql
SELECT reference, payment_id, booking_id, amount_kobo, status, reason, reason_detail, reviewed_by, completed_at
FROM refunds
ORDER BY created_at DESC;
```

### Find stuck refunds (status = 'processing' for too long)
```sql
SELECT reference, amount_kobo, provider_reference, created_at
FROM refunds
WHERE status = 'processing' AND created_at < now() - interval '24 hours';
```

These may need manual checking in the Paystack dashboard. The `refund.processed` webhook should have updated them.

---

## 4. Review commission allocations

### View agent commissions
```sql
SELECT reference, booking_id, agent_id, beneficiary, reason, base_rent_kobo, commission_rate_pct, commission_kobo, status
FROM agent_commissions
ORDER BY created_at DESC;
```

### Find reversed commissions
```sql
SELECT reference, booking_id, status, reversal_reason, reversed_at
FROM agent_commissions
WHERE status IN ('reversed', 'clawed_back');
```

---

## 5. Review payout approvals

### Check payout approval status
```sql
SELECT public.get_payout_approval_status(id) AS status_json
FROM payouts
WHERE status = 'scheduled'
ORDER BY created_at DESC;
```

### View payouts awaiting second approval
```sql
SELECT reference, landlord_id, net_kobo, approved_by, approved_at, approved_by_2
FROM payouts
WHERE approved_by IS NOT NULL AND approved_by_2 IS NULL AND status = 'scheduled';
```

These need a **different** finance_admin to provide the second approval.

### Approve a payout (first approval)
```sql
SELECT public.approve_payout('payout-uuid-here'::uuid);
-- Returns 'first_approval_given' for ≥ ₦1M payouts
-- Returns 'approved' for < ₦1M payouts
```

### Approve a payout (second approval — must be different person)
```sql
SELECT public.approve_payout('payout-uuid-here'::uuid);
-- Must be called by a DIFFERENT finance_admin than the first approval
-- Returns 'approved' when both approvals are complete
```

---

## 6. Inspect journal entries

### View posted journal entries
```sql
SELECT je.reference, je.source_type, je.description, je.status, je.posted_at,
       (SELECT sum(debit_kobo) FROM journal_lines WHERE journal_entry_id = je.id) AS total_debit,
       (SELECT sum(credit_kobo) FROM journal_lines WHERE journal_entry_id = je.id) AS total_credit
FROM journal_entries je
WHERE status = 'posted'
ORDER BY posted_at DESC
LIMIT 50;
```

### View journal lines for a specific entry
```sql
SELECT jl.debit_kobo, jl.credit_kobo, jl.description, coa.code, coa.name
FROM journal_lines jl
JOIN chart_of_accounts coa ON jl.account_id = coa.id
WHERE jl.journal_entry_id = 'journal-uuid-here'::uuid;
```

### Find reversed journals
```sql
SELECT reference, reversed_by, description
FROM journal_entries
WHERE reversed_by IS NOT NULL;
```

---

## 7. Run reconciliation

### Execute accounting reconciliation
```sql
SELECT public.run_accounting_reconciliation();
```

Returns JSONB with:
- `total_posted_entries`: count of posted journals
- `unbalanced_entries`: should be 0
- `reversed_entries`: count of reversed journals
- `duplicate_source_events`: should be 0
- `reconciled`: should be `true`

If `reconciled = false`, investigate unbalanced or duplicate entries.

---

## 8. Identify and escalate accounting discrepancies

### Find unbalanced posted journals
```sql
SELECT je.id, je.reference, je.description,
       (SELECT sum(debit_kobo) FROM journal_lines WHERE journal_entry_id = je.id) AS debit,
       (SELECT sum(credit_kobo) FROM journal_lines WHERE journal_entry_id = je.id) AS credit
FROM journal_entries je
WHERE je.status = 'posted'
  AND (SELECT sum(debit_kobo) FROM journal_lines WHERE journal_entry_id = je.id)
   <> (SELECT sum(credit_kobo) FROM journal_lines WHERE journal_entry_id = je.id);
```

If any rows are returned, this is a **critical accounting error** that requires immediate investigation. The balance trigger should prevent this, so its presence indicates a trigger malfunction.

### Find duplicate source events
```sql
SELECT source_type, source_id, count(*) as cnt
FROM journal_entries
WHERE status = 'posted' AND source_id IS NOT NULL
GROUP BY source_type, source_id
HAVING count(*) > 1;
```

### Escalation procedure
1. If unbalanced entries found: contact database administrator immediately
2. If duplicate entries found: use `reverse_journal_entry()` to reverse the duplicate
3. If missing journals for confirmed payments: call `post_journal_for_payment()` for each missing payment
4. Document all corrections in the audit trail

---

## Important notes

- **`PAYOUTS_ENABLED=true`** is set for Paystack TEST mode. When enabled, approved payouts will call Paystack's test transfer API (no real money moves with `sk_test_` keys).
- **Two-person approval** is required for payouts ≥ ₦1,000,000 (100,000,000 kobo).
- **Service fee (5.5%)** is NON-REFUNDABLE. Never include it in refund calculations.
- **All monetary amounts** are stored in integer kobo (₦1 = 100 kobo).
- **All financial RPCs** are SECURITY DEFINER with `set search_path = public`.
- **Posted journal entries are immutable** — use `reverse_journal_entry()` for corrections.
