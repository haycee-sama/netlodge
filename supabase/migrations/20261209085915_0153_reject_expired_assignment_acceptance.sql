-- NetLodge migration 0153: reject expired or not-yet-effective invitations.
BEGIN;

CREATE OR REPLACE FUNCTION public.accept_assignment(p_assignment_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_row public.property_agent_assignments;
  v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_role(v_actor, 'agent') THEN
    RAISE EXCEPTION 'Active agent account required';
  END IF;

  SELECT * INTO v_row
  FROM public.property_agent_assignments
  WHERE id = p_assignment_id
    AND agent_user_id = v_actor
    AND status = 'pending'
    AND starts_at <= current_date
    AND (expires_at IS NULL OR expires_at >= current_date)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not found, expired, or no longer pending'; END IF;

  UPDATE public.property_agent_assignments
  SET status = 'approved', approved_at = now(), approved_by = v_actor, updated_at = now()
  WHERE id = p_assignment_id
    AND agent_user_id = v_actor
    AND status = 'pending'
    AND starts_at <= current_date
    AND (expires_at IS NULL OR expires_at >= current_date)
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Assignment is no longer valid'; END IF;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'assignment.accepted', v_actor, 'property_agent_assignment', v_id, 'info',
    jsonb_build_object(
      'property_id', v_row.property_id,
      'landlord_user_id', v_row.landlord_user_id,
      'agent_user_id', v_actor,
      'scope', v_row.scope
    )
  );
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.accept_assignment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_assignment(uuid) TO authenticated;

COMMIT;
