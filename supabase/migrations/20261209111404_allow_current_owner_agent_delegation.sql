-- Allow any current, authorized property owner to manage delegated Agent access.
-- Grants made by a former owner cease authorizing the Agent; a current owner
-- must explicitly re-authorize the requested capabilities.
BEGIN;

-- Assignment visibility follows current ownership, not only the historical
-- landlord_user_id recorded when the assignment was created.
DROP POLICY IF EXISTS assignments_select_landlord_or_agent
  ON public.property_agent_assignments;
CREATE POLICY assignments_select_landlord_or_agent
ON public.property_agent_assignments
FOR SELECT TO authenticated
USING (
  landlord_user_id = public.self_profile_id()
  OR agent_user_id = public.self_profile_id()
  OR public.owns_property(public.self_profile_id(), property_id)
  OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
);

-- Current owners can inspect the immutable grant/revocation history.
DROP POLICY IF EXISTS agent_assignment_permissions_select_participants
  ON public.property_agent_assignment_permissions;
CREATE POLICY agent_assignment_permissions_select_participants
ON public.property_agent_assignment_permissions
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    WHERE a.id = assignment_id
      AND (
        a.agent_user_id = public.self_profile_id()
        OR public.owns_property(public.self_profile_id(), a.property_id)
        OR public.has_permission(public.self_profile_id(), 'admin.users.read_all')
      )
  )
);

-- Any current owner with the explicit delegation permission may grant.
DROP POLICY IF EXISTS agent_assignment_permissions_insert_owner
  ON public.property_agent_assignment_permissions;
CREATE POLICY agent_assignment_permissions_insert_owner
ON public.property_agent_assignment_permissions
FOR INSERT TO authenticated
WITH CHECK (
  granted_by = public.self_profile_id()
  AND public.has_permission(public.self_profile_id(), 'landlord.agents.authorize')
  AND EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    JOIN public.permissions p ON p.id = permission_id
    WHERE a.id = assignment_id
      AND a.status = 'approved'
      AND a.starts_at <= current_date
      AND (a.expires_at IS NULL OR a.expires_at >= current_date)
      AND public.owns_property(public.self_profile_id(), a.property_id)
      AND p.code IN (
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
        'agent.bookings.coordinate_assigned',
        'agent.team.read_assigned',
        'agent.team.assign_tasks_assigned',
        'agent.operations.reports.read_assigned'
      )
  )
);

-- A current owner may revoke any still-active grant for the property. The
-- update trigger still prevents changing grant facts or reversing revocation.
DROP POLICY IF EXISTS agent_assignment_permissions_revoke_owner
  ON public.property_agent_assignment_permissions;
CREATE POLICY agent_assignment_permissions_revoke_owner
ON public.property_agent_assignment_permissions
FOR UPDATE TO authenticated
USING (
  revoked_at IS NULL
  AND public.has_permission(public.self_profile_id(), 'landlord.agents.authorize')
  AND EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    WHERE a.id = assignment_id
      AND public.owns_property(public.self_profile_id(), a.property_id)
  )
)
WITH CHECK (
  revoked_at IS NOT NULL
  AND revoked_by = public.self_profile_id()
  AND public.has_permission(public.self_profile_id(), 'landlord.agents.authorize')
  AND EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    WHERE a.id = assignment_id
      AND public.owns_property(public.self_profile_id(), a.property_id)
  )
);

-- A grant remains valid only while its own grantor is a current property
-- owner. The original assignment creator is not privileged over later owners.
CREATE OR REPLACE FUNCTION private.agent_assignment_is_current(
  p_assignment_id uuid,
  p_property_id uuid,
  p_grantor_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
  SELECT
    p_assignment_id IS NOT NULL
    AND p_property_id IS NOT NULL
    AND p_grantor_user_id IS NOT NULL
    AND public.self_profile_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_ownerships po
        ON po.property_id = a.property_id
       AND po.landlord_user_id = p_grantor_user_id
      WHERE a.id = p_assignment_id
        AND a.property_id = p_property_id
        AND a.agent_user_id = public.self_profile_id()
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
    );
$function$;

REVOKE ALL ON FUNCTION private.agent_assignment_is_current(uuid, uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.agent_assignment_is_current(uuid, uuid, uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.has_agent_assignment_permission(
  p_user uuid,
  p_property_id uuid,
  p_permission_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, auth, private
AS $function$
  SELECT
    p_user IS NOT NULL
    AND p_property_id IS NOT NULL
    AND p_permission_code IN (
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
      'agent.bookings.coordinate_assigned',
      'agent.team.read_assigned',
      'agent.team.assign_tasks_assigned',
      'agent.operations.reports.read_assigned'
    )
    AND p_user IN (public.self_profile_id(), auth.uid())
    AND public.is_account_active(public.self_profile_id())
    AND public.has_role(public.self_profile_id(), 'agent')
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_agent_assignment_permissions ap
        ON ap.assignment_id = a.id
      JOIN public.permissions p
        ON p.id = ap.permission_id
      WHERE a.agent_user_id = public.self_profile_id()
        AND a.property_id = p_property_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND ap.revoked_at IS NULL
        AND p.code = p_permission_code
        AND private.agent_assignment_is_current(a.id, a.property_id, ap.granted_by)
    );
$function$;

DROP FUNCTION IF EXISTS private.agent_assignment_is_current(uuid, uuid);

-- Replace the permission set as a current owner. Old grants from former
-- owners are revoked before the requested set is re-granted by this owner.
CREATE OR REPLACE FUNCTION public.replace_agent_assignment_permissions(
  p_assignment_id uuid,
  p_permission_codes text[] DEFAULT ARRAY[]::text[]
)
RETURNS TABLE(permission_code text, granted_at timestamptz)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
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
  IF cardinality(v_codes) <> (SELECT count(DISTINCT code) FROM unnest(v_codes) AS requested(code)) THEN
    RAISE EXCEPTION 'Duplicate delegated permissions are not allowed' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_codes) AS requested(code)
    WHERE code NOT IN (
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
      'agent.bookings.coordinate_assigned',
      'agent.team.read_assigned',
      'agent.team.assign_tasks_assigned',
      'agent.operations.reports.read_assigned'
    )
  ) THEN
    RAISE EXCEPTION 'One or more permissions cannot be delegated to an Agent' USING ERRCODE = '22023';
  END IF;

  SELECT a.property_id, a.agent_user_id
    INTO v_property_id, v_agent_id
  FROM public.property_agent_assignments a
  WHERE a.id = p_assignment_id
    AND a.status = 'approved'
    AND a.starts_at <= current_date
    AND (a.expires_at IS NULL OR a.expires_at >= current_date)
    AND public.owns_property(v_actor, a.property_id)
    AND public.has_role(a.agent_user_id, 'agent')
    AND public.is_account_active(a.agent_user_id)
  FOR UPDATE;

  IF v_property_id IS NULL OR v_agent_id IS NULL THEN
    RAISE EXCEPTION 'Active approved Agent assignment not found for this owner'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.property_agent_assignment_permissions ap
  SET revoked_at = now(), revoked_by = v_actor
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

  INSERT INTO public.property_agent_assignment_permissions (assignment_id, permission_id, granted_by)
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
  ON CONFLICT (assignment_id, permission_id) WHERE revoked_at IS NULL DO NOTHING;

  RETURN QUERY
  SELECT p.code, ap.created_at
  FROM public.property_agent_assignment_permissions ap
  JOIN public.permissions p ON p.id = ap.permission_id
  WHERE ap.assignment_id = p_assignment_id
    AND ap.revoked_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.property_ownerships po
      WHERE po.property_id = v_property_id
        AND po.landlord_user_id = ap.granted_by
    )
  ORDER BY p.code;
END;
$function$;

REVOKE ALL ON FUNCTION public.replace_agent_assignment_permissions(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_agent_assignment_permissions(uuid, text[]) TO authenticated;

DO $assert$
DECLARE
  v_rpc_invoker boolean;
  v_helper_invoker boolean;
  v_rpc_def text;
  v_helper_def text;
BEGIN
  SELECT NOT p.prosecdef, pg_get_functiondef(p.oid)
    INTO v_rpc_invoker, v_rpc_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'replace_agent_assignment_permissions'
    AND pg_get_function_identity_arguments(p.oid) = 'p_assignment_id uuid, p_permission_codes text[]';

  SELECT NOT p.prosecdef, pg_get_functiondef(p.oid)
    INTO v_helper_invoker, v_helper_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'has_agent_assignment_permission'
    AND pg_get_function_identity_arguments(p.oid) = 'p_user uuid, p_property_id uuid, p_permission_code text';

  IF v_rpc_invoker IS DISTINCT FROM true
     OR v_helper_invoker IS DISTINCT FROM true
     OR position('private.agent_assignment_is_current(a.id, a.property_id, ap.granted_by)' in v_helper_def) = 0
     OR position('a.landlord_user_id = v_actor' in v_rpc_def) > 0 THEN
    RAISE EXCEPTION 'Current-owner delegation management invariants failed';
  END IF;
END;
$assert$;

COMMIT;
