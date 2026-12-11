-- Public clients may only read active, available rooms. Owners and assigned agents
-- retain their private inventory view; a student may still read their own booking's room.
BEGIN;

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

COMMIT;
