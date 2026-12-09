-- Prevent delegated Agent authority from surviving a property ownership change.
-- A grant remains valid only while its original grantor is still a recorded owner.
-- The current owner may revoke stale assignments even when another owner created them.
BEGIN;

CREATE OR REPLACE FUNCTION public.agent_assignment_is_current(
  p_assignment_id uuid,
  p_property_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
  SELECT
    p_assignment_id IS NOT NULL
    AND p_property_id IS NOT NULL
    AND public.self_profile_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_ownerships po
        ON po.property_id = a.property_id
       AND po.landlord_user_id = a.landlord_user_id
      WHERE a.id = p_assignment_id
        AND a.property_id = p_property_id
        AND a.agent_user_id = public.self_profile_id()
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
    );
$function$;

REVOKE ALL ON FUNCTION public.agent_assignment_is_current(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agent_assignment_is_current(uuid, uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.has_agent_assignment_permission(
  p_user uuid,
  p_property_id uuid,
  p_permission_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $function$
  SELECT
    p_user IS NOT NULL
    AND p_property_id IS NOT NULL
    AND p_permission_code IN (
      'agent.properties.update_assigned',
      'agent.properties.media.manage_assigned',
      'agent.units.manage_assigned',
      'agent.maintenance.read_assigned',
      'agent.maintenance.create_assigned',
      'agent.maintenance.assign_assigned',
      'agent.maintenance.update_assigned',
      'agent.inspections.read_assigned',
      'agent.inspections.schedule_assigned',
      'agent.inspections.perform_assigned',
      'agent.inspections.verify_assigned',
      'agent.tenants.read_assigned',
      'agent.tenants.coordinate_assigned',
      'agent.tenants.complaints.manage_assigned',
      'agent.bookings.coordinate_assigned',
      'agent.team.read_assigned',
      'agent.team.assign_tasks_assigned',
      'agent.operations.reports.read_assigned'
    )
    AND p_user IN (public.self_profile_id(), auth.uid())
    AND public.is_account_active(public.self_profile_id())
    AND public.has_role(public.self_profile_id(), 'agent')
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_agent_assignment_permissions ap
        ON ap.assignment_id = a.id
      JOIN public.permissions p
        ON p.id = ap.permission_id
      WHERE a.agent_user_id = public.self_profile_id()
        AND a.property_id = p_property_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND ap.revoked_at IS NULL
        AND p.code = p_permission_code
        AND public.agent_assignment_is_current(a.id, a.property_id)
    );
$function$;

REVOKE ALL ON FUNCTION public.has_agent_assignment_permission(uuid, uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_agent_assignment_permission(uuid, uuid, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_property_agent_assignment(
  p_assignment_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_assignment public.property_agent_assignments;
  v_id uuid;
BEGIN
  IF v_actor IS NULL
     OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'landlord.agents.revoke') THEN
    RAISE EXCEPTION 'Not authorized to revoke this assignment'
      USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NOT NULL
     AND (btrim(p_reason) = '' OR length(p_reason) > 500) THEN
    RAISE EXCEPTION 'Invalid revocation reason'
      USING ERRCODE = '22023';
  END IF;

  -- Authorization is based on current ownership, not the historical
  -- landlord_user_id stored when the assignment was originally created.
  SELECT * INTO v_assignment
  FROM public.property_agent_assignments
  WHERE id = p_assignment_id
    AND public.owns_property(v_actor, property_id)
  FOR UPDATE;

  IF NOT FOUND OR v_assignment.status = 'revoked' THEN
    RAISE EXCEPTION 'Assignment already revoked or not available'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.property_agent_assignments
  SET status = 'revoked',
      revoked_at = now(),
      revoked_by = v_actor,
      updated_at = now()
  WHERE id = p_assignment_id
    AND status = v_assignment.status
    AND public.owns_property(v_actor, property_id)
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Assignment changed before revocation'
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'agent.assignment_revoked', v_actor, 'property_agent_assignment', v_id, 'warning',
    jsonb_build_object(
      'property_id', v_assignment.property_id,
      'agent_user_id', v_assignment.agent_user_id,
      'original_landlord_user_id', v_assignment.landlord_user_id,
      'revoked_by_current_owner', true,
      'previous_status', v_assignment.status,
      'reason', p_reason
    )
  );

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.revoke_property_agent_assignment(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_property_agent_assignment(uuid, text)
  TO authenticated;

DO $assert$
DECLARE
  v_helper_definer boolean;
  v_permission_invoker boolean;
  v_revoke_def text;
BEGIN
  SELECT p.prosecdef INTO v_helper_definer
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'agent_assignment_is_current'
    AND pg_get_function_identity_arguments(p.oid) = 'p_assignment_id uuid, p_property_id uuid';

  SELECT NOT p.prosecdef INTO v_permission_invoker
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'has_agent_assignment_permission'
    AND pg_get_function_identity_arguments(p.oid) = 'p_user uuid, p_property_id uuid, p_permission_code text';

  SELECT pg_get_functiondef('public.revoke_property_agent_assignment(uuid, text)'::regprocedure)
    INTO v_revoke_def;

  IF v_helper_definer IS DISTINCT FROM true
     OR v_permission_invoker IS DISTINCT FROM true
     OR position('owns_property' in v_revoke_def) = 0
     OR position('landlord_user_id = v_actor' in v_revoke_def) > 0 THEN
    RAISE EXCEPTION 'Current-owner Agent assignment guards are not installed correctly';
  END IF;
END;
$assert$;

COMMIT;
