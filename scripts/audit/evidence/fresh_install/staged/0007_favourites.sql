-- ===========================================================================
-- NetLodge — Migration 0007: Favourites
-- ===========================================================================
-- Authenticated users save properties (and optionally specific units) as
-- favourites. Anonymous users cannot favourite (requires authentication per
-- the anonymous-access rules). RLS (Phase 5) restricts each user to their own
-- favourites.
-- ===========================================================================

create table public.favourites (
  id          uuid primary key default extensions.uuid_generate_v4(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_id     uuid references public.units (id) on delete cascade,
  created_at  timestamptz not null default now(),
  -- a user cannot favourite the same (property, unit) twice
  unique (user_id, property_id, unit_id)
);
create index favourites_user_idx on public.favourites (user_id);
create index favourites_property_idx on public.favourites (property_id);
