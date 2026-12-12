-- Ensure every active student role has its required role-specific profile.
-- Profile creation is deliberately separate from verification: the new row
-- always starts at verification_status = 'not_submitted'.
BEGIN;

CREATE OR REPLACE FUNCTION public.ensure_student_profile_for_active_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_student_role_id uuid;
BEGIN
  IF NEW.status <> 'active' THEN
    RETURN NEW;
  END IF;

  SELECT r.id
    INTO v_student_role_id
    FROM public.roles AS r
   WHERE r.name = 'student';

  IF v_student_role_id IS NOT NULL AND NEW.role_id = v_student_role_id THEN
    INSERT INTO public.student_profiles (user_id)
    VALUES (NEW.user_id)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_student_profile_for_active_role()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS user_roles_ensure_student_profile
  ON public.user_roles;

CREATE TRIGGER user_roles_ensure_student_profile
AFTER INSERT OR UPDATE OF role_id, status
ON public.user_roles
FOR EACH ROW
EXECUTE FUNCTION public.ensure_student_profile_for_active_role();

-- Repair existing active student identities that predate the trigger.
-- This does not create verification cases or grant verification approval.
INSERT INTO public.student_profiles (user_id)
SELECT DISTINCT ur.user_id
  FROM public.user_roles AS ur
  JOIN public.roles AS r ON r.id = ur.role_id
 WHERE r.name = 'student'
   AND ur.status = 'active'
ON CONFLICT (user_id) DO NOTHING;

DO $assert$
DECLARE
  v_missing bigint;
BEGIN
  SELECT count(*)
    INTO v_missing
    FROM public.user_roles AS ur
    JOIN public.roles AS r ON r.id = ur.role_id
    LEFT JOIN public.student_profiles AS sp ON sp.user_id = ur.user_id
   WHERE r.name = 'student'
     AND ur.status = 'active'
     AND sp.user_id IS NULL;

  IF v_missing <> 0 THEN
    RAISE EXCEPTION 'Student profile provisioning incomplete: % active student role(s) have no student profile', v_missing;
  END IF;
END;
$assert$;

COMMIT;
