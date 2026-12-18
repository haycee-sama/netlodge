BEGIN;

-- Premium placement is an administrative advertising decision. Keep it
-- separate from landlord/Agent property-edit permissions.
DROP POLICY IF EXISTS properties_update_admin_premium ON public.properties;
CREATE POLICY properties_update_admin_premium
ON public.properties
FOR UPDATE TO authenticated
USING (public.has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text))
WITH CHECK (public.has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text));

COMMIT;
