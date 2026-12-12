-- Public listing and room visibility require approval of this exact property's documents.
BEGIN;

CREATE OR REPLACE FUNCTION private.property_has_approved_verification(p_property_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.verification_cases vc
    WHERE vc.entity_type = 'property'
      AND vc.entity_property_id = p_property_id
      AND vc.status = 'approved'
      AND public.has_approved_verification_documents(vc.id, 'property')
  );
$$;
REVOKE ALL ON FUNCTION private.property_has_approved_verification(uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO anon, authenticated;
GRANT EXECUTE ON FUNCTION private.property_has_approved_verification(uuid) TO anon, authenticated;

CREATE INDEX IF NOT EXISTS verification_cases_property_status_idx
  ON public.verification_cases(entity_property_id, status)
  WHERE entity_type = 'property';

DROP POLICY IF EXISTS properties_select_published_anon ON public.properties;
CREATE POLICY properties_select_published_anon
ON public.properties
FOR SELECT TO anon
USING (
  status = 'published'
  AND verification_status = 'approved'
  AND private.property_has_approved_verification(id)
);

DROP POLICY IF EXISTS properties_select_auth ON public.properties;
CREATE POLICY properties_select_auth
ON public.properties
FOR SELECT TO authenticated
USING (
  (
    status = 'published'
    AND verification_status = 'approved'
    AND private.property_has_approved_verification(id)
  )
  OR public.owns_property(public.self_profile_id(), id)
  OR public.has_active_assignment(public.self_profile_id(), id)
  OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
  OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all')
);

DROP POLICY IF EXISTS properties_update_owner_or_agent ON public.properties;
CREATE POLICY properties_update_owner_or_agent
ON public.properties
FOR UPDATE TO authenticated
USING (
  public.owns_property(public.self_profile_id(), id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), id, 'agent.properties.update_assigned')
  OR public.has_permission(public.self_profile_id(), 'operations.properties.moderate')
)
WITH CHECK (
  (
    public.owns_property(public.self_profile_id(), id)
    OR public.has_agent_assignment_permission(public.self_profile_id(), id, 'agent.properties.update_assigned')
    OR public.has_permission(public.self_profile_id(), 'operations.properties.moderate')
  )
  AND (
    status NOT IN ('verified','published')
    OR (
      verification_status = 'approved'
      AND private.property_has_approved_verification(id)
    )
  )
);

DROP POLICY IF EXISTS units_select_published_anon ON public.units;
CREATE POLICY units_select_published_anon
ON public.units
FOR SELECT TO anon
USING (
  deleted_at IS NULL
  AND status = 'available'
  AND EXISTS (
    SELECT 1 FROM public.properties p
    WHERE p.id = units.property_id
      AND p.status = 'published'
      AND p.verification_status = 'approved'
      AND private.property_has_approved_verification(p.id)
  )
);

DROP POLICY IF EXISTS units_select_auth ON public.units;
CREATE POLICY units_select_auth
ON public.units
FOR SELECT TO authenticated
USING (
  (
    deleted_at IS NULL
    AND status = 'available'
    AND EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = units.property_id
        AND p.status = 'published'
        AND p.verification_status = 'approved'
        AND private.property_has_approved_verification(p.id)
    )
  )
  OR public.can_manage_property(public.self_profile_id(), property_id)
  OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
  OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all')
  OR EXISTS (
    SELECT 1
    FROM public.booking_items bi
    JOIN public.bookings b ON b.id = bi.booking_id
    WHERE bi.unit_id = units.id
      AND b.student_id = public.self_profile_id()
  )
);

DROP POLICY IF EXISTS floors_select_public_verified ON public.floors;
CREATE POLICY floors_select_public_verified
ON public.floors
FOR SELECT TO anon
USING (
  EXISTS (
    SELECT 1 FROM public.properties p
    WHERE p.id = floors.property_id
      AND p.status = 'published'
      AND p.verification_status = 'approved'
      AND private.property_has_approved_verification(p.id)
  )
);

DROP POLICY IF EXISTS floors_select_authorized ON public.floors;
CREATE POLICY floors_select_authorized
ON public.floors
FOR SELECT TO authenticated
USING (
  public.can_manage_property(public.self_profile_id(), property_id)
  OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
  OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all')
  OR EXISTS (
    SELECT 1 FROM public.properties p
    WHERE p.id = floors.property_id
      AND p.status = 'published'
      AND p.verification_status = 'approved'
      AND private.property_has_approved_verification(p.id)
  )
);

COMMIT;
