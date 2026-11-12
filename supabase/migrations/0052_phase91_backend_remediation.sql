-- ===========================================================================
-- NetLodge — Migration 0052: Phase 9.1 backend remediation
-- ===========================================================================
-- Closes the high-severity Phase 9 backend defects identified in the Stage 1
-- independent audit (see .phase91-logs/STAGE-1-backend-audit.md):
--
--   DEFECT-2 [HIGH]: send_message produced no notification when the agent was
--                    the sender. Now notifies both non-sender participants.
--   DEFECT-3 [HIGH]: review_reports table had no INSERT path; no moderation
--                    RPCs existed. Adds:
--                      • report_review(p_review_id, p_reason)         — student
--                      • moderate_review(p_review_id, p_new_status,
--                                        p_reason)                    — admin
--                      • resolve_review_report(p_report_id, p_status,
--                                              p_resolution_note)     — admin
--                    Adds a new permission `student.reviews.report` mapped
--                    to the student role, and `admin.reviews.moderate` is
--                    already mapped to super_admin/operations_admin.
--
-- Design constraints:
--   • Never weakens an existing RLS policy.
--   • Never edits an applied migration.
--   • All new RPCs are SECURITY DEFINER with `set search_path = public, auth`.
--   • Sender identity is always derived from self_profile_id() (auth.uid()).
--   • Moderation RPCs preserve original review content (title/body/rating
--     are NEVER mutated); only `status` is changed.
--   • Every moderation action emits an `audit_logs` row with the moderator's
--     profile id, the new status, and the reason — no silent moderation.
--   • Outbox events continue to use the existing `notification_outbox` table.
--
-- TEST only. PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. New permission: students may report reviews
-- ---------------------------------------------------------------------------
insert into public.permissions (code, description, category)
values ('student.reviews.report', 'Report a published review for moderation', 'student')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'student' and p.code = 'student.reviews.report'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. DEFECT-2 fix: send_message now notifies non-sender participants
-- ---------------------------------------------------------------------------
-- Re-implements send_message to:
--   • preserve all existing authorization (participant check, body validation,
--     row lock, audit log);
--   • when the agent is the sender, notify BOTH the student and the landlord
--     of that conversation;
--   • when the landlord is the sender and an agent is assigned to the
--     conversation's property, ALSO notify the agent (if active assignment);
--   • when the student is the sender and an agent is assigned, ALSO notify
--     the agent.
-- This is additive: existing notifications to the direct counterpart are
-- unchanged; only the missing agent-path notifications are added.
-- ---------------------------------------------------------------------------
create or replace function public.send_message(
  p_conversation_id uuid,
  p_body text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor         uuid;
  v_conversation  public.conversations;
  v_message_id    uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Message body required'; end if;
  if length(p_body) > 5000 then raise exception 'Message too long (max 5000 chars)'; end if;

  select * into v_conversation from public.conversations where id = p_conversation_id for update;
  if not found then raise exception 'Conversation not found'; end if;

  -- Verify sender is a participant (same authorization as before).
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

  update public.conversations set updated_at = now() where id = p_conversation_id;

  -- Outbox: notify every OTHER participant who is permitted to see this
  -- conversation. The student and the landlord are always notified if they
  -- are not the sender; the agent is notified only if they have an active
  -- assignment on the property at send time (so expired/revoked assignments
  -- receive nothing).
  if v_conversation.student_id is not null and v_conversation.student_id <> v_actor then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('message.sent', 'conversation', p_conversation_id, v_conversation.student_id,
            jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  end if;

  if v_conversation.landlord_id is not null and v_conversation.landlord_id <> v_actor then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('message.sent', 'conversation', p_conversation_id, v_conversation.landlord_id,
            jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  end if;

  if v_conversation.agent_id is not null
     and v_conversation.agent_id <> v_actor
     and public.has_active_assignment(v_conversation.agent_id, v_conversation.property_id)
  then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('message.sent', 'conversation', p_conversation_id, v_conversation.agent_id,
            jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  end if;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('message.sent', v_actor, 'message', v_message_id, 'info');

  return v_message_id;
end;
$$;

-- Permissions on send_message are unchanged (already granted to authenticated +
-- service_role; revoked from anon, public in 0050). Re-grant to be safe across
-- the CREATE OR REPLACE cycle (grant survives, but defensive).
grant execute on function public.send_message(uuid, text) to authenticated;
revoke execute on function public.send_message(uuid, text) from anon, public;
grant execute on function public.send_message(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. DEFECT-3 fix: report_review
-- ---------------------------------------------------------------------------
-- Allows any authenticated, active student to file a report against a review
-- that is currently published. One pending report per (student, review) pair
-- is enforced via a partial unique index (added below) to prevent
-- report-flooding while still letting multiple distinct students report the
-- same review.
-- ---------------------------------------------------------------------------
create or replace function public.report_review(
  p_review_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor      uuid;
  v_review     public.reviews;
  v_report_id  uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'student.reviews.report') then
    raise exception 'Not authorized to report reviews';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason required'; end if;
  if length(p_reason) > 2000 then raise exception 'Reason too long (max 2000 chars)'; end if;

  select * into v_review from public.reviews where id = p_review_id;
  if not found then raise exception 'Review not found'; end if;
  -- Only published reviews can be reported. Hidden/removed reviews are
  -- already outside the public surface; reporting them is meaningless.
  if v_review.status <> 'published' then
    raise exception 'Only published reviews can be reported';
  end if;
  -- A student cannot report their own review.
  if v_review.student_id = v_actor then
    raise exception 'Cannot report your own review';
  end if;

  insert into public.review_reports (review_id, reporter_id, reason, status)
  values (p_review_id, v_actor, p_reason, 'pending')
  returning id into v_report_id;

  -- Notify moderators (one outbox event per moderator with the permission).
  -- The worker fans these out individually. Recipient list is bounded by the
  -- set of users currently holding admin.reviews.moderate.
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  select 'review.reported', 'review_report', v_report_id, u.id,
         jsonb_build_object(
           'title', 'Review reported',
           'message', 'A review was reported and needs moderation.',
           'report_id', v_report_id,
           'review_id', p_review_id
         )
  from public.profiles u
  where public.has_permission(u.id, 'admin.reviews.moderate')
    and u.account_status = 'active';

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('review.reported', v_actor, 'review_report', v_report_id, 'info');

  return v_report_id;
end;
$$;

grant execute on function public.report_review(uuid, text) to authenticated;
revoke execute on function public.report_review(uuid, text) from anon, public;
grant execute on function public.report_review(uuid, text) to service_role;

-- One pending report per (reporter, review). Allows a student to report the
-- same review only once while the report is in pending state. Once a report
-- is actioned/dismissed, the partial index no longer covers it, so a fresh
-- report on the same review by the same student is permitted only if a NEW
-- policy violation occurs after the previous resolution. This balances
-- abuse-resistance with the right to escalate.
create unique index if not exists review_reports_pending_unique
  on public.review_reports (reporter_id, review_id)
  where status = 'pending';

-- ---------------------------------------------------------------------------
-- 4. DEFECT-3 fix: moderate_review
-- ---------------------------------------------------------------------------
-- Moderator-only RPC to change a review's status. Allowed transitions:
--   published → hidden | removed   (suppress for valid policy violation)
--   hidden    → published          (reinstate after appeal / mistake)
--   removed   → published          (reinstate after appeal / mistake)
-- The original review's title/body/rating/student_id are NEVER mutated.
-- Records the moderator's identity, the previous status, the new status and
-- a mandatory reason in audit_logs.
-- ---------------------------------------------------------------------------
create or replace function public.moderate_review(
  p_review_id   uuid,
  p_new_status  public.review_status,
  p_reason      text
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor        uuid;
  v_review       public.reviews;
  v_prev_status  public.review_status;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'admin.reviews.moderate') then
    raise exception 'Not authorized to moderate reviews';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Moderation reason required';
  end if;
  if length(p_reason) > 2000 then
    raise exception 'Reason too long (max 2000 chars)';
  end if;
  if p_new_status not in ('published','hidden','removed') then
    raise exception 'Invalid target status for moderation';
  end if;

  select * into v_review from public.reviews where id = p_review_id for update;
  if not found then raise exception 'Review not found'; end if;

  v_prev_status := v_review.status;
  if v_prev_status = p_new_status then
    raise exception 'Review already in requested status';
  end if;
  -- 'draft' is an internal-only status (reviews are submitted as 'published'
  -- by submit_review); moderation cannot transition into or out of 'draft'.
  if v_prev_status = 'draft' or p_new_status = 'draft' then
    raise exception 'Cannot moderate into or out of draft status';
  end if;

  -- Moderators cannot use this RPC to suppress their own reviews (defense in
  -- depth; moderators are admins, not students, so this should never fire).
  if v_review.student_id = v_actor then
    raise exception 'Cannot moderate your own review';
  end if;

  update public.reviews
  set status = p_new_status,
      updated_at = now()
  where id = p_review_id;

  -- Audit: record moderator, prior + new status, reason. NEVER mutate the
  -- original review content.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, details)
  values (
    'review.moderated', v_actor, 'review', p_review_id, 'notice',
    jsonb_build_object(
      'previous_status', v_prev_status::text,
      'new_status', p_new_status::text,
      'reason', p_reason
    )
  );

  -- Notify the review's student of the moderation decision (without leaking
  -- moderator identity into the in-app payload).
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  values ('review.moderated', 'review', p_review_id, v_review.student_id,
          jsonb_build_object(
            'title', 'Review update',
            'message', case p_new_status::text
              when 'hidden'  then 'Your review was hidden by moderation.'
              when 'removed' then 'Your review was removed by moderation.'
              when 'published' then 'Your review was reinstated.'
            end,
            'review_id', p_review_id,
            'new_status', p_new_status::text
          ));
end;
$$;

grant execute on function public.moderate_review(uuid, public.review_status, text) to authenticated;
revoke execute on function public.moderate_review(uuid, public.review_status, text) from anon, public;
grant execute on function public.moderate_review(uuid, public.review_status, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. DEFECT-3 fix: resolve_review_report
-- ---------------------------------------------------------------------------
-- Marks a report as reviewed / dismissed / actioned by a moderator. Records
-- the moderator identity and an optional resolution note. Does NOT mutate
-- the underlying review (use moderate_review separately to change status).
-- ---------------------------------------------------------------------------
create or replace function public.resolve_review_report(
  p_report_id        uuid,
  p_status           public.review_report_status,
  p_resolution_note  text default null
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_report  public.review_reports;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'admin.reviews.moderate') then
    raise exception 'Not authorized to resolve reports';
  end if;
  if p_status not in ('reviewed','dismissed','actioned') then
    raise exception 'Invalid report resolution status';
  end if;
  if p_resolution_note is not null and length(p_resolution_note) > 2000 then
    raise exception 'Resolution note too long (max 2000 chars)';
  end if;

  select * into v_report from public.review_reports where id = p_report_id for update;
  if not found then raise exception 'Report not found'; end if;
  if v_report.status <> 'pending' then
    raise exception 'Report already resolved';
  end if;

  update public.review_reports
  set status = p_status,
      reviewed_by = v_actor,
      reviewed_at = now(),
      resolution_note = p_resolution_note
  where id = p_report_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, details)
  values (
    'review.moderated', v_actor, 'review_report', p_report_id, 'info',
    jsonb_build_object(
      'action', 'report_resolved',
      'new_status', p_status::text,
      'resolution_note', p_resolution_note
    )
  );
end;
$$;

grant execute on function public.resolve_review_report(uuid, public.review_report_status, text) to authenticated;
revoke execute on function public.resolve_review_report(uuid, public.review_report_status, text) from anon, public;
grant execute on function public.resolve_review_report(uuid, public.review_report_status, text) to service_role;

-- ===========================================================================
-- End of migration 0052
-- ===========================================================================
