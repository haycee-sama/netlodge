-- NetLodge: assignment-scoped delegated operational capabilities for Agents.
-- A single agent role remains. Management authority is an explicit grant on
-- one approved property assignment; assignment_scope is no longer sufficient
-- to authorize property/unit mutations.
BEGIN;

-- Catalogue entries are intentionally NOT granted through role_permissions.
INSERT INTO public.permissions (code, description, category)
VALUES
  ('agent.maintenance.read_assigned', 'Read maintenance work for an assigned property', 'agent'),
  ('agent.maintenance.create_assigned', 'Create maintenance requests for an assigned property', 'agent'),
  ('agent.maintenance.assign_assigned', 'Assign maintenance work within an assigned property', 'agent'),
  ('agent.maintenance.update_assigned', 'Update maintenance work within an assigned property', 'agent'),
  ('agent.inspections.read_assigned', 'Read inspections for an assigned property', 'agent'),
  ('agent.inspections.schedule_assigned', 'Schedule inspections for an assigned property', 'agent'),
  ('agent.inspections.perform_assigned', 'Perform inspections for an assigned property', 'agent'),
  ('agent.inspections.verify_assigned', 'Verify completion of inspections for an assigned property', 'agent'),
  ('agent.tenants.read_assigned', 'Read tenant coordination details for an assigned property', 'agent'),
  ('agent.tenants.coordinate_assigned', 'Coordinate tenants for an assigned property', 'agent'),
  ('agent.tenants.complaints.manage_assigned', 'Manage tenant complaints for an assigned property', 'agent'),
  ('agent.team.read_assigned', 'Read agents assigned to the same property', 'agent'),
  ('agent.team.assign_tasks_assigned', 'Assign operational tasks to agents on the same property', 'agent'),
  ('agent.operations.reports.read_assigned', 'Read operational reports for an assigned property', 'agent'),
  ('agent.properties.media.manage_assigned', 'Manage property media for an assigned property', 'agent')
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description,
    category = EXCLUDED.category;

-- These are not baseline Agent privileges. They remain in the catalogue so
-- owners can grant them per assignment through the table below.
DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND r.name = 'agent'
  AND p.code IN ('agent.properties.update_assigned', 'agent.units.manage_assigned');

CREATE TABLE IF NOT EXISTS public.property_agent_assignment_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL
    REFERENCES public.property_agent_assignments(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL
    REFERENCES public.permissions(id) ON DELETE RESTRICT,
  granted_by uuid NOT NULL
    REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT property_agent_assignment_permissions_revocation_pair
    CHECK ((revoked_at IS NULL AND revoked_by IS NULL)
        OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS property_agent_assignment_permissions_active_uidx
  ON public.property_agent_assignment_permissions (assignment_id, permission_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS property_agent_assignment_permissions_assignment_idx
  ON public.property_agent_assignment_permissions (assignment_id);

CREATE INDEX IF NOT EXISTS property_agent_assignment_permissions_permission_idx
  ON public.property_agent_assignment_permissions (permission_id);

ALTER TABLE public.property_agent_assignment_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_agent_assignment_permissions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.property_agent_assignment_permissions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.property_agent_assignment_permissions TO authenticated;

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
        OR (
          a.landlord_user_id = public.self_profile_id()
          AND public.owns_property(public.self_profile_id(), a.property_id)
        )
      )
  )
);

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
    JOIN public.permissions p ON p.id = permission_id
    WHERE a.id = assignment_id
      AND a.landlord_user_id = public.self_profile_id()
      AND a.status = 'approved'
      AND a.starts_at <= current_date
      AND (a.expires_at IS NULL OR a.expires_at >= current_date)
      AND public.owns_property(public.self_profile_id(), a.property_id)
      AND public.has_permission(public.self_profile_id(), 'landlord.agents.authorize')
      AND public.has_role(a.agent_user_id, 'agent')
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
        'agent.team.read_assigned',
        'agent.team.assign_tasks_assigned',
        'agent.operations.reports.read_assigned'
      )
  )
);

DROP POLICY IF EXISTS agent_assignment_permissions_revoke_owner
  ON public.property_agent_assignment_permissions;
CREATE POLICY agent_assignment_permissions_revoke_owner
ON public.property_agent_assignment_permissions
FOR UPDATE TO authenticated
USING (
  revoked_at IS NULL
  AND EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    WHERE a.id = assignment_id
      AND a.landlord_user_id = public.self_profile_id()
      AND public.owns_property(public.self_profile_id(), a.property_id)
  )
)
WITH CHECK (
  revoked_at IS NOT NULL
  AND revoked_by = public.self_profile_id()
  AND EXISTS (
    SELECT 1
    FROM public.property_agent_assignments a
    WHERE a.id = assignment_id
      AND a.landlord_user_id = public.self_profile_id()
      AND public.owns_property(public.self_profile_id(), a.property_id)
  )
);

-- Immutable grant facts: an owner may only append a one-way revocation.
CREATE OR REPLACE FUNCTION public.guard_agent_assignment_permission_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF OLD.revoked_at IS NOT NULL
     OR NEW.revoked_at IS NULL
     OR NEW.revoked_by IS DISTINCT FROM public.self_profile_id()
     OR (to_jsonb(NEW) - ARRAY['revoked_at', 'revoked_by'])
        IS DISTINCT FROM
        (to_jsonb(OLD) - ARRAY['revoked_at', 'revoked_by']) THEN
    RAISE EXCEPTION 'Assignment permission grants are immutable; only one-way revocation is allowed'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_agent_assignment_permission_update() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_agent_assignment_permission_update() TO authenticated;

DROP TRIGGER IF EXISTS guard_agent_assignment_permission_update
  ON public.property_agent_assignment_permissions;
CREATE TRIGGER guard_agent_assignment_permission_update
BEFORE UPDATE ON public.property_agent_assignment_permissions
FOR EACH ROW
EXECUTE FUNCTION public.guard_agent_assignment_permission_update();

-- SECURITY INVOKER is deliberate: authorization reads are constrained by the
-- caller's RLS policies. The function cannot be used to inspect another agent.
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
    );
$function$;

REVOKE ALL ON FUNCTION public.has_agent_assignment_permission(uuid, uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_agent_assignment_permission(uuid, uuid, text)
  TO authenticated;

-- Replace broad assignment-scope writes. Legacy scope values remain stored for
-- compatibility/history, but no longer confer mutation authority.
DROP POLICY IF EXISTS properties_update_owner_or_agent ON public.properties;
CREATE POLICY properties_update_owner_or_agent
ON public.properties
FOR UPDATE TO authenticated
USING (
  public.owns_property(public.self_profile_id(), id)
  OR public.has_agent_assignment_permission(
    public.self_profile_id(), id, 'agent.properties.update_assigned'
  )
  OR public.has_permission(public.self_profile_id(), 'operations.properties.moderate')
)
WITH CHECK (
  public.owns_property(public.self_profile_id(), id)
  OR public.has_agent_assignment_permission(
    public.self_profile_id(), id, 'agent.properties.update_assigned'
  )
  OR public.has_permission(public.self_profile_id(), 'operations.properties.moderate')
);

DROP POLICY IF EXISTS units_insert_owner_or_agent ON public.units;
CREATE POLICY units_insert_owner_or_agent
ON public.units
FOR INSERT TO authenticated
WITH CHECK (
  (
    public.owns_property(public.self_profile_id(), property_id)
    AND public.has_permission(public.self_profile_id(), 'landlord.units.create_own')
  )
  OR public.has_agent_assignment_permission(
    public.self_profile_id(), property_id, 'agent.units.manage_assigned'
  )
);

DROP POLICY IF EXISTS units_update_owner_or_agent ON public.units;
CREATE POLICY units_update_owner_or_agent
ON public.units
FOR UPDATE TO authenticated
USING (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(
    public.self_profile_id(), property_id, 'agent.units.manage_assigned'
  )
)
WITH CHECK (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(
    public.self_profile_id(), property_id, 'agent.units.manage_assigned'
  )
);

-- Structural regression assertions: management privileges are not global
-- Agent role grants, and the new authorization helper must remain invoker.
DO $assert$
DECLARE
  v_bad_grants integer;
  v_security_definer boolean;
BEGIN
  SELECT count(*) INTO v_bad_grants
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE r.name = 'agent'
    AND p.code IN ('agent.properties.update_assigned', 'agent.units.manage_assigned');

  IF v_bad_grants <> 0 THEN
    RAISE EXCEPTION 'Agent management permissions must not be role-wide grants';
  END IF;

  SELECT p.prosecdef INTO v_security_definer
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'has_agent_assignment_permission'
    AND pg_get_function_identity_arguments(p.oid) = 'p_user uuid, p_property_id uuid, p_permission_code text';

  IF v_security_definer IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'has_agent_assignment_permission must remain SECURITY INVOKER';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'property_agent_assignment_permissions'
      AND c.relrowsecurity
      AND c.relforcerowsecurity
  ) THEN
    RAISE EXCEPTION 'Assignment permission table must have RLS enabled and forced';
  END IF;
END;
$assert$;

COMMIT;
