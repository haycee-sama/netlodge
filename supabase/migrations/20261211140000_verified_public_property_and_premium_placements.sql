BEGIN;

-- Public discovery is strictly limited to published properties whose own
-- verification review is approved. Owners and assigned operators retain
-- access to their own unpublished/unverified records.
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS is_premium boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS premium_placement_starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS premium_placement_ends_at timestamptz;

ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_premium_placement_window_check;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_premium_placement_window_check
  CHECK (
    (is_premium = false AND premium_placement_starts_at IS NULL AND premium_placement_ends_at IS NULL)
    OR
    (is_premium = true AND premium_placement_starts_at IS NOT NULL
      AND premium_placement_ends_at IS NOT NULL
      AND premium_placement_ends_at > premium_placement_starts_at)
  );

CREATE INDEX IF NOT EXISTS idx_properties_active_premium_placements
  ON public.properties (premium_placement_starts_at, premium_placement_ends_at, created_at DESC)
  WHERE is_premium = true AND status = 'published'::public.property_status
    AND verification_status = 'approved';

CREATE OR REPLACE FUNCTION public.guard_property_premium_placement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF (
       (TG_OP = 'INSERT' AND NEW.is_premium)
       OR (
         TG_OP = 'UPDATE'
         AND (
           NEW.is_premium IS DISTINCT FROM OLD.is_premium
           OR NEW.premium_placement_starts_at IS DISTINCT FROM OLD.premium_placement_starts_at
           OR NEW.premium_placement_ends_at IS DISTINCT FROM OLD.premium_placement_ends_at
         )
       )
     )
     AND NOT public.has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text)
  THEN
    RAISE EXCEPTION 'Only authorized administrators can manage premium placements'
      USING ERRCODE = '42501';
  END IF;

  -- A listing that loses publication or verification immediately loses its
  -- homepage advertising placement.
  IF NEW.status <> 'published'::public.property_status
     OR NEW.verification_status IS DISTINCT FROM 'approved'
  THEN
    NEW.is_premium := false;
    NEW.premium_placement_starts_at := NULL;
    NEW.premium_placement_ends_at := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_property_premium_placement ON public.properties;
CREATE TRIGGER trg_guard_property_premium_placement
BEFORE INSERT OR UPDATE ON public.properties
FOR EACH ROW EXECUTE FUNCTION public.guard_property_premium_placement();

-- Anonymous visitors must never see unverified listings.
DROP POLICY IF EXISTS properties_select_published_anon ON public.properties;
CREATE POLICY properties_select_published_anon
ON public.properties FOR SELECT TO anon
USING (
  status = 'published'::public.property_status
  AND verification_status = 'approved'
);

-- Authenticated users may discover only approved published listings. Owners,
-- assigned Agents and authorized operations/admin staff retain their own
-- operational access to records regardless of publication/verification.
DROP POLICY IF EXISTS properties_select_auth ON public.properties;
CREATE POLICY properties_select_auth
ON public.properties FOR SELECT TO authenticated
USING (
  (
    status = 'published'::public.property_status
    AND verification_status = 'approved'
  )
  OR public.owns_property(public.self_profile_id(), id)
  OR public.has_active_assignment(public.self_profile_id(), id)
  OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all'::text)
  OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text)
);

-- Related public data must follow the same verified-publication boundary.
DROP POLICY IF EXISTS units_select_published_anon ON public.units;
CREATE POLICY units_select_published_anon
ON public.units FOR SELECT TO anon
USING (EXISTS (
  SELECT 1 FROM public.properties p
  WHERE p.id = units.property_id
    AND p.status = 'published'::public.property_status
    AND p.verification_status = 'approved'
));

DROP POLICY IF EXISTS units_select_auth ON public.units;
CREATE POLICY units_select_auth
ON public.units FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.properties p
    WHERE p.id = units.property_id
      AND p.status = 'published'::public.property_status
      AND p.verification_status = 'approved'
  )
  OR public.can_manage_property(public.self_profile_id(), property_id)
  OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all'::text)
  OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text)
);

DROP POLICY IF EXISTS property_images_select_anon ON public.property_images;
CREATE POLICY property_images_select_anon
ON public.property_images FOR SELECT TO anon
USING (EXISTS (
  SELECT 1 FROM public.properties p
  WHERE p.id = property_images.property_id
    AND p.status = 'published'::public.property_status
    AND p.verification_status = 'approved'
));

DROP POLICY IF EXISTS property_images_select_auth ON public.property_images;
CREATE POLICY property_images_select_auth
ON public.property_images FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.properties p
  WHERE p.id = property_images.property_id
    AND (
      (p.status = 'published'::public.property_status AND p.verification_status = 'approved')
      OR public.can_manage_property(public.self_profile_id(), p.id)
      OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all'::text)
      OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text)
    )
));

DROP POLICY IF EXISTS unit_images_select_anon ON public.unit_images;
CREATE POLICY unit_images_select_anon
ON public.unit_images FOR SELECT TO anon
USING (EXISTS (
  SELECT 1 FROM public.units u
  JOIN public.properties p ON p.id = u.property_id
  WHERE u.id = unit_images.unit_id
    AND p.status = 'published'::public.property_status
    AND p.verification_status = 'approved'
));

DROP POLICY IF EXISTS unit_images_select_auth ON public.unit_images;
CREATE POLICY unit_images_select_auth
ON public.unit_images FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.units u
  JOIN public.properties p ON p.id = u.property_id
  WHERE u.id = unit_images.unit_id
    AND (
      (p.status = 'published'::public.property_status AND p.verification_status = 'approved')
      OR public.can_manage_property(public.self_profile_id(), p.id)
      OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all'::text)
      OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text)
    )
));

DROP POLICY IF EXISTS property_facilities_select_anon ON public.property_facilities;
CREATE POLICY property_facilities_select_anon
ON public.property_facilities FOR SELECT TO anon
USING (EXISTS (
  SELECT 1 FROM public.properties p
  WHERE p.id = property_facilities.property_id
    AND p.status = 'published'::public.property_status
    AND p.verification_status = 'approved'
));

DROP POLICY IF EXISTS property_facilities_select_auth ON public.property_facilities;
CREATE POLICY property_facilities_select_auth
ON public.property_facilities FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.properties p
  WHERE p.id = property_facilities.property_id
    AND (
      (p.status = 'published'::public.property_status AND p.verification_status = 'approved')
      OR public.can_manage_property(public.self_profile_id(), p.id)
      OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all'::text)
      OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text)
    )
));

DROP POLICY IF EXISTS unit_facilities_select_anon ON public.unit_facilities;
CREATE POLICY unit_facilities_select_anon
ON public.unit_facilities FOR SELECT TO anon
USING (EXISTS (
  SELECT 1 FROM public.units u
  JOIN public.properties p ON p.id = u.property_id
  WHERE u.id = unit_facilities.unit_id
    AND p.status = 'published'::public.property_status
    AND p.verification_status = 'approved'
));

DROP POLICY IF EXISTS unit_facilities_select_auth ON public.unit_facilities;
CREATE POLICY unit_facilities_select_auth
ON public.unit_facilities FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.units u
  JOIN public.properties p ON p.id = u.property_id
  WHERE u.id = unit_facilities.unit_id
    AND (
      (p.status = 'published'::public.property_status AND p.verification_status = 'approved')
      OR public.can_manage_property(public.self_profile_id(), p.id)
      OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all'::text)
      OR public.has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text)
    )
));

COMMIT;
