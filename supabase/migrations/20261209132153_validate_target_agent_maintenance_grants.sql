-- The public has_agent_assignment_permission helper intentionally accepts
-- only the current caller. SECURITY DEFINER assignment RPCs must validate a
-- different target Agent through the private profile/assignment predicates.
CREATE OR REPLACE FUNCTION public.assign_maintenance_request(
  p_request_id uuid,
  p_assigned_agent_profile_id uuid,
  p_assignment_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_property_id uuid;
  v_status text;
  v_assignment_id uuid;
  v_target_has_capabilities boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING errcode = '28000', message = 'Authentication required';
  END IF;

  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION USING errcode = '28000', message = 'Profile not found';
  END IF;

  IF p_request_id IS NULL OR p_assigned_agent_profile_id IS NULL THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'Request and assignee are required';
  END IF;

  IF p_assignment_note IS NOT NULL AND length(btrim(p_assignment_note)) > 1000 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'Assignment note is too long';
  END IF;

  SELECT r.property_id, r.status
    INTO v_property_id, v_status
  FROM public.maintenance_requests r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = 'P0002', message = 'Maintenance request not found';
  END IF;

  IF NOT (
    public.owns_property(v_actor, v_property_id)
    OR public.has_agent_assignment_permission(v_actor, v_property_id, 'agent.maintenance.assign_assigned')
  ) THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'Not authorized to assign maintenance work';
  END IF;

  IF NOT private.agent_profile_is_active_agent(p_assigned_agent_profile_id) THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'Assignee must be an active Agent';
  END IF;

  SELECT count(DISTINCT p.code) = 2
    INTO v_target_has_capabilities
  FROM public.property_agent_assignments a
  JOIN public.property_agent_assignment_permissions ap ON ap.assignment_id = a.id
  JOIN public.permissions p ON p.id = ap.permission_id
  WHERE a.agent_user_id = p_assigned_agent_profile_id
    AND a.property_id = v_property_id
    AND a.status = 'approved'
    AND a.starts_at <= current_date
    AND (a.expires_at IS NULL OR a.expires_at >= current_date)
    AND ap.revoked_at IS NULL
    AND p.code IN ('agent.maintenance.read_assigned','agent.maintenance.update_assigned')
    AND private.agent_assignment_is_current(a.id, a.property_id, ap.granted_by);

  IF NOT coalesce(v_target_has_capabilities, false) THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'Assignee must have current maintenance read and update capabilities on this property';
  END IF;

  IF v_status NOT IN ('submitted', 'triaged', 'assigned') THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'Request is not in an assignable state';
  END IF;

  UPDATE public.maintenance_assignments
  SET unassigned_at = now()
  WHERE request_id = p_request_id AND unassigned_at IS NULL;

  INSERT INTO public.maintenance_assignments (
    request_id, assigned_agent_profile_id, assigned_by_profile_id, assignment_note
  ) VALUES (
    p_request_id, p_assigned_agent_profile_id, v_actor, nullif(btrim(p_assignment_note), '')
  )
  RETURNING id INTO v_assignment_id;

  UPDATE public.maintenance_requests
  SET status = 'assigned', updated_at = now()
  WHERE id = p_request_id;

  INSERT INTO public.maintenance_work_updates (
    request_id, actor_profile_id, visibility, update_type, message
  ) VALUES (
    p_request_id, v_actor, 'internal', 'assignment',
    'Maintenance work assigned to an Agent with current maintenance capabilities on this property.'
  );

  RETURN v_assignment_id;
END;
$function$;
