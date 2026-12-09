-- NetLodge migration 0167: enforce required KYC evidence before submission/approval
-- and allow uploads only while a case is still editable.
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
      AND vc.status IN ('not_submitted', 'rejected', 'resubmission_required')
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
REVOKE ALL ON FUNCTION public.can_register_verification_document(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_register_verification_document(uuid, text, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS verification_documents_insert_self ON public.verification_documents;
CREATE POLICY verification_documents_insert_self
ON public.verification_documents
FOR INSERT TO authenticated
WITH CHECK (
  public.can_register_verification_document(verification_case_id, storage_path, uploaded_by)
);




CREATE OR REPLACE FUNCTION public.decide_verification_case_atomic(
  p_case_id uuid,
  p_decision public.verification_decision,
  p_decision_notes text DEFAULT NULL
)
RETURNS public.verification_status
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case public.verification_cases;
  v_allowed boolean := false;
  v_new_status public.verification_status;
  v_action text;
  v_severity public.audit_severity;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501';
  END IF;
  IF p_decision_notes IS NOT NULL AND length(p_decision_notes) > 1000 THEN
    RAISE EXCEPTION 'Decision notes too long' USING ERRCODE = '22023';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected', 'resubmission_required', 'additional_documents_required') THEN
    RAISE EXCEPTION 'Invalid verification decision' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_case
  FROM public.verification_cases
  WHERE id = p_case_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification case not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_case.entity_user_id IS NOT NULL AND v_case.entity_user_id = v_actor THEN
    RAISE EXCEPTION 'Cannot review your own verification case' USING ERRCODE = '42501';
  END IF;
  IF v_case.status NOT IN ('pending', 'under_review') THEN
    RAISE EXCEPTION 'Verification case is not reviewable (current: %)', v_case.status USING ERRCODE = '55006';
  END IF;

  v_allowed := CASE
    WHEN p_decision = 'approved' THEN CASE v_case.entity_type
      WHEN 'student' THEN public.has_permission(v_actor, 'verification.students.approve')
      WHEN 'landlord' THEN public.has_permission(v_actor, 'verification.landlords.approve')
      WHEN 'agent' THEN public.has_permission(v_actor, 'verification.agents.approve')
      WHEN 'property' THEN public.has_permission(v_actor, 'verification.properties.approve')
      ELSE false
    END
    WHEN p_decision = 'rejected' THEN CASE v_case.entity_type
      WHEN 'student' THEN public.has_permission(v_actor, 'verification.students.reject')
      WHEN 'landlord' THEN public.has_permission(v_actor, 'verification.landlords.reject')
      WHEN 'agent' THEN public.has_permission(v_actor, 'verification.agents.reject')
      WHEN 'property' THEN public.has_permission(v_actor, 'verification.properties.reject')
      ELSE false
    END
    ELSE CASE v_case.entity_type
      WHEN 'student' THEN public.has_permission(v_actor, 'verification.students.review')
      WHEN 'landlord' THEN public.has_permission(v_actor, 'verification.landlords.review')
      WHEN 'agent' THEN public.has_permission(v_actor, 'verification.agents.review')
      WHEN 'property' THEN public.has_permission(v_actor, 'verification.properties.review')
      ELSE false
    END
  END;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Not authorized to decide this verification case' USING ERRCODE = '42501';
  END IF;

  IF p_decision = 'approved'
     AND NOT public.has_required_verification_documents(p_case_id, v_case.entity_type) THEN
    RAISE EXCEPTION 'Required verification documents are missing or unavailable'
      USING ERRCODE = '23502';
  END IF;

  -- Preserve the state machine even when the reviewer decides directly from
  -- the pending queue: pending -> under_review -> terminal decision.
  IF v_case.status = 'pending' THEN
    UPDATE public.verification_cases
    SET status = 'under_review', updated_at = now()
    WHERE id = p_case_id;

    INSERT INTO public.audit_logs
      (action, actor_user_id, resource_type, resource_id, severity, new_value)
    VALUES
      ('verification.review_started', v_actor, 'verification_case', p_case_id, 'info',
       jsonb_build_object('decision', p_decision::text));
  END IF;

  v_new_status := CASE
    WHEN p_decision = 'approved' THEN 'approved'::public.verification_status
    WHEN p_decision = 'rejected' THEN 'rejected'::public.verification_status
    ELSE 'resubmission_required'::public.verification_status
  END;

  UPDATE public.verification_cases
  SET status = v_new_status,
      decision_notes = p_decision_notes,
      reviewed_at = now(),
      reviewed_by = v_actor,
      updated_at = now()
  WHERE id = p_case_id;

  IF v_case.entity_type = 'student' AND v_case.entity_user_id IS NOT NULL THEN
    UPDATE public.student_profiles
    SET verification_status = v_new_status,
        verified_at = CASE WHEN v_new_status = 'approved' THEN now() ELSE NULL END
    WHERE user_id = v_case.entity_user_id;
  ELSIF v_case.entity_type = 'landlord' AND v_case.entity_user_id IS NOT NULL THEN
    UPDATE public.landlord_profiles
    SET verification_status = v_new_status,
        verified_at = CASE WHEN v_new_status = 'approved' THEN now() ELSE NULL END
    WHERE user_id = v_case.entity_user_id;
  ELSIF v_case.entity_type = 'agent' AND v_case.entity_user_id IS NOT NULL THEN
    UPDATE public.agent_profiles
    SET verification_status = v_new_status,
        verified_at = CASE WHEN v_new_status = 'approved' THEN now() ELSE NULL END
    WHERE user_id = v_case.entity_user_id;
  ELSIF v_case.entity_type = 'property' AND v_case.entity_property_id IS NOT NULL THEN
    UPDATE public.properties
    SET verification_status = v_new_status::text,
        updated_at = now()
    WHERE id = v_case.entity_property_id;
  END IF;

  INSERT INTO public.verification_decisions
    (verification_case_id, decision, decided_by, reason, decided_at)
  VALUES (p_case_id, p_decision, v_actor, p_decision_notes, now());

  v_action := CASE
    WHEN p_decision = 'approved' THEN 'verification.approved'
    WHEN p_decision = 'rejected' THEN 'verification.rejected'
    ELSE 'verification.resubmission_required'
  END;
  v_severity := CASE WHEN p_decision = 'approved' THEN 'info'::public.audit_severity ELSE 'warning'::public.audit_severity END;

  INSERT INTO public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES (
    v_action, v_actor, 'verification_case', p_case_id, v_severity,
    jsonb_build_object('decision', p_decision::text, 'notes', p_decision_notes)
  );

  RETURN v_new_status;
END;
$$;

REVOKE ALL ON FUNCTION public.decide_verification_case_atomic(uuid, public.verification_decision, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_verification_case_atomic(uuid, public.verification_decision, text) TO authenticated;

DROP POLICY IF EXISTS verification_cases_update_officer ON public.verification_cases;
REVOKE UPDATE ON TABLE public.verification_cases FROM authenticated;



COMMIT;
