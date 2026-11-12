-- ===========================================================================
-- NetLodge — Migration 0022: Block direct client ownership INSERT (security fix)
-- ===========================================================================
-- After migration 0021 fixed has_permission(auth.uid()) resolution, the
-- ownerships_insert_self policy became exploitable: a landlord could INSERT an
-- ownership row for themselves on ANY property (including another landlord's
-- property), because the policy only checked landlord_user_id = self +
-- has_permission('landlord.properties.create') — NOT that they own the property.
--
-- Fix: drop the authenticated INSERT policy on property_ownerships. Ownership
-- creation is now only possible via the service-role client (trusted server-side,
-- used by POST /api/v1/landlord/properties after authorization). Direct client
-- INSERT of ownership rows is blocked.
--
-- This is a security strengthening (closes a privilege escalation), not a
-- weakening. The route handler already uses the service-role client for
-- ownership creation.
-- ===========================================================================

drop policy if exists ownerships_insert_self on public.property_ownerships;

-- Revoke INSERT from authenticated (only service_role can create ownerships)
revoke insert on public.property_ownerships from authenticated;
