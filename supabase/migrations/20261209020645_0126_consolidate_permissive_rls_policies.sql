-- NetLodge migration 0126: consolidate permissive RLS policies without changing access.
-- Replace broad ALL policies with explicit write-only policies so SELECT access
-- is expressed once, preserving the original OR semantics.

BEGIN;

DROP POLICY IF EXISTS campuses_admin_write ON public.campuses;
CREATE POLICY campuses_admin_insert ON public.campuses
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY campuses_admin_update ON public.campuses
  FOR UPDATE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'))
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY campuses_admin_delete ON public.campuses
  FOR DELETE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));

DROP POLICY IF EXISTS cities_admin_write ON public.cities;
CREATE POLICY cities_admin_insert ON public.cities
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY cities_admin_update ON public.cities
  FOR UPDATE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'))
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY cities_admin_delete ON public.cities
  FOR DELETE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));

DROP POLICY IF EXISTS lgas_admin_write ON public.lgas;
CREATE POLICY lgas_admin_insert ON public.lgas
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY lgas_admin_update ON public.lgas
  FOR UPDATE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'))
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY lgas_admin_delete ON public.lgas
  FOR DELETE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));

DROP POLICY IF EXISTS neighbourhoods_admin_write ON public.neighbourhoods;
CREATE POLICY neighbourhoods_admin_insert ON public.neighbourhoods
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY neighbourhoods_admin_update ON public.neighbourhoods
  FOR UPDATE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'))
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY neighbourhoods_admin_delete ON public.neighbourhoods
  FOR DELETE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));

DROP POLICY IF EXISTS states_admin_write ON public.states;
CREATE POLICY states_admin_insert ON public.states
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY states_admin_update ON public.states
  FOR UPDATE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'))
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY states_admin_delete ON public.states
  FOR DELETE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));

DROP POLICY IF EXISTS universities_admin_write ON public.universities;
CREATE POLICY universities_admin_insert ON public.universities
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY universities_admin_update ON public.universities
  FOR UPDATE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'))
  WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));
CREATE POLICY universities_admin_delete ON public.universities
  FOR DELETE TO authenticated
  USING (public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage'));

DROP POLICY IF EXISTS property_documents_manage ON public.property_documents;
CREATE POLICY property_documents_manage_insert ON public.property_documents
  FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_property(public.self_profile_id(), property_id));
CREATE POLICY property_documents_manage_update ON public.property_documents
  FOR UPDATE TO authenticated
  USING (public.can_manage_property(public.self_profile_id(), property_id))
  WITH CHECK (public.can_manage_property(public.self_profile_id(), property_id));
CREATE POLICY property_documents_manage_delete ON public.property_documents
  FOR DELETE TO authenticated
  USING (public.can_manage_property(public.self_profile_id(), property_id));

DROP POLICY IF EXISTS property_facilities_manage ON public.property_facilities;
CREATE POLICY property_facilities_manage_insert ON public.property_facilities
  FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_property(public.self_profile_id(), property_id));
CREATE POLICY property_facilities_manage_update ON public.property_facilities
  FOR UPDATE TO authenticated
  USING (public.can_manage_property(public.self_profile_id(), property_id))
  WITH CHECK (public.can_manage_property(public.self_profile_id(), property_id));
CREATE POLICY property_facilities_manage_delete ON public.property_facilities
  FOR DELETE TO authenticated
  USING (public.can_manage_property(public.self_profile_id(), property_id));

DROP POLICY IF EXISTS property_images_manage ON public.property_images;
CREATE POLICY property_images_manage_insert ON public.property_images
  FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_property(public.self_profile_id(), property_id));
CREATE POLICY property_images_manage_update ON public.property_images
  FOR UPDATE TO authenticated
  USING (public.can_manage_property(public.self_profile_id(), property_id))
  WITH CHECK (public.can_manage_property(public.self_profile_id(), property_id));
CREATE POLICY property_images_manage_delete ON public.property_images
  FOR DELETE TO authenticated
  USING (public.can_manage_property(public.self_profile_id(), property_id));

DROP POLICY IF EXISTS unit_facilities_manage ON public.unit_facilities;
CREATE POLICY unit_facilities_manage_insert ON public.unit_facilities
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.units u
    WHERE u.id = unit_facilities.unit_id
      AND public.can_manage_property(public.self_profile_id(), u.property_id)
  ));
CREATE POLICY unit_facilities_manage_update ON public.unit_facilities
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.units u
    WHERE u.id = unit_facilities.unit_id
      AND public.can_manage_property(public.self_profile_id(), u.property_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.units u
    WHERE u.id = unit_facilities.unit_id
      AND public.can_manage_property(public.self_profile_id(), u.property_id)
  ));
CREATE POLICY unit_facilities_manage_delete ON public.unit_facilities
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.units u
    WHERE u.id = unit_facilities.unit_id
      AND public.can_manage_property(public.self_profile_id(), u.property_id)
  ));

DROP POLICY IF EXISTS unit_images_manage ON public.unit_images;
CREATE POLICY unit_images_manage_insert ON public.unit_images
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.units u
    WHERE u.id = unit_images.unit_id
      AND public.can_manage_property(public.self_profile_id(), u.property_id)
  ));
CREATE POLICY unit_images_manage_update ON public.unit_images
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.units u
    WHERE u.id = unit_images.unit_id
      AND public.can_manage_property(public.self_profile_id(), u.property_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.units u
    WHERE u.id = unit_images.unit_id
      AND public.can_manage_property(public.self_profile_id(), u.property_id)
  ));
CREATE POLICY unit_images_manage_delete ON public.unit_images
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.units u
    WHERE u.id = unit_images.unit_id
      AND public.can_manage_property(public.self_profile_id(), u.property_id)
  ));

-- Preserve the union of admin and self-update access in a single UPDATE policy.
DROP POLICY IF EXISTS profiles_update_admin ON public.profiles;
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_admin_or_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    public.has_permission(public.self_profile_id(), 'admin.users.manage')
    OR id = public.self_profile_id()
  )
  WITH CHECK (
    public.has_permission(public.self_profile_id(), 'admin.users.manage')
    OR (
      id = public.self_profile_id()
      AND account_status = (
        SELECT p.account_status FROM public.profiles p
        WHERE p.id = public.self_profile_id()
      )
    )
  );

-- This internal migration ledger is not exposed to PostgREST and has grants
-- only for postgres. An explicit postgres-only policy documents that boundary.
DROP POLICY IF EXISTS internal_migrations_postgres_only ON netlodge_internal._migrations;
CREATE POLICY internal_migrations_postgres_only ON netlodge_internal._migrations
  FOR ALL TO postgres
  USING (true)
  WITH CHECK (true);

COMMIT;
