-- NetLodge migration 0139: fix permission revocation semantics and invitation acceptance.
-- A revoked direct override must stop affecting has_permission(). Admin invitation
-- acceptance is distinct from admin-initiated role assignment and must not call
-- assign_role(), which correctly prohibits self-assignment.

BEGIN;

CREATE OR REPLACE FUNCTION public.has_permission(
  p_user uuid DEFAULT auth.uid(),
  p_permission text DEFAULT NULL::text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_profile_id uuid;
  v_actor_id uuid;
  v_role text := auth.role();
  v_has boolean := false;
  v_denied boolean := false;
BEGIN
  SELECT p.id INTO v_profile_id
  FROM public.profiles p
  WHERE p.id = p_user OR p.auth_user_id = p_user
  LIMIT 1;

  IF v_profile_id IS NULL OR p_permission IS NULL OR btrim(p_permission) = '' THEN
    RETURN false;
  END IF;

  IF v_role = 'authenticated' THEN
    v_actor_id := public.self_profile_id();
    IF v_actor_id IS NULL OR v_profile_id IS DISTINCT FROM v_actor_id THEN
      RETURN false;
    END IF;
  ELSIF v_role IS DISTINCT FROM 'service_role'
    AND NOT (session_user = 'postgres' AND current_user = 'postgres') THEN
    RETURN false;
  END IF;

  IF NOT public.is_account_active(v_profile_id) THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_permissions up
    JOIN public.permissions p ON p.id = up.permission_id
    WHERE up.user_id = v_profile_id
      AND p.code = p_permission
      AND up.granted = false
      AND up.revoked_at IS NULL
  ) INTO v_denied;
  IF v_denied THEN RETURN false; END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_permissions up
    JOIN public.permissions p ON p.id = up.permission_id
    WHERE up.user_id = v_profile_id
      AND p.code = p_permission
      AND up.granted = true
      AND up.revoked_at IS NULL
  ) INTO v_has;
  IF v_has THEN RETURN true; END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.role_id = ur.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE ur.user_id = v_profile_id
      AND ur.status = 'active'
      AND (ur.expires_at IS NULL OR ur.expires_at > now())
      AND p.code = p_permission
  ) INTO v_has;

  RETURN v_has;
END;
$function$;

CREATE OR REPLACE FUNCTION public.accept_admin_invitation(
  p_invitation_id uuid,
  p_user_agent text DEFAULT NULL::text,
  p_correlation_id uuid DEFAULT NULL::uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_actor uuid;
  v_inv public.admin_invitations;
  v_profile_id uuid;
  v_role public.roles;
  v_assignment_id uuid;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM public.admin_invitations
  WHERE id = p_invitation_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found';
  END IF;

  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE id = v_actor
    AND email = v_inv.invitee_email;
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Invitation does not belong to your email address'
      USING ERRCODE = '42501';
  END IF;

  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Invitation is not pending (status: %)', v_inv.status;
  END IF;
  IF v_inv.expires_at IS NULL OR v_inv.expires_at <= now() THEN
    RAISE EXCEPTION 'Invitation has expired';
  END IF;

  SELECT * INTO v_role
  FROM public.roles
  WHERE name = v_inv.invited_role_name;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invited role no longer exists: %', v_inv.invited_role_name;
  END IF;

  IF v_role.name = 'root_admin' THEN
    IF NOT public.has_verified_mfa(v_actor) THEN
      RAISE EXCEPTION 'Verified MFA is required before accepting a root_admin invitation'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_role.is_assignable_via_api IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Role % is no longer assignable via the API', v_role.name
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = v_actor
      AND role_id = v_role.id
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'You already hold this role';
  END IF;

  INSERT INTO public.user_roles (
    user_id, role_id, status, assigned_by, assigned_at
  )
  VALUES (
    v_actor, v_role.id, 'active', v_inv.invited_by, now()
  )
  RETURNING id INTO v_assignment_id;

  UPDATE public.admin_invitations
  SET status = 'accepted',
      accepted_at = now(),
      accepted_by = v_actor,
      invitee_profile_id = v_actor,
      updated_at = now()
  WHERE id = p_invitation_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  VALUES (
    'admin.invitation_accepted', v_actor, 'admin_invitation', p_invitation_id, 'warning',
    jsonb_build_object(
      'invited_role', v_inv.invited_role_name,
      'invited_by', v_inv.invited_by,
      'role_assignment_id', v_assignment_id
    ),
    p_user_agent, p_correlation_id
  );

  RETURN p_invitation_id;
END;
$function$;

-- The explicit NULL expiry guard is in 0140; this migration also tightens
-- issue_admin_invitation to reject NULL expiry intervals.
CREATE OR REPLACE FUNCTION public.issue_admin_invitation(
  p_invitee_email extensions.citext,
  p_role_name text,
  p_reason text,
  p_user_agent text DEFAULT NULL::text,
  p_correlation_id uuid DEFAULT NULL::uuid,
  p_expires_after_days integer DEFAULT 7
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_actor uuid;
  v_role public.roles;
  v_invitee_profile uuid;
  v_invitation_id uuid;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'Reason is required'; END IF;
  IF length(p_reason) > 2000 THEN RAISE EXCEPTION 'Reason exceeds 2000 characters'; END IF;
  IF p_invitee_email IS NULL OR p_invitee_email !~ '^[^@]+@[^@]+\\.[^@]+$' THEN
    RAISE EXCEPTION 'Invalid invitee email format';
  END IF;

  IF p_expires_after_days IS NULL OR p_expires_after_days < 1 OR p_expires_after_days > 30 THEN
    RAISE EXCEPTION 'Invitation expiry must be between 1 and 30 days';
  END IF;

  SELECT id INTO v_invitee_profile
  FROM public.profiles
  WHERE email = p_invitee_email
  LIMIT 1;
  IF v_invitee_profile = v_actor THEN RAISE EXCEPTION 'Cannot invite yourself'; END IF;

  SELECT * INTO v_role FROM public.roles WHERE name = p_role_name;
  IF NOT FOUND THEN RAISE EXCEPTION 'Role not found: %', p_role_name; END IF;

  IF v_role.name = 'root_admin' THEN
    IF NOT public.has_permission(v_actor, 'admin.roles.assign_root') THEN
      RAISE EXCEPTION 'Missing permission: admin.roles.assign_root';
    END IF;
  ELSE
    IF NOT public.has_permission(v_actor, 'admin.roles.assign') THEN
      RAISE EXCEPTION 'Missing permission: admin.roles.assign';
    END IF;
    IF v_role.is_assignable_via_api IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Role % is not assignable via the API', p_role_name;
    END IF;
  END IF;

  IF v_invitee_profile IS NOT NULL AND public.has_role(v_invitee_profile, p_role_name) THEN
    RAISE EXCEPTION 'Invitee already holds role % actively', p_role_name;
  END IF;

  INSERT INTO public.admin_invitations (
    invited_by, invited_role_name, invitee_email, invitee_profile_id,
    invitation_reason, expires_at, correlation_id
  )
  VALUES (
    v_actor, p_role_name, p_invitee_email, v_invitee_profile,
    p_reason, now() + make_interval(days => p_expires_after_days),
    p_correlation_id
  )
  RETURNING id INTO v_invitation_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  VALUES (
    'admin.invitation_issued', v_actor, 'admin_invitation', v_invitation_id, 'warning',
    jsonb_build_object(
      'invitee_email', p_invitee_email,
      'invited_role', p_role_name,
      'expires_at', now() + make_interval(days => p_expires_after_days)
    ),
    p_user_agent, p_correlation_id
  );

  RETURN v_invitation_id;
END;
$function$;

COMMIT;
