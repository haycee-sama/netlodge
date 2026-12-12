-- NetLodge migration 0148: can_manage_property is a non-privileged wrapper.
-- It delegates all table access to scoped ownership/assignment helpers.

BEGIN;

CREATE OR REPLACE FUNCTION public.can_manage_property(
  p_user uuid,
  p_property_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
BEGIN
  IF auth.role() = 'authenticated'
     AND p_user IS DISTINCT FROM public.self_profile_id()
     AND p_user IS DISTINCT FROM auth.uid()
  THEN
    RETURN false;
  END IF;

  RETURN public.owns_property(p_user, p_property_id)
      OR public.has_active_assignment(p_user, p_property_id);
END;
$function$;

COMMIT;
