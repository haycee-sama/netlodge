BEGIN;

-- Verification officers may inspect and work student KYC cases, but approval
-- remains reserved for super_admin/root_admin. No approval grant is added here.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles AS r
CROSS JOIN public.permissions AS p
WHERE r.name = 'verification_officer'
  AND p.code IN (
    'verification.students.read',
    'verification.students.review',
    'verification.students.reject',
    'verification.documents.read'
  )
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Let reviewers read decision history only for entity types they are allowed
-- to inspect. Applicants retain access to their own decision history.
DROP POLICY IF EXISTS verification_decisions_select_officer
  ON public.verification_decisions;

CREATE POLICY verification_decisions_select_officer
ON public.verification_decisions
FOR SELECT
USING (
  EXISTS (
    SELECT 1
    FROM public.verification_cases AS vc
    WHERE vc.id = verification_decisions.verification_case_id
      AND (
        vc.entity_user_id = public.self_profile_id()
        OR (vc.entity_type = 'student' AND public.has_permission(public.self_profile_id(), 'verification.students.read'))
        OR (vc.entity_type = 'landlord' AND public.has_permission(public.self_profile_id(), 'verification.landlords.read'))
        OR (vc.entity_type = 'agent' AND public.has_permission(public.self_profile_id(), 'verification.agents.read'))
        OR (vc.entity_type = 'property' AND public.has_permission(public.self_profile_id(), 'verification.properties.read'))
      )
  )
  OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
);

-- Explicitly claim a pending case for review before the officer makes a
-- decision. The actor is derived from the authenticated session, the case is
-- locked, and the entity-specific review permission is checked in the DB.
CREATE OR REPLACE FUNCTION public.start_verification_case_review(p_case_id uuid)
RETURNS public.verification_status
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case public.verification_cases;
  v_allowed boolean := false;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO v_case
    FROM public.verification_cases
   WHERE id = p_case_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification case not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_case.entity_user_id IS NOT NULL AND v_case.entity_user_id = v_actor THEN
    RAISE EXCEPTION 'Cannot review your own verification case' USING ERRCODE = '42501';
  END IF;
  IF v_case.status <> 'pending' THEN
    RAISE EXCEPTION 'Verification case is not pending review (current: %)', v_case.status
      USING ERRCODE = '55006';
  END IF;

  v_allowed := CASE v_case.entity_type
    WHEN 'student' THEN public.has_permission(v_actor, 'verification.students.review')
    WHEN 'landlord' THEN public.has_permission(v_actor, 'verification.landlords.review')
    WHEN 'agent' THEN public.has_permission(v_actor, 'verification.agents.review')
    WHEN 'property' THEN public.has_permission(v_actor, 'verification.properties.review')
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Not authorized to review this verification case' USING ERRCODE = '42501';
  END IF;

  UPDATE public.verification_cases
     SET status = 'under_review',
         updated_at = now()
   WHERE id = p_case_id;

  INSERT INTO public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES
    ('verification.review_started', v_actor, 'verification_case', p_case_id, 'info',
     jsonb_build_object('entity_type', v_case.entity_type, 'previous_status', 'pending'));

  RETURN 'under_review'::public.verification_status;
END;
$function$;

REVOKE ALL ON FUNCTION public.start_verification_case_review(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_verification_case_review(uuid)
  TO authenticated;

COMMIT;
