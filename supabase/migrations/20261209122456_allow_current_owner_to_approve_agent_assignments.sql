-- Current property owners, not only the historical assignment creator,
-- may approve a pending Agent assignment.
BEGIN;
CREATE OR REPLACE FUNCTION public.approve_property_agent_assignment(p_assignment_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, private
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_assignment public.property_agent_assignments;
  v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'landlord.agents.authorize') THEN
    RAISE EXCEPTION 'Not authorized to approve this assignment' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_assignment
  FROM public.property_agent_assignments
  WHERE id = p_assignment_id
    AND public.owns_property(v_actor, property_id)
    AND status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment not pending or not available';
  END IF;

  IF NOT private.agent_profile_is_active_agent(v_assignment.agent_user_id) THEN
    RAISE EXCEPTION 'Target agent account is no longer active' USING ERRCODE = '22023';
  END IF;

  UPDATE public.property_agent_assignments
  SET status = 'approved', approved_at = now(), approved_by = v_actor, updated_at = now()
  WHERE id = p_assignment_id
    AND status = 'pending'
    AND public.owns_property(v_actor, property_id)
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Assignment changed before approval';
  END IF;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'agent.assignment_approved', v_actor, 'property_agent_assignment', v_id, 'info',
    jsonb_build_object(
      'property_id', v_assignment.property_id,
      'agent_user_id', v_assignment.agent_user_id,
      'original_landlord_user_id', v_assignment.landlord_user_id,
      'approved_by_current_owner', true
    )
  );
  RETURN v_id;
END;
$function$;

DO $assert$
DECLARE v_def text;
BEGIN
  SELECT pg_get_functiondef('public.approve_property_agent_assignment(uuid)'::regprocedure) INTO v_def;
  IF position('owns_property(v_actor, property_id)' in v_def)=0
     OR position('landlord_user_id = v_actor' in v_def)>0
     OR position('private.agent_profile_is_active_agent' in v_def)=0
     OR (SELECT prosecdef FROM pg_proc WHERE oid='public.approve_property_agent_assignment(uuid)'::regprocedure) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Current-owner assignment approval invariants failed';
  END IF;
END;
$assert$;
COMMIT;
