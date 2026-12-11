-- NetLodge: per-document verification decisions and targeted replacement workflow.
-- Additive: preserves existing case and document history while allowing each
-- required evidence item to be approved/rejected independently.
BEGIN;

ALTER TABLE public.verification_documents
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS review_reason text,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

ALTER TABLE public.verification_documents
  DROP CONSTRAINT IF EXISTS verification_documents_review_status_check;
ALTER TABLE public.verification_documents
  ADD CONSTRAINT verification_documents_review_status_check
  CHECK (review_status IN ('pending', 'approved', 'rejected'));

CREATE INDEX IF NOT EXISTS verification_documents_case_type_created_idx
  ON public.verification_documents (verification_case_id, evidence_type, created_at DESC);

CREATE TABLE IF NOT EXISTS public.verification_document_decisions (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  verification_document_id uuid NOT NULL REFERENCES public.verification_documents(id) ON DELETE CASCADE,
  verification_case_id uuid NOT NULL REFERENCES public.verification_cases(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason text,
  decided_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  decided_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT verification_document_decision_reason_check
    CHECK (decision <> 'rejected' OR length(btrim(COALESCE(reason, ''))) >= 5)
);

CREATE INDEX IF NOT EXISTS verification_document_decisions_document_idx
  ON public.verification_document_decisions (verification_document_id, decided_at DESC);

ALTER TABLE public.verification_document_decisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS verification_document_decisions_select_reviewer
  ON public.verification_document_decisions;
CREATE POLICY verification_document_decisions_select_reviewer
ON public.verification_document_decisions
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.verification_cases vc
    WHERE vc.id = verification_document_decisions.verification_case_id
      AND (
        (vc.entity_type = 'student' AND public.has_permission(public.self_profile_id(), 'verification.students.read'))
        OR (vc.entity_type = 'landlord' AND public.has_permission(public.self_profile_id(), 'verification.landlords.read'))
        OR (vc.entity_type = 'agent' AND public.has_permission(public.self_profile_id(), 'verification.agents.read'))
        OR (vc.entity_type = 'property' AND public.has_permission(public.self_profile_id(), 'verification.properties.read'))
      )
  )
  OR EXISTS (
    SELECT 1 FROM public.verification_cases vc
    WHERE vc.id = verification_document_decisions.verification_case_id
      AND vc.entity_user_id = public.self_profile_id()
  )
);

REVOKE ALL ON public.verification_document_decisions FROM anon, PUBLIC;
GRANT SELECT ON public.verification_document_decisions TO authenticated;

-- A replacement upload may be registered during review only for an evidence
-- category whose latest version was explicitly rejected by a reviewer.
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
  IF auth.role() <> 'authenticated'
     OR v_actor IS NULL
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
      AND vc.entity_user_id = v_actor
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

REVOKE ALL ON FUNCTION private.can_register_verification_document(uuid, text, uuid, public.verification_evidence_type)
  FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_register_verification_document(uuid, text, uuid, public.verification_evidence_type)
  TO authenticated;

DROP POLICY IF EXISTS verification_documents_insert_self ON public.verification_documents;
CREATE POLICY verification_documents_insert_self
ON public.verification_documents
FOR INSERT TO authenticated
WITH CHECK (
  private.can_register_verification_document(
    verification_case_id, storage_path, uploaded_by, evidence_type
  )
);

-- Uploading a replacement for a rejected item reopens the case for submission;
-- all other documents remain untouched and retain their individual decisions.
CREATE OR REPLACE FUNCTION public.mark_verification_case_replacement_uploaded()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_case_status public.verification_status;
BEGIN
  SELECT status INTO v_case_status
  FROM public.verification_cases
  WHERE id = NEW.verification_case_id
  FOR UPDATE;

  IF v_case_status = 'under_review' THEN
    UPDATE public.verification_cases
       SET status = 'resubmission_required',
           decision_notes = 'A replacement document was uploaded. Review the updated evidence item.',
           updated_at = now()
     WHERE id = NEW.verification_case_id;

    INSERT INTO public.audit_logs
      (action, actor_user_id, resource_type, resource_id, severity, new_value)
    VALUES
      ('verification.document_replaced', NEW.uploaded_by, 'verification_case',
       NEW.verification_case_id, 'info',
       jsonb_build_object('evidence_type', NEW.evidence_type, 'document_id', NEW.id));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS verification_case_replacement_uploaded
  ON public.verification_documents;
CREATE TRIGGER verification_case_replacement_uploaded
AFTER INSERT ON public.verification_documents
FOR EACH ROW EXECUTE FUNCTION public.mark_verification_case_replacement_uploaded();

-- Each decision applies to one current document version. Superseded versions
-- cannot be approved/rejected after a replacement has been uploaded.
CREATE OR REPLACE FUNCTION public.decide_verification_document(
  p_case_id uuid,
  p_document_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL
)
RETURNS public.verification_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case public.verification_cases;
  v_doc public.verification_documents;
  v_allowed boolean := false;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Active authenticated account required' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid document decision' USING ERRCODE = '22023';
  END IF;
  IF p_decision = 'rejected' AND length(btrim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'A clear rejection reason of at least 5 characters is required' USING ERRCODE = '22023';
  END IF;
  IF p_reason IS NOT NULL AND length(p_reason) > 1000 THEN
    RAISE EXCEPTION 'Decision reason is too long' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_case FROM public.verification_cases
   WHERE id = p_case_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification case not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_case.entity_user_id IS NOT NULL AND v_case.entity_user_id = v_actor THEN
    RAISE EXCEPTION 'Cannot review your own verification case' USING ERRCODE = '42501';
  END IF;
  IF v_case.status <> 'under_review' THEN
    RAISE EXCEPTION 'Case must be under review before document decisions' USING ERRCODE = '55006';
  END IF;

  SELECT * INTO v_doc FROM public.verification_documents
   WHERE id = p_document_id AND verification_case_id = p_case_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found in this case' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.verification_documents newer
    WHERE newer.verification_case_id = p_case_id
      AND newer.evidence_type = v_doc.evidence_type
      AND (newer.created_at, newer.id) > (v_doc.created_at, v_doc.id)
  ) THEN
    RAISE EXCEPTION 'This document has been replaced; review the latest version' USING ERRCODE = '55006';
  END IF;
  IF v_doc.review_status <> 'pending' THEN
    RAISE EXCEPTION 'This document already has a decision' USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects so
    WHERE so.bucket_id = 'verification-evidence' AND so.name = v_doc.storage_path
  ) THEN
    RAISE EXCEPTION 'The uploaded evidence file is unavailable' USING ERRCODE = '23502';
  END IF;

  v_allowed := CASE
    WHEN p_decision = 'rejected' THEN CASE v_case.entity_type
      WHEN 'student' THEN public.has_permission(v_actor, 'verification.students.reject')
      WHEN 'landlord' THEN public.has_permission(v_actor, 'verification.landlords.reject')
      WHEN 'agent' THEN public.has_permission(v_actor, 'verification.agents.reject')
      WHEN 'property' THEN public.has_permission(v_actor, 'verification.properties.reject')
      ELSE false END
    ELSE CASE v_case.entity_type
      WHEN 'student' THEN public.has_permission(v_actor, 'verification.students.review')
      WHEN 'landlord' THEN public.has_permission(v_actor, 'verification.landlords.review')
      WHEN 'agent' THEN public.has_permission(v_actor, 'verification.agents.review')
      WHEN 'property' THEN public.has_permission(v_actor, 'verification.properties.review')
      ELSE false END
  END;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Not authorized to review this document' USING ERRCODE = '42501';
  END IF;

  UPDATE public.verification_documents
     SET review_status = p_decision,
         review_reason = CASE WHEN p_decision = 'rejected' THEN btrim(p_reason) ELSE NULL END,
         reviewed_by = v_actor,
         reviewed_at = now()
   WHERE id = p_document_id
   RETURNING * INTO v_doc;

  INSERT INTO public.verification_document_decisions
    (verification_document_id, verification_case_id, decision, reason, decided_by)
  VALUES (p_document_id, p_case_id, p_decision, p_reason, v_actor);

  INSERT INTO public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES
    (CASE WHEN p_decision = 'approved' THEN 'verification.document_approved' ELSE 'verification.document_rejected' END,
     v_actor, 'verification_document', p_document_id, 'info',
     jsonb_build_object('case_id', p_case_id, 'evidence_type', v_doc.evidence_type,
                        'decision', p_decision, 'reason', p_reason));

  RETURN v_doc;
END;
$$;

REVOKE ALL ON FUNCTION public.decide_verification_document(uuid, uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_verification_document(uuid, uuid, text, text)
  TO authenticated;

-- The final case-level approval gate now requires the latest version of every
-- required evidence type to have an approved decision and an existing object.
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
  WITH required(evidence_type) AS (
    SELECT unnest(
      CASE p_entity_type
        WHEN 'student' THEN ARRAY['identity','student_id','address']::public.verification_evidence_type[]
        WHEN 'landlord' THEN ARRAY['identity','ownership']::public.verification_evidence_type[]
        WHEN 'agent' THEN ARRAY['identity']::public.verification_evidence_type[]
        WHEN 'property' THEN ARRAY[]::public.verification_evidence_type[]
        ELSE ARRAY[]::public.verification_evidence_type[]
      END
    )), latest AS (
      SELECT DISTINCT ON (vd.evidence_type) vd.evidence_type, vd.storage_path
      FROM public.verification_documents vd
      WHERE vd.verification_case_id = p_case_id
      ORDER BY vd.evidence_type, vd.created_at DESC, vd.id DESC
    )
  SELECT CASE
    WHEN p_entity_type = 'property' THEN true
    WHEN NOT EXISTS (SELECT 1 FROM required) THEN false
    ELSE NOT EXISTS (
      SELECT 1 FROM required r
      LEFT JOIN latest l ON l.evidence_type = r.evidence_type
      LEFT JOIN storage.objects so ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
      WHERE l.evidence_type IS NULL OR so.name IS NULL
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.has_approved_verification_documents(
  p_case_id uuid,
  p_entity_type text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, storage
AS $$
  WITH required(evidence_type) AS (
    SELECT unnest(
      CASE p_entity_type
        WHEN 'student' THEN ARRAY['identity','student_id','address']::public.verification_evidence_type[]
        WHEN 'landlord' THEN ARRAY['identity','ownership']::public.verification_evidence_type[]
        WHEN 'agent' THEN ARRAY['identity']::public.verification_evidence_type[]
        WHEN 'property' THEN ARRAY[]::public.verification_evidence_type[]
        ELSE ARRAY[]::public.verification_evidence_type[]
      END
    )), latest AS (
      SELECT DISTINCT ON (vd.evidence_type) vd.evidence_type, vd.storage_path, vd.review_status
      FROM public.verification_documents vd
      WHERE vd.verification_case_id = p_case_id
      ORDER BY vd.evidence_type, vd.created_at DESC, vd.id DESC
    )
  SELECT CASE
    WHEN p_entity_type = 'property' THEN true
    WHEN NOT EXISTS (SELECT 1 FROM required) THEN false
    ELSE NOT EXISTS (
      SELECT 1 FROM required r
      LEFT JOIN latest l ON l.evidence_type = r.evidence_type
      LEFT JOIN storage.objects so ON so.bucket_id = 'verification-evidence' AND so.name = l.storage_path
      WHERE l.evidence_type IS NULL OR l.review_status <> 'approved' OR so.name IS NULL
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.has_approved_verification_documents(uuid, text)
  FROM PUBLIC, anon, authenticated;

-- Enforce the final approval gate at the table boundary as well as in the UI
-- and API, so no alternate RPC can approve an incompletely reviewed case.
CREATE OR REPLACE FUNCTION public.enforce_document_reviews_before_case_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT public.has_approved_verification_documents(NEW.id, NEW.entity_type::text) THEN
    RAISE EXCEPTION 'Every required document must be individually approved before case approval'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS verification_case_document_approval_gate
  ON public.verification_cases;
CREATE TRIGGER verification_case_document_approval_gate
BEFORE UPDATE OF status ON public.verification_cases
FOR EACH ROW EXECUTE FUNCTION public.enforce_document_reviews_before_case_approval();

REVOKE ALL ON FUNCTION public.enforce_document_reviews_before_case_approval()
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.has_required_verification_documents(uuid, text)
  FROM PUBLIC, anon, authenticated;

COMMIT;
