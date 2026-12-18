-- Agents may inspect only effective, non-revoked grants. Current owners
-- retain visibility of the full immutable grant/revocation history.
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
    WHERE a.id = assignment_id
      AND (
        (
          a.agent_user_id = public.self_profile_id()
          AND revoked_at IS NULL
          AND private.agent_assignment_is_current(a.id, a.property_id, granted_by)
        )
        OR public.owns_property(public.self_profile_id(), a.property_id)
        OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
      )
  )
);
DO $assert$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename='property_agent_assignment_permissions'
      AND policyname='agent_assignment_permissions_select_participants'
      AND qual LIKE '%revoked_at IS NULL%'
      AND qual LIKE '%private.agent_assignment_is_current%'
  ) THEN
    RAISE EXCEPTION 'Agent permission history policy must hide revoked grants from Agents';
  END IF;
END;
$assert$;
COMMIT;
