-- ===========================================================================
-- NetLodge — Migration 0054: Phase 11 Support & Operations domain
-- ===========================================================================
-- Creates the support ticket lifecycle:
--   1. support_tickets — main ticket table
--   2. ticket_messages — public replies + internal notes (visibility flag)
--   3. ticket_assignments — assignment history (append-only)
--   4. ticket_status_history — status transitions (append-only)
--   5. ticket_attachments — metadata for files in ticket-attachments bucket
--
-- Reuses existing infrastructure:
--   - notification_outbox for event delivery
--   - audit_logs (append-only) for operational audit
--   - ticket-attachments storage bucket (private, migration 0018)
--   - existing roles: support_admin, student, landlord, agent, super_admin
--   - existing authorization helpers: self_profile_id, has_permission,
--     is_account_active
--
-- New permissions (additive — existing support.tickets.create/read preserved):
--   support.tickets.assign       — assign/reassign tickets
--   support.tickets.escalate     — escalate tickets
--   support.tickets.resolve      — resolve tickets
--   support.tickets.close        — close tickets
--   support.tickets.internal_notes — add internal staff-only notes
--   support.tickets.manage_all   — supervisor: all queues, workload, metrics
--
-- Existing support.tickets.create/read mapping extended to include
-- student, landlord, agent (requesters can create and read their own tickets).
--
-- New audit event types:
--   support.ticket.created, .assigned, .reassigned, .responded,
--   .escalated, .resolved, .reopened, .closed, .note_added
--
-- Design constraints:
--   • Never edits an applied migration.
--   • All new RPCs are SECURITY DEFINER with set search_path = public, auth.
--   • Sender identity always from self_profile_id() (auth.uid()).
--   • Internal notes never visible to requesters (RLS + RPC).
--   • Tickets reference but do NOT mutate booking/payment/property state.
--   • No broad authenticated DML — writes via RPCs only.
--
-- TEST only. PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
create type public.ticket_status as enum (
  'open',              -- created, awaiting assignment
  'assigned',          -- assigned to a staff member
  'in_progress',       -- staff is actively working
  'waiting_for_user',  -- staff needs info from requester
  'escalated',         -- escalated to supervisor
  'resolved',          -- staff marked resolved, awaiting requester confirmation
  'closed',            -- closed by staff or requester after resolution
  'reopened'           -- requester reopened a resolved/closed ticket
);

create type public.ticket_category as enum (
  'account_access',     -- login, password, account issues
  'property_listing',   -- property details, listing problems
  'booking_reservation',-- booking conflicts, dates, holds
  'payment_enquiry',    -- payment status, receipts
  'refund_enquiry',     -- refund requests (NOT execution — reference only)
  'verification',       -- KYC/verification appeals
  'safety_urgent',      -- safety incidents, urgent
  'technical_issue',    -- platform bugs, errors
  'general_enquiry'     -- everything else
);

create type public.ticket_priority as enum (
  'low',      -- no urgency
  'normal',   -- standard
  'high',     -- needs prompt attention
  'urgent'    -- safety/critical — supervisor notified
);

create type public.ticket_message_visibility as enum (
  'public',          -- visible to requester + staff
  'internal'         -- staff-only, NEVER visible to requesters
);

-- ---------------------------------------------------------------------------
-- 2. support_tickets
-- ---------------------------------------------------------------------------
create table public.support_tickets (
  id                uuid primary key default gen_random_uuid(),
  reference         text not null unique,  -- human-readable e.g. NL-SUP-000123
  subject           text not null,
  description       text not null,
  category          public.ticket_category not null,
  priority          public.ticket_priority not null default 'normal',
  status            public.ticket_status not null default 'open',

  -- Requester (the user who needs help)
  requester_id      uuid not null references public.profiles(id) on delete cascade,
  -- The role the requester was acting as when they created the ticket.
  -- Used to route the ticket to the right queue (student/landlord/agent).
  requester_role    text not null check (requester_role in ('student','landlord','agent')),

  -- Assigned support staff (nullable until assigned)
  assigned_to       uuid references public.profiles(id) on delete set null,
  -- Supervisor who escalated (nullable)
  escalated_by      uuid references public.profiles(id) on delete set null,

  -- Optional references to existing domain records (SET NULL on delete
  -- so ticket history survives even if the referenced record is removed).
  booking_id        uuid references public.bookings(id) on delete set null,
  payment_attempt_id uuid references public.payment_attempts(id) on delete set null,
  property_id       uuid references public.properties(id) on delete set null,
  review_id         uuid references public.reviews(id) on delete set null,
  verification_case_id uuid references public.verification_cases(id) on delete set null,

  -- SLA tracking (timestamps)
  first_response_at timestamptz,  -- first staff response
  resolved_at       timestamptz,
  closed_at         timestamptz,
  sla_due_at        timestamptz,  -- computed target resolution time

  -- Resolution record (mandatory when status='resolved' or 'closed')
  resolution_note   text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Indexes for operational queries
create index support_tickets_requester_idx on public.support_tickets (requester_id);
create index support_tickets_assigned_idx on public.support_tickets (assigned_to) where assigned_to is not null;
create index support_tickets_status_idx on public.support_tickets (status);
create index support_tickets_priority_status_idx on public.support_tickets (priority, status);
create index support_tickets_category_idx on public.support_tickets (category);
create index support_tickets_sla_due_idx on public.support_tickets (sla_due_at) where sla_due_at is not null;
create index support_tickets_reference_idx on public.support_tickets (reference);

-- ---------------------------------------------------------------------------
-- 3. ticket_messages (public replies + internal notes)
-- ---------------------------------------------------------------------------
create table public.ticket_messages (
  id                uuid primary key default gen_random_uuid(),
  ticket_id         uuid not null references public.support_tickets(id) on delete cascade,
  sender_id         uuid not null references public.profiles(id) on delete cascade,
  body              text not null,
  visibility        public.ticket_message_visibility not null default 'public',
  created_at        timestamptz not null default now()
);

create index ticket_messages_ticket_idx on public.ticket_messages (ticket_id, created_at asc);
create index ticket_messages_sender_idx on public.ticket_messages (sender_id);

-- ---------------------------------------------------------------------------
-- 4. ticket_assignments (append-only history)
-- ---------------------------------------------------------------------------
create table public.ticket_assignments (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.support_tickets(id) on delete cascade,
  assigned_by uuid not null references public.profiles(id) on delete cascade,
  assigned_to uuid references public.profiles(id) on delete set null,  -- nullable for unassignment
  reason      text,
  created_at  timestamptz not null default now()
);

create index ticket_assignments_ticket_idx on public.ticket_assignments (ticket_id, created_at asc);

-- ---------------------------------------------------------------------------
-- 5. ticket_status_history (append-only transitions)
-- ---------------------------------------------------------------------------
create table public.ticket_status_history (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.support_tickets(id) on delete cascade,
  from_status public.ticket_status,
  to_status   public.ticket_status not null,
  changed_by  uuid not null references public.profiles(id) on delete cascade,
  reason      text,
  created_at  timestamptz not null default now()
);

create index ticket_status_history_ticket_idx on public.ticket_status_history (ticket_id, created_at asc);

-- ---------------------------------------------------------------------------
-- 6. ticket_attachments (metadata for files in ticket-attachments bucket)
-- ---------------------------------------------------------------------------
create table public.ticket_attachments (
  id              uuid primary key default gen_random_uuid(),
  ticket_id       uuid not null references public.support_tickets(id) on delete cascade,
  uploaded_by     uuid not null references public.profiles(id) on delete cascade,
  storage_path    text not null,  -- e.g. "ticket-attachments/<ticket_id>/<uuid>.<ext>"
  file_name       text not null,
  content_type    text not null,
  size_bytes      integer not null check (size_bytes > 0 and size_bytes <= 10485760),  -- 10MB max
  created_at      timestamptz not null default now()
);

create index ticket_attachments_ticket_idx on public.ticket_attachments (ticket_id, created_at asc);

-- Prevent duplicate storage paths
create unique index ticket_attachments_storage_path_unique on public.ticket_attachments (storage_path);

-- ---------------------------------------------------------------------------
-- 7. New audit event types
-- ---------------------------------------------------------------------------
alter type public.audit_event_type add value if not exists 'support.ticket.created';
alter type public.audit_event_type add value if not exists 'support.ticket.assigned';
alter type public.audit_event_type add value if not exists 'support.ticket.reassigned';
alter type public.audit_event_type add value if not exists 'support.ticket.responded';
alter type public.audit_event_type add value if not exists 'support.ticket.escalated';
alter type public.audit_event_type add value if not exists 'support.ticket.resolved';
alter type public.audit_event_type add value if not exists 'support.ticket.reopened';
alter type public.audit_event_type add value if not exists 'support.ticket.closed';
alter type public.audit_event_type add value if not exists 'support.ticket.note_added';

-- ---------------------------------------------------------------------------
-- 8. New permissions (additive)
-- ---------------------------------------------------------------------------
insert into public.permissions (code, description, category)
values
  ('support.tickets.assign',         'Assign/reassign support tickets', 'support'),
  ('support.tickets.escalate',       'Escalate support tickets', 'support'),
  ('support.tickets.resolve',        'Resolve support tickets', 'support'),
  ('support.tickets.close',          'Close support tickets', 'support'),
  ('support.tickets.internal_notes', 'Add internal staff-only notes', 'support'),
  ('support.tickets.manage_all',     'Supervisor: access all queues, workload, metrics', 'support')
on conflict do nothing;

-- Map new permissions to support_admin and super_admin.
-- support_admin gets operational permissions; super_admin gets all.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (
    (r.name = 'support_admin' and p.code in (
      'support.tickets.assign', 'support.tickets.escalate',
      'support.tickets.resolve', 'support.tickets.close',
      'support.tickets.internal_notes', 'support.tickets.manage_all'
    ))
    or (r.name = 'super_admin' and p.code in (
      'support.tickets.assign', 'support.tickets.escalate',
      'support.tickets.resolve', 'support.tickets.close',
      'support.tickets.internal_notes', 'support.tickets.manage_all'
    ))
  )
on conflict do nothing;

-- Extend support.tickets.create mapping to requesters (student, landlord, agent).
-- Existing mapping (support_admin → support.tickets.create) is preserved.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  r.name in ('student', 'landlord', 'agent')
  and p.code = 'support.tickets.create'
on conflict do nothing;

-- Extend support.tickets.read to requesters (they can read their own tickets).
-- Existing mapping (support_admin → support.tickets.read) is preserved.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  r.name in ('student', 'landlord', 'agent')
  and p.code = 'support.tickets.read'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------------
grant select on
  public.support_tickets, public.ticket_messages, public.ticket_assignments,
  public.ticket_status_history, public.ticket_attachments
  to authenticated;

revoke all on
  public.support_tickets, public.ticket_messages, public.ticket_assignments,
  public.ticket_status_history, public.ticket_attachments
  from anon, public;

grant all on
  public.support_tickets, public.ticket_messages, public.ticket_assignments,
  public.ticket_status_history, public.ticket_attachments
  to service_role;

-- ---------------------------------------------------------------------------
-- 10. RLS
-- ---------------------------------------------------------------------------
alter table public.support_tickets          enable row level security;
alter table public.ticket_messages           enable row level security;
alter table public.ticket_assignments        enable row level security;
alter table public.ticket_status_history     enable row level security;
alter table public.ticket_attachments        enable row level security;

-- support_tickets SELECT:
--   • requester sees own tickets
--   • assigned staff sees assigned tickets
--   • support_admin / super_admin sees all (manage_all or tickets.read permission)
create policy support_tickets_select on public.support_tickets
  for select to authenticated
  using (
    requester_id = public.self_profile_id()
    or assigned_to = public.self_profile_id()
    or public.has_permission(public.self_profile_id(), 'support.tickets.read')
  );

-- ticket_messages SELECT:
--   • requester sees PUBLIC messages on their own tickets
--   • assigned staff sees all messages on assigned tickets
--   • support_admin / super_admin sees all messages
--   • INTERNAL notes are NEVER visible to requesters — enforced here.
create policy ticket_messages_select on public.ticket_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.support_tickets t
      where t.id = ticket_messages.ticket_id
      and (
        -- Requester: only public messages on their own ticket
        (t.requester_id = public.self_profile_id()
         and ticket_messages.visibility = 'public')
        -- Assigned staff: all messages on assigned ticket
        or t.assigned_to = public.self_profile_id()
        -- Support staff with read permission: all messages
        or public.has_permission(public.self_profile_id(), 'support.tickets.read')
      )
    )
  );

-- ticket_assignments SELECT: requester sees own ticket assignments; staff sees all
create policy ticket_assignments_select on public.ticket_assignments
  for select to authenticated
  using (
    exists (
      select 1 from public.support_tickets t
      where t.id = ticket_assignments.ticket_id
      and (
        t.requester_id = public.self_profile_id()
        or t.assigned_to = public.self_profile_id()
        or public.has_permission(public.self_profile_id(), 'support.tickets.read')
      )
    )
  );

-- ticket_status_history SELECT: requester sees own ticket history; staff sees all
create policy ticket_status_history_select on public.ticket_status_history
  for select to authenticated
  using (
    exists (
      select 1 from public.support_tickets t
      where t.id = ticket_status_history.ticket_id
      and (
        t.requester_id = public.self_profile_id()
        or t.assigned_to = public.self_profile_id()
        or public.has_permission(public.self_profile_id(), 'support.tickets.read')
      )
    )
  );

-- ticket_attachments SELECT: requester + assigned staff + support staff
create policy ticket_attachments_select on public.ticket_attachments
  for select to authenticated
  using (
    exists (
      select 1 from public.support_tickets t
      where t.id = ticket_attachments.ticket_id
      and (
        t.requester_id = public.self_profile_id()
        or t.assigned_to = public.self_profile_id()
        or public.has_permission(public.self_profile_id(), 'support.tickets.read')
      )
    )
  );

-- No INSERT/UPDATE/DELETE policies for authenticated — writes via RPCs.

-- ---------------------------------------------------------------------------
-- 11. Helper function: is_ticket_participant
-- ---------------------------------------------------------------------------
-- MUST be defined BEFORE the storage policy in section 12 that references it.
-- Returns true if the given user is a participant in the given ticket:
--   • the requester
--   • the assigned staff member
--   • a support staff with support.tickets.read permission
-- Used by RLS policies on ticket_attachments and storage.objects.
create or replace function public.is_ticket_participant(
  p_user uuid,
  p_ticket_id uuid
) returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1 from public.support_tickets t
    where t.id = p_ticket_id
    and (
      t.requester_id = p_user
      or t.assigned_to = p_user
      or public.has_permission(p_user, 'support.tickets.read')
    )
  );
$$;

grant execute on function public.is_ticket_participant(uuid, uuid) to authenticated;
revoke execute on function public.is_ticket_participant(uuid, uuid) from anon, public;
grant execute on function public.is_ticket_participant(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 12. Storage policy update for ticket-attachments bucket
-- ---------------------------------------------------------------------------
-- The existing migration 0018 policy only allows the uploader (owner) to
-- read. Phase 11 replaces it with a participation-based policy that allows
-- ticket participants (requester, assigned staff, support staff with read
-- permission) to read attachments.
drop policy if exists "ticket_attachments_read_owner" on storage.objects;

create policy "ticket_attachments_read_participant" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ticket-attachments'
    and exists (
      select 1 from public.ticket_attachments ta
      where ta.storage_path = storage.objects.name
      and public.is_ticket_participant(public.self_profile_id(), ta.ticket_id)
    )
  );

-- Keep the existing insert policy (authenticated + owner = auth.uid())
-- and delete policy (service_role only) from migration 0018.

-- ---------------------------------------------------------------------------
-- 13. RPC: create_ticket
-- ---------------------------------------------------------------------------
-- Requester creates a ticket. Validates category, priority (requester can
-- only set low/normal — high/urgent require staff permission), and optional
-- reference IDs. Generates a human-readable reference. Emits audit +
-- outbox events.
create or replace function public.create_ticket(
  p_subject         text,
  p_description     text,
  p_category        public.ticket_category,
  p_priority        public.ticket_priority default 'normal',
  p_requester_role  text default null,
  p_booking_id      uuid default null,
  p_payment_attempt_id uuid default null,
  p_property_id     uuid default null,
  p_review_id       uuid default null,
  p_verification_case_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor        uuid;
  v_ticket_id    uuid;
  v_reference    text;
  v_seq          integer;
  v_resolved_priority public.ticket_priority;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'support.tickets.create') then
    raise exception 'Not authorized to create tickets';
  end if;
  if p_subject is null or btrim(p_subject) = '' then raise exception 'Subject required'; end if;
  if length(p_subject) > 200 then raise exception 'Subject too long (max 200 chars)'; end if;
  if p_description is null or btrim(p_description) = '' then raise exception 'Description required'; end if;
  if length(p_description) > 5000 then raise exception 'Description too long (max 5000 chars)'; end if;

  -- Requester can only set 'low' or 'normal' priority. 'high' and 'urgent'
  -- require staff permission (prevent self-escalation).
  v_resolved_priority := p_priority;
  if p_priority in ('high', 'urgent') then
    if not public.has_permission(v_actor, 'support.tickets.assign') then
      v_resolved_priority := 'normal';
    end if;
  end if;

  -- Determine requester_role if not provided: use the user's primary role.
  -- We accept the caller's assertion but validate it's one of the allowed values.
  if p_requester_role is null or p_requester_role not in ('student','landlord','agent') then
    raise exception 'Invalid requester_role';
  end if;

  -- Generate sequential reference: NL-SUP-XXXXXX
  select coalesce(max(seq), 0) + 1 into v_seq
  from (
    select substring(reference from 9)::integer as seq
    from public.support_tickets
    where reference ~ '^NL-SUP-[0-9]+$'
  ) sub;
  v_reference := 'NL-SUP-' || lpad(v_seq::text, 6, '0');

  insert into public.support_tickets (
    reference, subject, description, category, priority, status,
    requester_id, requester_role,
    booking_id, payment_attempt_id, property_id, review_id, verification_case_id,
    sla_due_at
  )
  values (
    v_reference, p_subject, p_description, p_category, v_resolved_priority, 'open',
    v_actor, p_requester_role,
    p_booking_id, p_payment_attempt_id, p_property_id, p_review_id, p_verification_case_id,
    -- SLA: 48 hours for normal priority, 24 for high, 4 for urgent, 72 for low
    case v_resolved_priority::text
      when 'urgent' then now() + interval '4 hours'
      when 'high' then now() + interval '24 hours'
      when 'normal' then now() + interval '48 hours'
      when 'low' then now() + interval '72 hours'
    end
  )
  returning id into v_ticket_id;

  -- Status history: initial 'open'
  insert into public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
  values (v_ticket_id, null, 'open'::public.ticket_status, v_actor, 'Ticket created');

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'support.ticket.created', v_actor, 'support_ticket', v_ticket_id, 'info',
    jsonb_build_object('reference', v_reference, 'category', p_category::text, 'priority', v_resolved_priority::text)
  );

  -- Notify support staff (all active users with support.tickets.read)
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  select 'support.ticket.created', 'support_ticket', v_ticket_id, u.id,
         jsonb_build_object(
           'title', 'New support ticket',
           'message', 'A new ticket was created: ' || v_reference,
           'ticket_id', v_ticket_id,
           'reference', v_reference,
           'category', p_category::text,
           'priority', v_resolved_priority::text
         )
  from public.profiles u
  where public.has_permission(u.id, 'support.tickets.read')
    and u.account_status = 'active';

  return v_ticket_id;
end;
$$;

grant execute on function public.create_ticket to authenticated;
revoke execute on function public.create_ticket from anon, public;
grant execute on function public.create_ticket to service_role;

-- ---------------------------------------------------------------------------
-- 14. RPC: add_ticket_message
-- ---------------------------------------------------------------------------
-- Adds a message to a ticket. visibility='public' is visible to requester;
-- visibility='internal' is staff-only (requires support.tickets.internal_notes).
-- Requesters can only send 'public' messages. Emits audit + outbox (public
-- messages only — internal notes never produce notifications).
create or replace function public.add_ticket_message(
  p_ticket_id   uuid,
  p_body        text,
  p_visibility  public.ticket_message_visibility default 'public'
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor      uuid;
  v_ticket     public.support_tickets;
  v_msg_id     uuid;
  v_is_staff   boolean;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Message body required'; end if;
  if length(p_body) > 5000 then raise exception 'Message too long (max 5000 chars)'; end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Ticket not found'; end if;

  -- Determine if actor is staff (has support.tickets.read permission)
  v_is_staff := public.has_permission(v_actor, 'support.tickets.read');

  -- Authorization: requester OR assigned staff OR support staff can send.
  if v_ticket.requester_id <> v_actor
     and v_ticket.assigned_to <> v_actor
     and not v_is_staff
  then
    raise exception 'Not authorized to message this ticket';
  end if;

  -- Requesters can ONLY send public messages. Only staff with
  -- internal_notes permission can send internal notes.
  if p_visibility = 'internal' then
    if not public.has_permission(v_actor, 'support.tickets.internal_notes') then
      raise exception 'Not authorized to add internal notes';
    end if;
  else
    -- Requester sending public: allowed. Staff sending public: allowed.
    null;
  end if;

  -- Closed tickets cannot receive messages unless reopened first.
  if v_ticket.status in ('closed') then
    raise exception 'Ticket is closed; reopen it first';
  end if;

  insert into public.ticket_messages (ticket_id, sender_id, body, visibility)
  values (p_ticket_id, v_actor, p_body, p_visibility)
  returning id into v_msg_id;

  -- Update ticket.updated_at
  update public.support_tickets set updated_at = now() where id = p_ticket_id;

  -- If this is the first staff response, record first_response_at
  if v_is_staff and v_ticket.first_response_at is null then
    update public.support_tickets set first_response_at = now() where id = p_ticket_id;
  end if;

  -- Audit (always — internal notes are audited but NOT notified)
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'support.ticket.responded', v_actor, 'support_ticket', p_ticket_id, 'info',
    jsonb_build_object('message_id', v_msg_id, 'visibility', p_visibility::text)
  );

  -- Outbox: ONLY for public messages. Internal notes NEVER produce notifications.
  if p_visibility = 'public' then
    -- If sender is requester, notify assigned staff (or all support staff if unassigned)
    if v_ticket.requester_id = v_actor then
      if v_ticket.assigned_to is not null then
        insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
        values ('support.ticket.responded', 'support_ticket', p_ticket_id, v_ticket.assigned_to,
                jsonb_build_object('title', 'Ticket update', 'message', 'The requester replied to ticket ' || v_ticket.reference, 'ticket_id', p_ticket_id));
      else
        insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
        select 'support.ticket.responded', 'support_ticket', p_ticket_id, u.id,
               jsonb_build_object('title', 'Ticket update', 'message', 'A requester replied to ticket ' || v_ticket.reference, 'ticket_id', p_ticket_id)
        from public.profiles u
        where public.has_permission(u.id, 'support.tickets.read') and u.account_status = 'active';
      end if;
    else
      -- Sender is staff → notify requester
      insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
      values ('support.ticket.responded', 'support_ticket', p_ticket_id, v_ticket.requester_id,
              jsonb_build_object('title', 'Support update', 'message', 'Support replied to your ticket ' || v_ticket.reference, 'ticket_id', p_ticket_id));
    end if;
  end if;

  return v_msg_id;
end;
$$;

grant execute on function public.add_ticket_message to authenticated;
revoke execute on function public.add_ticket_message from anon, public;
grant execute on function public.add_ticket_message to service_role;

-- ---------------------------------------------------------------------------
-- 15. RPC: assign_ticket
-- ---------------------------------------------------------------------------
create or replace function public.assign_ticket(
  p_ticket_id   uuid,
  p_assigned_to uuid,
  p_reason      text default null
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_ticket      public.support_tickets;
  v_prev_assignee uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'support.tickets.assign') then
    raise exception 'Not authorized to assign tickets';
  end if;
  if p_reason is not null and length(p_reason) > 1000 then
    raise exception 'Reason too long (max 1000 chars)';
  end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Ticket not found'; end if;

  v_prev_assignee := v_ticket.assigned_to;
  if v_prev_assignee = p_assigned_to then
    raise exception 'Ticket already assigned to this user';
  end if;

  -- Record assignment history
  insert into public.ticket_assignments (ticket_id, assigned_by, assigned_to, reason)
  values (p_ticket_id, v_actor, p_assigned_to, p_reason);

  -- Update ticket
  update public.support_tickets
  set assigned_to = p_assigned_to,
      escalated_by = case when status = 'escalated' then escalated_by else null end,
      status = case
        when status in ('open', 'reopened') then 'assigned'::public.ticket_status
        when status = 'escalated' then 'assigned'::public.ticket_status
        else status
      end,
      updated_at = now()
  where id = p_ticket_id;

  -- Status history (if status changed)
  if v_ticket.status in ('open', 'reopened', 'escalated') then
    insert into public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
    values (p_ticket_id, v_ticket.status, 'assigned'::public.ticket_status, v_actor, p_reason);
  end if;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    case when v_prev_assignee is null then 'support.ticket.assigned' else 'support.ticket.reassigned' end,
    v_actor, 'support_ticket', p_ticket_id, 'info',
    jsonb_build_object('previous_assignee', v_prev_assignee, 'new_assignee', p_assigned_to, 'reason', p_reason)
  );

  -- Notify new assignee
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  select case when v_prev_assignee is null then 'support.ticket.assigned' else 'support.ticket.reassigned' end,
         'support_ticket', p_ticket_id, p_assigned_to,
         jsonb_build_object(
           'title', 'Ticket assigned to you',
           'message', 'Ticket ' || v_ticket.reference || ' was assigned to you',
           'ticket_id', p_ticket_id
         )
  where p_assigned_to <> v_actor;  -- don't notify self-assignment
end;
$$;

grant execute on function public.assign_ticket to authenticated;
revoke execute on function public.assign_ticket from anon, public;
grant execute on function public.assign_ticket to service_role;

-- ---------------------------------------------------------------------------
-- 16. RPC: change_ticket_status
-- ---------------------------------------------------------------------------
-- Handles transitions: assigned → in_progress → waiting_for_user →
-- in_progress, escalated, resolved, closed, reopened.
-- Each transition requires appropriate permission and optional reason.
create or replace function public.change_ticket_status(
  p_ticket_id   uuid,
  p_new_status  public.ticket_status,
  p_reason      text default null
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_ticket      public.support_tickets;
  v_is_staff    boolean;
  v_audit_action text;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Ticket not found'; end if;

  v_is_staff := public.has_permission(v_actor, 'support.tickets.read');

  -- Authorization
  if v_ticket.requester_id <> v_actor
     and v_ticket.assigned_to <> v_actor
     and not v_is_staff
  then
    raise exception 'Not authorized to change this ticket';
  end if;

  -- Transition rules
  -- Requester can only: reopen (from resolved/closed)
  if v_ticket.requester_id = v_actor and not v_is_staff then
    if p_new_status <> 'reopened' then
      raise exception 'Requesters can only reopen tickets';
    end if;
    if v_ticket.status not in ('resolved', 'closed') then
      raise exception 'Can only reopen resolved or closed tickets';
    end if;
  else
    -- Staff transitions
    case p_new_status::text
      when 'escalated' then
        if not public.has_permission(v_actor, 'support.tickets.escalate') then
          raise exception 'Not authorized to escalate tickets';
        end if;
      when 'resolved' then
        if not public.has_permission(v_actor, 'support.tickets.resolve') then
          raise exception 'Not authorized to resolve tickets';
        end if;
        if p_reason is null or btrim(p_reason) = '' then
          raise exception 'Resolution reason required';
        end if;
      when 'closed' then
        if not public.has_permission(v_actor, 'support.tickets.close') then
          raise exception 'Not authorized to close tickets';
        end if;
      when 'reopened' then
        -- Staff can also reopen
        if v_ticket.status not in ('resolved', 'closed') then
          raise exception 'Can only reopen resolved or closed tickets';
        end if;
      else
        -- assigned, in_progress, waiting_for_user: staff with assign permission
        if not public.has_permission(v_actor, 'support.tickets.assign') then
          raise exception 'Not authorized to change ticket status';
        end if;
    end case;
  end if;

  -- No-op check
  if v_ticket.status = p_new_status then
    raise exception 'Ticket already in requested status';
  end if;

  -- Reason length check
  if p_reason is not null and length(p_reason) > 2000 then
    raise exception 'Reason too long (max 2000 chars)';
  end if;

  -- Update ticket
  update public.support_tickets
  set status = p_new_status,
      resolved_at = case when p_new_status = 'resolved' then now() else resolved_at end,
      closed_at = case when p_new_status = 'closed' then now() else closed_at end,
      resolution_note = case when p_new_status in ('resolved','closed') then coalesce(p_reason, resolution_note) else resolution_note end,
      escalated_by = case when p_new_status = 'escalated' then v_actor else escalated_by end,
      updated_at = now()
  where id = p_ticket_id;

  -- Status history
  insert into public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
  values (p_ticket_id, v_ticket.status, p_new_status, v_actor, p_reason);

  -- Determine audit action
  v_audit_action := case p_new_status::text
    when 'escalated' then 'support.ticket.escalated'
    when 'resolved' then 'support.ticket.resolved'
    when 'reopened' then 'support.ticket.reopened'
    when 'closed' then 'support.ticket.closed'
    else 'support.ticket.responded'
  end;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    v_audit_action, v_actor, 'support_ticket', p_ticket_id,
    case p_new_status::text when 'escalated' then 'warning' else 'info' end,
    jsonb_build_object('from_status', v_ticket.status::text, 'to_status', p_new_status::text, 'reason', p_reason)
  );

  -- Outbox notifications
  -- Escalated → notify supervisors (manage_all permission holders)
  if p_new_status = 'escalated' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'support.ticket.escalated', 'support_ticket', p_ticket_id, u.id,
           jsonb_build_object('title', 'Ticket escalated', 'message', 'Ticket ' || v_ticket.reference || ' was escalated', 'ticket_id', p_ticket_id)
    from public.profiles u
    where public.has_permission(u.id, 'support.tickets.manage_all') and u.account_status = 'active';
  end if;

  -- Resolved → notify requester
  if p_new_status = 'resolved' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('support.ticket.resolved', 'support_ticket', p_ticket_id, v_ticket.requester_id,
            jsonb_build_object('title', 'Ticket resolved', 'message', 'Your ticket ' || v_ticket.reference || ' was resolved', 'ticket_id', p_ticket_id));
  end if;

  -- Closed → notify requester
  if p_new_status = 'closed' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('support.ticket.closed', 'support_ticket', p_ticket_id, v_ticket.requester_id,
            jsonb_build_object('title', 'Ticket closed', 'message', 'Your ticket ' || v_ticket.reference || ' was closed', 'ticket_id', p_ticket_id));
  end if;

  -- Reopened → notify assigned staff (or all support if unassigned)
  if p_new_status = 'reopened' then
    if v_ticket.assigned_to is not null then
      insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
      values ('support.ticket.reopened', 'support_ticket', p_ticket_id, v_ticket.assigned_to,
              jsonb_build_object('title', 'Ticket reopened', 'message', 'Ticket ' || v_ticket.reference || ' was reopened', 'ticket_id', p_ticket_id));
    else
      insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
      select 'support.ticket.reopened', 'support_ticket', p_ticket_id, u.id,
             jsonb_build_object('title', 'Ticket reopened', 'message', 'Ticket ' || v_ticket.reference || ' was reopened', 'ticket_id', p_ticket_id)
      from public.profiles u
      where public.has_permission(u.id, 'support.tickets.read') and u.account_status = 'active';
    end if;
  end if;
end;
$$;

grant execute on function public.change_ticket_status to authenticated;
revoke execute on function public.change_ticket_status from anon, public;
grant execute on function public.change_ticket_status to service_role;

-- ---------------------------------------------------------------------------
-- 17. RPC: register_ticket_attachment
-- ---------------------------------------------------------------------------
-- Records metadata for a file uploaded to the ticket-attachments bucket.
-- The actual upload happens via Supabase Storage directly (client-side
-- upload with the user's JWT, RLS enforces ownership). This RPC records
-- the metadata row so the ticket participant RLS can grant read access.
create or replace function public.register_ticket_attachment(
  p_ticket_id    uuid,
  p_storage_path text,
  p_file_name    text,
  p_content_type text,
  p_size_bytes   integer
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor      uuid;
  v_ticket     public.support_tickets;
  v_attach_id  uuid;
  v_is_staff   boolean;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Ticket not found'; end if;

  v_is_staff := public.has_permission(v_actor, 'support.tickets.read');

  -- Authorization: requester OR assigned staff OR support staff
  if v_ticket.requester_id <> v_actor
     and v_ticket.assigned_to <> v_actor
     and not v_is_staff
  then
    raise exception 'Not authorized to attach to this ticket';
  end if;

  -- Validate
  if p_storage_path is null or btrim(p_storage_path) = '' then raise exception 'Storage path required'; end if;
  if length(p_storage_path) > 500 then raise exception 'Storage path too long'; end if;
  if p_file_name is null or btrim(p_file_name) = '' then raise exception 'File name required'; end if;
  if length(p_file_name) > 255 then raise exception 'File name too long'; end if;
  if p_content_type is null or btrim(p_content_type) = '' then raise exception 'Content type required'; end if;
  if length(p_content_type) > 100 then raise exception 'Content type too long'; end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 10485760 then
    raise exception 'Invalid file size (max 10MB)';
  end if;

  -- Block executable/script content types
  if p_content_type in ('application/x-executable', 'application/x-msdownload', 'text/html', 'text/javascript', 'application/javascript')
     or p_content_type like 'application/x-%'
  then
    raise exception 'File type not allowed';
  end if;

  insert into public.ticket_attachments (ticket_id, uploaded_by, storage_path, file_name, content_type, size_bytes)
  values (p_ticket_id, v_actor, p_storage_path, p_file_name, p_content_type, p_size_bytes)
  returning id into v_attach_id;

  update public.support_tickets set updated_at = now() where id = p_ticket_id;

  -- Audit (no outbox for attachments — they're visible via the ticket)
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'support.ticket.responded', v_actor, 'support_ticket', p_ticket_id, 'info',
    jsonb_build_object('attachment_id', v_attach_id, 'file_name', p_file_name, 'action', 'attachment_added')
  );

  return v_attach_id;
end;
$$;

grant execute on function public.register_ticket_attachment to authenticated;
revoke execute on function public.register_ticket_attachment from anon, public;
grant execute on function public.register_ticket_attachment to service_role;

-- ===========================================================================
-- End of migration 0054
-- ===========================================================================
