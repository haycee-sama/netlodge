-- The delegated permission predicate is an allowlist. Add the read-only
-- Agent booking capability so the RLS policy introduced in Phase 4 can
-- evaluate the explicit assignment grant rather than default-denying it.
BEGIN;

CREATE OR REPLACE FUNCTION public.has_agent_assignment_permission(
  p_user uuid,
  p_property_id uuid,
  p_permission_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'auth'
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
      'agent.bookings.read_assigned',
      'agent.bookings.coordinate_assigned',
      'agent.team.read_assigned',
      'agent.team.assign_tasks_assigned',
      'agent.team.tasks.update_assigned',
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
    );
$function$;

DO $assert$
BEGIN
  IF NOT position(
    'agent.bookings.read_assigned'
    IN pg_get_functiondef('public.has_agent_assignment_permission(uuid,uuid,text)'::regprocedure)
  ) > 0 THEN
    RAISE EXCEPTION 'Agent booking-read permission is not allowlisted';
  END IF;
END;
$assert$;

COMMIT;
