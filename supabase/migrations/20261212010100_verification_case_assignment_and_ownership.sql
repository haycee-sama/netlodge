BEGIN;

-- Explicit permission for controlled assignment and reassignment.
INSERT INTO public.permissions (code, description, category)
VALUES ('verification.cases.assign', 'Assign and reassign verification cases to eligible reviewers', 'verification')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name IN ('verification_officer', 'super_admin', 'root_admin')
  AND p.code = 'verification.cases.assign'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.permissions (code, description, category) VALUES
  ('verification.landlords.read', 'Read landlord verification submissions', 'verification'),
  ('verification.landlords.review', 'Review landlord verification submissions', 'verification'),
  ('verification.agents.read', 'Read agent verification submissions', 'verification'),
  ('verification.agents.review', 'Review agent verification submissions', 'verification'),
  ('verification.properties.read', 'Read property verification submissions', 'verification'),
  ('verification.properties.review', 'Review property verification submissions', 'verification')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name IN ('super_admin', 'root_admin')
  AND p.code IN (
    'verification.students.read', 'verification.students.review',
    'verification.landlords.read', 'verification.landlords.review',
    'verification.agents.read', 'verification.agents.review',
    'verification.properties.read', 'verification.properties.review'
  )
ON CONFLICT (role_id, permission_id) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.verification_case_assignments (
  verification_case_id uuid PRIMARY KEY REFERENCES public.verification_cases(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assigned_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS verification_case_assignments_reviewer_idx
  ON public.verification_case_assignments (reviewer_id, assigned_at DESC);
CREATE INDEX IF NOT EXISTS verification_case_assignments_assigned_by_idx
  ON public.verification_case_assignments (assigned_by);

CREATE TABLE IF NOT EXISTS public.verification_case_assignment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_case_id uuid NOT NULL REFERENCES public.verification_cases(id) ON DELETE CASCADE,
  previous_reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  new_reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('assigned', 'reassigned', 'unassigned')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS verification_case_assignment_history_case_idx
  ON public.verification_case_assignment_history (verification_case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS verification_case_assignment_history_previous_reviewer_idx
  ON public.verification_case_assignment_history (previous_reviewer_id);
CREATE INDEX IF NOT EXISTS verification_case_assignment_history_new_reviewer_idx
  ON public.verification_case_assignment_history (new_reviewer_id);
CREATE INDEX IF NOT EXISTS verification_case_assignment_history_changed_by_idx
  ON public.verification_case_assignment_history (changed_by);

ALTER TABLE public.verification_case_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_case_assignment_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS verification_case_assignments_select_reviewer ON public.verification_case_assignments;
CREATE POLICY verification_case_assignments_select_reviewer
ON public.verification_case_assignments
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.verification_cases vc
    WHERE vc.id = verification_case_assignments.verification_case_id
      AND (
        (vc.entity_type = 'student' AND public.has_permission(public.self_profile_id(), 'verification.students.read'))
        OR (vc.entity_type = 'landlord' AND public.has_permission(public.self_profile_id(), 'verification.landlords.read'))
        OR (vc.entity_type = 'agent' AND public.has_permission(public.self_profile_id(), 'verification.agents.read'))
        OR (vc.entity_type = 'property' AND public.has_permission(public.self_profile_id(), 'verification.properties.read'))
        OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
      )
  )
);

DROP POLICY IF EXISTS verification_case_assignment_history_select_reviewer ON public.verification_case_assignment_history;
CREATE POLICY verification_case_assignment_history_select_reviewer
ON public.verification_case_assignment_history
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.verification_cases vc
    WHERE vc.id = verification_case_assignment_history.verification_case_id
      AND (
        (vc.entity_type = 'student' AND public.has_permission(public.self_profile_id(), 'verification.students.read'))
        OR (vc.entity_type = 'landlord' AND public.has_permission(public.self_profile_id(), 'verification.landlords.read'))
        OR (vc.entity_type = 'agent' AND public.has_permission(public.self_profile_id(), 'verification.agents.read'))
        OR (vc.entity_type = 'property' AND public.has_permission(public.self_profile_id(), 'verification.properties.read'))
        OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
      )
  )
);

REVOKE ALL ON public.verification_case_assignments FROM anon, PUBLIC, authenticated;
REVOKE ALL ON public.verification_case_assignment_history FROM anon, PUBLIC;
GRANT SELECT ON public.verification_case_assignments TO authenticated, service_role;
GRANT SELECT ON public.verification_case_assignment_history TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_verification_reviewers(
  p_entity_type public.verification_entity_type
)
RETURNS TABLE (id uuid, first_name text, last_name text, email text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_permission text;
  v_read_permission text;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'verification.cases.assign') THEN
    RAISE EXCEPTION 'Not authorized to list verification reviewers' USING ERRCODE = '42501';
  END IF;

  v_read_permission := CASE p_entity_type
    WHEN 'student' THEN 'verification.students.read'
    WHEN 'landlord' THEN 'verification.landlords.read'
    WHEN 'agent' THEN 'verification.agents.read'
    WHEN 'property' THEN 'verification.properties.read'
  END;
  IF NOT public.has_permission(v_actor, v_read_permission)
     AND NOT public.has_permission(v_actor, 'admin.users.read_all') THEN
    RAISE EXCEPTION 'Not authorized to view reviewers for this applicant type' USING ERRCODE = '42501';
  END IF;

  v_permission := CASE p_entity_type
    WHEN 'student' THEN 'verification.students.review'
    WHEN 'landlord' THEN 'verification.landlords.review'
    WHEN 'agent' THEN 'verification.agents.review'
    WHEN 'property' THEN 'verification.properties.review'
  END;

  RETURN QUERY
  SELECT p.id, p.first_name::text, p.last_name::text, p.email::text
  FROM public.profiles p
  WHERE public.is_account_active(p.id)
    AND public.has_permission(p.id, v_permission)
  ORDER BY p.first_name, p.last_name, p.email;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_verification_reviewers(public.verification_entity_type)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_verification_reviewers(public.verification_entity_type)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.assign_verification_cases(
  p_case_ids uuid[],
  p_reviewer_id uuid,
  p_note text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case public.verification_cases;
  v_previous uuid;
  v_count integer := 0;
  v_requested integer;
  v_distinct_types integer;
  v_read_permission text;
  v_review_permission text;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'verification.cases.assign') THEN
    RAISE EXCEPTION 'Not authorized to assign verification cases' USING ERRCODE = '42501';
  END IF;

  IF p_case_ids IS NULL OR cardinality(p_case_ids) < 1 OR cardinality(p_case_ids) > 50 THEN
    RAISE EXCEPTION 'Select between 1 and 50 cases' USING ERRCODE = '22023';
  END IF;
  SELECT count(DISTINCT case_id) INTO v_requested FROM unnest(p_case_ids) AS ids(case_id);
  IF v_requested <> cardinality(p_case_ids) THEN
    RAISE EXCEPTION 'Duplicate case IDs are not allowed' USING ERRCODE = '22023';
  END IF;
  IF p_note IS NOT NULL AND length(btrim(p_note)) > 500 THEN
    RAISE EXCEPTION 'Assignment note is too long' USING ERRCODE = '22023';
  END IF;

  IF (SELECT count(*) FROM public.verification_cases WHERE id = ANY(p_case_ids)) <> cardinality(p_case_ids) THEN
    RAISE EXCEPTION 'One or more selected cases are unavailable' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(DISTINCT entity_type) INTO v_distinct_types
  FROM public.verification_cases
  WHERE id = ANY(p_case_ids);
  IF v_distinct_types <> 1 THEN
    RAISE EXCEPTION 'Bulk assignment must contain cases of one applicant type' USING ERRCODE = '22023';
  END IF;

  FOR v_case IN
    SELECT *
    FROM public.verification_cases
    WHERE id = ANY(p_case_ids)
    ORDER BY id
    FOR UPDATE
  LOOP
    IF v_case.status NOT IN ('pending', 'under_review') THEN
      RAISE EXCEPTION 'Only pending or in-review cases can be assigned' USING ERRCODE = '55006';
    END IF;

    v_read_permission := CASE v_case.entity_type
      WHEN 'student' THEN 'verification.students.read'
      WHEN 'landlord' THEN 'verification.landlords.read'
      WHEN 'agent' THEN 'verification.agents.read'
      WHEN 'property' THEN 'verification.properties.read'
    END;
    IF NOT public.has_permission(v_actor, v_read_permission)
       AND NOT public.has_permission(v_actor, 'admin.users.read_all') THEN
      RAISE EXCEPTION 'Not authorized to access every selected case' USING ERRCODE = '42501';
    END IF;

    IF p_reviewer_id IS NOT NULL THEN
      v_review_permission := CASE v_case.entity_type
        WHEN 'student' THEN 'verification.students.review'
        WHEN 'landlord' THEN 'verification.landlords.review'
        WHEN 'agent' THEN 'verification.agents.review'
        WHEN 'property' THEN 'verification.properties.review'
      END;
      IF NOT public.is_account_active(p_reviewer_id)
         OR NOT public.has_permission(p_reviewer_id, v_review_permission)
         OR v_case.entity_user_id = p_reviewer_id THEN
        RAISE EXCEPTION 'Selected reviewer is not eligible for every selected case' USING ERRCODE = '42501';
      END IF;
    END IF;

    SELECT reviewer_id INTO v_previous
    FROM public.verification_case_assignments
    WHERE verification_case_id = v_case.id
    FOR UPDATE;

    IF v_previous IS NOT DISTINCT FROM p_reviewer_id THEN
      CONTINUE;
    END IF;

    IF p_reviewer_id IS NULL THEN
      DELETE FROM public.verification_case_assignments
      WHERE verification_case_id = v_case.id;
    ELSE
      INSERT INTO public.verification_case_assignments
        (verification_case_id, reviewer_id, assigned_by, assigned_at, updated_at)
      VALUES (v_case.id, p_reviewer_id, v_actor, now(), now())
      ON CONFLICT (verification_case_id) DO UPDATE
        SET reviewer_id = EXCLUDED.reviewer_id,
            assigned_by = EXCLUDED.assigned_by,
            assigned_at = now(),
            updated_at = now();
    END IF;

    INSERT INTO public.verification_case_assignment_history
      (verification_case_id, previous_reviewer_id, new_reviewer_id, changed_by, action, note)
    VALUES (
      v_case.id,
      v_previous,
      p_reviewer_id,
      v_actor,
      CASE
        WHEN p_reviewer_id IS NULL THEN 'unassigned'
        WHEN v_previous IS NULL THEN 'assigned'
        ELSE 'reassigned'
      END,
      NULLIF(btrim(p_note), '')
    );
    v_count := v_count + 1;
  END LOOP;

  -- Existing same-reviewer assignments are intentionally idempotent.
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_verification_cases(uuid[], uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_verification_cases(uuid[], uuid, text)
  TO authenticated;

-- Enforce ownership at the database boundary: once a case is assigned, only
-- its current reviewer (or a user manager acting as an override) may change
-- the case state or make document-level review decisions.
CREATE OR REPLACE FUNCTION public.enforce_verification_case_assignment_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_owner uuid;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    SELECT reviewer_id INTO v_owner
    FROM public.verification_case_assignments
    WHERE verification_case_id = OLD.id;
    IF v_owner IS NOT NULL AND v_owner IS DISTINCT FROM v_actor
       AND NOT public.has_permission(v_actor, 'admin.users.manage')
       AND coalesce(auth.role(), '') <> 'service_role' THEN
      RAISE EXCEPTION 'This verification case is owned by another reviewer'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS verification_case_assignment_owner_guard ON public.verification_cases;
CREATE TRIGGER verification_case_assignment_owner_guard
BEFORE UPDATE OF status ON public.verification_cases
FOR EACH ROW EXECUTE FUNCTION public.enforce_verification_case_assignment_owner();
REVOKE ALL ON FUNCTION public.enforce_verification_case_assignment_owner() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_verification_document_assignment_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_owner uuid;
BEGIN
  IF NEW.review_status IS DISTINCT FROM OLD.review_status THEN
    SELECT a.reviewer_id INTO v_owner
    FROM public.verification_case_assignments a
    WHERE a.verification_case_id = OLD.verification_case_id;
    IF v_owner IS NOT NULL AND v_owner IS DISTINCT FROM v_actor
       AND NOT public.has_permission(v_actor, 'admin.users.manage')
       AND coalesce(auth.role(), '') <> 'service_role' THEN
      RAISE EXCEPTION 'This verification case is owned by another reviewer'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS verification_document_assignment_owner_guard ON public.verification_documents;
CREATE TRIGGER verification_document_assignment_owner_guard
BEFORE UPDATE OF review_status ON public.verification_documents
FOR EACH ROW EXECUTE FUNCTION public.enforce_verification_document_assignment_owner();
REVOKE ALL ON FUNCTION public.enforce_verification_document_assignment_owner() FROM PUBLIC, anon, authenticated;

COMMIT;
