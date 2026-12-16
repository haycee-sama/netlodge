-- Fix target-Agent validation in Phase 3 workflow INSERT policies.
-- The existing private.agent_assignment_is_current() predicate is caller-scoped:
-- it requires a.agent_user_id = self_profile_id(). That is correct when an Agent
-- checks their own assignment, but always rejects a different Agent selected as
-- the assignee by the authenticated creator. Validate the target Agent and the
-- exact grantor explicitly instead, without widening property scope.

BEGIN;

CREATE OR REPLACE FUNCTION private.agent_assignment_grant_is_current(
  p_assignment_id uuid,
  p_property_id uuid,
  p_agent_profile_id uuid,
  p_grantor_profile_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, private
AS $function$
  SELECT
    p_assignment_id IS NOT NULL
    AND p_property_id IS NOT NULL
    AND p_agent_profile_id IS NOT NULL
    AND p_grantor_profile_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_ownerships po
        ON po.property_id = a.property_id
       AND po.landlord_user_id = p_grantor_profile_id
      JOIN public.property_agent_assignment_permissions ap
        ON ap.assignment_id = a.id
       AND ap.granted_by = p_grantor_profile_id
       AND ap.revoked_at IS NULL
      WHERE a.id = p_assignment_id
        AND a.property_id = p_property_id
        AND a.agent_user_id = p_agent_profile_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
    );
$function$;

REVOKE ALL ON FUNCTION private.agent_assignment_grant_is_current(uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.agent_assignment_grant_is_current(uuid, uuid, uuid, uuid)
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
    OR EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_agent_assignment_permissions ap
        ON ap.assignment_id = a.id
      JOIN public.permissions p
        ON p.id = ap.permission_id
      WHERE a.agent_user_id = property_inspections.assigned_agent_profile_id
        AND a.property_id = property_inspections.property_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND ap.revoked_at IS NULL
        AND p.code IN (
          'agent.inspections.read_assigned',
          'agent.inspections.perform_assigned'
        )
        AND private.agent_profile_is_active_agent(
          property_inspections.assigned_agent_profile_id
        )
        AND private.agent_assignment_grant_is_current(
          a.id,
          property_inspections.property_id,
          property_inspections.assigned_agent_profile_id,
          ap.granted_by
        )
      GROUP BY a.id
      HAVING count(DISTINCT p.code) = 2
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
    OR EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_agent_assignment_permissions ap
        ON ap.assignment_id = a.id
      JOIN public.permissions p
        ON p.id = ap.permission_id
      WHERE a.agent_user_id = property_team_tasks.assigned_agent_profile_id
        AND a.property_id = property_team_tasks.property_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND ap.revoked_at IS NULL
        AND p.code = 'agent.team.read_assigned'
        AND private.agent_profile_is_active_agent(
          property_team_tasks.assigned_agent_profile_id
        )
        AND private.agent_assignment_grant_is_current(
          a.id,
          property_team_tasks.property_id,
          property_team_tasks.assigned_agent_profile_id,
          ap.granted_by
        )
    )
  )
);

DO $assert$
DECLARE
  v_inspection_check text;
  v_task_check text;
  v_helper_definer boolean;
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

  SELECT p.prosecdef, pg_get_functiondef(p.oid)
    INTO v_helper_definer, v_helper_definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'private'
    AND p.proname = 'agent_assignment_grant_is_current'
    AND pg_get_function_identity_arguments(p.oid) =
      'p_assignment_id uuid, p_property_id uuid, p_agent_profile_id uuid, p_grantor_profile_id uuid';

  IF v_inspection_check IS NULL
     OR v_inspection_check NOT ILIKE '%agent_assignment_grant_is_current%'
     OR v_inspection_check ILIKE '%agent_assignment_is_current%'
     OR v_inspection_check NOT ILIKE '%property_inspections.property_id%'
     OR v_task_check IS NULL
     OR v_task_check NOT ILIKE '%agent_assignment_grant_is_current%'
     OR v_task_check ILIKE '%agent_assignment_is_current%'
     OR v_task_check NOT ILIKE '%property_team_tasks.property_id%'
     OR v_helper_definer IS DISTINCT FROM true
     OR v_helper_definition IS NULL
     OR v_helper_definition NOT ILIKE '%a.agent_user_id = p_agent_profile_id%'
     OR v_helper_definition NOT ILIKE '%po.landlord_user_id = p_grantor_profile_id%'
     OR v_helper_definition NOT ILIKE '%ap.granted_by = p_grantor_profile_id%'
     OR v_helper_definition NOT ILIKE '%ap.revoked_at IS NULL%' THEN
    RAISE EXCEPTION 'Phase 3 target-Agent grant validation invariants failed';
  END IF;
END;
$assert$;

COMMIT;
