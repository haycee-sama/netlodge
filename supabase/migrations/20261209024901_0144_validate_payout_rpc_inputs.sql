-- NetLodge migration 0144: validate payout RPC inputs at the database boundary.
-- The bank reference remains a user-entered free-form reference for finance
-- review; this matches the current product flow and is not an account ID.

BEGIN;

CREATE OR REPLACE FUNCTION public.request_payout(
  p_amount_kobo bigint,
  p_party_type public.payout_party_type,
  p_bank_account_ref text DEFAULT NULL::text,
  p_notes text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_actor uuid;
  v_available bigint;
  v_gross bigint;
  v_pending bigint;
  v_approved bigint;
  v_paid bigint;
  v_payout_id uuid;
  v_perm text;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;

  IF p_party_type IS NULL OR p_party_type NOT IN ('landlord', 'referrer') THEN
    RAISE EXCEPTION 'Invalid payout party type';
  END IF;
  IF p_amount_kobo IS NULL OR p_amount_kobo <= 0 THEN
    RAISE EXCEPTION 'Amount must be positive';
  END IF;
  IF p_bank_account_ref IS NOT NULL AND length(p_bank_account_ref) > 200 THEN
    RAISE EXCEPTION 'Bank account reference exceeds 200 characters';
  END IF;
  IF p_notes IS NOT NULL AND length(p_notes) > 500 THEN
    RAISE EXCEPTION 'Payout notes exceed 500 characters';
  END IF;

  p_bank_account_ref := nullif(btrim(p_bank_account_ref), '');
  p_notes := nullif(btrim(p_notes), '');

  v_perm := CASE
    WHEN p_party_type = 'landlord' THEN 'landlord.finance.payout.request'
    ELSE 'referrer.finance.payout.request'
  END;
  IF NOT public.has_permission(v_actor, v_perm) THEN
    RAISE EXCEPTION 'Missing permission: %', v_perm USING ERRCODE = '42501';
  END IF;

  IF p_party_type = 'landlord' THEN
    IF NOT public.is_verified(v_actor, 'landlord') THEN
      RAISE EXCEPTION 'Landlord verification required to request payouts. Please complete your KYC verification.';
    END IF;
  ELSE
    IF NOT (
      public.is_verified(v_actor, 'student')
      OR public.is_verified(v_actor, 'landlord')
      OR public.is_verified(v_actor, 'agent')
    ) THEN
      RAISE EXCEPTION 'Account verification required to request payouts. Please complete your KYC verification.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_actor::text || p_party_type::text));

  SELECT * INTO v_gross, v_pending, v_approved, v_paid, v_available
  FROM public.get_user_balance(v_actor, p_party_type);

  IF p_amount_kobo > v_available THEN
    RAISE EXCEPTION 'Payout amount exceeds available balance (available: % kobo)', v_available;
  END IF;

  INSERT INTO public.payout_requests (
    request_user_id, party_type, amount_kobo, status, bank_account_ref, notes
  )
  VALUES (
    v_actor, p_party_type, p_amount_kobo, 'pending', p_bank_account_ref, p_notes
  )
  RETURNING id INTO v_payout_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  VALUES (
    'finance.payout_requested', v_actor, 'payout_request', v_payout_id, 'info',
    jsonb_build_object('amount_kobo', p_amount_kobo, 'party_type', p_party_type, 'available_before', v_available)
  );

  RETURN v_payout_id;
END;
$function$;

COMMIT;
