-- Protect break-glass administrator accounts from status changes by
-- super_admin. Only root_admin may change the status of root_admin or
-- super_admin accounts. Actor and target roles are read inside this
-- SECURITY DEFINER transaction, avoiding caller-scoped has_role(target).

CREATE OR REPLACE FUNCTION public.admin_change_user_status(
  p_user_id uuid,
  p_new_status public.account_status,
  p_reason text,
  p_user_agent text DEFAULT NULL,
  p_correlation_id uuid DEFAULT NULL
)
RETURNS TABLE (user_id uuid, account_status public.account_status)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_previous_status public.account_status;
  v_action text;
  v_target_is_root_admin boolean := false;
  v_target_is_super_admin boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING errcode='28000', message='Authentication required';
  END IF;

  v_actor := public.self_profile_id();
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION USING errcode='42501', message='Active administrator account required';
  END IF;
  IF NOT public.has_permission(v_actor, 'admin.users.manage') THEN
    RAISE EXCEPTION USING errcode='42501', message='Missing permission: admin.users.manage';
  END IF;

  IF p_user_id IS NULL OR p_new_status IS NULL
     OR p_new_status::text NOT IN ('active','suspended','deactivated','banned')
     OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500
     OR (p_user_agent IS NOT NULL AND length(p_user_agent) > 1024) THEN
    RAISE EXCEPTION USING errcode='22023', message='Invalid account status change input';
  END IF;
  IF p_user_id = v_actor THEN
    RAISE EXCEPTION USING errcode='42501', message='Cannot change your own account status';
  END IF;

  SELECT p.account_status
    INTO v_previous_status
  FROM public.profiles p
  WHERE p.id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode='P0002', message='User not found';
  END IF;

  SELECT
    COALESCE(bool_or(r.name = 'root_admin'), false),
    COALESCE(bool_or(r.name = 'super_admin'), false)
  INTO v_target_is_root_admin, v_target_is_super_admin
  FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.user_id = p_user_id
    AND ur.status = 'active'
    AND r.name IN ('root_admin','super_admin');

  IF (v_target_is_root_admin OR v_target_is_super_admin)
     AND NOT public.has_role(v_actor, 'root_admin') THEN
    RAISE EXCEPTION USING errcode='42501',
      message='Only root_admin may change a root_admin or super_admin account status';
  END IF;

  IF v_previous_status = p_new_status THEN
    RAISE EXCEPTION USING errcode='23505', message='Account already has the requested status';
  END IF;

  UPDATE public.profiles
  SET account_status = p_new_status,
      updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO public.user_status_history (
    user_id, previous_status, new_status, changed_by, reason
  ) VALUES (
    p_user_id, v_previous_status, p_new_status, v_actor, btrim(p_reason)
  );

  v_action := CASE p_new_status::text
    WHEN 'active' THEN 'account.reinstated'
    WHEN 'suspended' THEN 'account.suspended'
    WHEN 'deactivated' THEN 'account.deactivated'
    WHEN 'banned' THEN 'account.banned'
  END;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id,
    previous_value, new_value, severity, ip_address, user_agent, correlation_id
  ) VALUES (
    v_action, v_actor, 'user', p_user_id,
    jsonb_build_object('account_status', v_previous_status::text),
    jsonb_build_object(
      'account_status', p_new_status::text,
      'reason', btrim(p_reason)
    ),
    'warning',
    nullif(inet_client_addr(), '0.0.0.0'::inet),
    p_user_agent,
    p_correlation_id
  );

  RETURN QUERY SELECT p_user_id, p_new_status;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_change_user_status(uuid, public.account_status, text, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_change_user_status(uuid, public.account_status, text, text, uuid)
  TO authenticated;

DO $assert$
DECLARE
  v_oid regprocedure := 'public.admin_change_user_status(uuid,account_status,text,text,uuid)'::regprocedure;
  v_definition text;
BEGIN
  SELECT pg_get_functiondef(v_oid) INTO v_definition;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=v_oid AND prosecdef
    AND coalesce(array_to_string(proconfig,','),'') LIKE '%search_path=%') THEN
    RAISE EXCEPTION 'Admin status RPC must be SECURITY DEFINER with pinned search_path';
  END IF;
  IF NOT has_function_privilege('authenticated',v_oid,'EXECUTE')
     OR has_function_privilege('anon',v_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'Admin status RPC grants are not least-privilege';
  END IF;
  IF v_definition NOT ILIKE '%FOR UPDATE%'
     OR v_definition NOT ILIKE '%user_status_history%'
     OR v_definition NOT ILIKE '%audit_logs%'
     OR v_definition NOT ILIKE '%admin.users.manage%'
     OR v_definition NOT ILIKE '%Only root_admin may change%' THEN
    RAISE EXCEPTION 'Admin status RPC is missing its atomic authorization or root-role protection';
  END IF;
END
$assert$;
