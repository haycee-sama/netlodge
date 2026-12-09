-- Phase 3A: property-scoped maintenance request foundation.
-- Additive only. State transitions and staff assignment are intentionally deferred
-- to a separately reviewed transactional RPC migration.

create unique index if not exists units_id_property_id_uidx
  on public.units(id, property_id);

create table public.maintenance_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete restrict,
  unit_id uuid references public.units(id) on delete restrict,
  booking_id uuid references public.bookings(id) on delete restrict,
  requester_profile_id uuid not null references public.profiles(id) on delete restrict,
  created_by uuid not null references public.profiles(id) on delete restrict,
  category text not null check (category in ('plumbing','electrical','appliance','structural','cleaning','pest_control','security','internet','other')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  title text not null check (length(btrim(title)) between 5 and 160),
  description text not null check (length(btrim(description)) between 10 and 8000),
  status text not null default 'submitted' check (status in ('submitted','triaged','assigned','in_progress','blocked','completed','closed','cancelled')),
  requested_access_start timestamptz,
  requested_access_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint maintenance_access_window_check check (
    requested_access_end is null or requested_access_start is null
    or requested_access_end > requested_access_start
  ),
  constraint maintenance_request_unit_property_fk
    foreign key (unit_id, property_id)
    references public.units(id, property_id)
    deferrable initially immediate
);

create index maintenance_requests_property_status_created_idx
  on public.maintenance_requests(property_id, status, created_at desc);
create index maintenance_requests_requester_created_idx
  on public.maintenance_requests(requester_profile_id, created_at desc);
create index maintenance_requests_unit_created_idx
  on public.maintenance_requests(unit_id, created_at desc)
  where unit_id is not null;
create index maintenance_requests_booking_idx
  on public.maintenance_requests(booking_id)
  where booking_id is not null;

create table public.maintenance_work_updates (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.maintenance_requests(id) on delete restrict,
  actor_profile_id uuid not null references public.profiles(id) on delete restrict,
  visibility text not null default 'tenant_visible'
    check (visibility in ('tenant_visible','internal')),
  update_type text not null
    check (update_type in ('note','triage','assignment','status_change','work_started','work_completed','blocked','reopened')),
  message text not null check (length(btrim(message)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index maintenance_work_updates_request_created_idx
  on public.maintenance_work_updates(request_id, created_at);

alter table public.maintenance_requests enable row level security;
alter table public.maintenance_requests force row level security;
alter table public.maintenance_work_updates enable row level security;
alter table public.maintenance_work_updates force row level security;

revoke all on public.maintenance_requests from anon, authenticated;
revoke all on public.maintenance_work_updates from anon, authenticated;
grant select, insert on public.maintenance_requests to authenticated;
grant select, insert on public.maintenance_work_updates to authenticated;

create policy maintenance_requests_select_authorized
on public.maintenance_requests for select to authenticated
using (
  requester_profile_id = public.self_profile_id()
  or public.owns_property(public.self_profile_id(), property_id)
  or public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.maintenance.read_assigned')
);

create policy maintenance_requests_insert_authorized
on public.maintenance_requests for insert to authenticated
with check (
  created_by = public.self_profile_id()
  and (
    (
      requester_profile_id = public.self_profile_id()
      and booking_id is not null
      and exists (
        select 1 from public.bookings b
        where b.id = booking_id
          and b.property_id = property_id
          and b.student_id = requester_profile_id
      )
    )
    or (
      public.owns_property(public.self_profile_id(), property_id)
      and (
        booking_id is null
        or exists (
          select 1 from public.bookings b
          where b.id = booking_id
            and b.property_id = property_id
            and b.student_id = requester_profile_id
        )
      )
    )
    or (
      public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.maintenance.create_assigned')
      and (
        (booking_id is null and requester_profile_id = public.self_profile_id())
        or exists (
          select 1 from public.bookings b
          where b.id = booking_id
            and b.property_id = property_id
            and b.student_id = requester_profile_id
        )
      )
    )
  )
);

create policy maintenance_work_updates_select_authorized
on public.maintenance_work_updates for select to authenticated
using (
  exists (
    select 1 from public.maintenance_requests r
    where r.id = request_id
      and (
        r.requester_profile_id = public.self_profile_id()
        and visibility = 'tenant_visible'
        or public.owns_property(public.self_profile_id(), r.property_id)
        or public.has_agent_assignment_permission(public.self_profile_id(), r.property_id, 'agent.maintenance.read_assigned')
      )
  )
);

create policy maintenance_work_updates_insert_staff
on public.maintenance_work_updates for insert to authenticated
with check (
  actor_profile_id = public.self_profile_id()
  and exists (
    select 1 from public.maintenance_requests r
    where r.id = request_id
      and (
        public.owns_property(public.self_profile_id(), r.property_id)
        or public.has_agent_assignment_permission(public.self_profile_id(), r.property_id, 'agent.maintenance.update_assigned')
      )
  )
);

comment on table public.maintenance_requests is
  'Property-scoped maintenance intake. Direct UPDATE/DELETE is deliberately unavailable; transitions must use audited transactional RPCs.';
comment on table public.maintenance_work_updates is
  'Append-only maintenance timeline. Internal entries are never visible to tenant requesters.';
