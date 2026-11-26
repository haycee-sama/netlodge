-- ===========================================================================
-- NetLodge — Migration 0005: Landlord-Approved Agent Assignments
-- ===========================================================================
-- The core delegated-authorization relationship. An agent NEVER gains property
-- access just by holding the agent role or by supplying a property_id. Access
-- requires an assignment that is:
--   - approved by the property's landlord/owner,
--   - scoped to a specific property,
--   - within its start/expire window,
--   - not revoked.
--
-- Assignment scope is an attribute of the assignment, not a separate global
-- role (listing_agent / property_manager / full_authorized_manager).
--
-- RLS / authorization helper functions (Phase 5) will consult this table for
-- every agent operation: is the agent verified? does the landlord own/control
-- the property? was the agent authorized? is the assignment active and in scope?
-- ===========================================================================

create type public.assignment_scope as enum
  ('listing_agent','property_manager','full_authorized_manager');

create type public.assignment_status as enum
  ('pending','approved','rejected','expired','revoked');

create table public.property_agent_assignments (
  id               uuid primary key default extensions.uuid_generate_v4(),
  property_id      uuid not null references public.properties (id) on delete cascade,
  landlord_user_id uuid not null references public.profiles (id) on delete cascade,
  agent_user_id    uuid not null references public.profiles (id) on delete cascade,
  scope            public.assignment_scope not null default 'listing_agent',
  status           public.assignment_status not null default 'pending',
  approved_by      uuid references public.profiles (id) on delete set null,
  approved_at      timestamptz,
  starts_at        date not null default current_date,
  expires_at       date,
  revoked_at       timestamptz,
  revoked_by       uuid references public.profiles (id) on delete set null,
  rejection_reason text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- an agent cannot be assigned to a property they own
  constraint assignment_agent_not_owner check (agent_user_id <> landlord_user_id)
);
-- Only one APPROVED assignment per (property, agent) at a time.
create unique index property_agent_assignments_one_approved_idx
  on public.property_agent_assignments (property_id, agent_user_id)
  where status = 'approved';
create index property_agent_assignments_property_idx
  on public.property_agent_assignments (property_id);
create index property_agent_assignments_landlord_idx
  on public.property_agent_assignments (landlord_user_id);
create index property_agent_assignments_agent_idx
  on public.property_agent_assignments (agent_user_id);
create index property_agent_assignments_status_idx
  on public.property_agent_assignments (status);
create trigger property_agent_assignments_set_updated_at
  before update on public.property_agent_assignments
  for each row execute function public.set_updated_at();
