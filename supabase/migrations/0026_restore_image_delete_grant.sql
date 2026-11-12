-- ===========================================================================
-- NetLodge — Migration 0026: Restore DELETE on image tables for authenticated
-- ===========================================================================
-- Migration 0017 (Phase 4.2 least-privilege) revoked DELETE on property_images
-- and unit_images from authenticated. The Landlord API needs to delete images
-- for properties the landlord owns/manages. The RLS policy
-- property_images_manage / unit_images_manage already enforces
-- can_manage_property(self_profile_id(), property_id/unit's property_id),
-- so only authorized landlords/agents can delete. The grant restoration is
-- safe — RLS provides the authorization boundary.
-- ===========================================================================

grant delete on public.property_images to authenticated;
grant delete on public.unit_images to authenticated;
