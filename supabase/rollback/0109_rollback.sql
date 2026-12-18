-- Rollback for 0109: financial_ledger_entries DELETE immutability
BEGIN;
DROP TRIGGER IF EXISTS ledger_no_delete ON public.financial_ledger_entries;
DROP FUNCTION IF EXISTS public.ledger_no_delete();
COMMIT;
