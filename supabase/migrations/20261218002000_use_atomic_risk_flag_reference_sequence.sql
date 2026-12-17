-- Use a database sequence for risk references.
-- A transaction advisory lock plus MAX(reference)+1 still produced an
-- intermittent unique violation under concurrent HTTP requests. nextval()
-- is atomic across database sessions and keeps the existing public format.

create sequence public.risk_flag_reference_seq
  as bigint
  start with 1
  increment by 1
  minvalue 1
  no maxvalue
  cache 1;

select setval(
  'public.risk_flag_reference_seq'::regclass,
  coalesce((
    select max(substring(reference from 9)::bigint)
    from public.risk_flags
    where reference ~ '^NL-RISK-[0-9]+$'
  ), 0) + 1,
  false
);

revoke all on sequence public.risk_flag_reference_seq from public, anon, authenticated;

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
set search_path = pg_catalog, public, auth
as $$
declare
  v_actor      uuid;
  v_flag_id    uuid;
  v_reference  text;
  v_seq        bigint;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active' using errcode = '42501';
  end if;
  if not public.has_permission(v_actor, 'risk.flags.read') then
    raise exception 'Not authorized to create risk flags' using errcode = '42501';
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'Title required' using errcode = '22023';
  end if;
  if length(p_title) > 200 then
    raise exception 'Title too long (max 200 chars)' using errcode = '22023';
  end if;
  if p_description is null or btrim(p_description) = '' then
    raise exception 'Description required' using errcode = '22023';
  end if;
  if length(p_description) > 5000 then
    raise exception 'Description too long (max 5000 chars)' using errcode = '22023';
  end if;
  if p_subject_type not in ('booking','payment','payout','user','property','support_ticket') then
    raise exception 'Invalid subject_type' using errcode = '22023';
  end if;

  -- nextval() is atomic and cannot allocate the same reference concurrently.
  v_seq := nextval('public.risk_flag_reference_seq'::regclass);
  v_reference := 'NL-RISK-' || lpad(v_seq::text, 6, '0');

  insert into public.risk_flags (
    reference, category, severity, status, title, description,
    subject_type, subject_id, raised_by, evidence
  )
  values (
    v_reference, p_category, p_severity, 'open', p_title, p_description,
    p_subject_type, p_subject_id, v_actor, coalesce(p_evidence, '{}'::jsonb)
  )
  returning id into v_flag_id;

  insert into public.risk_status_history (flag_id, from_status, to_status, changed_by, reason)
  values (v_flag_id, null, 'open'::public.risk_flag_status, v_actor, 'Flag created');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'risk.flag.created', v_actor, 'risk_flag', v_flag_id,
    (case p_severity::text when 'critical' then 'critical' when 'high' then 'warning' else 'info' end)::public.audit_severity,
    jsonb_build_object('reference', v_reference, 'category', p_category::text,
      'severity', p_severity::text, 'subject_type', p_subject_type)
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
    where public.has_permission(u.id, 'risk.flags.manage_all')
      and u.account_status = 'active';
  end if;

  return v_flag_id;
end;
$$;

revoke execute on function public.create_risk_flag(
  public.risk_flag_category, public.risk_severity, text, text, text, uuid, jsonb
) from public, anon;
grant execute on function public.create_risk_flag(
  public.risk_flag_category, public.risk_severity, text, text, text, uuid, jsonb
) to authenticated, service_role;

do $$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.create_risk_flag(public.risk_flag_category,public.risk_severity,text,text,text,uuid,jsonb)'::regprocedure)
    into v_definition;
  if position('risk_flag_reference_seq' in v_definition) = 0
     or position('nextval' in v_definition) = 0
     or position('max(seq)' in lower(v_definition)) > 0 then
    raise exception 'create_risk_flag must allocate references using the atomic sequence';
  end if;
  if has_function_privilege('anon',
       'public.create_risk_flag(public.risk_flag_category,public.risk_severity,text,text,text,uuid,jsonb)'::regprocedure,
       'EXECUTE')
     or not has_function_privilege('authenticated',
       'public.create_risk_flag(public.risk_flag_category,public.risk_severity,text,text,text,uuid,jsonb)'::regprocedure,
       'EXECUTE') then
    raise exception 'create_risk_flag execute grants are not restricted to authenticated callers';
  end if;
end;
$$;
