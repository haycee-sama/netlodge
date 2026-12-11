-- Admins must be able to pause/remove a promotion after a property becomes
-- unpublished or loses verification. Only active placements require an
-- approved, published property.
DROP POLICY IF EXISTS property_promotions_admin_update ON public.property_promotions;
CREATE POLICY property_promotions_admin_update
  ON public.property_promotions FOR UPDATE TO authenticated
  USING (has_permission(self_profile_id(), 'admin.properties.manage_all'::text))
  WITH CHECK (
    has_permission(self_profile_id(), 'admin.properties.manage_all'::text)
    AND (
      status IN ('paused', 'rejected', 'expired')
      OR EXISTS (
        SELECT 1 FROM public.properties p
        WHERE p.id = property_promotions.property_id
          AND p.status = 'published'::public.property_status
          AND p.verification_status = 'approved'
      )
    )
  );
