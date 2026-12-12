-- Restore the account deletion-request workflow as a user-scoped, non-destructive request.
BEGIN;

CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','cancelled','completed')),
  scheduled_deletion_at timestamptz,
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  cancelled_at timestamptz,
  cancelled_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_deletion_review_pair
    CHECK ((reviewed_at IS NULL AND reviewed_by IS NULL) OR (reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL)),
  CONSTRAINT account_deletion_cancel_consistency
    CHECK ((status='cancelled' AND cancelled_at IS NOT NULL) OR (status<>'cancelled' AND cancelled_at IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_one_open_request_uidx
  ON public.account_deletion_requests(user_id)
  WHERE status IN ('pending','approved');

CREATE INDEX IF NOT EXISTS account_deletion_user_history_idx
  ON public.account_deletion_requests(user_id,requested_at DESC);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_requests FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.account_deletion_requests TO authenticated;

DROP POLICY IF EXISTS account_deletion_requests_select_own ON public.account_deletion_requests;
CREATE POLICY account_deletion_requests_select_own
ON public.account_deletion_requests FOR SELECT TO authenticated
USING (user_id=public.self_profile_id());

CREATE OR REPLACE FUNCTION public.request_account_deletion(p_reason text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,public,auth
AS $function$
DECLARE v_actor uuid; v_request_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION USING errcode='28000',message='Authentication required'; END IF;
  v_actor:=public.self_profile_id();
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION USING errcode='42501',message='Active account required';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 10 AND 1000 THEN
    RAISE EXCEPTION USING errcode='22023',message='Deletion reason must be 10 to 1000 characters';
  END IF;
  INSERT INTO public.account_deletion_requests(user_id,reason)
  VALUES(v_actor,btrim(p_reason))
  RETURNING id INTO v_request_id;

  PERFORM public.log_audit_event(
    'user.account_deletion_requested','account_deletion_request',v_request_id,
    'info',jsonb_build_object('request_id',v_request_id),NULL,NULL,NULL
  );
  RETURN v_request_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION USING errcode='23505',message='A deletion request is already pending';
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_account_deletion(p_cancelled_reason text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,public,auth
AS $function$
DECLARE v_actor uuid; v_request_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION USING errcode='28000',message='Authentication required'; END IF;
  v_actor:=public.self_profile_id();
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION USING errcode='42501',message='Active account required';
  END IF;
  IF p_cancelled_reason IS NOT NULL AND length(btrim(p_cancelled_reason))>500 THEN
    RAISE EXCEPTION USING errcode='22023',message='Cancellation reason is too long';
  END IF;
  UPDATE public.account_deletion_requests
  SET status='cancelled',cancelled_at=now(),
      cancelled_reason=nullif(btrim(p_cancelled_reason),''),
      updated_at=now()
  WHERE user_id=v_actor AND status='pending'
  RETURNING id INTO v_request_id;
  IF v_request_id IS NULL THEN
    RAISE EXCEPTION USING errcode='P0002',message='No pending deletion request';
  END IF;
  RETURN v_request_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.request_account_deletion(text) FROM PUBLIC,anon,service_role;
REVOKE ALL ON FUNCTION public.cancel_account_deletion(text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.request_account_deletion(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_account_deletion(text) TO authenticated;

DO $assert$
BEGIN
  IF NOT has_function_privilege('authenticated','public.request_account_deletion(text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.cancel_account_deletion(text)','EXECUTE')
     OR has_function_privilege('anon','public.request_account_deletion(text)','EXECUTE')
     OR has_function_privilege('service_role','public.request_account_deletion(text)','EXECUTE') THEN
    RAISE EXCEPTION 'Account deletion RPC grants are unsafe';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.account_deletion_requests'::regclass AND relrowsecurity AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Account deletion requests must force RLS';
  END IF;
END
$assert$;

COMMIT;