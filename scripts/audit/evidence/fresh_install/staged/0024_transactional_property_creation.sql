-- ===========================================================================
-- NetLodge — Migration 0024: Transactional property + ownership creation RPC
-- ===========================================================================
-- SECURITY DEFINER function that creates a property AND its ownership record
-- in a single atomic transaction. Replaces the two-step INSERT that could
-- leave orphaned properties on failure.
--
-- Security:
--   - SECURITY DEFINER (runs as postgres) with fixed search_path.
--   - Derives landlord_user_id from the authenticated session via
--     self_profile_id() — NOT from client input.
--   - Verifies has_permission(profile_id, 'landlord.properties.create') before
--     creating anything.
--   - Creates exactly ONE ownership row (landlord_user_id = self, share=100,
--     is_primary_owner=true).
--   - Property status is forced to 'draft' (never auto-published).
--   - EXECUTE granted to authenticated only; revoked from anon/public.
-- ===========================================================================

create or replace function public.create_property_with_ownership(
  p_name text,
  p_property_type public.property_type,
  p_description text default null,
  p_university_id uuid default null,
  p_state_id uuid default null,
  p_city_id uuid default null,
  p_neighbourhood_id uuid default null,
  p_address text default null,
  p_house_rules text default null,
  p_contact_phone text default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile_id uuid;
  v_property_id uuid;
begin
  -- Resolve the authenticated landlord's profile id
  v_profile_id := public.self_profile_id();
  if v_profile_id is null then
    raise exception 'Not authenticated';
  end if;

  -- Verify account is active and has the create permission
  if not public.is_account_active(v_profile_id) then
    raise exception 'Account not active';
  end if;
  if not public.has_permission(v_profile_id, 'landlord.properties.create') then
    raise exception 'Missing permission: landlord.properties.create';
  end if;

  -- Create the property (forced to draft status)
  insert into public.properties (name, description, property_type, status,
    university_id, state_id, city_id, neighbourhood_id, address, house_rules, contact_phone)
  values (p_name, p_description, p_property_type, 'draft',
    p_university_id, p_state_id, p_city_id, p_neighbourhood_id, p_address, p_house_rules, p_contact_phone)
  returning id into v_property_id;

  -- Create the ownership (landlord = self, 100% share, primary owner)
  insert into public.property_ownerships (property_id, landlord_user_id, ownership_share, is_primary_owner)
  values (v_property_id, v_profile_id, 100, true);

  -- Audit the creation (service_role context — auth.uid() is null in SECURITY DEFINER)
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('property.created', v_profile_id, 'property', v_property_id, 'info');

  return v_property_id;
end;
$$;

-- Grant EXECUTE to authenticated only; revoke from anon and public.
grant execute on function public.create_property_with_ownership(
  text, public.property_type, text, uuid, uuid, uuid, uuid, text, text, text
) to authenticated;
revoke execute on function public.create_property_with_ownership(
  text, public.property_type, text, uuid, uuid, uuid, uuid, text, text, text
) from anon, public;
