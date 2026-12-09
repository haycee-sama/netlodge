-- Keep the current-owner predicate out of the exposed PostgREST schema.
BEGIN;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.agent_assignment_is_current(
  p_assignment_id uuid,
  p_property_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
  SELECT
    p_assignment_id IS NOT NULL
    AND p_property_id IS NOT NULL
    AND public.self_profile_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_ownerships po
        ON po.property_id = a.property_id
       AND po.landlord_user_id = a.landlord_user_id
      WHERE a.id = p_assignment_id
        AND a.property_id = p_property_id
        AND a.agent_user_id = public.self_profile_id()
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
    );
$function$;

REVOKE ALL ON FUNCTION private.agent_assignment_is_current(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.agent_assignment_is_current(uuid, uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.has_agent_assignment_permission(
  p_user uuid,
  p_property_id uuid,
  p_permission_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, auth, private
AS $function$
  SELECT
    p_user IS NOT NULL
    AND p_property_id IS NOT NULL
    AND p_permission_code IN (
      'agent.properties.update_assigned',
      'agent.properties.media.manage_assigned',
      'agent.units.manage_assigned',
      'agent.maintenance.read_assigned',
      'agent.maintenance.create_assigned',
      'agent.maintenance.assign_assigned',
      'agent.maintenance.update_assigned',
      'agent.inspections.read_assigned',
      'agent.inspections.schedule_assigned',
      'agent.inspections.perform_assigned',
      'agent.inspections.verify_assigned',
      'agent.tenants.read_assigned',
      'agent.tenants.coordinate_assigned',
      'agent.tenants.complaints.manage_assigned',
      'agent.bookings.coordinate_assigned',
      'agent.team.read_assigned',
      'agent.team.assign_tasks_assigned',
      'agent.operations.reports.read_assigned'
    )
    AND p_user IN (public.self_profile_id(), auth.uid())
    AND public.is_account_active(public.self_profile_id())
    AND public.has_role(public.self_profile_id(), 'agent')
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_agent_assignment_permissions ap
        ON ap.assignment_id = a.id
      JOIN public.permissions p
        ON p.id = ap.permission_id
      WHERE a.agent_user_id = public.self_profile_id()
        AND a.property_id = p_property_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND ap.revoked_at IS NULL
        AND p.code = p_permission_code
        AND private.agent_assignment_is_current(a.id, a.property_id)
    );
$function$;

DROP FUNCTION public.agent_assignment_is_current(uuid, uuid);

DO $assert$
DECLARE
  v_private_helper_definer boolean;
  v_public_helper_invoker boolean;
  v_public_helper_def text;
BEGIN
  SELECT p.prosecdef INTO v_private_helper_definer
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'private'
    AND p.proname = 'agent_assignment_is_current'
    AND pg_get_function_identity_arguments(p.oid) = 'p_assignment_id uuid, p_property_id uuid';

  SELECT NOT p.prosecdef INTO v_public_helper_invoker
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'has_agent_assignment_permission'
    AND pg_get_function_identity_arguments(p.oid) = 'p_user uuid, p_property_id uuid, p_permission_code text';

  SELECT pg_get_functiondef('public.has_agent_assignment_permission(uuid, uuid, text)'::regprocedure)
    INTO v_public_helper_def;

  IF v_private_helper_definer IS DISTINCT FROM true
     OR v_public_helper_invoker IS DISTINCT FROM true
     OR position('private.agent_assignment_is_current' in v_public_helper_def) = 0
     OR to_regprocedure('public.agent_assignment_is_current(uuid,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'Private current-owner Agent guard was not installed correctly';
  END IF;
END;
$assert$;

COMMIT;
