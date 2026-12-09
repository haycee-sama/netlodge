-- Harden agent assignment acceptance and property verification submission.
BEGIN;
CREATE OR REPLACE FUNCTION public.accept_property_agent_assignment(p_assignment_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_role(v_actor, 'agent') THEN
    RETURN false;
  END IF;
  UPDATE public.property_agent_assignments
  SET status = 'approved', approved_at = now(), approved_by = v_actor
  WHERE id = p_assignment_id AND agent_user_id = v_actor AND status = 'pending';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.accept_property_agent_assignment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_property_agent_assignment(uuid) TO authenticated, service_role;

-- Enforce the target agent role at the database boundary too; the API
-- performs the same check for a clearer error, but direct table writes must
-- not create privileged assignments for arbitrary active accounts.
DROP POLICY IF EXISTS assignments_insert_landlord ON public.property_agent_assignments;
CREATE POLICY assignments_insert_landlord
ON public.property_agent_assignments
FOR INSERT TO authenticated
WITH CHECK (
  landlord_user_id = public.self_profile_id()
  AND public.owns_property(public.self_profile_id(), property_id)
  AND public.has_permission(public.self_profile_id(), 'landlord.agents.invite')
  AND agent_user_id <> public.self_profile_id()
  AND public.is_account_active(agent_user_id)
  AND public.has_role(agent_user_id, 'agent')
);

DROP POLICY IF EXISTS verification_cases_insert_self ON public.verification_cases;
CREATE POLICY verification_cases_insert_self
ON public.verification_cases FOR INSERT TO authenticated
WITH CHECK (
  (entity_type = 'student' AND entity_user_id = public.self_profile_id()
    AND public.has_role(public.self_profile_id(), 'student'))
  OR (entity_type = 'landlord' AND entity_user_id = public.self_profile_id()
    AND public.has_role(public.self_profile_id(), 'landlord'))
  OR (entity_type = 'agent' AND entity_user_id = public.self_profile_id()
    AND public.has_role(public.self_profile_id(), 'agent'))
  OR (entity_type = 'property' AND entity_property_id IS NOT NULL
    AND (public.owns_property(public.self_profile_id(), entity_property_id)
      OR public.has_active_assignment(public.self_profile_id(), entity_property_id)))
);

-- Assignment predicates also require the target to retain an active agent role.
CREATE OR REPLACE FUNCTION public.has_active_assignment(p_user uuid, p_property_id uuid)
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
  IF NOT public.has_role(p_user, 'agent') THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.property_agent_assignments paa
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
  p_user uuid, p_property_id uuid, p_required_scope public.assignment_scope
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
  IF NOT public.has_role(p_user, 'agent') THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.property_agent_assignments pa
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
