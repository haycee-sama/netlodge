-- NetLodge migration 0135: make verification-case RLS entity-aware and immutable.

BEGIN;

DROP POLICY IF EXISTS verification_cases_insert_self ON public.verification_cases;
CREATE POLICY verification_cases_insert_self
ON public.verification_cases
FOR INSERT TO authenticated
WITH CHECK (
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
    AND public.owns_property(public.self_profile_id(), entity_property_id)
  )
);

DROP POLICY IF EXISTS verification_cases_select_self_or_officer ON public.verification_cases;
CREATE POLICY verification_cases_select_self_or_officer
ON public.verification_cases
FOR SELECT TO authenticated
USING (
  entity_user_id = public.self_profile_id()
  OR (
    entity_type = 'property'
    AND entity_property_id IS NOT NULL
    AND public.owns_property(public.self_profile_id(), entity_property_id)
  )
  OR (
    entity_type = 'student'
    AND public.has_permission(public.self_profile_id(), 'verification.students.read')
  )
  OR (
    entity_type = 'landlord'
    AND public.has_permission(public.self_profile_id(), 'verification.landlords.read')
  )
  OR (
    entity_type = 'agent'
    AND public.has_permission(public.self_profile_id(), 'verification.agents.read')
  )
  OR (
    entity_type = 'property'
    AND public.has_permission(public.self_profile_id(), 'verification.properties.read')
  )
  OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
);

DROP POLICY IF EXISTS verification_cases_update_officer ON public.verification_cases;
CREATE POLICY verification_cases_update_officer
ON public.verification_cases
FOR UPDATE TO authenticated
USING (
  (
    entity_type = 'student'
    AND (
      public.has_permission(public.self_profile_id(), 'verification.students.approve')
      OR public.has_permission(public.self_profile_id(), 'verification.students.reject')
    )
  )
  OR (
    entity_type = 'landlord'
    AND (
      public.has_permission(public.self_profile_id(), 'verification.landlords.approve')
      OR public.has_permission(public.self_profile_id(), 'verification.landlords.reject')
    )
  )
  OR (
    entity_type = 'agent'
    AND (
      public.has_permission(public.self_profile_id(), 'verification.agents.approve')
      OR public.has_permission(public.self_profile_id(), 'verification.agents.reject')
    )
  )
  OR (
    entity_type = 'property'
    AND (
      public.has_permission(public.self_profile_id(), 'verification.properties.approve')
      OR public.has_permission(public.self_profile_id(), 'verification.properties.reject')
    )
  )
)
WITH CHECK (
  (
    entity_type = 'student'
    AND (
      public.has_permission(public.self_profile_id(), 'verification.students.approve')
      OR public.has_permission(public.self_profile_id(), 'verification.students.reject')
    )
  )
  OR (
    entity_type = 'landlord'
    AND (
      public.has_permission(public.self_profile_id(), 'verification.landlords.approve')
      OR public.has_permission(public.self_profile_id(), 'verification.landlords.reject')
    )
  )
  OR (
    entity_type = 'agent'
    AND (
      public.has_permission(public.self_profile_id(), 'verification.agents.approve')
      OR public.has_permission(public.self_profile_id(), 'verification.agents.reject')
    )
  )
  OR (
    entity_type = 'property'
    AND (
      public.has_permission(public.self_profile_id(), 'verification.properties.approve')
      OR public.has_permission(public.self_profile_id(), 'verification.properties.reject')
    )
  )
);

-- Entity identity must be immutable after submission. A reviewer may decide a
-- case, but cannot repoint it at a different user or property.
CREATE OR REPLACE FUNCTION public.prevent_verification_case_identity_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF NEW.entity_type IS DISTINCT FROM OLD.entity_type
     OR NEW.entity_user_id IS DISTINCT FROM OLD.entity_user_id
     OR NEW.entity_property_id IS DISTINCT FROM OLD.entity_property_id
  THEN
    RAISE EXCEPTION 'Verification case identity is immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS verification_cases_identity_immutable ON public.verification_cases;
CREATE TRIGGER verification_cases_identity_immutable
BEFORE UPDATE OF entity_type, entity_user_id, entity_property_id
ON public.verification_cases
FOR EACH ROW
EXECUTE FUNCTION public.prevent_verification_case_identity_change();

REVOKE ALL ON FUNCTION public.prevent_verification_case_identity_change() FROM PUBLIC, anon, authenticated;

COMMIT;
