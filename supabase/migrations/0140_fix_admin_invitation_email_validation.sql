-- NetLodge migration 0140: use a slash-free email regex in the invitation RPC.
-- This follows up 0139's NULL-expiry validation. Bracket expression [.] matches
-- a literal dot without relying on string-literal backslash escaping.

BEGIN;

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
  IF p_invitee_email IS NULL OR p_invitee_email::text !~ '^[^@]+@[^@]+[.][^@]+$' THEN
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
