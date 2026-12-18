-- Split payout read and approval authority. Finance administrators may read
-- and prepare payouts; only roles explicitly granted finance.payouts.approve
-- may approve or reject them.

CREATE OR REPLACE FUNCTION public.approve_payout_request(
  p_payout_id uuid,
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
  IF p_payout_id IS NULL OR (p_user_agent IS NOT NULL AND length(p_user_agent)>1024) THEN
    RAISE EXCEPTION 'Invalid payout approval input' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_payout
  FROM public.payout_requests
  WHERE id=p_payout_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found' USING ERRCODE='P0002'; END IF;
  IF v_payout.request_user_id=v_actor THEN
    RAISE EXCEPTION 'Cannot approve your own payout request' USING ERRCODE='42501';
  END IF;
  IF v_payout.status<>'pending' THEN
    RAISE EXCEPTION 'Payout request is not pending (status: %)',v_payout.status USING ERRCODE='23514';
  END IF;

  UPDATE public.payout_requests
  SET status='approved',reviewed_by=v_actor,reviewed_at=now(),updated_at=now()
  WHERE id=p_payout_id;

  INSERT INTO public.audit_logs (
    action,actor_user_id,resource_type,resource_id,severity,
    previous_value,new_value,user_agent,correlation_id
  ) VALUES (
    'finance.payout_approved',v_actor,'payout_request',p_payout_id,'info',
    jsonb_build_object('status',v_payout.status,'reviewed_by',v_payout.reviewed_by,'reviewed_at',v_payout.reviewed_at),
    jsonb_build_object('status','approved','reviewed_by',v_actor),
    p_user_agent,p_correlation_id
  );
  RETURN p_payout_id;
END;
$function$;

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

  SELECT * INTO v_payout
  FROM public.payout_requests
  WHERE id=p_payout_id
  FOR UPDATE;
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

DROP POLICY IF EXISTS payout_requests_select_own ON public.payout_requests;
CREATE POLICY payout_requests_select_own
ON public.payout_requests
FOR SELECT
TO authenticated
USING (
  request_user_id = public.self_profile_id()
  OR public.has_permission(public.self_profile_id(), 'finance.payouts.read')
  OR public.has_permission(public.self_profile_id(), 'admin.finance.read_all')
);

UPDATE public.permissions
SET description='Legacy permission (deprecated). Use finance.payouts.read to view payout requests and finance.payouts.approve to approve or reject them.'
WHERE code='finance.payout.review';

DO $assert$
DECLARE
  v_approve regprocedure := 'public.approve_payout_request(uuid,text,uuid)'::regprocedure;
  v_reject regprocedure := 'public.reject_payout_request(uuid,text,text,uuid)'::regprocedure;
  v_policy text;
BEGIN
  IF pg_get_functiondef(v_approve) NOT ILIKE '%finance.payouts.approve%'
     OR pg_get_functiondef(v_approve) ILIKE '%finance.payout.review%' THEN
    RAISE EXCEPTION 'Payout approval RPC does not enforce the approval permission';
  END IF;
  IF pg_get_functiondef(v_reject) NOT ILIKE '%finance.payouts.approve%'
     OR pg_get_functiondef(v_reject) ILIKE '%finance.payout.review%' THEN
    RAISE EXCEPTION 'Payout rejection RPC does not enforce the approval permission';
  END IF;
  SELECT qual INTO v_policy FROM pg_policies
  WHERE schemaname='public' AND tablename='payout_requests' AND policyname='payout_requests_select_own';
  IF v_policy IS NULL OR v_policy NOT ILIKE '%finance.payouts.read%'
     OR v_policy ILIKE '%finance.payout.review%' THEN
    RAISE EXCEPTION 'Payout read policy does not use the read-only permission';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.role_permissions rp
    JOIN public.roles r ON r.id=rp.role_id
    JOIN public.permissions p ON p.id=rp.permission_id
    WHERE r.name='finance_admin' AND p.code='finance.payouts.approve'
  ) THEN
    RAISE EXCEPTION 'finance_admin must not hold payout approval authority';
  END IF;
END
$assert$;
