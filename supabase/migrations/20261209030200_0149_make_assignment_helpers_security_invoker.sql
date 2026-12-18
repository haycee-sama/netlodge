-- NetLodge migration 0149: assignment helpers use caller RLS.
-- property_agent_assignments SELECT already exposes only the caller's own
-- landlord/agent assignments; no elevated table access is required.

BEGIN;

CREATE OR REPLACE FUNCTION public.has_active_assignment(
  p_user uuid,
  p_property_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_actor_id uuid;
  v_role text := auth.role();
BEGIN
  IF v_role = 'authenticated' THEN
    v_actor_id := public.self_profile_id();
    IF p_user IS DISTINCT FROM v_actor_id AND p_user IS DISTINCT FROM auth.uid() THEN
      RETURN false;
    END IF;
  ELSIF v_role IS DISTINCT FROM 'service_role'
    AND NOT (session_user = 'postgres' AND current_user = 'postgres') THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.property_agent_assignments paa
    JOIN public.profiles p ON p.id = paa.agent_user_id
    WHERE (p.id = p_user OR p.auth_user_id = p_user)
      AND paa.property_id = p_property_id
      AND paa.status = 'approved'
      AND paa.starts_at <= current_date
      AND (paa.expires_at IS NULL OR paa.expires_at >= current_date)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.has_assignment_with_scope(
  p_user uuid,
  p_property_id uuid,
  p_required_scope public.assignment_scope
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_actor_id uuid;
  v_role text := auth.role();
BEGIN
  IF v_role = 'authenticated' THEN
    v_actor_id := public.self_profile_id();
    IF p_user IS DISTINCT FROM v_actor_id AND p_user IS DISTINCT FROM auth.uid() THEN
      RETURN false;
    END IF;
  ELSIF v_role IS DISTINCT FROM 'service_role'
    AND NOT (session_user = 'postgres' AND current_user = 'postgres') THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.property_agent_assignments pa
    WHERE pa.agent_user_id = p_user
      AND pa.property_id = p_property_id
      AND pa.status = 'approved'
      AND pa.starts_at <= current_date
      AND (pa.expires_at IS NULL OR pa.expires_at >= current_date)
      AND CASE p_required_scope
        WHEN 'listing_agent' THEN pa.scope IN ('listing_agent', 'property_manager', 'full_authorized_manager')
        WHEN 'property_manager' THEN pa.scope IN ('property_manager', 'full_authorized_manager')
        WHEN 'full_authorized_manager' THEN pa.scope = 'full_authorized_manager'
      END
  );
END;
$function$;

COMMIT;
