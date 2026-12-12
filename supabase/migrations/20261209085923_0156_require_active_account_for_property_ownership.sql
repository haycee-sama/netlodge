-- NetLodge migration 0156: suspended property owners lose direct RLS access.
-- Preserve the caller-scope guard from the existing helper: a SECURITY DEFINER
-- predicate must not become a cross-user ownership oracle through PostgREST.
BEGIN;

CREATE OR REPLACE FUNCTION public.owns_property(
  p_user uuid,
  p_property_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor_id uuid;
  v_subject_id uuid;
  v_role text := auth.role();
BEGIN
  IF v_role = 'authenticated' THEN
    v_actor_id := public.self_profile_id();
    IF p_user IS DISTINCT FROM v_actor_id
       AND p_user IS DISTINCT FROM auth.uid()
       AND NOT public.has_permission(v_actor_id, 'admin.properties.manage_all')
       AND NOT public.has_permission(v_actor_id, 'admin.finance.read_all')
    THEN
      RETURN false;
    END IF;
  ELSIF v_role IS DISTINCT FROM 'service_role'
    AND NOT (session_user = 'postgres' AND current_user = 'postgres') THEN
    RETURN false;
  END IF;

  SELECT p.id INTO v_subject_id
  FROM public.profiles p
  WHERE p.id = p_user OR p.auth_user_id = p_user
  LIMIT 1;

  IF v_subject_id IS NULL OR NOT public.is_account_active(v_subject_id) THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.property_ownerships po
    WHERE po.landlord_user_id = v_subject_id
      AND po.property_id = p_property_id
  );
END;
$$;

COMMIT;
