-- NetLodge migration 0169: overload required-evidence helper for verification_entity_type.
BEGIN;
CREATE OR REPLACE FUNCTION public.has_required_verification_documents(
  p_case_id uuid,
  p_entity_type public.verification_entity_type
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, storage
AS $$
  SELECT public.has_required_verification_documents(p_case_id, p_entity_type::text);
$$;

REVOKE ALL ON FUNCTION public.has_required_verification_documents(uuid, public.verification_entity_type) FROM PUBLIC, anon, authenticated;


COMMIT;
