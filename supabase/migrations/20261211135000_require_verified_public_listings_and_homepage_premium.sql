-- Public property discovery is limited to published, approved properties.
-- Owners, assigned agents and authorized operations/admin staff retain their
-- existing private access to manage listings and review workflow.

DROP POLICY IF EXISTS properties_select_published_anon ON public.properties;
CREATE POLICY properties_select_published_anon
  ON public.properties FOR SELECT TO anon
  USING (status = 'published'::public.property_status AND verification_status = 'approved');

DROP POLICY IF EXISTS properties_select_auth ON public.properties;
CREATE POLICY properties_select_auth
  ON public.properties FOR SELECT TO authenticated
  USING (
    (status = 'published'::public.property_status AND verification_status = 'approved')
    OR owns_property(self_profile_id(), id)
    OR has_active_assignment(self_profile_id(), id)
    OR has_permission(self_profile_id(), 'operations.properties.read_all'::text)
  );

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
    OR can_manage_property(self_profile_id(), property_id)
    OR has_permission(self_profile_id(), 'operations.properties.read_all'::text)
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
  USING (
    EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = property_images.property_id
        AND p.status = 'published'::public.property_status
        AND p.verification_status = 'approved'
    )
    OR can_manage_property(self_profile_id(), property_id)
  );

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
  USING (
    EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = property_facilities.property_id
        AND p.status = 'published'::public.property_status
        AND p.verification_status = 'approved'
    )
    OR can_manage_property(self_profile_id(), property_id)
  );

DROP POLICY IF EXISTS unit_images_select_anon ON public.unit_images;
CREATE POLICY unit_images_select_anon
  ON public.unit_images FOR SELECT TO anon
  USING (EXISTS (
    SELECT 1
    FROM public.units u
    JOIN public.properties p ON p.id = u.property_id
    WHERE u.id = unit_images.unit_id
      AND p.status = 'published'::public.property_status
      AND p.verification_status = 'approved'
  ));

DROP POLICY IF EXISTS unit_images_select_auth ON public.unit_images;
CREATE POLICY unit_images_select_auth
  ON public.unit_images FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.units u
      JOIN public.properties p ON p.id = u.property_id
      WHERE u.id = unit_images.unit_id
        AND p.status = 'published'::public.property_status
        AND p.verification_status = 'approved'
    )
    OR EXISTS (
      SELECT 1 FROM public.units u
      WHERE u.id = unit_images.unit_id
        AND can_manage_property(self_profile_id(), u.property_id)
    )
  );

DROP POLICY IF EXISTS unit_facilities_select_anon ON public.unit_facilities;
CREATE POLICY unit_facilities_select_anon
  ON public.unit_facilities FOR SELECT TO anon
  USING (EXISTS (
    SELECT 1
    FROM public.units u
    JOIN public.properties p ON p.id = u.property_id
    WHERE u.id = unit_facilities.unit_id
      AND p.status = 'published'::public.property_status
      AND p.verification_status = 'approved'
  ));

DROP POLICY IF EXISTS unit_facilities_select_auth ON public.unit_facilities;
CREATE POLICY unit_facilities_select_auth
  ON public.unit_facilities FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.units u
      JOIN public.properties p ON p.id = u.property_id
      WHERE u.id = unit_facilities.unit_id
        AND p.status = 'published'::public.property_status
        AND p.verification_status = 'approved'
    )
    OR EXISTS (
      SELECT 1 FROM public.units u
      WHERE u.id = unit_facilities.unit_id
        AND can_manage_property(self_profile_id(), u.property_id)
    )
  );

-- Homepage sponsored inventory. There is deliberately no automatic premium
-- flag: only an authorized property administrator can schedule a placement.
CREATE TABLE IF NOT EXISTS public.property_promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  placement text NOT NULL DEFAULT 'homepage_sponsored'
    CHECK (placement IN ('homepage_sponsored')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'paused', 'expired', 'rejected')),
  priority integer NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 1000),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT property_promotions_valid_window CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_property_promotions_homepage_active
  ON public.property_promotions (priority DESC, starts_at, ends_at)
  WHERE placement = 'homepage_sponsored' AND status = 'active';

CREATE INDEX IF NOT EXISTS idx_property_promotions_property
  ON public.property_promotions (property_id, status);

ALTER TABLE public.property_promotions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS property_promotions_public_select ON public.property_promotions;
CREATE POLICY property_promotions_public_select
  ON public.property_promotions FOR SELECT TO anon, authenticated
  USING (
    status = 'active'
    AND placement = 'homepage_sponsored'
    AND starts_at <= now()
    AND ends_at > now()
    AND EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = property_promotions.property_id
        AND p.status = 'published'::public.property_status
        AND p.verification_status = 'approved'
    )
  );

DROP POLICY IF EXISTS property_promotions_admin_select ON public.property_promotions;
CREATE POLICY property_promotions_admin_select
  ON public.property_promotions FOR SELECT TO authenticated
  USING (has_permission(self_profile_id(), 'admin.properties.manage_all'::text));

DROP POLICY IF EXISTS property_promotions_admin_insert ON public.property_promotions;
CREATE POLICY property_promotions_admin_insert
  ON public.property_promotions FOR INSERT TO authenticated
  WITH CHECK (
    has_permission(self_profile_id(), 'admin.properties.manage_all'::text)
    AND EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = property_promotions.property_id
        AND p.status = 'published'::public.property_status
        AND p.verification_status = 'approved'
    )
  );

DROP POLICY IF EXISTS property_promotions_admin_update ON public.property_promotions;
CREATE POLICY property_promotions_admin_update
  ON public.property_promotions FOR UPDATE TO authenticated
  USING (has_permission(self_profile_id(), 'admin.properties.manage_all'::text))
  WITH CHECK (
    has_permission(self_profile_id(), 'admin.properties.manage_all'::text)
    AND EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = property_promotions.property_id
        AND p.status = 'published'::public.property_status
        AND p.verification_status = 'approved'
    )
  );

DROP POLICY IF EXISTS property_promotions_admin_delete ON public.property_promotions;
CREATE POLICY property_promotions_admin_delete
  ON public.property_promotions FOR DELETE TO authenticated
  USING (has_permission(self_profile_id(), 'admin.properties.manage_all'::text));

GRANT SELECT ON public.property_promotions TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.property_promotions TO authenticated;
