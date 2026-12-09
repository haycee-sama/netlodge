-- Harden agent assignment acceptance and property verification submission.
BEGIN;
CREATE OR REPLACE FUNCTION public.accept_property_agent_assignment(p_assignment_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor) THEN
    RETURN false;
  END IF;
  UPDATE public.property_agent_assignments
  SET status = 'approved', approved_at = now(), approved_by = v_actor
  WHERE id = p_assignment_id AND agent_user_id = v_actor AND status = 'pending';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.accept_property_agent_assignment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_property_agent_assignment(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS verification_cases_insert_self ON public.verification_cases;
CREATE POLICY verification_cases_insert_self
ON public.verification_cases FOR INSERT TO authenticated
WITH CHECK (
  (entity_type = 'student' AND entity_user_id = public.self_profile_id()
    AND public.has_role(public.self_profile_id(), 'student'))
  OR (entity_type = 'landlord' AND entity_user_id = public.self_profile_id()
    AND public.has_role(public.self_profile_id(), 'landlord'))
  OR (entity_type = 'agent' AND entity_user_id = public.self_profile_id()
    AND public.has_role(public.self_profile_id(), 'agent'))
  OR (entity_type = 'property' AND entity_property_id IS NOT NULL
    AND (public.owns_property(public.self_profile_id(), entity_property_id)
      OR public.has_active_assignment(public.self_profile_id(), entity_property_id)))
);
COMMIT;
