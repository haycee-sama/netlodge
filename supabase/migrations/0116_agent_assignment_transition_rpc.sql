-- NetLodge migration 0116: atomic agent assignment accept/reject RPCs.
-- Authorization is enforced inside each SECURITY DEFINER function; no broad
-- agent UPDATE policy is added to property_agent_assignments.

BEGIN;

CREATE OR REPLACE FUNCTION public.accept_assignment(p_assignment_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_actor uuid;
  v_row public.property_agent_assignments;
  v_id uuid;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO v_row
  FROM public.property_agent_assignments
  WHERE id = p_assignment_id
    AND agent_user_id = v_actor
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not found'; END IF;

  UPDATE public.property_agent_assignments
  SET status = 'approved',
      approved_at = now(),
      approved_by = v_actor,
      updated_at = now()
  WHERE id = p_assignment_id
    AND agent_user_id = v_actor
    AND status = 'pending'
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN RAISE EXCEPTION 'Assignment is no longer pending'; END IF;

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

CREATE OR REPLACE FUNCTION public.reject_assignment(
  p_assignment_id uuid,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_actor uuid;
  v_row public.property_agent_assignments;
  v_id uuid;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Reason is required';
  END IF;
  IF length(p_reason) > 1000 THEN RAISE EXCEPTION 'Reason exceeds 1000 characters'; END IF;

  SELECT * INTO v_row
  FROM public.property_agent_assignments
  WHERE id = p_assignment_id
    AND agent_user_id = v_actor
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not found'; END IF;

  UPDATE public.property_agent_assignments
  SET status = 'rejected',
      rejection_reason = p_reason,
      updated_at = now()
  WHERE id = p_assignment_id
    AND agent_user_id = v_actor
    AND status = 'pending'
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN RAISE EXCEPTION 'Assignment is no longer pending'; END IF;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'assignment.rejected', v_actor, 'property_agent_assignment', v_id, 'warning',
    jsonb_build_object(
      'property_id', v_row.property_id,
      'landlord_user_id', v_row.landlord_user_id,
      'agent_user_id', v_actor,
      'scope', v_row.scope,
      'reason', p_reason
    )
  );

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_assignment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_assignment(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.reject_assignment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_assignment(uuid, text) TO authenticated;

COMMENT ON FUNCTION public.accept_assignment(uuid) IS
  'Atomically accepts the authenticated agent''s pending property assignment and writes an audit event.';
COMMENT ON FUNCTION public.reject_assignment(uuid, text) IS
  'Atomically rejects the authenticated agent''s pending property assignment and writes an audit event.';

COMMIT;
