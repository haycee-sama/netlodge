-- Close remaining broad Agent write paths and remove role-wide booking coordination.
BEGIN;

-- Booking coordination is a property-specific capability, not a global Agent
-- role grant. Agents retain read-only access to assigned bookings by default.
DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND r.name = 'agent'
  AND p.code = 'agent.bookings.coordinate_assigned';

-- Extend the explicit delegation allowlist by one booking-operations capability.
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
        'agent.bookings.coordinate_assigned',
        'agent.team.read_assigned',
        'agent.team.assign_tasks_assigned',
        'agent.operations.reports.read_assigned'
      )
  )
);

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
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_property_id uuid;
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

  SELECT a.property_id INTO v_property_id
  FROM public.property_agent_assignments a
  WHERE a.id = p_assignment_id
    AND a.landlord_user_id = v_actor
    AND a.status = 'approved'
    AND a.starts_at <= current_date
    AND (a.expires_at IS NULL OR a.expires_at >= current_date)
    AND public.owns_property(v_actor, a.property_id)
  FOR UPDATE;

  IF v_property_id IS NULL THEN
    RAISE EXCEPTION 'Active approved assignment not found for this owner' USING ERRCODE = '42501';
  END IF;

  UPDATE public.property_agent_assignment_permissions ap
  SET revoked_at = now(), revoked_by = v_actor
  FROM public.permissions p
  WHERE ap.assignment_id = p_assignment_id
    AND ap.permission_id = p.id
    AND ap.revoked_at IS NULL
    AND NOT (p.code = ANY(v_codes));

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
  ORDER BY p.code;
END;
$function$;

REVOKE ALL ON FUNCTION public.has_agent_assignment_permission(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_agent_assignment_permission(uuid, uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.replace_agent_assignment_permissions(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_agent_assignment_permissions(uuid, text[]) TO authenticated;

-- Property facilities: an Agent needs the explicit property-edit capability.
DROP POLICY IF EXISTS property_facilities_manage_insert ON public.property_facilities;
CREATE POLICY property_facilities_manage_insert ON public.property_facilities
FOR INSERT TO authenticated
WITH CHECK (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.properties.update_assigned')
);
DROP POLICY IF EXISTS property_facilities_manage_update ON public.property_facilities;
CREATE POLICY property_facilities_manage_update ON public.property_facilities
FOR UPDATE TO authenticated
USING (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.properties.update_assigned')
)
WITH CHECK (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.properties.update_assigned')
);
DROP POLICY IF EXISTS property_facilities_manage_delete ON public.property_facilities;
CREATE POLICY property_facilities_manage_delete ON public.property_facilities
FOR DELETE TO authenticated
USING (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.properties.update_assigned')
);

-- Property images: media permission is distinct from general property editing.
DROP POLICY IF EXISTS property_images_manage_insert ON public.property_images;
CREATE POLICY property_images_manage_insert ON public.property_images
FOR INSERT TO authenticated
WITH CHECK (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.properties.media.manage_assigned')
);
DROP POLICY IF EXISTS property_images_manage_update ON public.property_images;
CREATE POLICY property_images_manage_update ON public.property_images
FOR UPDATE TO authenticated
USING (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.properties.media.manage_assigned')
)
WITH CHECK (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.properties.media.manage_assigned')
);
DROP POLICY IF EXISTS property_images_manage_delete ON public.property_images;
CREATE POLICY property_images_manage_delete ON public.property_images
FOR DELETE TO authenticated
USING (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.properties.media.manage_assigned')
);

-- Unit facilities and images are property-scoped through the parent unit.
DROP POLICY IF EXISTS unit_facilities_manage_insert ON public.unit_facilities;
CREATE POLICY unit_facilities_manage_insert ON public.unit_facilities
FOR INSERT TO authenticated
WITH CHECK (EXISTS (
  SELECT 1 FROM public.units u
  WHERE u.id = unit_facilities.unit_id
    AND (
      public.owns_property(public.self_profile_id(), u.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(), u.property_id, 'agent.units.manage_assigned')
    )
));
DROP POLICY IF EXISTS unit_facilities_manage_update ON public.unit_facilities;
CREATE POLICY unit_facilities_manage_update ON public.unit_facilities
FOR UPDATE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.units u
  WHERE u.id = unit_facilities.unit_id
    AND (
      public.owns_property(public.self_profile_id(), u.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(), u.property_id, 'agent.units.manage_assigned')
    )
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.units u
  WHERE u.id = unit_facilities.unit_id
    AND (
      public.owns_property(public.self_profile_id(), u.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(), u.property_id, 'agent.units.manage_assigned')
    )
));
DROP POLICY IF EXISTS unit_facilities_manage_delete ON public.unit_facilities;
CREATE POLICY unit_facilities_manage_delete ON public.unit_facilities
FOR DELETE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.units u
  WHERE u.id = unit_facilities.unit_id
    AND (
      public.owns_property(public.self_profile_id(), u.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(), u.property_id, 'agent.units.manage_assigned')
    )
));

DROP POLICY IF EXISTS unit_images_manage_insert ON public.unit_images;
CREATE POLICY unit_images_manage_insert ON public.unit_images
FOR INSERT TO authenticated
WITH CHECK (EXISTS (
  SELECT 1 FROM public.units u
  WHERE u.id = unit_images.unit_id
    AND (
      public.owns_property(public.self_profile_id(), u.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(), u.property_id, 'agent.properties.media.manage_assigned')
    )
));
DROP POLICY IF EXISTS unit_images_manage_update ON public.unit_images;
CREATE POLICY unit_images_manage_update ON public.unit_images
FOR UPDATE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.units u
  WHERE u.id = unit_images.unit_id
    AND (
      public.owns_property(public.self_profile_id(), u.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(), u.property_id, 'agent.properties.media.manage_assigned')
    )
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.units u
  WHERE u.id = unit_images.unit_id
    AND (
      public.owns_property(public.self_profile_id(), u.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(), u.property_id, 'agent.properties.media.manage_assigned')
    )
));
DROP POLICY IF EXISTS unit_images_manage_delete ON public.unit_images;
CREATE POLICY unit_images_manage_delete ON public.unit_images
FOR DELETE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.units u
  WHERE u.id = unit_images.unit_id
    AND (
      public.owns_property(public.self_profile_id(), u.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(), u.property_id, 'agent.properties.media.manage_assigned')
    )
));

-- Official property documents (ownership/verification evidence) remain
-- owner/officer-only. A delegated operations Agent cannot alter these records.
DROP POLICY IF EXISTS property_documents_manage_insert ON public.property_documents;
CREATE POLICY property_documents_manage_insert ON public.property_documents
FOR INSERT TO authenticated
WITH CHECK (public.owns_property(public.self_profile_id(), property_id));
DROP POLICY IF EXISTS property_documents_manage_update ON public.property_documents;
CREATE POLICY property_documents_manage_update ON public.property_documents
FOR UPDATE TO authenticated
USING (public.owns_property(public.self_profile_id(), property_id))
WITH CHECK (public.owns_property(public.self_profile_id(), property_id));
DROP POLICY IF EXISTS property_documents_manage_delete ON public.property_documents;
CREATE POLICY property_documents_manage_delete ON public.property_documents
FOR DELETE TO authenticated
USING (public.owns_property(public.self_profile_id(), property_id));
DROP POLICY IF EXISTS property_documents_select_private ON public.property_documents;
CREATE POLICY property_documents_select_private ON public.property_documents
FOR SELECT TO authenticated
USING (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_permission(public.self_profile_id(), 'verification.documents.read')
  OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all')
);

-- Legacy Supabase Storage bucket writes are owner-only. Agents use the
-- authenticated Cloudinary signing/registration APIs, which enforce the
-- exact delegated capability and resource binding. Property-image objects
-- are additionally bound to the property id in folder segment 1.
DROP POLICY IF EXISTS property_images_insert_managers ON storage.objects;
CREATE POLICY property_images_insert_owner ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'property-images'
  AND auth.uid() IS NOT NULL
  AND owner = auth.uid()
  AND EXISTS (
    SELECT 1
    FROM public.properties p
    WHERE p.id::text = (storage.foldername(name))[1]
      AND public.owns_property(public.self_profile_id(), p.id)
  )
);

DROP POLICY IF EXISTS room_photos_insert_managers ON storage.objects;
CREATE POLICY room_photos_insert_owner ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'room-photos'
  AND auth.uid() IS NOT NULL
  AND owner = auth.uid()
  AND (
    EXISTS (
      SELECT 1
      FROM public.units u
      WHERE u.id::text = (storage.foldername(name))[1]
        AND public.owns_property(public.self_profile_id(), u.property_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id::text = (storage.foldername(name))[1]
        AND public.owns_property(public.self_profile_id(), p.id)
    )
  )
);

DO $assert$
DECLARE
  v_role_wide_booking_grants integer;
  v_helper_definer boolean;
BEGIN
  SELECT count(*) INTO v_role_wide_booking_grants
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE r.name = 'agent' AND p.code = 'agent.bookings.coordinate_assigned';
  IF v_role_wide_booking_grants <> 0 THEN
    RAISE EXCEPTION 'Booking coordination must not be a role-wide Agent grant';
  END IF;

  SELECT p.prosecdef INTO v_helper_definer
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'has_agent_assignment_permission'
    AND pg_get_function_identity_arguments(p.oid) = 'p_user uuid, p_property_id uuid, p_permission_code text';
  IF v_helper_definer IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Delegated Agent permission helper must remain SECURITY INVOKER';
  END IF;
END;
$assert$;

COMMIT;