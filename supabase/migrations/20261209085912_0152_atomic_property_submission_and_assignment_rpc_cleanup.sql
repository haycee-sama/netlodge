-- NetLodge migration 0152: consolidate assignment acceptance and make
-- property verification submission a single database transaction.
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
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not found or no longer pending'; END IF;

  UPDATE public.property_agent_assignments
  SET status = 'approved', approved_at = now(), approved_by = v_actor, updated_at = now()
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
REVOKE ALL ON FUNCTION public.accept_assignment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_assignment(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_property_for_verification(p_property_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_status public.property_status;
  v_is_owner boolean;
  v_is_listing_agent boolean;
  v_case_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Active account required';
  END IF;

  v_is_owner := public.owns_property(v_actor, p_property_id)
    AND public.has_permission(v_actor, 'landlord.properties.submit_verification');
  v_is_listing_agent := public.has_role(v_actor, 'agent')
    AND public.has_assignment_with_scope(v_actor, p_property_id, 'listing_agent');

  IF NOT v_is_owner AND NOT v_is_listing_agent THEN
    RAISE EXCEPTION 'Property submission is not authorized';
  END IF;

  SELECT status INTO v_status
  FROM public.properties
  WHERE id = p_property_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Property not found'; END IF;

  IF (v_is_owner AND v_status <> 'draft')
     OR (v_is_listing_agent AND NOT v_is_owner AND v_status NOT IN ('draft', 'unpublished')) THEN
    RAISE EXCEPTION 'Property is not in a submittable state';
  END IF;

  UPDATE public.properties
  SET status = 'pending_verification', updated_at = now()
  WHERE id = p_property_id;

  INSERT INTO public.verification_cases (
    entity_type, entity_property_id, status, submitted_at
  ) VALUES (
    'property', p_property_id, 'pending', now()
  )
  RETURNING id INTO v_case_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'property.submitted_for_verification', v_actor, 'property', p_property_id, 'info',
    jsonb_build_object('verification_case_id', v_case_id, 'previous_status', v_status,
                       'new_status', 'pending_verification')
  );
  RETURN v_case_id;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_property_for_verification(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_property_for_verification(uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.accept_property_agent_assignment(uuid);

COMMIT;
