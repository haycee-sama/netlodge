-- Allow edits to legacy/private listings while keeping the approved-publication gate.
BEGIN;
DROP POLICY IF EXISTS properties_update_owner_or_agent ON public.properties;
CREATE POLICY properties_update_owner_or_agent
ON public.properties
FOR UPDATE TO authenticated
USING (
  public.owns_property(public.self_profile_id(), id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), id, 'agent.properties.update_assigned')
  OR public.has_permission(public.self_profile_id(), 'operations.properties.moderate')
)
WITH CHECK (
  (
    public.owns_property(public.self_profile_id(), id)
    OR public.has_agent_assignment_permission(public.self_profile_id(), id, 'agent.properties.update_assigned')
    OR public.has_permission(public.self_profile_id(), 'operations.properties.moderate')
  )
  AND (
    status NOT IN ('verified','published')
    OR verification_status <> 'approved'
    OR private.property_has_approved_verification(id)
  )
);
COMMIT;
