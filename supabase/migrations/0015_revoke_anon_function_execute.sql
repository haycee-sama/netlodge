-- ===========================================================================
-- NetLodge — Migration 0015: Revoke anon EXECUTE on SECURITY DEFINER helpers
-- ===========================================================================
-- Fixes H1 (Phase 4.1 audit): anonymous users could call all 8 authorization
-- helper functions + the profile-provisioning trigger function, probing any
-- user's roles, permissions, ownership, assignment state and account status.
--
-- Root cause: migration 0014 revoked EXECUTE from PUBLIC, but `anon` retained
-- EXECUTE (Supabase base grants / default privileges grant EXECUTE on
-- public-schema functions to anon). Revoking from PUBLIC alone did not remove
-- the anon grant.
--
-- This migration explicitly revokes EXECUTE from `anon` on every SECURITY
-- DEFINER function in the public schema. Legitimate authenticated and
-- service_role access is preserved (re-granted to be explicit). Function bodies
-- are NOT changed.
-- ===========================================================================

revoke execute on function public.self_profile_id() from anon;
revoke execute on function public.is_account_active(uuid) from anon;
revoke execute on function public.has_role(uuid, text) from anon;
revoke execute on function public.has_permission(uuid, text) from anon;
revoke execute on function public.is_verified(uuid, text) from anon;
revoke execute on function public.owns_property(uuid, uuid) from anon;
revoke execute on function public.has_active_assignment(uuid, uuid) from anon;
revoke execute on function public.can_manage_property(uuid, uuid) from anon;
revoke execute on function public.handle_auth_user_change() from anon;

-- belt-and-braces: re-revoke from PUBLIC (idempotent)
revoke execute on function
  public.self_profile_id(),
  public.is_account_active(uuid),
  public.has_role(uuid, text),
  public.has_permission(uuid, text),
  public.is_verified(uuid, text),
  public.owns_property(uuid, uuid),
  public.has_active_assignment(uuid, uuid),
  public.can_manage_property(uuid, uuid),
  public.handle_auth_user_change()
  from public;

-- preserve legitimate access (re-grant to be explicit; idempotent)
grant execute on function
  public.self_profile_id(),
  public.is_account_active(uuid),
  public.has_role(uuid, text),
  public.has_permission(uuid, text),
  public.is_verified(uuid, text),
  public.owns_property(uuid, uuid),
  public.has_active_assignment(uuid, uuid),
  public.can_manage_property(uuid, uuid)
  to authenticated;
grant execute on function
  public.self_profile_id(),
  public.is_account_active(uuid),
  public.has_role(uuid, text),
  public.has_permission(uuid, text),
  public.is_verified(uuid, text),
  public.owns_property(uuid, uuid),
  public.has_active_assignment(uuid, uuid),
  public.can_manage_property(uuid, uuid),
  public.handle_auth_user_change()
  to service_role;
