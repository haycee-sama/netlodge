-- NetLodge migration 0160: bind verification document metadata inserts to
-- the applicant's own active case and an existing object in that case folder.
BEGIN;

CREATE OR REPLACE FUNCTION public.can_register_verification_document(
  p_case_id uuid,
  p_storage_path text,
  p_uploaded_by uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, storage
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
BEGIN
  IF auth.role() <> 'authenticated'
     OR v_actor IS NULL
     OR p_uploaded_by IS DISTINCT FROM v_actor
     OR NOT public.is_account_active(v_actor)
     OR p_storage_path IS NULL
     OR p_storage_path !~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}$'
     OR split_part(p_storage_path, '/', 1) <> p_case_id::text THEN
    RETURN false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.verification_cases vc
    WHERE vc.id = p_case_id
      AND vc.entity_user_id = v_actor
      AND vc.status IN ('not_submitted', 'pending', 'resubmission_required')
  ) THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM storage.objects so
    WHERE so.bucket_id = 'verification-evidence'
      AND so.name = p_storage_path
  );
END;
$$;
REVOKE ALL ON FUNCTION public.can_register_verification_document(uuid, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_register_verification_document(uuid, text, uuid)
  TO authenticated, service_role;

DROP POLICY IF EXISTS verification_documents_insert_self ON public.verification_documents;
CREATE POLICY verification_documents_insert_self
ON public.verification_documents
FOR INSERT TO authenticated
WITH CHECK (
  public.can_register_verification_document(
    verification_case_id,
    storage_path,
    uploaded_by
  )
);

COMMIT;
