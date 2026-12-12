-- NetLodge migration 0162: expose the referrer's own ledger entries safely.
-- Ledger rows use actor_user_id for the event actor, not the beneficiary.
-- Referrer credits are identified by account_code 4000 plus the matching
-- booking_financial_allocations.referrer_user_id relationship.
BEGIN;

CREATE OR REPLACE FUNCTION public.get_referrer_ledger_entries(
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  id uuid,
  entry_type text,
  account_code text,
  debit_kobo bigint,
  credit_kobo bigint,
  currency text,
  description text,
  created_at timestamptz,
  effective_at timestamptz,
  booking_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
BEGIN
  IF auth.role() <> 'authenticated'
     OR v_actor IS NULL
     OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'referrer.finance.read_own') THEN
    RAISE EXCEPTION 'Referrer finance permission required' USING ERRCODE = '42501';
  END IF;

  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid ledger limit' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    e.id,
    e.entry_type::text,
    e.account_code,
    e.debit_kobo,
    e.credit_kobo,
    e.currency,
    e.description,
    e.created_at,
    e.effective_at,
    e.booking_id
  FROM public.financial_ledger_entries e
  JOIN public.booking_financial_allocations a
    ON a.booking_id = e.booking_id
  WHERE e.account_code = '4000'
    AND a.referrer_user_id = v_actor
    AND a.referrer_attributed IS TRUE
  ORDER BY e.created_at DESC
  LIMIT p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.get_referrer_ledger_entries(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_referrer_ledger_entries(integer) TO authenticated;

COMMIT;
