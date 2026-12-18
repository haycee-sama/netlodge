-- Require at least one effective current-owner grant for Agent assignment
-- reads. This closes stale read access after the original grantor loses title.
BEGIN;

CREATE OR REPLACE FUNCTION private.agent_assignment_has_current_grant(
  p_assignment_id uuid,
  p_property_id uuid,
  p_agent_profile_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, private
AS $function$
  SELECT p_assignment_id IS NOT NULL
    AND p_property_id IS NOT NULL
    AND p_agent_profile_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_agent_assignment_permissions ap
        ON ap.assignment_id = a.id
      JOIN public.property_ownerships po
        ON po.property_id = a.property_id
       AND po.landlord_user_id = ap.granted_by
      WHERE a.id = p_assignment_id
        AND a.property_id = p_property_id
        AND a.agent_user_id = p_agent_profile_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND ap.revoked_at IS NULL
    );
$function$;
REVOKE ALL ON FUNCTION private.agent_assignment_has_current_grant(uuid,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.agent_assignment_has_current_grant(uuid,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.has_active_assignment(p_user uuid, p_property_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, auth, private
AS $function$
DECLARE
  v_actor_id uuid;
  v_subject_profile uuid;
  v_role text := auth.role();
BEGIN
  IF v_role = 'authenticated' THEN
    v_actor_id := public.self_profile_id();
    IF p_user IS DISTINCT FROM v_actor_id AND p_user IS DISTINCT FROM auth.uid() THEN
      RETURN false;
    END IF;
  ELSIF v_role IS DISTINCT FROM 'service_role'
    AND NOT (session_user = 'postgres' AND current_user = 'postgres') THEN
    RETURN false;
  END IF;

  SELECT p.id INTO v_subject_profile
  FROM public.profiles p
  WHERE p.id = p_user OR p.auth_user_id = p_user
  LIMIT 1;
  IF v_subject_profile IS NULL
     OR NOT public.is_account_active(v_subject_profile)
     OR NOT public.has_role(v_subject_profile, 'agent') THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.property_agent_assignments paa
    WHERE paa.agent_user_id = v_subject_profile
      AND paa.property_id = p_property_id
      AND private.agent_assignment_has_current_grant(
        paa.id, paa.property_id, paa.agent_user_id
      )
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.has_active_assignment(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_active_assignment(uuid,uuid) TO authenticated;

DROP POLICY IF EXISTS assignments_select_landlord_or_agent
  ON public.property_agent_assignments;
CREATE POLICY assignments_select_landlord_or_agent
ON public.property_agent_assignments
FOR SELECT TO authenticated
USING (
  public.owns_property(public.self_profile_id(), property_id)
  OR (
    agent_user_id = public.self_profile_id()
    AND private.agent_assignment_has_current_grant(id, property_id, agent_user_id)
  )
  OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
);

DROP POLICY IF EXISTS agent_assignment_permissions_select_participants
  ON public.property_agent_assignment_permissions;
CREATE POLICY agent_assignment_permissions_select_participants
ON public.property_agent_assignment_permissions
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    WHERE a.id = assignment_id
      AND (
        (
          a.agent_user_id = public.self_profile_id()
          AND private.agent_assignment_is_current(a.id, a.property_id, granted_by)
        )
        OR public.owns_property(public.self_profile_id(), a.property_id)
        OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
      )
  )
);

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
  v_is_listing_agent := public.has_agent_assignment_permission(
    v_actor, p_property_id, 'agent.properties.update_assigned'
  );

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

DO $assert$
DECLARE v_active text; v_submit text;
BEGIN
  SELECT pg_get_functiondef('public.has_active_assignment(uuid,uuid)'::regprocedure) INTO v_active;
  SELECT pg_get_functiondef('public.submit_property_for_verification(uuid)'::regprocedure) INTO v_submit;
  IF to_regprocedure('private.agent_assignment_has_current_grant(uuid,uuid,uuid)') IS NULL
     OR position('private.agent_assignment_has_current_grant' in v_active)=0
     OR position('public.has_agent_assignment_permission' in v_submit)=0
     OR (SELECT prosecdef FROM pg_proc WHERE oid='public.has_active_assignment(uuid,uuid)'::regprocedure) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Current-owner assignment access invariants failed';
  END IF;
END;
$assert$;

COMMIT;
