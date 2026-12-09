-- Deprecate legacy manager-style assignment scopes.
-- NetLodge has one Agent role. Property operations are authorized only by
-- explicit per-assignment capability grants, never by assignment_scope.
BEGIN;

CREATE OR REPLACE FUNCTION public.create_property_agent_assignment(
  p_property_id uuid,
  p_agent_user_id uuid,
  p_scope public.assignment_scope,
  p_starts_at date,
  p_expires_at date
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_assignment_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'landlord.agents.invite')
     OR NOT public.owns_property(v_actor, p_property_id) THEN
    RAISE EXCEPTION 'Not authorized to invite an agent' USING ERRCODE = '42501';
  END IF;
  IF p_agent_user_id IS NULL OR p_agent_user_id = v_actor THEN
    RAISE EXCEPTION 'A different agent account is required' USING ERRCODE = '22023';
  END IF;
  IF p_scope IS DISTINCT FROM 'listing_agent'::public.assignment_scope THEN
    RAISE EXCEPTION 'Only listing_agent assignments are supported; delegate operational capabilities explicitly'
      USING ERRCODE = '22023';
  END IF;
  IF p_starts_at IS NULL OR (p_expires_at IS NOT NULL AND p_expires_at <= p_starts_at) THEN
    RAISE EXCEPTION 'Invalid assignment date range' USING ERRCODE = '22023';
  END IF;
  IF NOT private.agent_profile_is_active_agent(p_agent_user_id) THEN
    RAISE EXCEPTION 'Target account must be an active agent' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_property_id::text || ':' || p_agent_user_id::text, 0));
  IF EXISTS (
    SELECT 1 FROM public.property_agent_assignments
    WHERE property_id = p_property_id
      AND agent_user_id = p_agent_user_id
      AND status IN ('pending', 'approved')
  ) THEN
    RAISE EXCEPTION 'Agent already has a pending or approved assignment' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.property_agent_assignments (
    property_id, landlord_user_id, agent_user_id, scope, status, starts_at, expires_at
  ) VALUES (
    p_property_id, v_actor, p_agent_user_id, p_scope, 'pending', p_starts_at, p_expires_at
  ) RETURNING id INTO v_assignment_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'agent.assignment_created', v_actor, 'property_agent_assignment', v_assignment_id, 'info',
    jsonb_build_object('property_id', p_property_id, 'agent_user_id', p_agent_user_id, 'scope', p_scope)
  );
  RETURN v_assignment_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_property_for_verification(p_property_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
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
    AND public.has_active_assignment(v_actor, p_property_id);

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
$function$;

REVOKE ALL ON FUNCTION public.has_assignment_with_scope(uuid,uuid,public.assignment_scope)
  FROM PUBLIC, anon, authenticated;
DROP FUNCTION public.has_assignment_with_scope(uuid,uuid,public.assignment_scope);

DO $assert$
DECLARE v_create text; v_submit text;
BEGIN
  SELECT pg_get_functiondef('public.create_property_agent_assignment(uuid,uuid,assignment_scope,date,date)'::regprocedure) INTO v_create;
  SELECT pg_get_functiondef('public.submit_property_for_verification(uuid)'::regprocedure) INTO v_submit;
  IF position('p_scope IS DISTINCT FROM' in v_create)=0
     OR position('listing_agent' in v_create)=0
     OR position('public.has_active_assignment(v_actor, p_property_id)' in v_submit)=0
     OR to_regprocedure('public.has_assignment_with_scope(uuid,uuid,assignment_scope)') IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy Manager assignment scope deprecation invariants failed';
  END IF;
END;
$assert$;

COMMIT;
