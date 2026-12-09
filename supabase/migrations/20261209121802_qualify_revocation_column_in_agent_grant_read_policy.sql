-- Qualify revoked_at to avoid shadowing by property_agent_assignments.revoked_at
-- inside the EXISTS subquery. Agent access must never expose revoked grants.
BEGIN;
DROP POLICY IF EXISTS agent_assignment_permissions_select_participants
  ON public.property_agent_assignment_permissions;
CREATE POLICY agent_assignment_permissions_select_participants
ON public.property_agent_assignment_permissions
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    WHERE a.id = property_agent_assignment_permissions.assignment_id
      AND (
        (
          a.agent_user_id = public.self_profile_id()
          AND property_agent_assignment_permissions.revoked_at IS NULL
          AND private.agent_assignment_is_current(
            a.id, a.property_id, property_agent_assignment_permissions.granted_by
          )
        )
        OR public.owns_property(public.self_profile_id(), a.property_id)
        OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
      )
  )
);
DO $assert$
DECLARE v_qual text;
BEGIN
  SELECT qual INTO v_qual FROM pg_policies
  WHERE schemaname='public' AND tablename='property_agent_assignment_permissions'
    AND policyname='agent_assignment_permissions_select_participants';
  IF v_qual IS NULL
     OR v_qual NOT LIKE '%property_agent_assignment_permissions.revoked_at IS NULL%'
     OR v_qual NOT LIKE '%private.agent_assignment_is_current%' THEN
    RAISE EXCEPTION 'Agent permission read policy must scope non-revoked current-owner grants';
  END IF;
END;
$assert$;
COMMIT;
