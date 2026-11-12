-- ===========================================================================
-- NetLodge — Migration 0056: Phase 11 fix — severity cast in change_ticket_status
-- ===========================================================================
-- The change_ticket_status RPC (migration 0054) uses a CASE expression to
-- determine the audit severity:
--   case p_new_status::text when 'escalated' then 'warning' else 'info' end
-- PostgreSQL infers the CASE result as `text`, but the `audit_logs.severity`
-- column is `audit_severity` enum. Unlike literal strings (which PostgreSQL
-- auto-casts in INSERT VALUES), CASE results require an explicit cast.
-- This caused every status-change RPC call to fail with:
--   "column severity is of type audit_severity but expression is of type text"
--
-- Fix: replace the function with a version that casts the CASE result to
-- audit_severity explicitly. The authorization logic, transition rules,
-- and notification behavior are unchanged.
--
-- No applied migration is edited. No RLS policy is weakened.
-- TEST only. PROD is not touched.
-- ===========================================================================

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
  if v_ticket.requester_id = v_actor and not v_is_staff then
    if p_new_status <> 'reopened' then
      raise exception 'Requesters can only reopen tickets';
    end if;
    if v_ticket.status not in ('resolved', 'closed') then
      raise exception 'Can only reopen resolved or closed tickets';
    end if;
  else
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
        if v_ticket.status not in ('resolved', 'closed') then
          raise exception 'Can only reopen resolved or closed tickets';
        end if;
      else
        if not public.has_permission(v_actor, 'support.tickets.assign') then
          raise exception 'Not authorized to change ticket status';
        end if;
    end case;
  end if;

  if v_ticket.status = p_new_status then
    raise exception 'Ticket already in requested status';
  end if;

  if p_reason is not null and length(p_reason) > 2000 then
    raise exception 'Reason too long (max 2000 chars)';
  end if;

  update public.support_tickets
  set status = p_new_status,
      resolved_at = case when p_new_status = 'resolved' then now() else resolved_at end,
      closed_at = case when p_new_status = 'closed' then now() else closed_at end,
      resolution_note = case when p_new_status in ('resolved','closed') then coalesce(p_reason, resolution_note) else resolution_note end,
      escalated_by = case when p_new_status = 'escalated' then v_actor else escalated_by end,
      updated_at = now()
  where id = p_ticket_id;

  insert into public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
  values (p_ticket_id, v_ticket.status, p_new_status, v_actor, p_reason);

  v_audit_action := case p_new_status::text
    when 'escalated' then 'support.ticket.escalated'
    when 'resolved' then 'support.ticket.resolved'
    when 'reopened' then 'support.ticket.reopened'
    when 'closed' then 'support.ticket.closed'
    else 'support.ticket.responded'
  end;

  -- Audit — CRITICAL FIX: cast the CASE result to audit_severity explicitly.
  -- Without this cast, PostgreSQL treats the CASE result as text and the
  -- INSERT fails with "column severity is of type audit_severity but
  -- expression is of type text".
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    v_audit_action, v_actor, 'support_ticket', p_ticket_id,
    (case p_new_status::text when 'escalated' then 'warning' else 'info' end)::public.audit_severity,
    jsonb_build_object('from_status', v_ticket.status::text, 'to_status', p_new_status::text, 'reason', p_reason)
  );

  -- Outbox notifications
  if p_new_status = 'escalated' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'support.ticket.escalated', 'support_ticket', p_ticket_id, u.id,
           jsonb_build_object('title', 'Ticket escalated', 'message', 'Ticket ' || v_ticket.reference || ' was escalated', 'ticket_id', p_ticket_id)
    from public.profiles u
    where public.has_permission(u.id, 'support.tickets.manage_all') and u.account_status = 'active';
  end if;

  if p_new_status = 'resolved' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('support.ticket.resolved', 'support_ticket', p_ticket_id, v_ticket.requester_id,
            jsonb_build_object('title', 'Ticket resolved', 'message', 'Your ticket ' || v_ticket.reference || ' was resolved', 'ticket_id', p_ticket_id));
  end if;

  if p_new_status = 'closed' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('support.ticket.closed', 'support_ticket', p_ticket_id, v_ticket.requester_id,
            jsonb_build_object('title', 'Ticket closed', 'message', 'Your ticket ' || v_ticket.reference || ' was closed', 'ticket_id', p_ticket_id));
  end if;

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

grant execute on function public.change_ticket_status(uuid, public.ticket_status, text) to authenticated;
revoke execute on function public.change_ticket_status(uuid, public.ticket_status, text) from anon, public;
grant execute on function public.change_ticket_status(uuid, public.ticket_status, text) to service_role;

-- ===========================================================================
-- End of migration 0056
-- ===========================================================================
