-- Scope applicant uploads to the exact verification case folder.
-- The previous policy only required the caller to own *some* verification case,
-- which allowed an applicant to upload into another applicant's case-id folder.
DROP POLICY IF EXISTS verification_evidence_insert_applicant_or_officer ON storage.objects;

CREATE POLICY verification_evidence_insert_applicant_or_officer
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'verification-evidence'
  AND auth.uid() IS NOT NULL
  AND owner = auth.uid()
  AND (
    EXISTS (
      SELECT 1
      FROM public.verification_cases AS vc
      WHERE vc.id::text = (storage.foldername(name))[1]
        AND vc.entity_user_id = public.self_profile_id()
    )
    OR public.has_permission(auth.uid(), 'verification.documents.request')
  )
);
