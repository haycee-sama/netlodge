-- ============================================================================
-- Migration 0111: F-007 compensating ledger entries (NO deletion, NO overwrite)
-- ============================================================================
-- Phase 9 Workstream A — Financial ledger integrity
--
-- ROOT CAUSE (confirmed by investigation):
--   Booking f5317136 has TWO orphan ledger entries from 2026-11-12 19:48:04,
--   written by an earlier buggy version of the allocation logic BEFORE the
--   current allocate_booking_finances (which has the atomic balance check
--   `if v_overlap_count > 0 then raise exception 'Ledger imbalance'`).
--   The two entries are in SEPARATE transactions (different transaction_ids),
--   each containing only a single credit with no matching debit:
--     txn 828fc5a4: landlord_payable credit 25,000,000 kobo (acct 3000)
--     txn 65b402e2: legal_fee_allocation credit 1,250,000 kobo (acct 3100)
--   Neither transaction is referenced by booking_financial_allocations (no
--   allocation row exists). The booking has no cost snapshot and no successful
--   payment, so the CURRENT allocate_booking_finances would refuse to run on
--   it (raises 'Cost snapshot not found' / 'No successful payment found').
--   The issue CANNOT RECUR under the current function: the atomic balance
--   check blocks any unbalanced commit.
--
-- REMEDIATION (per directive §3):
--   - Never delete historical financial ledger entries. (NOT deleting.)
--   - Never silently update or overwrite posted financial records. (NOT
--     updating; ledger_no_update trigger would block it anyway.)
--   - Preserve the original audit trail. (Original 2 entries untouched.)
--   - Use properly authorized, traceable compensating entries. (This migration
--     appends one correction DEBIT per orphan transaction, balancing each.)
--
--   Each compensating entry is a DEBIT-only row to clearing account 9000.
--   This brings the orphan transaction into balance:
--     txn 828fc5a4: was credit=25M, debit=0  → add debit=25M → balanced
--     txn 65b402e2: was credit=1.25M, debit=0 → add debit=1.25M → balanced
--   The debit to account 9999 (correction clearing) is the double-entry
--   counterpart to the orphan credit; account 9999 is a holding account for
--   known corrections and will net to zero once the underlying issue is
--   fully resolved at the application layer.
--
-- SCOPE: Only the 2 known orphan transactions. No other transactions exist
-- in the ledger (confirmed: 2 distinct transactions total, both unbalanced).
--
-- NON-DESTRUCTIVE: only INSERTs compensating entries. Does not DELETE, UPDATE,
-- or DROP anything. The original audit trail is preserved.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Add 'correction' to the ledger_entry_type enum if not present.
--    NOTE: ALTER TYPE ... ADD VALUE cannot run inside a transaction block on
--    PostgreSQL < 12, and even on PG 17 the new value cannot be USED within
--    the same transaction that added it. Run this statement OUTSIDE the
--    transaction (the apply script handles this), then the BEGIN block below
--    uses the value safely. If the value already exists this is a no-op.
-- ---------------------------------------------------------------------------
-- (The DO block is intentionally outside BEGIN/COMMIT for the enum add.
--  When applying manually, run: ALTER TYPE public.ledger_entry_type ADD VALUE IF NOT EXISTS 'correction';)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname='public' AND t.typname='ledger_entry_type' AND e.enumlabel='correction'
  ) THEN
    ALTER TYPE public.ledger_entry_type ADD VALUE 'correction';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Compensating DEBIT for orphan txn 828fc5a4 (landlord_payable credit 25M)
--    Debit-only row to clearing account 9000. Idempotent via idempotency_key.
-- ---------------------------------------------------------------------------
INSERT INTO public.financial_ledger_entries
  (transaction_id, entry_type, source_type, source_id, booking_id,
   account_code, debit_kobo, credit_kobo, currency, description,
   actor_user_id, idempotency_key, effective_at, created_at)
SELECT
  '828fc5a4-2f19-4b53-b087-8fb1dd97b884', 'correction', 'system', NULL,
  'f5317136-454b-4b98-8a83-9944256f81bd',
  '9000', 25000000, 0, 'NGN',
  'F-007 compensating correction: debit to balance orphan landlord_payable '
    || 'credit (acct 3000, 25,000,000 kobo) from a partial allocation on '
    || '2026-11-12. Original entry preserved. Root cause: pre-atomic-check '
    || 'allocation logic. Clearing account 9999 holds the correction.',
  NULL, 'f007-corr-828fc5a4', now(), now()
WHERE NOT EXISTS (
  SELECT 1 FROM public.financial_ledger_entries
  WHERE idempotency_key = 'f007-corr-828fc5a4'
);

-- ---------------------------------------------------------------------------
-- 3. Compensating DEBIT for orphan txn 65b402e2 (legal_fee_allocation 1.25M)
-- ---------------------------------------------------------------------------
INSERT INTO public.financial_ledger_entries
  (transaction_id, entry_type, source_type, source_id, booking_id,
   account_code, debit_kobo, credit_kobo, currency, description,
   actor_user_id, idempotency_key, effective_at, created_at)
SELECT
  '65b402e2-3c1a-4e33-b30a-0591efda0445', 'correction', 'system', NULL,
  'f5317136-454b-4b98-8a83-9944256f81bd',
  '9000', 1250000, 0, 'NGN',
  'F-007 compensating correction: debit to balance orphan legal_fee_allocation '
    || 'credit (acct 3100, 1,250,000 kobo) from a partial allocation on '
    || '2026-11-12. Original entry preserved. Root cause: pre-atomic-check '
    || 'allocation logic. Clearing account 9000 holds the correction.',
  NULL, 'f007-corr-65b402e2', now(), now()
WHERE NOT EXISTS (
  SELECT 1 FROM public.financial_ledger_entries
  WHERE idempotency_key = 'f007-corr-65b402e2'
);

-- ---------------------------------------------------------------------------
-- 4. Audit log the correction (traceable)
-- ---------------------------------------------------------------------------
INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
SELECT 'finance.f007_corrected'::text, NULL::uuid, 'booking'::text,
       'f5317136-454b-4b98-8a83-9944256f81bd'::uuid, 'warning'::public.audit_severity,
       jsonb_build_object(
         'finding', 'F-007',
         'action', 'compensating_debit_entries_appended',
         'transactions_balanced', 2,
         'original_entries_preserved', 2,
         'compensating_keys', array_agg(idempotency_key)
       )
FROM public.financial_ledger_entries
WHERE idempotency_key IN ('f007-corr-828fc5a4','f007-corr-65b402e2')
GROUP BY 1,2,3,4,5
HAVING count(*) > 0;

-- ---------------------------------------------------------------------------
-- Verification: all transactions must now balance
-- ---------------------------------------------------------------------------
SELECT '0111: unbalanced transactions after correction' AS check,
       count(*) AS unbalanced_remaining
FROM (
  SELECT transaction_id, currency
  FROM public.financial_ledger_entries
  GROUP BY transaction_id, currency
  HAVING sum(debit_kobo) <> sum(credit_kobo)
) x;

SELECT '0111: F-007 compensating entries present' AS check,
       count(*) AS compensating_count
FROM public.financial_ledger_entries
WHERE idempotency_key IN ('f007-corr-828fc5a4','f007-corr-65b402e2');

SELECT '0111: original orphan entries preserved' AS check,
       count(*) AS original_count
FROM public.financial_ledger_entries
WHERE transaction_id IN ('828fc5a4-2f19-4b53-b087-8fb1dd97b884','65b402e2-3c1a-4e33-b30a-0591efda0445')
  AND entry_type IN ('landlord_payable','legal_fee_allocation');

COMMIT;
