-- Restore the payout review RPC to the split approval permission.
-- A later self-rejection hardening migration accidentally reintroduced the
-- retired finance.payout.review permission, making valid checker actions fail.
BEGIN;

CREATE OR REPLACE FUNCTION public.reject_payout_request(
  p_payout_id uuid,
  p_reason text,
  p_user_agent text DEFAULT NULL,
  p_correlation_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_payout public.payout_requests;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE='42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE='42501'; END IF;
  IF NOT public.has_permission(v_actor, 'finance.payouts.approve') THEN
    RAISE EXCEPTION 'Missing permission: finance.payouts.approve' USING ERRCODE='42501';
  END IF;
  IF p_payout_id IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000
     OR (p_user_agent IS NOT NULL AND length(p_user_agent)>1024) THEN
    RAISE EXCEPTION 'Invalid payout rejection input' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_payout FROM public.payout_requests WHERE id=p_payout_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found' USING ERRCODE='P0002'; END IF;
  IF v_payout.request_user_id=v_actor THEN
    RAISE EXCEPTION 'Cannot reject your own payout request' USING ERRCODE='42501';
  END IF;
  IF v_payout.status<>'pending' THEN
    RAISE EXCEPTION 'Payout request is not pending (status: %)',v_payout.status USING ERRCODE='23514';
  END IF;

  UPDATE public.payout_requests
  SET status='rejected',reviewed_by=v_actor,reviewed_at=now(),
      rejection_reason=btrim(p_reason),updated_at=now()
  WHERE id=p_payout_id;

  INSERT INTO public.audit_logs (
    action,actor_user_id,resource_type,resource_id,severity,
    previous_value,new_value,user_agent,correlation_id
  ) VALUES (
    'finance.payout_rejected',v_actor,'payout_request',p_payout_id,'warning',
    jsonb_build_object('status',v_payout.status,'reviewed_by',v_payout.reviewed_by,'reviewed_at',v_payout.reviewed_at),
    jsonb_build_object('status','rejected','reason',btrim(p_reason),'reviewed_by',v_actor),
    p_user_agent,p_correlation_id
  );
  RETURN p_payout_id;
END;
$function$;

DO $assert$
BEGIN
  IF pg_get_functiondef('public.reject_payout_request(uuid,text,text,uuid)'::regprocedure)
       NOT ILIKE '%finance.payouts.approve%'
     OR pg_get_functiondef('public.reject_payout_request(uuid,text,text,uuid)'::regprocedure)
       ILIKE '%finance.payout.review%' THEN
    RAISE EXCEPTION 'Payout rejection RPC must enforce only finance.payouts.approve';
  END IF;
END
$assert$;

COMMIT;
