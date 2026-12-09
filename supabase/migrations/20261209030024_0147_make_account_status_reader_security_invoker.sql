-- NetLodge migration 0147: account-status lookup uses caller RLS.
-- The caller may inspect their own account or, with admin.users.read_all,
-- another account. Property-management permission alone is not a profile
-- visibility grant.

BEGIN;

CREATE OR REPLACE FUNCTION public.is_account_active(
  p_user uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_actor_id uuid;
  v_profile_id uuid;
  v_role text := auth.role();
BEGIN
  SELECT p.id INTO v_profile_id
  FROM public.profiles p
  WHERE p.id = p_user OR p.auth_user_id = p_user
  LIMIT 1;

  IF v_profile_id IS NULL THEN RETURN false; END IF;

  IF v_role = 'authenticated' THEN
    v_actor_id := public.self_profile_id();
    IF v_profile_id IS DISTINCT FROM v_actor_id
       AND NOT public.has_permission(v_actor_id, 'admin.users.read_all')
    THEN
      RETURN false;
    END IF;
  ELSIF v_role IS DISTINCT FROM 'service_role'
    AND NOT (session_user = 'postgres' AND current_user = 'postgres') THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_profile_id AND p.account_status = 'active'
  );
END;
$function$;

COMMIT;
