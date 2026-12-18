-- NetLodge: make property resubmission and draft case creation race-safe.
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS verification_cases_one_draft_per_property_idx
ON public.verification_cases(entity_property_id)
WHERE entity_type = 'property'
  AND entity_property_id IS NOT NULL
  AND status = 'not_submitted';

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
        WHERE l.evidence_type = 'address' AND l.review_status <> 'rejected'
      )
      AND EXISTS (
        SELECT 1 FROM latest l JOIN storage.objects so
          ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
        WHERE l.evidence_type IN ('ownership', 'management_authority')
          AND l.review_status <> 'rejected'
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

  SELECT * INTO v_case FROM public.verification_cases
  WHERE entity_type = 'property' AND entity_property_id = p_property_id
    AND status IN ('not_submitted','resubmission_required')
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prepare this property verification case and upload its documents first' USING ERRCODE = '55000';
  END IF;

  IF v_case.status = 'not_submitted' THEN
    IF (v_is_owner AND v_status <> 'draft')
       OR (v_is_listing_agent AND NOT v_is_owner AND v_status NOT IN ('draft','unpublished')) THEN
      RAISE EXCEPTION 'Property is not in a submittable state' USING ERRCODE = '55006';
    END IF;
  ELSIF v_case.status = 'resubmission_required' AND v_status <> 'pending_verification' THEN
    RAISE EXCEPTION 'Property is not ready for document resubmission' USING ERRCODE = '55006';
  END IF;

  IF NOT public.has_required_verification_documents(v_case.id, 'property') THEN
    RAISE EXCEPTION 'Upload proof of ownership or authority and proof of address. Replace any rejected evidence before resubmitting.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.landlord_profiles lp
    JOIN public.property_ownerships po ON po.landlord_user_id = lp.user_id
    WHERE po.property_id = p_property_id AND lp.verification_status = 'approved'
  ) THEN
    RAISE EXCEPTION 'A verified landlord owner is required before property submission' USING ERRCODE = '55000';
  END IF;

  UPDATE public.verification_cases
  SET status = 'pending', submitted_at = now(), updated_at = now(),
      decision_notes = NULL
  WHERE id = v_case.id;

  UPDATE public.properties
  SET status = 'pending_verification', verification_status = 'pending', updated_at = now()
  WHERE id = p_property_id;

  INSERT INTO public.audit_logs(action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES ('property.submitted_for_verification', v_actor, 'property', p_property_id, 'info',
    jsonb_build_object('verification_case_id', v_case.id, 'new_status', 'pending_verification',
      'resubmission', v_case.status = 'resubmission_required'));
  RETURN v_case.id;
END;
$$;

COMMIT;
