-- Separate assigned team-task status updates from the legacy team-wide
-- update permission. Agents may transition only tasks assigned to themselves
-- on a currently delegated property; they do not gain team-profile authority.

BEGIN;

INSERT INTO public.permissions (code, description, category)
VALUES (
  'agent.team.tasks.update_assigned',
  'Update work status and progress on team tasks assigned to this Agent within an assigned property',
  'agent'
)
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description,
    category = EXCLUDED.category;

UPDATE public.permissions
SET description = 'Legacy non-delegatable permission; use agent.team.tasks.update_assigned for assigned task status changes'
WHERE code = 'agent.team.update_assigned';

CREATE OR REPLACE FUNCTION public.has_agent_assignment_permission(
  p_user uuid,
  p_property_id uuid,
  p_permission_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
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
      'agent.team.tasks.update_assigned',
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
      'agent.team.tasks.update_assigned',
      'agent.operations.reports.read_assigned'
    )
  ) THEN
    RAISE EXCEPTION 'One or more permissions cannot be delegated to an Agent' USING ERRCODE = '42501';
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
    assignment_id, permission_id, granted_by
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
    JOIN public.permissions p
      ON p.id = property_agent_assignment_permissions.permission_id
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
        'agent.team.read_assigned',
        'agent.team.assign_tasks_assigned',
        'agent.team.tasks.update_assigned',
        'agent.operations.reports.read_assigned'
      ])
  )
);

CREATE OR REPLACE FUNCTION public.transition_property_team_task(
  p_task_id uuid,
  p_to_status text,
  p_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_property uuid;
  v_from text;
  v_assignee uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING errcode='28000', message='Authentication required';
  END IF;
  v_actor := public.self_profile_id();
  IF v_actor IS NULL OR p_task_id IS NULL
    OR p_to_status NOT IN ('in_progress','blocked','completed','cancelled')
    OR p_message IS NULL OR length(btrim(p_message)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION USING errcode='22023', message='Invalid team task transition input';
  END IF;

  SELECT property_id,status,assigned_agent_profile_id
    INTO v_property,v_from,v_assignee
  FROM public.property_team_tasks
  WHERE id=p_task_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode='P0002', message='Team task not found';
  END IF;

  IF NOT (
    public.owns_property(v_actor,v_property)
    OR (
      v_assignee=v_actor
      AND public.has_agent_assignment_permission(v_actor,v_property,'agent.team.tasks.update_assigned')
    )
  ) THEN
    RAISE EXCEPTION USING errcode='42501', message='Team task operation not authorized';
  END IF;

  IF NOT (
    (v_from='open' AND p_to_status IN ('in_progress','cancelled'))
    OR (v_from='in_progress' AND p_to_status IN ('blocked','completed','cancelled'))
    OR (v_from='blocked' AND p_to_status IN ('in_progress','cancelled'))
  ) THEN
    RAISE EXCEPTION USING errcode='23514', message='Invalid team task status transition';
  END IF;

  UPDATE public.property_team_tasks
  SET status=p_to_status,
      completed_at=CASE WHEN p_to_status='completed' THEN now() ELSE completed_at END,
      updated_at=now()
  WHERE id=p_task_id;

  INSERT INTO public.property_team_task_updates(task_id,actor_profile_id,from_status,to_status,message)
  VALUES (p_task_id,v_actor,v_from,p_to_status,btrim(p_message));
END;
$function$;

REVOKE ALL ON FUNCTION public.transition_property_team_task(uuid,text,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_property_team_task(uuid,text,text)
  TO authenticated;

DO $assert$
DECLARE
  v_helper text;
  v_replace text;
  v_transition text;
  v_policy text;
  v_helper_definer boolean;
  v_replace_definer boolean;
  v_helper_config text[];
  v_replace_config text[];
BEGIN
  SELECT pg_get_functiondef(p.oid), p.prosecdef, p.proconfig
    INTO v_helper, v_helper_definer, v_helper_config
  FROM pg_proc p
  WHERE p.oid='public.has_agent_assignment_permission(uuid,uuid,text)'::regprocedure;

  SELECT pg_get_functiondef(p.oid), p.prosecdef, p.proconfig
    INTO v_replace, v_replace_definer, v_replace_config
  FROM pg_proc p
  WHERE p.oid='public.replace_agent_assignment_permissions(uuid,text[])'::regprocedure;

  SELECT pg_get_functiondef('public.transition_property_team_task(uuid,text,text)'::regprocedure)
    INTO v_transition;

  SELECT with_check INTO v_policy
  FROM pg_policies
  WHERE schemaname='public'
    AND tablename='property_agent_assignment_permissions'
    AND policyname='agent_assignment_permissions_insert_owner'
    AND cmd='INSERT';

  IF NOT EXISTS (
      SELECT 1 FROM public.permissions
      WHERE code='agent.team.tasks.update_assigned'
    )
    OR EXISTS (
      SELECT 1 FROM public.role_permissions rp
      JOIN public.permissions p ON p.id=rp.permission_id
      WHERE p.code='agent.team.tasks.update_assigned'
    )
    OR v_helper IS NULL
    OR v_helper_definer IS DISTINCT FROM false
    OR NOT coalesce(v_helper_config @> ARRAY['search_path=pg_catalog, public, auth'], false)
    OR v_helper NOT ILIKE '%agent.team.tasks.update_assigned%'
    OR v_helper ILIKE '%agent.team.update_assigned%'
    OR v_replace IS NULL
    OR v_replace_definer IS DISTINCT FROM false
    OR NOT coalesce(v_replace_config @> ARRAY['search_path=pg_catalog, public, auth, private'], false)
    OR v_replace NOT ILIKE '%agent.team.tasks.update_assigned%'
    OR v_replace ILIKE '%agent.team.update_assigned%'
    OR v_replace NOT ILIKE '%pg_advisory_xact_lock%'
    OR v_replace ILIKE '%agent.bookings.coordinate_assigned%'
    OR v_transition IS NULL
    OR v_transition NOT ILIKE '%agent.team.tasks.update_assigned%'
    OR v_transition ILIKE '%agent.team.update_assigned%'
    OR v_policy IS NULL
    OR v_policy NOT ILIKE '%agent.team.tasks.update_assigned%'
    OR v_policy ILIKE '%agent.team.update_assigned%' THEN
    RAISE EXCEPTION 'Assigned team-task update capability invariants failed';
  END IF;
END;
$assert$;

COMMIT;
