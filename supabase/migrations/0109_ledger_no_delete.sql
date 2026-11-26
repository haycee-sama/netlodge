-- ============================================================================
-- Migration 0109: financial_ledger_entries DELETE immutability (F-009)
-- ============================================================================
-- Phase 8 §23 — Ledger manipulation testing found that
-- financial_ledger_entries has a ledger_no_update trigger (blocks UPDATE) but
-- NO corresponding DELETE trigger. DELETE is blocked only by RLS (no DELETE
-- policy for authenticated) + grants, which postgres/service_role bypass.
--
-- This adds a ledger_no_delete trigger mirroring the audit_logs and
-- property_ownership_transfers pattern, so posted ledger entries cannot be
-- silently erased by ANY role.
--
-- NON-DESTRUCTIVE: only adds a trigger + function. No data touched.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.ledger_no_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
begin
  raise exception 'financial_ledger_entries is immutable: DELETE is not permitted. Use a reversal entry to correct a posted transaction.';
end;
$function$;

DROP TRIGGER IF EXISTS ledger_no_delete ON public.financial_ledger_entries;
CREATE TRIGGER ledger_no_delete
  BEFORE DELETE ON public.financial_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.ledger_no_delete();

-- Verification
SELECT '0109: ledger_no_delete trigger' AS check,
       EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='ledger_no_delete') AS ok;

COMMIT;
