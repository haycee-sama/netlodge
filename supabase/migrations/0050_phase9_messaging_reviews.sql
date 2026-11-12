-- ===========================================================================
-- NetLodge — Migration 0050: Phase 9 Messaging, Reviews & Notification Worker
-- ===========================================================================
-- Introduces:
--   1. Conversations + messages (student ↔ landlord/agent)
--   2. Property reviews (eligibility tied to completed bookings)
--   3. Review responses (landlord)
--   4. Review reports (moderation)
--   5. New permissions for messaging and reviews
--
-- Reuses existing:
--   - notification_outbox (for message/review notifications)
--   - notifications table
--   - notification_preferences
--   - RLS patterns from earlier phases
--   - SECURITY DEFINER conventions
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
create type public.conversation_type as enum ('student_landlord', 'student_agent');
create type public.message_status as enum ('sent', 'delivered', 'read');
create type public.review_status as enum ('draft', 'published', 'hidden', 'removed');
create type public.review_report_status as enum ('pending', 'reviewed', 'dismissed', 'actioned');

-- ---------------------------------------------------------------------------
-- 2. Conversations
-- ---------------------------------------------------------------------------
create table public.conversations (
  id              uuid primary key default gen_random_uuid(),
  type            public.conversation_type not null,
  property_id     uuid not null references public.properties(id) on delete cascade,
  booking_id      uuid references public.bookings(id) on delete set null,
  student_id      uuid not null references public.profiles(id) on delete cascade,
  landlord_id     uuid references public.profiles(id) on delete cascade,
  agent_id        uuid references public.profiles(id) on delete cascade,
  subject         text not null default 'Property inquiry',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index conversations_property_idx on public.conversations (property_id);
create index conversations_student_idx on public.conversations (student_id);
create index conversations_landlord_idx on public.conversations (landlord_id) where landlord_id is not null;
create index conversations_agent_idx on public.conversations (agent_id) where agent_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Messages
-- ---------------------------------------------------------------------------
create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid not null references public.profiles(id) on delete cascade,
  body            text not null,
  status          public.message_status not null default 'sent',
  created_at      timestamptz not null default now()
);

create index messages_conversation_idx on public.messages (conversation_id, created_at desc);
create index messages_sender_idx on public.messages (sender_id);

-- Read state tracking
create table public.conversation_read_state (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  last_read_at    timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- ---------------------------------------------------------------------------
-- 4. Reviews
-- ---------------------------------------------------------------------------
create table public.reviews (
  id              uuid primary key default gen_random_uuid(),
  property_id     uuid not null references public.properties(id) on delete cascade,
  booking_id      uuid not null references public.bookings(id) on delete restrict,
  student_id      uuid not null references public.profiles(id) on delete cascade,
  rating          integer not null check (rating >= 1 and rating <= 5),
  title           text,
  body            text,
  status          public.review_status not null default 'published',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- One review per booking
  unique (booking_id)
);

create index reviews_property_idx on public.reviews (property_id) where status = 'published';
create index reviews_student_idx on public.reviews (student_id);

-- Review responses (landlord)
create table public.review_responses (
  id              uuid primary key default gen_random_uuid(),
  review_id       uuid not null unique references public.reviews(id) on delete cascade,
  responder_id    uuid not null references public.profiles(id) on delete cascade,
  body            text not null,
  created_at      timestamptz not null default now()
);

create index review_responses_review_idx on public.review_responses (review_id);

-- Review reports (moderation)
create table public.review_reports (
  id              uuid primary key default gen_random_uuid(),
  review_id       uuid not null references public.reviews(id) on delete cascade,
  reporter_id     uuid not null references public.profiles(id) on delete cascade,
  reason          text not null,
  status          public.review_report_status not null default 'pending',
  reviewed_by     uuid references public.profiles(id) on delete set null,
  reviewed_at     timestamptz,
  resolution_note text,
  created_at      timestamptz not null default now()
);

create index review_reports_review_idx on public.review_reports (review_id);
create index review_reports_status_idx on public.review_reports (status) where status = 'pending';

-- ---------------------------------------------------------------------------
-- 5. New audit event types
-- ---------------------------------------------------------------------------
alter type public.audit_event_type add value if not exists 'message.sent';
alter type public.audit_event_type add value if not exists 'review.submitted';
alter type public.audit_event_type add value if not exists 'review.responded';
alter type public.audit_event_type add value if not exists 'review.reported';
alter type public.audit_event_type add value if not exists 'review.moderated';

-- ---------------------------------------------------------------------------
-- 6. New permissions
-- ---------------------------------------------------------------------------
insert into public.permissions (code, description, category)
values
  ('student.messaging.send',       'Send messages in authorized conversations', 'student'),
  ('student.messaging.read',       'Read own conversations', 'student'),
  ('landlord.messaging.send',      'Send messages for owned properties', 'landlord'),
  ('landlord.messaging.read',      'Read conversations for owned properties', 'landlord'),
  ('agent.messaging.send',         'Send messages for assigned properties', 'agent'),
  ('agent.messaging.read',         'Read conversations for assigned properties', 'agent'),
  ('student.reviews.submit',       'Submit reviews for completed bookings', 'student'),
  ('student.reviews.read',         'Read published reviews', 'student'),
  ('landlord.reviews.respond',     'Respond to reviews on owned properties', 'landlord'),
  ('admin.reviews.moderate',       'Moderate reviews', 'admin')
on conflict do nothing;

-- Map to roles
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (r.name = 'student' and p.code in ('student.messaging.send', 'student.messaging.read', 'student.reviews.submit', 'student.reviews.read'))
  or (r.name = 'landlord' and p.code in ('landlord.messaging.send', 'landlord.messaging.read', 'landlord.reviews.respond'))
  or (r.name = 'agent' and p.code in ('agent.messaging.send', 'agent.messaging.read'))
  or (r.name = 'super_admin' and p.code in ('admin.reviews.moderate'))
  or (r.name = 'operations_admin' and p.code in ('admin.reviews.moderate'))
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 7. Grants
-- ---------------------------------------------------------------------------
grant select on
  public.conversations, public.messages, public.conversation_read_state,
  public.reviews, public.review_responses, public.review_reports
  to authenticated;

revoke all on
  public.conversations, public.messages, public.conversation_read_state,
  public.reviews, public.review_responses, public.review_reports
  from anon, public;

grant all on
  public.conversations, public.messages, public.conversation_read_state,
  public.reviews, public.review_responses, public.review_reports
  to service_role;

-- ---------------------------------------------------------------------------
-- 8. RLS
-- ---------------------------------------------------------------------------
alter table public.conversations          enable row level security;
alter table public.messages               enable row level security;
alter table public.conversation_read_state enable row level security;
alter table public.reviews                enable row level security;
alter table public.review_responses       enable row level security;
alter table public.review_reports         enable row level security;

-- Conversations: student sees own; landlord/agent see for owned/assigned properties
create policy conversations_select_participant on public.conversations
  for select to authenticated
  using (
    student_id = public.self_profile_id()
    or landlord_id = public.self_profile_id()
    or (agent_id = public.self_profile_id()
        and public.has_active_assignment(public.self_profile_id(), property_id))
    or public.owns_property(public.self_profile_id(), property_id)
    or public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
  );

-- Messages: participant of the conversation
create policy messages_select_participant on public.messages
  for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id
      and (
        c.student_id = public.self_profile_id()
        or c.landlord_id = public.self_profile_id()
        or (c.agent_id = public.self_profile_id()
            and public.has_active_assignment(public.self_profile_id(), c.property_id))
        or public.owns_property(public.self_profile_id(), c.property_id)
      )
    )
  );

-- Read state: own only
create policy read_state_select_own on public.conversation_read_state
  for select to authenticated
  using (user_id = public.self_profile_id());

-- Reviews: published visible to all authenticated; own reviews visible; admin sees all
create policy reviews_select_published_or_own on public.reviews
  for select to authenticated
  using (
    status = 'published'
    or student_id = public.self_profile_id()
    or public.owns_property(public.self_profile_id(), property_id)
    or public.has_permission(public.self_profile_id(), 'admin.reviews.moderate')
  );

-- Review responses: visible if review is visible
create policy review_responses_select_inherit on public.review_responses
  for select to authenticated
  using (
    exists (
      select 1 from public.reviews r
      where r.id = review_responses.review_id
      and (
        r.status = 'published'
        or r.student_id = public.self_profile_id()
        or public.owns_property(public.self_profile_id(), r.property_id)
        or public.has_permission(public.self_profile_id(), 'admin.reviews.moderate')
      )
    )
  );

-- Review reports: admin only
create policy review_reports_select_admin on public.review_reports
  for select to authenticated
  using (public.has_permission(public.self_profile_id(), 'admin.reviews.moderate'));

-- No INSERT/UPDATE/DELETE policies for authenticated — writes via RPCs.

-- ---------------------------------------------------------------------------
-- 9. RPCs — Messaging
-- ---------------------------------------------------------------------------

-- Create or get conversation between student and landlord for a property
create or replace function public.create_conversation(
  p_property_id uuid,
  p_subject text default 'Property inquiry'
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor     uuid;
  v_property  public.properties;
  v_landlord  uuid;
  v_existing  uuid;
  v_agent     uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_property from public.properties where id = p_property_id;
  if not found then raise exception 'Property not found'; end if;

  -- Find primary owner
  select landlord_user_id into v_landlord
  from public.property_ownerships
  where property_id = p_property_id and is_primary_owner = true
  limit 1;
  if v_landlord is null then raise exception 'No primary owner for property'; end if;

  -- Check for existing conversation between this student and landlord for this property
  select id into v_existing
  from public.conversations
  where student_id = v_actor
    and property_id = p_property_id
    and landlord_id = v_landlord
    and agent_id is null
  limit 1;
  if v_existing is not null then return v_existing; end if;

  insert into public.conversations (type, property_id, student_id, landlord_id, subject)
  values ('student_landlord', p_property_id, v_actor, v_landlord, p_subject)
  returning id into v_existing;

  return v_existing;
end;
$$;

grant execute on function public.create_conversation(uuid, text) to authenticated;
revoke execute on function public.create_conversation(uuid, text) from anon, public;
grant execute on function public.create_conversation(uuid, text) to service_role;

-- Send message
create or replace function public.send_message(
  p_conversation_id uuid,
  p_body text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_conversation public.conversations;
  v_message_id  uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Message body required'; end if;
  if length(p_body) > 5000 then raise exception 'Message too long (max 5000 chars)'; end if;

  select * into v_conversation from public.conversations where id = p_conversation_id for update;
  if not found then raise exception 'Conversation not found'; end if;

  -- Verify sender is a participant
  if v_conversation.student_id <> v_actor
     and v_conversation.landlord_id <> v_actor
     and not (v_conversation.agent_id = v_actor
              and public.has_active_assignment(v_actor, v_conversation.property_id))
     and not public.owns_property(v_actor, v_conversation.property_id)
  then
    raise exception 'Not authorized to send messages in this conversation';
  end if;

  insert into public.messages (conversation_id, sender_id, body)
  values (p_conversation_id, v_actor, p_body)
  returning id into v_message_id;

  -- Update conversation timestamp
  update public.conversations set updated_at = now() where id = p_conversation_id;

  -- Notification outbox for the other participant(s)
  if v_conversation.student_id = v_actor then
    -- Sender is student → notify landlord
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('message.sent', 'conversation', p_conversation_id, v_conversation.landlord_id,
            jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  elsif v_conversation.landlord_id = v_actor then
    -- Sender is landlord → notify student
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('message.sent', 'conversation', p_conversation_id, v_conversation.student_id,
            jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  end if;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('message.sent', v_actor, 'message', v_message_id, 'info');

  return v_message_id;
end;
$$;

grant execute on function public.send_message(uuid, text) to authenticated;
revoke execute on function public.send_message(uuid, text) from anon, public;
grant execute on function public.send_message(uuid, text) to service_role;

-- Mark conversation as read
create or replace function public.mark_conversation_read(
  p_conversation_id uuid
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;

  insert into public.conversation_read_state (conversation_id, user_id, last_read_at)
  values (p_conversation_id, v_actor, now())
  on conflict (conversation_id, user_id)
  do update set last_read_at = now();
end;
$$;

grant execute on function public.mark_conversation_read(uuid) to authenticated;
revoke execute on function public.mark_conversation_read(uuid) from anon, public;
grant execute on function public.mark_conversation_read(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 10. RPCs — Reviews
-- ---------------------------------------------------------------------------

-- Submit a review (eligibility: must have a completed/checked_out booking)
create or replace function public.submit_review(
  p_property_id uuid,
  p_booking_id uuid,
  p_rating integer,
  p_title text default null,
  p_body text default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor      uuid;
  v_booking    public.bookings;
  v_review_id  uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_rating < 1 or p_rating > 5 then raise exception 'Rating must be 1-5'; end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_booking.student_id <> v_actor then raise exception 'Not your booking'; end if;
  if v_booking.property_id <> p_property_id then raise exception 'Booking does not match property'; end if;
  -- Must be completed or checked_out to review
  if v_booking.status not in ('completed', 'checked_out') then
    raise exception 'Booking must be completed or checked out to review';
  end if;
  -- No duplicate
  if exists (select 1 from public.reviews where booking_id = p_booking_id) then
    raise exception 'Review already exists for this booking';
  end if;

  insert into public.reviews (property_id, booking_id, student_id, rating, title, body, status)
  values (p_property_id, p_booking_id, v_actor, p_rating, p_title, p_body, 'published')
  returning id into v_review_id;

  -- Notify landlord
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  select 'review.submitted', 'review', v_review_id, po.landlord_user_id,
         jsonb_build_object('title', 'New review', 'message', 'Your property received a new review.', 'review_id', v_review_id)
  from public.property_ownerships po
  where po.property_id = p_property_id and po.is_primary_owner = true;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('review.submitted', v_actor, 'review', v_review_id, 'info');

  return v_review_id;
end;
$$;

grant execute on function public.submit_review(uuid, uuid, integer, text, text) to authenticated;
revoke execute on function public.submit_review(uuid, uuid, integer, text, text) from anon, public;
grant execute on function public.submit_review(uuid, uuid, integer, text, text) to service_role;

-- Respond to a review (landlord only)
create or replace function public.respond_to_review(
  p_review_id uuid,
  p_body text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor      uuid;
  v_review     public.reviews;
  v_response_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Response body required'; end if;
  if length(p_body) > 5000 then raise exception 'Response too long'; end if;

  select * into v_review from public.reviews where id = p_review_id;
  if not found then raise exception 'Review not found'; end if;
  if not public.owns_property(v_actor, v_review.property_id) then
    raise exception 'Not authorized to respond to this review';
  end if;
  if exists (select 1 from public.review_responses where review_id = p_review_id) then
    raise exception 'Response already exists';
  end if;

  insert into public.review_responses (review_id, responder_id, body)
  values (p_review_id, v_actor, p_body)
  returning id into v_response_id;

  -- Notify student
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  values ('review.responded', 'review', p_review_id, v_review.student_id,
          jsonb_build_object('title', 'Review response', 'message', 'The landlord responded to your review.', 'review_id', p_review_id));

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('review.responded', v_actor, 'review', p_review_id, 'info');

  return v_response_id;
end;
$$;

grant execute on function public.respond_to_review(uuid, text) to authenticated;
revoke execute on function public.respond_to_review(uuid, text) from anon, public;
grant execute on function public.respond_to_review(uuid, text) to service_role;

-- ===========================================================================
-- End of migration 0050
-- ===========================================================================
