-- NetLodge migration 0166: enforce complete verification evidence and sync profile state.
BEGIN;

CREATE OR REPLACE FUNCTION public.has_required_verification_documents(
  p_case_id uuid,
  p_entity_type text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, storage
AS $$
  SELECT CASE p_entity_type
    WHEN 'student' THEN
      (
        SELECT count(DISTINCT vd.evidence_type) = 3
        FROM public.verification_documents vd
        JOIN storage.objects so
          ON so.bucket_id = 'verification-evidence'
         AND so.name = vd.storage_path
        WHERE vd.verification_case_id = p_case_id
          AND vd.evidence_type IN ('identity', 'student_id', 'address')
      )
    WHEN 'landlord' THEN
      (
        SELECT count(DISTINCT vd.evidence_type) = 2
        FROM public.verification_documents vd
        JOIN storage.objects so
          ON so.bucket_id = 'verification-evidence'
         AND so.name = vd.storage_path
        WHERE vd.verification_case_id = p_case_id
          AND vd.evidence_type IN ('identity', 'ownership')
      )
    WHEN 'agent' THEN
      EXISTS (
        SELECT 1
        FROM public.verification_documents vd
        JOIN storage.objects so
          ON so.bucket_id = 'verification-evidence'
         AND so.name = vd.storage_path
        WHERE vd.verification_case_id = p_case_id
          AND vd.evidence_type = 'identity'
      )
    -- Property verification uses property-specific evidence and its own
    -- submission path; it is not a user-profile KYC case.
    WHEN 'property' THEN true
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.has_required_verification_documents(uuid, text) FROM PUBLIC, anon, authenticated;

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

CREATE OR REPLACE FUNCTION public.sync_user_verification_status_from_case()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.entity_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.audit_logs
      (action, actor_user_id, resource_type, resource_id, severity, new_value)
    VALUES
      ('verification.case_created', NEW.entity_user_id, 'verification_case', NEW.id, 'info',
       jsonb_build_object('entity_type', NEW.entity_type, 'status', NEW.status::text));
  END IF;

  IF NEW.entity_type = 'student' THEN
    UPDATE public.student_profiles
    SET verification_status = NEW.status,
        verified_at = CASE WHEN NEW.status = 'approved' THEN COALESCE(NEW.reviewed_at, now()) ELSE NULL END
    WHERE user_id = NEW.entity_user_id;
  ELSIF NEW.entity_type = 'landlord' THEN
    UPDATE public.landlord_profiles
    SET verification_status = NEW.status,
        verified_at = CASE WHEN NEW.status = 'approved' THEN COALESCE(NEW.reviewed_at, now()) ELSE NULL END
    WHERE user_id = NEW.entity_user_id;
  ELSIF NEW.entity_type = 'agent' THEN
    UPDATE public.agent_profiles
    SET verification_status = NEW.status,
        verified_at = CASE WHEN NEW.status = 'approved' THEN COALESCE(NEW.reviewed_at, now()) ELSE NULL END
    WHERE user_id = NEW.entity_user_id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_user_verification_status_from_case() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS verification_cases_sync_user_profile_status ON public.verification_cases;
CREATE TRIGGER verification_cases_sync_user_profile_status
AFTER INSERT OR UPDATE OF status ON public.verification_cases
FOR EACH ROW EXECUTE FUNCTION public.sync_user_verification_status_from_case();

CREATE OR REPLACE FUNCTION public.submit_verification_case(p_case_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_case public.verification_cases%rowtype;
  v_actor uuid := public.self_profile_id();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_case
  FROM public.verification_cases
  WHERE id = p_case_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Case not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_case.entity_user_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Not your case' USING ERRCODE = '42501';
  END IF;
  IF v_case.status <> 'not_submitted' THEN
    RAISE EXCEPTION 'Case is not in a submittable state (current: %)', v_case.status
      USING ERRCODE = '55006';
  END IF;
  IF NOT public.has_required_verification_documents(p_case_id, v_case.entity_type) THEN
    RAISE EXCEPTION 'Required verification documents are missing or unavailable'
      USING ERRCODE = '23502';
  END IF;

  UPDATE public.verification_cases
  SET status = 'pending', submitted_at = now(), updated_at = now()
  WHERE id = p_case_id;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  VALUES ('verification.submitted', v_actor, 'verification_case', p_case_id, 'info');

  RETURN p_case_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.resubmit_verification_case(p_case_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_actor uuid;
  v_case public.verification_cases;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_case
  FROM public.verification_cases
  WHERE id = p_case_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Case not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_case.entity_user_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Not your case' USING ERRCODE = '42501';
  END IF;
  IF v_case.status NOT IN ('rejected', 'resubmission_required') THEN
    RAISE EXCEPTION 'Case status % is not resubmittable', v_case.status USING ERRCODE = '55006';
  END IF;
  IF NOT public.has_required_verification_documents(p_case_id, v_case.entity_type) THEN
    RAISE EXCEPTION 'Required verification documents are missing or unavailable'
      USING ERRCODE = '23502';
  END IF;

  UPDATE public.verification_cases
  SET status = 'pending',
      submitted_at = now(),
      reviewed_at = NULL,
      reviewed_by = NULL,
      decision_notes = NULL,
      updated_at = now()
  WHERE id = p_case_id;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  VALUES ('verification.submitted', v_actor, 'verification_case', p_case_id, 'info');

  RETURN p_case_id;
END;
$$;

DROP POLICY IF EXISTS verification_cases_insert_self ON public.verification_cases;
CREATE POLICY verification_cases_insert_self
ON public.verification_cases
FOR INSERT TO authenticated
WITH CHECK (
  public.is_account_active(public.self_profile_id())
  AND entity_user_id = public.self_profile_id()
  AND status = 'not_submitted'
  AND (
    (entity_type = 'student' AND public.has_role(public.self_profile_id(), 'student'))
    OR (entity_type = 'landlord' AND public.has_role(public.self_profile_id(), 'landlord'))
    OR (entity_type = 'agent' AND public.has_role(public.self_profile_id(), 'agent'))
  )
);

COMMIT;
