-- Restore least-privilege locking in the Agent delegation RPC.
-- Authenticated callers intentionally have no UPDATE privilege on assignment
-- rows, so SELECT FOR UPDATE would reject valid owners with SQLSTATE 42501.
-- Serialize permission replacement with a transaction-scoped advisory lock.
-- Ownership is checked against the property's CURRENT owners, not only the
-- historical landlord_user_id recorded when the assignment was created.
BEGIN;

CREATE OR REPLACE FUNCTION public.replace_agent_assignment_permissions(
  p_assignment_id uuid,
  p_permission_codes text[] DEFAULT ARRAY[]::text[]
)
RETURNS TABLE(permission_code text, granted_at timestamptz)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private'
AS $function$
DECLARE
  v_actor uuid;
  v_property_id uuid;
  v_agent_id uuid;
  v_codes text[] := COALESCE(p_permission_codes, ARRAY[]::text[]);
BEGIN
  v_actor := public.self_profile_id();

  IF v_actor IS NULL OR NOT public.is_account_active(v_actor) THEN
    RAISE EXCEPTION 'Active authenticated account required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_permission(v_actor, 'landlord.agents.authorize') THEN
    RAISE EXCEPTION 'Missing permission: landlord.agents.authorize' USING ERRCODE = '42501';
  END IF;

  IF p_assignment_id IS NULL THEN
    RAISE EXCEPTION 'An assignment ID is required' USING ERRCODE = '22023';
  END IF;

  IF cardinality(v_codes) <> (
    SELECT count(DISTINCT code) FROM unnest(v_codes) AS requested(code)
  ) THEN
    RAISE EXCEPTION 'Duplicate delegated permissions are not allowed' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_codes) AS requested(code)
    WHERE code IS NULL OR code NOT IN (
      'agent.properties.update_assigned',
      'agent.properties.media.manage_assigned',
      'agent.units.manage_assigned',
      'agent.maintenance.read_assigned',
      'agent.maintenance.create_assigned',
      'agent.maintenance.assign_assigned',
      'agent.maintenance.update_assigned',
      'agent.inspections.read_assigned',
      'agent.inspections.schedule_assigned',
      'agent.inspections.perform_assigned',
      'agent.inspections.verify_assigned',
      'agent.tenants.read_assigned',
      'agent.tenants.coordinate_assigned',
      'agent.tenants.complaints.manage_assigned',
      'agent.team.read_assigned',
      'agent.team.assign_tasks_assigned',
      'agent.operations.reports.read_assigned'
    )
  ) THEN
    RAISE EXCEPTION 'One or more permissions cannot be delegated to an Agent' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_assignment_id::text, 0));

  SELECT a.property_id, a.agent_user_id
    INTO v_property_id, v_agent_id
  FROM public.property_agent_assignments a
  WHERE a.id = p_assignment_id
    AND a.status = 'approved'
    AND a.starts_at <= current_date
    AND (a.expires_at IS NULL OR a.expires_at >= current_date)
    AND public.owns_property(v_actor, a.property_id)
    AND private.agent_profile_is_active_agent(a.agent_user_id);

  IF v_property_id IS NULL OR v_agent_id IS NULL THEN
    RAISE EXCEPTION 'Active approved Agent assignment not found for this owner' USING ERRCODE = '42501';
  END IF;

  -- Revoke removed capabilities and grants made by owners who no longer own
  -- this property. This preserves the append-only grant/revocation history.
  UPDATE public.property_agent_assignment_permissions ap
  SET revoked_at = now(),
      revoked_by = v_actor
  FROM public.permissions p
  WHERE ap.assignment_id = p_assignment_id
    AND ap.permission_id = p.id
    AND ap.revoked_at IS NULL
    AND (
      NOT (p.code = ANY(v_codes))
      OR NOT EXISTS (
        SELECT 1
        FROM public.property_ownerships po
        WHERE po.property_id = v_property_id
          AND po.landlord_user_id = ap.granted_by
      )
    );

  INSERT INTO public.property_agent_assignment_permissions (
    assignment_id,
    permission_id,
    granted_by
  )
  SELECT p_assignment_id, p.id, v_actor
  FROM public.permissions p
  WHERE p.code = ANY(v_codes)
    AND NOT EXISTS (
      SELECT 1
      FROM public.property_agent_assignment_permissions active_grant
      WHERE active_grant.assignment_id = p_assignment_id
        AND active_grant.permission_id = p.id
        AND active_grant.revoked_at IS NULL
    )
  ON CONFLICT (assignment_id, permission_id) WHERE revoked_at IS NULL
  DO NOTHING;

  RETURN QUERY
  SELECT p.code, ap.created_at
  FROM public.property_agent_assignment_permissions ap
  JOIN public.permissions p ON p.id = ap.permission_id
  WHERE ap.assignment_id = p_assignment_id
    AND ap.revoked_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.property_ownerships po
      WHERE po.property_id = v_property_id
        AND po.landlord_user_id = ap.granted_by
    )
  ORDER BY p.code;
END;
$function$;

REVOKE ALL ON FUNCTION public.replace_agent_assignment_permissions(uuid, text[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_agent_assignment_permissions(uuid, text[])
  TO authenticated;

DO $assert$
DECLARE
  v_definition text;
  v_is_security_definer boolean;
BEGIN
  SELECT pg_get_functiondef(p.oid), p.prosecdef
    INTO v_definition, v_is_security_definer
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'replace_agent_assignment_permissions'
    AND pg_get_function_identity_arguments(p.oid) = 'p_assignment_id uuid, p_permission_codes text[]';

  IF v_definition IS NULL
     OR v_is_security_definer IS DISTINCT FROM false
     OR position('pg_advisory_xact_lock' in v_definition) = 0
     OR position('FOR UPDATE' in upper(v_definition)) > 0
     OR position('public.owns_property(v_actor, a.property_id)' in v_definition) = 0
     OR position('private.agent_profile_is_active_agent(a.agent_user_id)' in v_definition) = 0
     OR position('a.landlord_user_id = v_actor' in v_definition) > 0
     OR position('agent.bookings.coordinate_assigned' in v_definition) > 0
     OR position('agent.team.update_assigned' in v_definition) > 0 THEN
    RAISE EXCEPTION 'Agent delegation RPC least-privilege invariants failed';
  END IF;
END;
$assert$;

COMMIT;
