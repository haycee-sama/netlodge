-- Keep the direct authenticated grant policy in sync with the
-- landlord permission-replacement RPC allowlist.
BEGIN;

DROP POLICY IF EXISTS agent_assignment_permissions_insert_owner
  ON public.property_agent_assignment_permissions;

CREATE POLICY agent_assignment_permissions_insert_owner
ON public.property_agent_assignment_permissions
FOR INSERT TO authenticated
WITH CHECK (
  granted_by = public.self_profile_id()
  AND EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    JOIN public.permissions p
      ON p.id = property_agent_assignment_permissions.permission_id
    WHERE a.id = property_agent_assignment_permissions.assignment_id
      AND a.status = 'approved'
      AND a.starts_at <= current_date
      AND (a.expires_at IS NULL OR a.expires_at >= current_date)
      AND public.owns_property(public.self_profile_id(), a.property_id)
      AND public.has_permission(public.self_profile_id(), 'landlord.agents.authorize')
      AND private.agent_profile_is_active_agent(a.agent_user_id)
      AND p.code = ANY (ARRAY[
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
        'agent.team.read_assigned',
        'agent.team.assign_tasks_assigned',
        'agent.team.tasks.update_assigned',
        'agent.operations.reports.read_assigned'
      ]::text[])
  )
);

DO $assert$
DECLARE v_check text;
BEGIN
  SELECT with_check INTO v_check
  FROM pg_policies
  WHERE schemaname='public'
    AND tablename='property_agent_assignment_permissions'
    AND policyname='agent_assignment_permissions_insert_owner';
  IF v_check IS NULL OR position('agent.bookings.read_assigned' in v_check)=0 THEN
    RAISE EXCEPTION 'Agent booking-read grant is missing from assignment permission INSERT RLS';
  END IF;
END;
$assert$;

COMMIT;
