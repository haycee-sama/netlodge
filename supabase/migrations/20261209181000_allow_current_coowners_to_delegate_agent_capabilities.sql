-- Co-owners with current property ownership and the explicit delegation
-- permission must be able to grant Agent capabilities. The original policy
-- additionally required the assignment's original landlord_user_id, which
-- excluded valid co-owners even when owns_property() returned true.

DROP POLICY IF EXISTS agent_assignment_permissions_insert_owner
  ON public.property_agent_assignment_permissions;

CREATE POLICY agent_assignment_permissions_insert_owner
ON public.property_agent_assignment_permissions
FOR INSERT
TO authenticated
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
      AND public.has_role(a.agent_user_id, 'agent')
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
        'agent.bookings.coordinate_assigned',
        'agent.team.read_assigned',
        'agent.team.assign_tasks_assigned',
        'agent.team.update_assigned',
        'agent.operations.reports.read_assigned'
      ])
  )
);

DO $assert$
DECLARE
  v_qual text;
BEGIN
  SELECT with_check INTO v_qual
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'property_agent_assignment_permissions'
    AND policyname = 'agent_assignment_permissions_insert_owner'
    AND cmd = 'INSERT';

  IF v_qual IS NULL
     OR v_qual NOT ILIKE '%owns_property%'
     OR v_qual NOT ILIKE '%landlord.agents.authorize%'
     OR v_qual ILIKE '%a.landlord_user_id%' THEN
    RAISE EXCEPTION 'Co-owner Agent delegation policy is not correctly scoped';
  END IF;
END
$assert$;
