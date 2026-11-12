-- ===========================================================================
-- NetLodge — Migration 0020: Favourites uniqueness race condition fix
-- ===========================================================================
-- Phase 5.1 closure: PostgreSQL treats NULL as distinct in ordinary UNIQUE
-- constraints, so property-level favourites (unit_id IS NULL) could be
-- duplicated by concurrent requests that both pass the application-level
-- pre-existence check before either inserts.
--
-- This migration adds two partial unique indexes to enforce uniqueness at the
-- database level:
--   1. (user_id, property_id) WHERE unit_id IS NULL  — property-level
--   2. (user_id, property_id, unit_id) WHERE unit_id IS NOT NULL — unit-level
--
-- The existing UNIQUE(user_id, property_id, unit_id) constraint is retained
-- (it covers the unit_id IS NOT NULL case but not the NULL case). The partial
-- index in (2) is technically redundant with the constraint for non-NULL
-- values but is included for explicitness and to allow the constraint to be
-- dropped in a future cleanup without losing enforcement.
--
-- Pre-check: no existing duplicates (verified before migration; 0 found).
-- ===========================================================================

-- Verify no existing duplicates would block index creation.
-- (If duplicates existed, this would raise an exception and stop the migration.)
do $$
declare
  n int;
begin
  select count(*) into n from (
    select user_id, property_id from public.favourites
    where unit_id is null
    group by user_id, property_id having count(*) > 1
  ) d;
  if n > 0 then
    raise exception 'Cannot create unique index: % duplicate property-level favourites exist', n;
  end if;
  select count(*) into n from (
    select user_id, property_id, unit_id from public.favourites
    where unit_id is not null
    group by user_id, property_id, unit_id having count(*) > 1
  ) d;
  if n > 0 then
    raise exception 'Cannot create unique index: % duplicate unit-level favourites exist', n;
  end if;
end;
$$;

-- Property-level uniqueness (unit_id IS NULL)
create unique index if not exists favourites_unique_property_level_idx
  on public.favourites (user_id, property_id)
  where unit_id is null;

-- Unit-level uniqueness (unit_id IS NOT NULL)
create unique index if not exists favourites_unique_unit_level_idx
  on public.favourites (user_id, property_id, unit_id)
  where unit_id is not null;
