-- ============================================================================
-- Rollback for 0111: F-007 compensating ledger entries
-- ============================================================================
-- Removes ONLY the two compensating correction entries (identified by their
-- idempotency keys). The original orphan entries (landlord_payable,
-- legal_fee_allocation) are NOT deleted — they predate this migration and are
-- historical records. Removing the compensating debits restores the
-- pre-0111 unbalanced state.
--
-- NOTE: The 'correction' enum value added by 0111 is NOT dropped, because
-- PostgreSQL does not support removing individual enum values without
-- recreating the type (which would break dependent columns). Leaving the
-- unused value is harmless.
-- ============================================================================

BEGIN;

-- Remove the two compensating correction entries (debit to acct 9999)
DELETE FROM public.financial_ledger_entries
WHERE idempotency_key IN ('f007-corr-828fc5a4','f007-corr-65b402e2');

-- Remove the audit-log entry recording the correction
DELETE FROM public.audit_logs
WHERE action = 'finance.f007_corrected'
  AND resource_id = 'f5317136-454b-4b98-8a83-9944256f81bd';

COMMIT;
