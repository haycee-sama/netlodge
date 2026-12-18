-- NetLodge migration 0161: RLS case creation mirrors active-account API guards.
BEGIN;

DROP POLICY IF EXISTS verification_cases_insert_self ON public.verification_cases;
CREATE POLICY verification_cases_insert_self
ON public.verification_cases
FOR INSERT TO authenticated
WITH CHECK (
  public.is_account_active(public.self_profile_id())
  AND (
    (
      entity_type = 'student'
      AND entity_user_id = public.self_profile_id()
      AND public.has_role(public.self_profile_id(), 'student')
    )
    OR (
      entity_type = 'landlord'
      AND entity_user_id = public.self_profile_id()
      AND public.has_role(public.self_profile_id(), 'landlord')
    )
    OR (
      entity_type = 'agent'
      AND entity_user_id = public.self_profile_id()
      AND public.has_role(public.self_profile_id(), 'agent')
    )
    OR (
      entity_type = 'property'
      AND entity_property_id IS NOT NULL
      AND (
        public.owns_property(public.self_profile_id(), entity_property_id)
        OR public.has_active_assignment(public.self_profile_id(), entity_property_id)
      )
    )
  )
);

COMMIT;
