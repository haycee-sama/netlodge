-- NetLodge migration 0128: bind authorization helper RPCs to caller identity.
-- These helpers are used by RLS and server authorization. Authenticated callers
-- may only evaluate their own identity, except narrowly-scoped admin checks.

BEGIN;

CREATE OR REPLACE FUNCTION public.has_permission(
  p_user uuid DEFAULT auth.uid(),
  p_permission text DEFAULT NULL::text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_profile_id uuid;
  v_actor_id uuid;
  v_role text := auth.role();
  v_has boolean := false;
  v_denied boolean := false;
BEGIN
  SELECT p.id INTO v_profile_id
  FROM public.profiles p
  WHERE p.id = p_user OR p.auth_user_id = p_user
  LIMIT 1;

  IF v_profile_id IS NULL OR p_permission IS NULL OR btrim(p_permission) = '' THEN
    RETURN false;
  END IF;

  IF v_role = 'authenticated' THEN
    v_actor_id := public.self_profile_id();
    IF v_actor_id IS NULL OR v_profile_id IS DISTINCT FROM v_actor_id THEN
      RETURN false;
    END IF;
  ELSIF v_role IS DISTINCT FROM 'service_role'
    AND NOT (session_user = 'postgres' AND current_user = 'postgres') THEN
    RETURN false;
  END IF;

  IF NOT public.is_account_active(v_profile_id) THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_permissions up
    JOIN public.permissions p ON p.id = up.permission_id
    WHERE up.user_id = v_profile_id
      AND p.code = p_permission
      AND up.granted = false
  ) INTO v_denied;
  IF v_denied THEN RETURN false; END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_permissions up
    JOIN public.permissions p ON p.id = up.permission_id
    WHERE up.user_id = v_profile_id
      AND p.code = p_permission
      AND up.granted = true
  ) INTO v_has;
  IF v_has THEN RETURN true; END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.role_id = ur.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE ur.user_id = v_profile_id
      AND ur.status = 'active'
      AND (ur.expires_at IS NULL OR ur.expires_at > now())
      AND p.code = p_permission
  ) INTO v_has;

  RETURN v_has;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_account_active(p_user uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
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
       AND NOT public.has_permission(v_actor_id, 'admin.properties.manage_all')
    THEN
      RETURN false;
    END IF;
  ELSIF v_role IS DISTINCT FROM 'service_role'
    AND NOT (session_user = 'postgres' AND current_user = 'postgres') THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_profile_id
      AND p.account_status = 'active'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.owns_property(p_user uuid, p_property_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor_id uuid;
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

  RETURN EXISTS (
    SELECT 1
    FROM public.property_ownerships po
    JOIN public.profiles p ON p.id = po.landlord_user_id
    WHERE (p.id = p_user OR p.auth_user_id = p_user)
      AND po.property_id = p_property_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.has_active_assignment(p_user uuid, p_property_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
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
$$;

CREATE OR REPLACE FUNCTION public.has_assignment_with_scope(
  p_user uuid,
  p_property_id uuid,
  p_required_scope public.assignment_scope
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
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
$$;

CREATE OR REPLACE FUNCTION public.can_manage_property(p_user uuid, p_property_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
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
$$;

-- MFA enrollment is private to the user, except to the root-admin assignment
-- workflow which must verify a target's MFA before granting root_admin.
CREATE OR REPLACE FUNCTION public.has_verified_mfa(p_user uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor_id uuid;
  v_target_auth_id uuid;
BEGIN
  SELECT p.auth_user_id INTO v_target_auth_id
  FROM public.profiles p
  WHERE p.id = p_user OR p.auth_user_id = p_user
  LIMIT 1;

  IF v_target_auth_id IS NULL THEN
    v_target_auth_id := p_user;
  END IF;

  IF auth.role() = 'authenticated' THEN
    v_actor_id := public.self_profile_id();
    IF p_user IS DISTINCT FROM v_actor_id
       AND p_user IS DISTINCT FROM auth.uid()
       AND NOT public.has_permission(v_actor_id, 'admin.roles.assign_root')
    THEN
      RETURN false;
    END IF;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM auth.mfa_factors mf
    WHERE mf.user_id = v_target_auth_id
      AND mf.status = 'verified'
  );
END;
$$;

COMMIT;
