-- ===========================================================================
-- 0055_sync_property_counters.sql
--
-- QA-Phase-11 critical fix: denormalized counter columns on `properties`
-- (price_from_kobo, total_units, total_floors, available_units,
-- occupied_units, held_units) were NEVER updated after property creation.
--
-- Symptom: "Might of God" property showed ₦0/yr, 0 units, 0 floors on the
-- homepage and properties list, even though the landlord had created 3
-- floors + 1 unit (Unit 101, ₦350K/yr). The property detail page worked
-- because it queries rentable_units directly, but every card/list view
-- read the stale `properties` columns.
--
-- Fix:
-- 1. Update guard_property_sensitive_columns() to REMOVE the price_from_kobo
--    check. The column-level ACL on `price_from_kobo` grants UPDATE only
--    to `postgres` and `service_role` (NOT `authenticated`/`anon` — the
--    attacl is NULL for those roles). Combined with the table-level ACL
--    (`authenticated` has `ardDxtm` = no UPDATE), authenticated users
--    CANNOT update price_from_kobo via PostgREST. The trigger's check was
--    redundant defense-in-depth that blocked the legitimate
--    refresh_property_counters SECURITY DEFINER function.
-- 2. Create refresh_property_counters(p_property_id) — recomputes all
--    six columns from live rentable_units + floors data.
-- 3. Create triggers on rentable_units + floors that call
--    refresh_property_counters() after insert/update/delete.
-- 4. Backfill: call refresh_property_counters() for every existing
--    property so current stale rows are fixed immediately.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Step 1: Update guard_property_sensitive_columns — remove price_from_kobo
-- check. verification_status and landlord_id protections REMAIN.
-- ---------------------------------------------------------------------------
create or replace function public.guard_property_sensitive_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- super_admin (via JWT) and service_role bypass all checks.
  if public.has_role(auth.uid(), 'super_admin'::public.user_role)
     or current_user = 'service_role' then
    return new;
  end if;

  -- verification_officer: allowed to change verification_status ONLY.
  -- Blocked from landlord_id. (price_from_kobo check removed — see header.)
  if public.has_role(auth.uid(), 'verification_officer'::public.user_role) then
    if new.landlord_id is distinct from old.landlord_id then
      raise exception 'Only administrators can change landlord_id (property ownership transfer requires admin action)';
    end if;
    return new;
  end if;

  -- Any other role (landlord, student, manager, agent, anon):
  -- verification_status and landlord_id are ALWAYS blocked (security-critical).
  if new.verification_status is distinct from old.verification_status then
    raise exception 'Only administrators can change verification_status';
  end if;
  if new.landlord_id is distinct from old.landlord_id then
    raise exception 'Only administrators can change landlord_id (property ownership transfer requires admin action)';
  end if;
  -- Note: price_from_kobo is NOT checked here. Protection is via the
  -- column-level ACL (authenticated/anon have no UPDATE grant on it).
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Step 2: refresh_property_counters — recomputes all denormalized columns.
-- Runs as SECURITY DEFINER (postgres), bypassing column grants.
-- ---------------------------------------------------------------------------
create or replace function public.refresh_property_counters(p_property_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_unit_counts record;
  v_floor_count integer;
  v_min_price bigint;
begin
  select
    count(*)::integer as total_units,
    count(*) filter (where status = 'available')::integer as available_units,
    count(*) filter (where status = 'occupied')::integer as occupied_units,
    count(*) filter (where status = 'held')::integer as held_units,
    min(period_rent_kobo) as min_price
  into v_unit_counts
  from public.rentable_units
  where property_id = p_property_id;

  select count(*)::integer into v_floor_count
  from public.floors
  where property_id = p_property_id;

  v_min_price := coalesce(v_unit_counts.min_price, 0);

  update public.properties set
    total_units = coalesce(v_unit_counts.total_units, 0),
    available_units = coalesce(v_unit_counts.available_units, 0),
    occupied_units = coalesce(v_unit_counts.occupied_units, 0),
    held_units = coalesce(v_unit_counts.held_units, 0),
    total_floors = coalesce(v_floor_count, 0),
    price_from_kobo = v_min_price,
    updated_at = now()
  where id = p_property_id;
end;
$$;

do $$ begin
  grant execute on function public.refresh_property_counters(uuid) to authenticated, service_role;
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- Step 3: Trigger functions on rentable_units + floors.
-- ---------------------------------------------------------------------------
create or replace function public.refresh_property_counters_on_unit_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.refresh_property_counters(NEW.property_id);
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if NEW.property_id is distinct from OLD.property_id then
      perform public.refresh_property_counters(OLD.property_id);
      perform public.refresh_property_counters(NEW.property_id);
    elsif NEW.status is distinct from OLD.status
       or NEW.period_rent_kobo is distinct from OLD.period_rent_kobo then
      perform public.refresh_property_counters(NEW.property_id);
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    perform public.refresh_property_counters(OLD.property_id);
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists refresh_property_counters_on_unit on public.rentable_units;
create trigger refresh_property_counters_on_unit
  after insert or update or delete on public.rentable_units
  for each row execute function public.refresh_property_counters_on_unit_change();

create or replace function public.refresh_property_counters_on_floor_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.refresh_property_counters(NEW.property_id);
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if NEW.property_id is distinct from OLD.property_id then
      perform public.refresh_property_counters(OLD.property_id);
      perform public.refresh_property_counters(NEW.property_id);
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    perform public.refresh_property_counters(OLD.property_id);
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists refresh_property_counters_on_floor on public.floors;
create trigger refresh_property_counters_on_floor
  after insert or update or delete on public.floors
  for each row execute function public.refresh_property_counters_on_floor_change();

-- ---------------------------------------------------------------------------
-- Step 4: Backfill — refresh counters for every existing property.
-- ---------------------------------------------------------------------------
do $$
declare
  p_id uuid;
  v_count integer := 0;
begin
  for p_id in select id from public.properties loop
    perform public.refresh_property_counters(p_id);
    v_count := v_count + 1;
  end loop;
  raise notice 'Refreshed counters for % properties', v_count;
end $$;

-- Audit log
insert into public.audit_logs (
  actor_id, actor_email, actor_role, category, action,
  resource_type, resource_id, summary, severity
) values (
  null,
  'system@netlodge',
  'super_admin'::public.user_role,
  'security'::public.audit_category,
  'migration.applied',
  'migration',
  '0055_sync_property_counters.sql',
  'QA-Phase-11 fix: add refresh_property_counters() + triggers on rentable_units/floors that keep properties counter columns in sync. Removed price_from_kobo check from guard_property_sensitive_columns (column-level ACL still blocks direct landlord PATCHes). Backfilled all existing properties.',
  'warning'::public.audit_severity
);
