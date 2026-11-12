-- ===========================================================================
-- NetLodge — Migration 0014: Least-Privilege Grants & Function Restrictions
-- ===========================================================================
-- RLS alone does NOT remove existing table privileges (Supabase guidance).
-- This migration revokes the broad default grants that Supabase applies to
-- anon/authenticated on public tables, then grants only the minimum required:
--   - anon:          SELECT only on public-read tables (catalogue, directory,
--                    published properties/units/images/facilities).
--   - authenticated: SELECT/INSERT/UPDATE/DELETE on application tables (RLS
--                    governs which rows). No access to nothing extra.
--   - service_role:  ALL (bypasses RLS; server-side only).
--
-- SECURITY DEFINER functions (migration 0012): revoke EXECUTE from PUBLIC so
-- only the explicitly-granted roles (authenticated, service_role) can call them.
-- ===========================================================================

-- Revoke ALL broad privileges from anon and authenticated on every public table
-- (RLS policies will govern actual row access after targeted re-grants).
do $$
declare
  t text;
begin
  for t in select table_name from information_schema.tables
           where table_schema='public' and table_type='BASE TABLE'
  loop
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
  end loop;
end;
$$;

-- Revoke EXECUTE on SECURITY DEFINER helpers from PUBLIC (default PUBLIC EXECUTE
-- would let anon call them).
revoke execute on function
  public.self_profile_id(),
  public.is_account_active(uuid),
  public.has_role(uuid, text),
  public.has_permission(uuid, text),
  public.is_verified(uuid, text),
  public.owns_property(uuid, uuid),
  public.has_active_assignment(uuid, uuid),
  public.can_manage_property(uuid, uuid),
  public.set_updated_at(),
  public.prevent_update(),
  public.prevent_delete(),
  public.handle_auth_user_change()
  from public;

-- Grant anon SELECT only on genuinely public-read tables.
grant select on
  public.roles, public.permissions, public.role_permissions,
  public.states, public.lgas, public.cities, public.neighbourhoods,
  public.universities, public.campuses,
  public.properties, public.units,
  public.property_facilities, public.unit_facilities,
  public.property_images, public.unit_images
  to anon;

-- Grant authenticated the DML it needs (RLS policies govern rows).
grant select, insert, update, delete on
  public.profiles,
  public.student_profiles, public.landlord_profiles, public.agent_profiles,
  public.user_roles, public.user_permissions, public.user_status_history,
  public.states, public.lgas, public.cities, public.neighbourhoods,
  public.universities, public.campuses,
  public.properties, public.property_ownerships, public.units,
  public.property_facilities, public.unit_facilities,
  public.property_images, public.unit_images, public.property_documents,
  public.property_agent_assignments,
  public.verification_cases, public.verification_documents, public.verification_decisions,
  public.favourites,
  public.referral_codes, public.referrals,
  public.audit_logs,
  public.notifications, public.notification_preferences
  to authenticated;
-- catalogue: authenticated gets SELECT (read-only via RLS admin-write policies)
grant select on public.roles, public.permissions, public.role_permissions to authenticated;

-- service_role: ALL on everything (bypasses RLS; server-side only).
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- USAGE on the public schema (required to resolve unqualified object names).
grant usage on schema public to anon, authenticated;
