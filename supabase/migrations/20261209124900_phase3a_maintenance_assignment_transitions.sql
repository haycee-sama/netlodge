-- Phase 3A.2: audited maintenance assignment and lifecycle operations.
-- No direct authenticated UPDATE/DELETE is granted on maintenance records.
-- SECURITY DEFINER functions are narrowly scoped, actor-checked and search_path pinned.

create table public.maintenance_assignments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.maintenance_requests(id) on delete restrict,
  assigned_agent_profile_id uuid not null references public.profiles(id) on delete restrict,
  assigned_by_profile_id uuid not null references public.profiles(id) on delete restrict,
  assigned_at timestamptz not null default now(),
  unassigned_at timestamptz,
  assignment_note text check (assignment_note is null or length(btrim(assignment_note)) between 1 and 1000),
  constraint maintenance_assignment_unassigned_after_assigned
    check (unassigned_at is null or unassigned_at >= assigned_at)
);

create unique index maintenance_assignments_one_active_per_request_uidx
  on public.maintenance_assignments(request_id)
  where unassigned_at is null;
create index maintenance_assignments_agent_active_idx
  on public.maintenance_assignments(assigned_agent_profile_id, assigned_at desc)
  where unassigned_at is null;

alter table public.maintenance_assignments enable row level security;
alter table public.maintenance_assignments force row level security;
revoke all on public.maintenance_assignments from anon, authenticated;
grant select on public.maintenance_assignments to authenticated;

create policy maintenance_assignments_select_staff
on public.maintenance_assignments for select to authenticated
using (
  exists (
    select 1 from public.maintenance_requests r
    where r.id = maintenance_assignments.request_id
      and (
        public.owns_property(public.self_profile_id(), r.property_id)
        or public.has_agent_assignment_permission(public.self_profile_id(), r.property_id, 'agent.maintenance.read_assigned')
      )
  )
);

create or replace function public.assign_maintenance_request(
  p_request_id uuid,
  p_assigned_agent_profile_id uuid,
  p_assignment_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid;
  v_property_id uuid;
  v_status text;
  v_assignment_id uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Profile not found';
  end if;

  if p_request_id is null or p_assigned_agent_profile_id is null then
    raise exception using errcode = '22023', message = 'Request and assignee are required';
  end if;

  if p_assignment_note is not null and length(btrim(p_assignment_note)) > 1000 then
    raise exception using errcode = '22023', message = 'Assignment note is too long';
  end if;

  select r.property_id, r.status
    into v_property_id, v_status
  from public.maintenance_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Maintenance request not found';
  end if;

  if not (
    public.owns_property(v_actor, v_property_id)
    or public.has_agent_assignment_permission(v_actor, v_property_id, 'agent.maintenance.assign_assigned')
  ) then
    raise exception using errcode = '42501', message = 'Not authorized to assign maintenance work';
  end if;

  if not public.has_active_assignment(p_assigned_agent_profile_id, v_property_id) then
    raise exception using errcode = '22023', message = 'Assignee must have a current approved Agent assignment on this property';
  end if;

  if v_status not in ('submitted', 'triaged', 'assigned') then
    raise exception using errcode = '23514', message = 'Request is not in an assignable state';
  end if;

  update public.maintenance_assignments
  set unassigned_at = now()
  where request_id = p_request_id and unassigned_at is null;

  insert into public.maintenance_assignments (
    request_id, assigned_agent_profile_id, assigned_by_profile_id, assignment_note
  ) values (
    p_request_id, p_assigned_agent_profile_id, v_actor, nullif(btrim(p_assignment_note), '')
  )
  returning id into v_assignment_id;

  update public.maintenance_requests
  set status = 'assigned', updated_at = now()
  where id = p_request_id;

  insert into public.maintenance_work_updates (
    request_id, actor_profile_id, visibility, update_type, message
  ) values (
    p_request_id, v_actor, 'internal', 'assignment',
    'Maintenance work assigned to an authorized property Agent.'
  );

  return v_assignment_id;
end;
$function$;

revoke all on function public.assign_maintenance_request(uuid, uuid, text) from public, anon;
grant execute on function public.assign_maintenance_request(uuid, uuid, text) to authenticated;

create or replace function public.transition_maintenance_request(
  p_request_id uuid,
  p_to_status text,
  p_message text,
  p_visibility text default 'tenant_visible'
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid;
  v_property_id uuid;
  v_from_status text;
  v_allowed boolean := false;
begin
  if auth.uid() is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Profile not found';
  end if;

  if p_request_id is null
    or p_to_status not in ('triaged','assigned','in_progress','blocked','completed','closed','cancelled')
    or p_message is null
    or length(btrim(p_message)) not between 1 and 4000
    or p_visibility not in ('tenant_visible','internal') then
    raise exception using errcode = '22023', message = 'Invalid maintenance transition input';
  end if;

  select r.property_id, r.status
    into v_property_id, v_from_status
  from public.maintenance_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Maintenance request not found';
  end if;

  if not (
    public.owns_property(v_actor, v_property_id)
    or public.has_agent_assignment_permission(v_actor, v_property_id, 'agent.maintenance.update_assigned')
  ) then
    raise exception using errcode = '42501', message = 'Not authorized to update maintenance work';
  end if;

  v_allowed := case v_from_status
    when 'submitted' then p_to_status in ('triaged','cancelled')
    when 'triaged' then p_to_status in ('assigned','cancelled')
    when 'assigned' then p_to_status in ('in_progress','triaged','cancelled')
    when 'in_progress' then p_to_status in ('blocked','completed')
    when 'blocked' then p_to_status in ('in_progress','cancelled')
    when 'completed' then p_to_status in ('closed','in_progress')
    else false
  end;

  if not v_allowed then
    raise exception using errcode = '23514', message = 'Invalid maintenance status transition';
  end if;

  update public.maintenance_requests
  set status = p_to_status, updated_at = now()
  where id = p_request_id;

  insert into public.maintenance_work_updates (
    request_id, actor_profile_id, visibility, update_type, message
  ) values (
    p_request_id, v_actor, p_visibility,
    case p_to_status
      when 'triaged' then 'triage'
      when 'in_progress' then 'work_started'
      when 'blocked' then 'blocked'
      when 'completed' then 'work_completed'
      when 'cancelled' then 'status_change'
      when 'closed' then 'status_change'
      when 'assigned' then 'assignment'
      else 'reopened'
    end,
    btrim(p_message)
  );
end;
$function$;

revoke all on function public.transition_maintenance_request(uuid, text, text, text) from public, anon;
grant execute on function public.transition_maintenance_request(uuid, text, text, text) to authenticated;

comment on table public.maintenance_assignments is
  'Append-only maintenance assignment history; reassignment closes the prior active row and creates a new row.';
comment on function public.assign_maintenance_request(uuid, uuid, text) is
  'Assigns maintenance work only to an Agent with an active approved assignment on the same property.';
comment on function public.transition_maintenance_request(uuid, text, text, text) is
  'Performs an audited maintenance state transition with explicit owner or delegated Agent authorization.';
