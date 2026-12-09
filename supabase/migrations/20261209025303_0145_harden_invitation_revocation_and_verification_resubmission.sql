-- NetLodge migration 0145: harden admin invitation revocation and verification resubmission.

BEGIN;

CREATE OR REPLACE FUNCTION public.revoke_admin_invitation(
  p_invitation_id uuid,
  p_reason text,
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
  v_required_permission text;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'Reason is required'; END IF;
  IF length(p_reason) > 2000 THEN RAISE EXCEPTION 'Reason exceeds 2000 characters'; END IF;

  SELECT * INTO v_inv
  FROM public.admin_invitations
  WHERE id = p_invitation_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not found'; END IF;
  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Invitation is not pending (status: %)', v_inv.status;
  END IF;

  v_required_permission := CASE
    WHEN v_inv.invited_role_name = 'root_admin' THEN 'admin.roles.assign_root'
    ELSE 'admin.roles.assign'
  END;
  IF NOT public.has_permission(v_actor, v_required_permission) THEN
    RAISE EXCEPTION 'Missing permission: %', v_required_permission USING ERRCODE = '42501';
  END IF;

  UPDATE public.admin_invitations
  SET status = 'revoked', revoked_at = now(), revoked_by = v_actor,
      decision_reason = p_reason, updated_at = now()
  WHERE id = p_invitation_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  VALUES (
    'admin.invitation_revoked', v_actor, 'admin_invitation', p_invitation_id, 'warning',
    jsonb_build_object('reason', p_reason, 'invited_by', v_inv.invited_by, 'invited_role', v_inv.invited_role_name),
    p_user_agent, p_correlation_id
  );

  RETURN p_invitation_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.resubmit_verification_case(p_case_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_actor uuid;
  v_case public.verification_cases;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;

  SELECT * INTO v_case FROM public.verification_cases WHERE id = p_case_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Case not found'; END IF;
  IF v_case.entity_user_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Not your case' USING ERRCODE = '42501';
  END IF;
  IF v_case.status NOT IN ('rejected', 'resubmission_required') THEN
    RAISE EXCEPTION 'Case status % is not resubmittable', v_case.status;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.verification_documents vd WHERE vd.verification_case_id = p_case_id
  ) THEN
    RAISE EXCEPTION 'Cannot resubmit a case with no uploaded documents' USING ERRCODE = '23502';
  END IF;

  UPDATE public.verification_cases
  SET status = 'pending', submitted_at = now(), reviewed_at = NULL,
      decision_notes = NULL, updated_at = now()
  WHERE id = p_case_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity
  )
  VALUES ('verification.submitted', v_actor, 'verification_case', p_case_id, 'info');

  RETURN p_case_id;
END;
$function$;

COMMIT;
