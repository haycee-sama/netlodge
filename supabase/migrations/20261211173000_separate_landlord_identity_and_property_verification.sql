-- NetLodge: separate one-time landlord identity from per-property verification.
BEGIN;

-- Property evidence belongs to the property case, not the landlord's identity case.
CREATE OR REPLACE FUNCTION private.can_register_verification_document(
  p_case_id uuid,
  p_storage_path text,
  p_uploaded_by uuid,
  p_evidence_type public.verification_evidence_type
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
  IF v_actor IS NULL
     OR p_uploaded_by IS DISTINCT FROM v_actor
     OR NOT public.is_account_active(v_actor)
     OR p_storage_path IS NULL
     OR p_storage_path !~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}$'
     OR split_part(p_storage_path, '/', 1) <> p_case_id::text
     OR NOT EXISTS (
       SELECT 1 FROM storage.objects so
       WHERE so.bucket_id = 'verification-evidence' AND so.name = p_storage_path
     ) THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.verification_cases vc
    WHERE vc.id = p_case_id
      AND (
        (vc.entity_user_id = v_actor AND vc.entity_type <> 'property')
        OR (vc.entity_type = 'property'
            AND vc.entity_property_id IS NOT NULL
            AND public.owns_property(v_actor, vc.entity_property_id)
            AND EXISTS (
              SELECT 1 FROM public.landlord_profiles lp
              WHERE lp.user_id = v_actor AND lp.verification_status = 'approved'
            ))
      )
      AND (
        vc.status IN ('not_submitted', 'rejected')
        OR (
          vc.status IN ('under_review', 'resubmission_required')
          AND EXISTS (
            SELECT 1 FROM public.verification_documents vd
            WHERE vd.verification_case_id = p_case_id
              AND vd.evidence_type = p_evidence_type
              AND vd.review_status = 'rejected'
              AND NOT EXISTS (
                SELECT 1 FROM public.verification_documents newer
                WHERE newer.verification_case_id = vd.verification_case_id
                  AND newer.evidence_type = vd.evidence_type
                  AND (newer.created_at, newer.id) > (vd.created_at, vd.id)
              )
          )
        )
      )
  );
END;
$$;

DROP POLICY IF EXISTS verification_documents_select_property_owner ON public.verification_documents;
CREATE POLICY verification_documents_select_property_owner
ON public.verification_documents
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.verification_cases vc
    WHERE vc.id = verification_documents.verification_case_id
      AND vc.entity_type = 'property'
      AND vc.entity_property_id IS NOT NULL
      AND public.owns_property(public.self_profile_id(), vc.entity_property_id)
  )
);

DROP POLICY IF EXISTS verification_document_decisions_select_property_owner ON public.verification_document_decisions;
CREATE POLICY verification_document_decisions_select_property_owner
ON public.verification_document_decisions
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.verification_cases vc
    WHERE vc.id = verification_document_decisions.verification_case_id
      AND vc.entity_type = 'property'
      AND vc.entity_property_id IS NOT NULL
      AND public.owns_property(public.self_profile_id(), vc.entity_property_id)
  )
);

-- Landlord identity requires identity only. Property evidence is independent.
CREATE OR REPLACE FUNCTION public.has_required_verification_documents(p_case_id uuid, p_entity_type text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, storage
AS $$
  WITH latest AS (
    SELECT DISTINCT ON (vd.evidence_type)
      vd.evidence_type, vd.storage_path, vd.review_status
    FROM public.verification_documents vd
    WHERE vd.verification_case_id = p_case_id
    ORDER BY vd.evidence_type, vd.created_at DESC, vd.id DESC
  )
  SELECT CASE
    WHEN p_entity_type = 'property' THEN
      EXISTS (
        SELECT 1 FROM latest l JOIN storage.objects so
          ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
        WHERE l.evidence_type = 'address'
      )
      AND EXISTS (
        SELECT 1 FROM latest l JOIN storage.objects so
          ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
        WHERE l.evidence_type IN ('ownership', 'management_authority')
      )
    ELSE
      CASE p_entity_type
        WHEN 'student' THEN
          (SELECT count(*) = 3 FROM latest l JOIN storage.objects so
            ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
            WHERE l.evidence_type IN ('identity','student_id','address'))
        WHEN 'landlord' THEN
          EXISTS (SELECT 1 FROM latest l JOIN storage.objects so
            ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
            WHERE l.evidence_type = 'identity')
        WHEN 'agent' THEN
          EXISTS (SELECT 1 FROM latest l JOIN storage.objects so
            ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
            WHERE l.evidence_type = 'identity')
        ELSE false
      END
  END;
$$;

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

CREATE OR REPLACE FUNCTION public.has_approved_verification_documents(p_case_id uuid, p_entity_type text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, storage
AS $$
  WITH latest AS (
    SELECT DISTINCT ON (vd.evidence_type)
      vd.evidence_type, vd.storage_path, vd.review_status
    FROM public.verification_documents vd
    WHERE vd.verification_case_id = p_case_id
    ORDER BY vd.evidence_type, vd.created_at DESC, vd.id DESC
  )
  SELECT CASE
    WHEN p_entity_type = 'property' THEN
      EXISTS (
        SELECT 1 FROM latest l JOIN storage.objects so
          ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
        WHERE l.evidence_type = 'address' AND l.review_status = 'approved'
      )
      AND EXISTS (
        SELECT 1 FROM latest l JOIN storage.objects so
          ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
        WHERE l.evidence_type IN ('ownership', 'management_authority')
          AND l.review_status = 'approved'
      )
    ELSE
      CASE p_entity_type
        WHEN 'student' THEN
          (SELECT count(*) = 3 FROM latest l JOIN storage.objects so
            ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
            WHERE l.evidence_type IN ('identity','student_id','address') AND l.review_status = 'approved')
        WHEN 'landlord' THEN
          EXISTS (SELECT 1 FROM latest l JOIN storage.objects so
            ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
            WHERE l.evidence_type = 'identity' AND l.review_status = 'approved')
        WHEN 'agent' THEN
          EXISTS (SELECT 1 FROM latest l JOIN storage.objects so
            ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
            WHERE l.evidence_type = 'identity' AND l.review_status = 'approved')
        ELSE false
      END
  END;
$$;

CREATE OR REPLACE FUNCTION public.ensure_property_verification_case(p_property_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.owns_property(v_actor, p_property_id)
     OR NOT public.has_permission(v_actor, 'landlord.properties.submit_verification') THEN
    RAISE EXCEPTION 'Not authorized to prepare this property for verification' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.landlord_profiles lp
    WHERE lp.user_id = v_actor AND lp.verification_status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Complete landlord identity verification before verifying a property' USING ERRCODE = '55000';
  END IF;

  PERFORM 1 FROM public.properties WHERE id = p_property_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Property not found' USING ERRCODE = 'P0002'; END IF;

  SELECT id INTO v_case_id
  FROM public.verification_cases
  WHERE entity_type = 'property' AND entity_property_id = p_property_id
    AND status IN ('not_submitted','pending','under_review','resubmission_required')
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

  IF v_case_id IS NULL THEN
    INSERT INTO public.verification_cases(entity_type, entity_property_id, status, submitted_at)
    VALUES ('property', p_property_id, 'not_submitted', now())
    RETURNING id INTO v_case_id;
  END IF;
  RETURN v_case_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_property_verification_case(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_property_verification_case(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_property_for_verification(p_property_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_status public.property_status;
  v_case public.verification_cases;
  v_is_owner boolean;
  v_is_listing_agent boolean;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;
  v_is_owner := public.owns_property(v_actor, p_property_id)
    AND public.has_permission(v_actor, 'landlord.properties.submit_verification');
  v_is_listing_agent := public.has_agent_assignment_permission(v_actor, p_property_id, 'agent.properties.update_assigned');
  IF NOT v_is_owner AND NOT v_is_listing_agent THEN
    RAISE EXCEPTION 'Property submission is not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT status INTO v_status FROM public.properties WHERE id = p_property_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Property not found' USING ERRCODE = 'P0002'; END IF;
  IF (v_is_owner AND v_status <> 'draft')
     OR (v_is_listing_agent AND NOT v_is_owner AND v_status NOT IN ('draft','unpublished')) THEN
    RAISE EXCEPTION 'Property is not in a submittable state' USING ERRCODE = '55006';
  END IF;

  SELECT * INTO v_case FROM public.verification_cases
  WHERE entity_type = 'property' AND entity_property_id = p_property_id
    AND status = 'not_submitted'
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prepare this property verification case and upload its documents first' USING ERRCODE = '55000';
  END IF;
  IF NOT public.has_required_verification_documents(v_case.id, 'property') THEN
    RAISE EXCEPTION 'Upload proof of property ownership or authority and proof of property address before submitting' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.landlord_profiles lp
    JOIN public.property_ownerships po ON po.landlord_user_id = lp.user_id
    WHERE po.property_id = p_property_id AND lp.verification_status = 'approved'
  ) THEN
    RAISE EXCEPTION 'A verified landlord owner is required before property submission' USING ERRCODE = '55000';
  END IF;

  UPDATE public.verification_cases
  SET status = 'pending', submitted_at = now(), updated_at = now()
  WHERE id = v_case.id;

  UPDATE public.properties
  SET status = 'pending_verification', verification_status = 'pending', updated_at = now()
  WHERE id = p_property_id;

  INSERT INTO public.audit_logs(action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES ('property.submitted_for_verification', v_actor, 'property', p_property_id, 'info',
    jsonb_build_object('verification_case_id', v_case.id, 'new_status', 'pending_verification'));
  RETURN v_case.id;
END;
$$;

COMMIT;
