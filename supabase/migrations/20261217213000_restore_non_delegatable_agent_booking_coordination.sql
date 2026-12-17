-- Restore the documented least-privilege decision: Agents may read
-- assigned-property bookings when explicitly granted, but booking coordination
-- (check-in/check-out) is not a delegatable capability.
BEGIN;

CREATE OR REPLACE FUNCTION public.has_agent_assignment_permission(
  p_user uuid, p_property_id uuid, p_permission_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
  SELECT p_user IS NOT NULL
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
      'agent.bookings.read_assigned',
      'agent.team.read_assigned',
      'agent.team.assign_tasks_assigned',
      'agent.team.tasks.update_assigned',
      'agent.operations.reports.read_assigned'
    )
    AND p_user IN (public.self_profile_id(), auth.uid())
    AND public.is_account_active(public.self_profile_id())
    AND public.has_role(public.self_profile_id(), 'agent')
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_agent_assignment_permissions ap ON ap.assignment_id = a.id
      JOIN public.permissions p ON p.id = ap.permission_id
      WHERE a.agent_user_id = public.self_profile_id()
        AND a.property_id = p_property_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND ap.revoked_at IS NULL
        AND p.code = p_permission_code
    );
$function$;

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
  IF cardinality(v_codes) <> (
    SELECT count(DISTINCT code) FROM unnest(v_codes) AS requested(code)
  ) THEN
    RAISE EXCEPTION 'Duplicate delegated permissions are not allowed' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_codes) AS requested(code)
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
      'agent.bookings.read_assigned',
      'agent.team.read_assigned',
      'agent.team.assign_tasks_assigned',
      'agent.team.tasks.update_assigned',
      'agent.operations.reports.read_assigned'
    )
  ) THEN
    RAISE EXCEPTION 'One or more permissions cannot be delegated to an Agent' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_assignment_id::text, 0));
  SELECT a.property_id, a.agent_user_id INTO v_property_id, v_agent_id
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

  UPDATE public.property_agent_assignment_permissions ap
  SET revoked_at = now(), revoked_by = v_actor
  FROM public.permissions p
  WHERE ap.assignment_id = p_assignment_id
    AND ap.permission_id = p.id
    AND ap.revoked_at IS NULL
    AND (
      NOT (p.code = ANY(v_codes))
      OR NOT EXISTS (
        SELECT 1 FROM public.property_ownerships po
        WHERE po.property_id = v_property_id AND po.landlord_user_id = ap.granted_by
      )
    );

  INSERT INTO public.property_agent_assignment_permissions (assignment_id, permission_id, granted_by)
  SELECT p_assignment_id, p.id, v_actor
  FROM public.permissions p
  WHERE p.code = ANY(v_codes)
    AND NOT EXISTS (
      SELECT 1 FROM public.property_agent_assignment_permissions active_grant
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
      WHERE po.property_id = v_property_id AND po.landlord_user_id = ap.granted_by
    )
  ORDER BY p.code;
END;
$function$;

DROP POLICY IF EXISTS agent_assignment_permissions_insert_owner
  ON public.property_agent_assignment_permissions;
CREATE POLICY agent_assignment_permissions_insert_owner
ON public.property_agent_assignment_permissions
FOR INSERT TO authenticated
WITH CHECK (
  granted_by = public.self_profile_id()
  AND EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    JOIN public.permissions p ON p.id = property_agent_assignment_permissions.permission_id
    WHERE a.id = property_agent_assignment_permissions.assignment_id
      AND a.status = 'approved'
      AND a.starts_at <= current_date
      AND (a.expires_at IS NULL OR a.expires_at >= current_date)
      AND public.owns_property(public.self_profile_id(), a.property_id)
      AND public.has_permission(public.self_profile_id(), 'landlord.agents.authorize')
      AND private.agent_profile_is_active_agent(a.agent_user_id)
      AND p.code = ANY (ARRAY[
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
        'agent.bookings.read_assigned',
        'agent.team.read_assigned',
        'agent.team.assign_tasks_assigned',
        'agent.team.tasks.update_assigned',
        'agent.operations.reports.read_assigned'
      ]::text[])
  )
);

DROP POLICY IF EXISTS bookings_select_own_or_manager ON public.bookings;
CREATE POLICY bookings_select_own_or_manager
ON public.bookings
FOR SELECT TO authenticated
USING (
  student_id = public.self_profile_id()
  OR public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(
    public.self_profile_id(), property_id, 'agent.bookings.read_assigned'
  )
  OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
);

DO $assert$
DECLARE v_rpc text; v_grants text; v_booking text; v_helper text;
BEGIN
  v_rpc := pg_get_functiondef('public.replace_agent_assignment_permissions(uuid,text[])'::regprocedure);
  SELECT with_check INTO v_grants FROM pg_policies
    WHERE schemaname='public' AND tablename='property_agent_assignment_permissions'
      AND policyname='agent_assignment_permissions_insert_owner';
  SELECT qual INTO v_booking FROM pg_policies
    WHERE schemaname='public' AND tablename='bookings'
      AND policyname='bookings_select_own_or_manager';
  v_helper := pg_get_functiondef('public.has_agent_assignment_permission(uuid,uuid,text)'::regprocedure);
  IF position('agent.bookings.read_assigned' in v_rpc)=0
     OR position('agent.bookings.coordinate_assigned' in v_rpc)>0
     OR position('agent.bookings.read_assigned' in v_grants)=0
     OR position('agent.bookings.coordinate_assigned' in v_grants)>0
     OR position('agent.bookings.read_assigned' in v_booking)=0
     OR position('agent.bookings.coordinate_assigned' in v_booking)>0
     OR position('agent.bookings.coordinate_assigned' in v_helper)>0 THEN
    RAISE EXCEPTION 'Agent booking coordination must remain non-delegatable';
  END IF;
END;
$assert$;

COMMIT;
