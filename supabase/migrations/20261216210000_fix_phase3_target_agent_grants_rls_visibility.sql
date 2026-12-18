-- Resolve target-Agent grants inside a narrowly scoped SECURITY DEFINER helper.
-- Direct policy joins were filtered by the caller's RLS visibility, even though
-- the selected Agent's grants were valid. Keep caller authorization in the
-- policies; move only target-assignment/grant validation behind this helper.

BEGIN;

CREATE OR REPLACE FUNCTION private.agent_assignment_target_has_grants(
  p_property_id uuid,
  p_agent_profile_id uuid,
  p_required_permission_codes text[]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, private
AS $function$
  SELECT
    p_property_id IS NOT NULL
    AND p_agent_profile_id IS NOT NULL
    AND p_required_permission_codes IS NOT NULL
    AND cardinality(p_required_permission_codes) > 0
    AND private.agent_profile_is_active_agent(p_agent_profile_id)
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_ownerships po
        ON po.property_id = a.property_id
      JOIN public.property_agent_assignment_permissions ap
        ON ap.assignment_id = a.id
       AND ap.granted_by = po.landlord_user_id
       AND ap.revoked_at IS NULL
      JOIN public.permissions p
        ON p.id = ap.permission_id
      WHERE a.property_id = p_property_id
        AND a.agent_user_id = p_agent_profile_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND p.code = ANY (p_required_permission_codes)
      GROUP BY a.id
      HAVING count(DISTINCT p.code) = cardinality(p_required_permission_codes)
    );
$function$;

REVOKE ALL ON FUNCTION private.agent_assignment_target_has_grants(uuid, uuid, text[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.agent_assignment_target_has_grants(uuid, uuid, text[])
  TO authenticated;

DROP POLICY IF EXISTS property_inspections_insert_authorized
  ON public.property_inspections;
CREATE POLICY property_inspections_insert_authorized
ON public.property_inspections
FOR INSERT TO authenticated
WITH CHECK (
  created_by_profile_id = public.self_profile_id()
  AND (
    public.owns_property(public.self_profile_id(), property_id)
    OR public.has_agent_assignment_permission(
      public.self_profile_id(), property_id, 'agent.inspections.schedule_assigned'
    )
  )
  AND (
    assigned_agent_profile_id IS NULL
    OR private.agent_assignment_target_has_grants(
      property_id,
      assigned_agent_profile_id,
      ARRAY[
        'agent.inspections.read_assigned',
        'agent.inspections.perform_assigned'
      ]::text[]
    )
  )
);

DROP POLICY IF EXISTS property_team_tasks_insert_authorized
  ON public.property_team_tasks;
CREATE POLICY property_team_tasks_insert_authorized
ON public.property_team_tasks
FOR INSERT TO authenticated
WITH CHECK (
  created_by_profile_id = public.self_profile_id()
  AND (
    public.owns_property(public.self_profile_id(), property_id)
    OR public.has_agent_assignment_permission(
      public.self_profile_id(), property_id, 'agent.team.assign_tasks_assigned'
    )
  )
  AND (
    assigned_agent_profile_id IS NULL
    OR private.agent_assignment_target_has_grants(
      property_id,
      assigned_agent_profile_id,
      ARRAY['agent.team.read_assigned']::text[]
    )
  )
);

DO $assert$
DECLARE
  v_inspection_check text;
  v_task_check text;
  v_helper_definer boolean;
  v_helper_config text[];
  v_helper_definition text;
BEGIN
  SELECT with_check INTO v_inspection_check
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'property_inspections'
    AND policyname = 'property_inspections_insert_authorized'
    AND cmd = 'INSERT';

  SELECT with_check INTO v_task_check
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'property_team_tasks'
    AND policyname = 'property_team_tasks_insert_authorized'
    AND cmd = 'INSERT';

  SELECT p.prosecdef, p.proconfig, pg_get_functiondef(p.oid)
    INTO v_helper_definer, v_helper_config, v_helper_definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'private'
    AND p.proname = 'agent_assignment_target_has_grants'
    AND pg_get_function_identity_arguments(p.oid) =
      'p_property_id uuid, p_agent_profile_id uuid, p_required_permission_codes text[]';

  IF v_inspection_check IS NULL
     OR v_inspection_check NOT ILIKE '%agent_assignment_target_has_grants%'
     OR v_inspection_check ILIKE '%property_agent_assignment_permissions%'
     OR v_task_check IS NULL
     OR v_task_check NOT ILIKE '%agent_assignment_target_has_grants%'
     OR v_task_check ILIKE '%property_agent_assignment_permissions%'
     OR v_helper_definer IS DISTINCT FROM true
     OR NOT coalesce(v_helper_config @> ARRAY['search_path=pg_catalog, public, auth, private'], false)
     OR v_helper_definition IS NULL
     OR v_helper_definition NOT ILIKE '%ap.granted_by = po.landlord_user_id%'
     OR v_helper_definition NOT ILIKE '%ap.revoked_at IS NULL%'
     OR v_helper_definition NOT ILIKE '%a.status = ''approved''%'
     OR v_helper_definition NOT ILIKE '%agent_profile_is_active_agent%' THEN
    RAISE EXCEPTION 'Phase 3 target-Agent RLS-safe grant validation invariants failed';
  END IF;
END;
$assert$;

COMMIT;
