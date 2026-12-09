-- NetLodge migration 0157: landlord assignment transitions are atomic and audited.
BEGIN;

CREATE OR REPLACE FUNCTION public.approve_property_agent_assignment(p_assignment_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_assignment public.property_agent_assignments;
  v_agent_active boolean;
  v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'landlord.agents.authorize') THEN
    RAISE EXCEPTION 'Not authorized to approve this assignment' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_assignment
  FROM public.property_agent_assignments
  WHERE id = p_assignment_id AND landlord_user_id = v_actor AND status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not pending or not available'; END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    JOIN public.roles r ON r.id = ur.role_id
    WHERE p.id = v_assignment.agent_user_id
      AND p.account_status = 'active'
      AND r.name = 'agent'
      AND ur.status = 'active'
      AND ur.assigned_at <= now()
      AND ur.revoked_at IS NULL
      AND (ur.expires_at IS NULL OR ur.expires_at > now())
  ) INTO v_agent_active;
  IF NOT v_agent_active THEN
    RAISE EXCEPTION 'Target agent account is no longer active' USING ERRCODE = '22023';
  END IF;

  UPDATE public.property_agent_assignments
  SET status = 'approved', approved_at = now(), approved_by = v_actor, updated_at = now()
  WHERE id = p_assignment_id AND landlord_user_id = v_actor AND status = 'pending'
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Assignment changed before approval'; END IF;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'agent.assignment_approved', v_actor, 'property_agent_assignment', v_id, 'info',
    jsonb_build_object('property_id', v_assignment.property_id, 'agent_user_id', v_assignment.agent_user_id)
  );
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.approve_property_agent_assignment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_property_agent_assignment(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_property_agent_assignment(
  p_assignment_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_assignment public.property_agent_assignments;
  v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'landlord.agents.revoke') THEN
    RAISE EXCEPTION 'Not authorized to revoke this assignment' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NOT NULL AND (btrim(p_reason) = '' OR length(p_reason) > 500) THEN
    RAISE EXCEPTION 'Invalid revocation reason' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_assignment
  FROM public.property_agent_assignments
  WHERE id = p_assignment_id AND landlord_user_id = v_actor
  FOR UPDATE;
  IF NOT FOUND OR v_assignment.status = 'revoked' THEN
    RAISE EXCEPTION 'Assignment already revoked or not available'; 
  END IF;

  UPDATE public.property_agent_assignments
  SET status = 'revoked', revoked_at = now(), revoked_by = v_actor, updated_at = now()
  WHERE id = p_assignment_id AND landlord_user_id = v_actor AND status = v_assignment.status
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Assignment changed before revocation'; END IF;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'agent.assignment_revoked', v_actor, 'property_agent_assignment', v_id, 'warning',
    jsonb_build_object('property_id', v_assignment.property_id,
      'agent_user_id', v_assignment.agent_user_id, 'previous_status', v_assignment.status,
      'reason', p_reason)
  );
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_property_agent_assignment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_property_agent_assignment(uuid, text) TO authenticated;

COMMIT;
