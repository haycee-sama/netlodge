-- ===========================================================================
-- NetLodge — Migration 0058: Phase 12 fix — severity cast in risk RPCs
-- ===========================================================================
-- Same bug as Phase 11 migration 0056: CASE expressions returning text need
-- explicit ::audit_severity cast for audit_logs.severity column.
-- Affects: create_risk_flag, change_risk_flag_status.
-- add_risk_note uses a literal 'info' which auto-casts fine.
-- ===========================================================================

create or replace function public.create_risk_flag(
  p_category      public.risk_flag_category,
  p_severity      public.risk_severity,
  p_title         text,
  p_description   text,
  p_subject_type  text,
  p_subject_id    uuid default null,
  p_evidence      jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor      uuid;
  v_flag_id    uuid;
  v_reference  text;
  v_seq        integer;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'risk.flags.read') then
    raise exception 'Not authorized to create risk flags';
  end if;
  if p_title is null or btrim(p_title) = '' then raise exception 'Title required'; end if;
  if length(p_title) > 200 then raise exception 'Title too long (max 200 chars)'; end if;
  if p_description is null or btrim(p_description) = '' then raise exception 'Description required'; end if;
  if length(p_description) > 5000 then raise exception 'Description too long (max 5000 chars)'; end if;
  if p_subject_type not in ('booking','payment','payout','user','property','support_ticket') then
    raise exception 'Invalid subject_type';
  end if;

  select coalesce(max(seq), 0) + 1 into v_seq
  from (
    select substring(reference from 9)::integer as seq
    from public.risk_flags
    where reference ~ '^NL-RISK-[0-9]+$'
  ) sub;
  v_reference := 'NL-RISK-' || lpad(v_seq::text, 6, '0');

  insert into public.risk_flags (
    reference, category, severity, status, title, description,
    subject_type, subject_id, raised_by, evidence
  )
  values (
    v_reference, p_category, p_severity, 'open', p_title, p_description,
    p_subject_type, p_subject_id, v_actor, p_evidence
  )
  returning id into v_flag_id;

  insert into public.risk_status_history (flag_id, from_status, to_status, changed_by, reason)
  values (v_flag_id, null, 'open'::public.risk_flag_status, v_actor, 'Flag created');

  -- Audit — CRITICAL FIX: cast CASE result to audit_severity explicitly.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'risk.flag.created', v_actor, 'risk_flag', v_flag_id,
    (case p_severity::text when 'critical' then 'critical' when 'high' then 'warning' else 'info' end)::public.audit_severity,
    jsonb_build_object('reference', v_reference, 'category', p_category::text, 'severity', p_severity::text, 'subject_type', p_subject_type)
  );

  if p_severity in ('high', 'critical') then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'risk.flag.created', 'risk_flag', v_flag_id, u.id,
           jsonb_build_object(
             'title', 'New risk flag: ' || p_severity,
             'message', 'Risk flag ' || v_reference || ' was created',
             'flag_id', v_flag_id,
             'reference', v_reference,
             'severity', p_severity::text
           )
    from public.profiles u
    where public.has_permission(u.id, 'risk.flags.manage_all') and u.account_status = 'active';
  end if;

  return v_flag_id;
end;
$$;

grant execute on function public.create_risk_flag to authenticated;
revoke execute on function public.create_risk_flag from anon, public;
grant execute on function public.create_risk_flag to service_role;

-- Fix change_risk_flag_status
create or replace function public.change_risk_flag_status(
  p_flag_id    uuid,
  p_new_status public.risk_flag_status,
  p_reason     text default null,
  p_assigned_to uuid default null
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_flag    public.risk_flags;
  v_audit_action text;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_flag from public.risk_flags where id = p_flag_id for update;
  if not found then raise exception 'Risk flag not found'; end if;

  if v_flag.assigned_to <> v_actor
     and not public.has_permission(v_actor, 'risk.flags.investigate')
     and not public.has_permission(v_actor, 'risk.flags.resolve')
  then
    raise exception 'Not authorized to change this flag';
  end if;

  case p_new_status::text
    when 'investigating' then
      if not public.has_permission(v_actor, 'risk.flags.investigate') then
        raise exception 'Not authorized to investigate flags';
      end if;
      if p_assigned_to is not null then
        update public.risk_flags set assigned_to = p_assigned_to, updated_at = now() where id = p_flag_id;
      end if;
    when 'escalated' then
      if not public.has_permission(v_actor, 'risk.flags.investigate') then
        raise exception 'Not authorized to escalate flags';
      end if;
    when 'resolved' then
      if not public.has_permission(v_actor, 'risk.flags.resolve') then
        raise exception 'Not authorized to resolve flags';
      end if;
      if p_reason is null or btrim(p_reason) = '' then
        raise exception 'Resolution reason required';
      end if;
    when 'dismissed' then
      if not public.has_permission(v_actor, 'risk.flags.resolve') then
        raise exception 'Not authorized to dismiss flags';
      end if;
      if p_reason is null or btrim(p_reason) = '' then
        raise exception 'Dismissal reason required';
      end if;
    else
      raise exception 'Invalid target status';
  end case;

  if v_flag.status = p_new_status then
    raise exception 'Flag already in requested status';
  end if;

  if p_reason is not null and length(p_reason) > 2000 then
    raise exception 'Reason too long (max 2000 chars)';
  end if;

  update public.risk_flags
  set status = p_new_status,
      resolved_at = case when p_new_status in ('resolved','dismissed') then now() else resolved_at end,
      resolved_by = case when p_new_status in ('resolved','dismissed') then v_actor else resolved_by end,
      resolution_note = case when p_new_status in ('resolved','dismissed') then coalesce(p_reason, resolution_note) else resolution_note end,
      updated_at = now()
  where id = p_flag_id;

  insert into public.risk_status_history (flag_id, from_status, to_status, changed_by, reason)
  values (p_flag_id, v_flag.status, p_new_status, v_actor, p_reason);

  v_audit_action := case p_new_status::text
    when 'escalated' then 'risk.flag.escalated'
    when 'resolved' then 'risk.flag.resolved'
    when 'dismissed' then 'risk.flag.dismissed'
    else 'risk.flag.investigated'
  end;

  -- Audit — CRITICAL FIX: cast CASE result to audit_severity explicitly.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    v_audit_action, v_actor, 'risk_flag', p_flag_id,
    (case p_new_status::text when 'escalated' then 'warning' else 'info' end)::public.audit_severity,
    jsonb_build_object('from_status', v_flag.status::text, 'to_status', p_new_status::text, 'reason', p_reason)
  );

  if p_new_status = 'escalated' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'risk.flag.escalated', 'risk_flag', p_flag_id, u.id,
           jsonb_build_object('title', 'Risk flag escalated', 'message', 'Risk flag ' || v_flag.reference || ' was escalated', 'flag_id', p_flag_id)
    from public.profiles u
    where public.has_permission(u.id, 'risk.flags.manage_all') and u.account_status = 'active';
  end if;
end;
$$;

grant execute on function public.change_risk_flag_status to authenticated;
revoke execute on function public.change_risk_flag_status from anon, public;
grant execute on function public.change_risk_flag_status to service_role;
