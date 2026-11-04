-- ===========================================================================
-- 0056_add_price_to_kobo_column.sql
--
-- Adds `price_to_kobo` to the properties table, paralleling `price_from_kobo`.
-- Together they support "singular-or-range" price display on property cards:
--   - If price_from_kobo === price_to_kobo → show "₦350K/yr" (singular)
--   - If they differ → show "₦350K – ₦480K/yr" (range)
--
-- The refresh_property_counters function (migration 0055) is updated to
-- also compute MAX(period_rent_kobo) and store it in price_to_kobo.
-- Backfills all existing properties.
-- ===========================================================================

-- Add the column (nullable, defaults to 0 for consistency with price_from_kobo)
alter table public.properties
  add column if not exists price_to_kobo bigint not null default 0;

-- Grant column-level UPDATE to authenticated (same as price_from_kobo —
-- though authenticated has no table-level UPDATE, the column grant is
-- defensive). Actually, price_from_kobo has NO column grant for authenticated
-- (it's protected). We follow the same pattern: no column grant for
-- authenticated/anon on price_to_kobo either.
-- No GRANT needed — the column inherits the table-level ACL, and the
-- refresh function runs as SECURITY DEFINER (postgres) which bypasses grants.

-- Update the public_properties view to include price_to_kobo.
-- Must DROP+CREATE (not CREATE OR REPLACE) because CREATE OR REPLACE VIEW
-- cannot insert a new column in the middle of the column list — PostgreSQL
-- reads it as a column rename and rejects it. Also preserve the
-- WHERE status='verified' filter added by migration 0031.
drop view if exists public.public_properties cascade;

create view public.public_properties as
select
  id, slug, name, description, type, status, verification_status,
  city, state, neighbourhood_id, university_id, public_address_line,
  price_from_kobo, price_to_kobo, total_floors, total_units, created_at, updated_at
from public.properties
where status = 'verified';

grant select on public.public_properties to anon, authenticated;

-- Update refresh_property_counters to also compute and store the max price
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
  v_max_price bigint;
begin
  select
    count(*)::integer as total_units,
    count(*) filter (where status = 'available')::integer as available_units,
    count(*) filter (where status = 'occupied')::integer as occupied_units,
    count(*) filter (where status = 'held')::integer as held_units,
    min(period_rent_kobo) as min_price,
    max(period_rent_kobo) as max_price
  into v_unit_counts
  from public.rentable_units
  where property_id = p_property_id;

  select count(*)::integer into v_floor_count
  from public.floors
  where property_id = p_property_id;

  v_min_price := coalesce(v_unit_counts.min_price, 0);
  v_max_price := coalesce(v_unit_counts.max_price, 0);

  update public.properties set
    total_units = coalesce(v_unit_counts.total_units, 0),
    available_units = coalesce(v_unit_counts.available_units, 0),
    occupied_units = coalesce(v_unit_counts.occupied_units, 0),
    held_units = coalesce(v_unit_counts.held_units, 0),
    total_floors = coalesce(v_floor_count, 0),
    price_from_kobo = v_min_price,
    price_to_kobo = v_max_price,
    updated_at = now()
  where id = p_property_id;
end;
$$;

-- Backfill: refresh all properties so price_to_kobo is populated
do $$
declare
  p_id uuid;
  v_count integer := 0;
begin
  for p_id in select id from public.properties loop
    perform public.refresh_property_counters(p_id);
    v_count := v_count + 1;
  end loop;
  raise notice 'Refreshed counters (incl. price_to_kobo) for % properties', v_count;
end $$;
