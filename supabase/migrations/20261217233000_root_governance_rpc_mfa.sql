-- Root-role changes must remain MFA-gated even when the RPC is called
-- directly rather than through /api/v1/admin/root-governance.
BEGIN;

CREATE OR REPLACE FUNCTION public.assign_role(
  p_target_user uuid,
  p_role_name text,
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
  v_role public.roles;
  v_existing uuid;
  v_assignment uuid;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;
  IF NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' OR length(p_reason) > 1000 THEN
    RAISE EXCEPTION 'A valid role-change reason is required' USING ERRCODE = '22023';
  END IF;
  IF p_target_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_target_user
  ) THEN
    RAISE EXCEPTION 'Target user not found' USING ERRCODE = 'P0002';
  END IF;
  -- This is an authorized cross-user target check inside a root-governance
  -- SECURITY DEFINER RPC. is_account_active() is actor-scoped for authenticated
  -- callers, so resolve the target's account state directly here.
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_target_user AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Target account not active' USING ERRCODE = '42501';
  END IF;
  IF p_target_user = v_actor THEN
    RAISE EXCEPTION 'Cannot assign a role to yourself' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_role FROM public.roles WHERE name = p_role_name;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Role not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_role.name = 'root_admin' THEN
    IF NOT public.has_permission(v_actor, 'admin.roles.assign_root') THEN
      RAISE EXCEPTION 'Missing permission: admin.roles.assign_root' USING ERRCODE = '42501';
    END IF;
    IF coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
      RAISE EXCEPTION 'Root role assignment requires a verified MFA session (AAL2)' USING ERRCODE = '42501';
    END IF;
    IF NOT public.has_verified_mfa(p_target_user) THEN
      RAISE EXCEPTION 'Target user must have verified MFA before root_admin can be assigned' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT public.has_permission(v_actor, 'admin.roles.assign') THEN
      RAISE EXCEPTION 'Missing permission: admin.roles.assign' USING ERRCODE = '42501';
    END IF;
    IF v_role.is_assignable_via_api = false THEN
      RAISE EXCEPTION 'Role is not assignable through the API' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT id INTO v_existing
  FROM public.user_roles
  WHERE user_id = p_target_user
    AND role_id = v_role.id
    AND status = 'active';
  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate active assignment' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.user_roles (user_id, role_id, status, assigned_by, assigned_at)
  VALUES (p_target_user, v_role.id, 'active', v_actor, now())
  RETURNING id INTO v_assignment;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  VALUES (
    'role.assigned', v_actor, 'user_roles', v_assignment, 'info',
    jsonb_build_object('target_user_id', p_target_user, 'role_name', v_role.name, 'reason', p_reason),
    p_user_agent, p_correlation_id
  );

  RETURN v_assignment;
END;
$function$;

CREATE OR REPLACE FUNCTION public.revoke_role(
  p_target_user uuid,
  p_role_name text,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_role public.roles;
  v_assignment uuid;
  v_active_root_count bigint;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;
  IF NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' OR length(p_reason) > 1000 THEN
    RAISE EXCEPTION 'A valid role-change reason is required' USING ERRCODE = '22023';
  END IF;
  IF p_target_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_target_user
  ) THEN
    RAISE EXCEPTION 'Target user not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_target_user = v_actor THEN
    RAISE EXCEPTION 'Cannot revoke your own role' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_role FROM public.roles WHERE name = p_role_name;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Role not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_role.name = 'root_admin' THEN
    IF NOT public.has_permission(v_actor, 'admin.roles.revoke_root') THEN
      RAISE EXCEPTION 'Missing permission: admin.roles.revoke_root' USING ERRCODE = '42501';
    END IF;
    IF coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
      RAISE EXCEPTION 'Root role revocation requires a verified MFA session (AAL2)' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT public.has_permission(v_actor, 'admin.roles.revoke') THEN
      RAISE EXCEPTION 'Missing permission: admin.roles.revoke' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT id INTO v_assignment
  FROM public.user_roles
  WHERE user_id = p_target_user
    AND role_id = v_role.id
    AND status = 'active';
  IF v_assignment IS NULL THEN
    RAISE EXCEPTION 'No active assignment to revoke' USING ERRCODE = 'P0002';
  END IF;

  IF v_role.name = 'root_admin' THEN
    -- Serialize all root revocations so two concurrent requests cannot remove
    -- the final break-glass administrator.
    PERFORM 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE r.name = 'root_admin' AND ur.status = 'active'
    FOR UPDATE;

    SELECT count(*) INTO v_active_root_count
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE r.name = 'root_admin' AND ur.status = 'active';
    IF v_active_root_count <= 1 THEN
      RAISE EXCEPTION 'Cannot remove the last active root_admin' USING ERRCODE = '23514';
    END IF;
  END IF;

  UPDATE public.user_roles
  SET status = 'revoked',
      revoked_at = now(),
      revoked_by = v_actor,
      updated_at = now()
  WHERE id = v_assignment;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  VALUES (
    'role.revoked', v_actor, 'user_roles', v_assignment, 'warning',
    jsonb_build_object('target_user_id', p_target_user, 'role_name', v_role.name, 'reason', p_reason)
  );

  RETURN v_assignment;
END;
$function$;

-- These RPCs derive the actor from auth.uid() and re-check permissions. The
-- root_admin branch additionally requires AAL2 in the JWT. The legacy
-- three-argument assign_role overload remains service_role-only.
REVOKE ALL ON FUNCTION public.assign_role(uuid, text, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_role(uuid, text, text, text, uuid)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.revoke_role(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_role(uuid, text, text)
  TO authenticated, service_role;

DO $assert$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.assign_role(uuid,text,text,text,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.revoke_role(uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated root governance RPC grants are missing';
  END IF;
  IF has_function_privilege('anon', 'public.assign_role(uuid,text,text,text,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.revoke_role(uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous root governance RPC execution must remain revoked';
  END IF;
  IF has_function_privilege('authenticated', 'public.assign_role(uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Legacy role-assignment overload must remain service_role-only';
  END IF;
  IF position('aal2' IN lower(pg_get_functiondef('public.assign_role(uuid,text,text,text,uuid)'::regprocedure))) = 0
     OR position('aal2' IN lower(pg_get_functiondef('public.revoke_role(uuid,text,text)'::regprocedure))) = 0 THEN
    RAISE EXCEPTION 'Root governance RPCs must enforce AAL2';
  END IF;
  IF position('is_account_active(p_target_user)' IN pg_get_functiondef('public.assign_role(uuid,text,text,text,uuid)'::regprocedure)) > 0
     OR position('account_status = ''active''' IN pg_get_functiondef('public.assign_role(uuid,text,text,text,uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Root role assignment must check target account state without actor-scoped helper';
  END IF;
END;
$assert$;

COMMIT;
