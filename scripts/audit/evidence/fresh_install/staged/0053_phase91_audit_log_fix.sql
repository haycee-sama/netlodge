-- ===========================================================================
-- NetLodge — Migration 0053: Phase 9.1 RPC audit-log column fix
-- ===========================================================================
-- Two bugs were introduced in migration 0052's moderate_review and
-- resolve_review_report RPCs:
--
--   BUG-A: Both RPCs inserted into a non-existent `details` column on
--          `audit_logs`. The actual schema is:
--            id, actor_user_id, action, resource_type, resource_id,
--            previous_value, new_value, severity, ip_address, user_agent,
--            correlation_id, created_at
--          There is no `details` column. The correct column for structured
--          detail payload is `new_value` (jsonb).
--
--   BUG-B: moderate_review used severity='notice' which is not in the
--          audit_severity enum (info|warning|critical). The valid value
--          for a moderation decision is 'info' (informational audit
--          record; not a warning or critical security event).
--
-- This migration replaces both functions with corrected definitions. The
-- authorization logic, status transition rules, mandatory reason, and
-- immutability of original review content are unchanged from 0052.
--
-- No RLS policy is touched. No existing migration source file is edited.
-- TEST only. PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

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
  if v_prev_status = 'draft' or p_new_status = 'draft' then
    raise exception 'Cannot moderate into or out of draft status';
  end if;
  if v_review.student_id = v_actor then
    raise exception 'Cannot moderate your own review';
  end if;

  update public.reviews
  set status = p_new_status,
      updated_at = now()
  where id = p_review_id;

  -- Audit: record moderator, prior + new status, reason. Use new_value
  -- (jsonb) for the structured payload. Severity MUST be one of
  -- info|warning|critical — 'info' is correct for a moderation decision.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'review.moderated', v_actor, 'review', p_review_id, 'info',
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

  -- Audit: use new_value (jsonb) for structured payload. Severity 'info'.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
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
-- End of migration 0053
-- ===========================================================================
