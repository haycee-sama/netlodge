-- NetLodge migration 0154: make agent invitation RLS role-aware and atomic.
BEGIN;

-- has_role() intentionally rejects cross-user lookups from authenticated
-- sessions (migration 0132). Use a scoped SECURITY DEFINER predicate instead.
CREATE OR REPLACE FUNCTION public.can_invite_agent(
  p_property_id uuid,
  p_agent_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
BEGIN
  IF auth.role() <> 'authenticated' OR v_actor IS NULL
     OR p_agent_user_id IS NULL OR p_agent_user_id = v_actor THEN
    RETURN false;
  END IF;
  IF NOT public.is_account_active(v_actor)
     OR NOT public.owns_property(v_actor, p_property_id)
     OR NOT public.has_permission(v_actor, 'landlord.agents.invite') THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    JOIN public.roles r ON r.id = ur.role_id
    WHERE p.id = p_agent_user_id
      AND p.account_status = 'active'
      AND r.name = 'agent'
      AND ur.status = 'active'
      AND ur.assigned_at <= now()
      AND ur.revoked_at IS NULL
      AND (ur.expires_at IS NULL OR ur.expires_at > now())
  );
END;
$$;
REVOKE ALL ON FUNCTION public.can_invite_agent(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_invite_agent(uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS assignments_insert_landlord ON public.property_agent_assignments;
CREATE POLICY assignments_insert_landlord
ON public.property_agent_assignments
FOR INSERT TO authenticated
WITH CHECK (
  landlord_user_id = public.self_profile_id()
  AND public.can_invite_agent(property_id, agent_user_id)
);

-- Serialize invitations for a given property/agent pair. This avoids duplicate
-- pending rows when concurrent requests pass the old check-then-insert route.
CREATE OR REPLACE FUNCTION public.create_property_agent_assignment(
  p_property_id uuid,
  p_agent_user_id uuid,
  p_scope public.assignment_scope,
  p_starts_at date,
  p_expires_at date
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_assignment_id uuid;
  v_agent_is_active boolean;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'landlord.agents.invite')
     OR NOT public.owns_property(v_actor, p_property_id) THEN
    RAISE EXCEPTION 'Not authorized to invite an agent' USING ERRCODE = '42501';
  END IF;
  IF p_agent_user_id IS NULL OR p_agent_user_id = v_actor THEN
    RAISE EXCEPTION 'A different agent account is required' USING ERRCODE = '22023';
  END IF;
  IF p_starts_at IS NULL OR (p_expires_at IS NOT NULL AND p_expires_at <= p_starts_at) THEN
    RAISE EXCEPTION 'Invalid assignment date range' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    JOIN public.roles r ON r.id = ur.role_id
    WHERE p.id = p_agent_user_id
      AND p.account_status = 'active'
      AND r.name = 'agent'
      AND ur.status = 'active'
      AND ur.assigned_at <= now()
      AND ur.revoked_at IS NULL
      AND (ur.expires_at IS NULL OR ur.expires_at > now())
  ) INTO v_agent_is_active;
  IF NOT v_agent_is_active THEN
    RAISE EXCEPTION 'Target account must be an active agent' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_property_id::text || ':' || p_agent_user_id::text, 0));
  IF EXISTS (
    SELECT 1 FROM public.property_agent_assignments
    WHERE property_id = p_property_id
      AND agent_user_id = p_agent_user_id
      AND status IN ('pending', 'approved')
  ) THEN
    RAISE EXCEPTION 'Agent already has a pending or approved assignment' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.property_agent_assignments (
    property_id, landlord_user_id, agent_user_id, scope, status, starts_at, expires_at
  ) VALUES (
    p_property_id, v_actor, p_agent_user_id, p_scope, 'pending', p_starts_at, p_expires_at
  )
  RETURNING id INTO v_assignment_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'agent.assignment_created', v_actor, 'property_agent_assignment', v_assignment_id, 'info',
    jsonb_build_object('property_id', p_property_id, 'agent_user_id', p_agent_user_id, 'scope', p_scope)
  );
  RETURN v_assignment_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_property_agent_assignment(uuid, uuid, public.assignment_scope, date, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_property_agent_assignment(uuid, uuid, public.assignment_scope, date, date)
  TO authenticated;

COMMIT;
