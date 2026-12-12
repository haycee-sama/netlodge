-- Run after migrations 20261212074500, 20261212110000 and 20261212120000.
-- Structural regression assertions only; this script creates no persistent data.
begin;

do $$
declare
  v_function text;
  v_rls boolean;
  v_default text;
  v_count integer;
begin
  if to_regclass('public.notification_delivery_logs') is null then
    raise exception 'notification_delivery_logs is missing';
  end if;
  if to_regclass('public.notifications_outbox_event_id_uidx') is null then
    raise exception 'in-app outbox idempotency index is missing';
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.notification_delivery_logs'::regclass
       and conname = 'notification_delivery_logs_event_channel_key'
  ) then
    raise exception 'per-channel event idempotency constraint is missing';
  end if;

  select c.relrowsecurity into v_rls
    from pg_class c where c.oid = 'public.notification_delivery_logs'::regclass;
  if not coalesce(v_rls, false) then
    raise exception 'notification_delivery_logs must have RLS enabled';
  end if;

  if has_table_privilege('anon', 'public.notification_delivery_logs', 'SELECT')
     or has_table_privilege('authenticated', 'public.notification_delivery_logs', 'SELECT') then
    raise exception 'notification_delivery_logs must not be readable by anon/authenticated';
  end if;
  if has_function_privilege('anon', 'public.claim_notification_delivery_logs(integer,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.claim_notification_delivery_logs(integer,integer)', 'EXECUTE') then
    raise exception 'channel claim RPC must be service-role only';
  end if;

  select pg_get_functiondef('public.claim_notification_delivery_logs(integer,integer)'::regprocedure)
    into v_function;
  if position('skip locked' in lower(v_function)) = 0 then
    raise exception 'channel claims must use FOR UPDATE SKIP LOCKED';
  end if;
  if position('next_retry_at is not null' in lower(v_function)) = 0 then
    raise exception 'terminal/unknown outcomes must not be retried automatically';
  end if;
  if position('provider_outcome_unknown' in lower(v_function)) = 0 then
    raise exception 'expired SMS leases must be marked outcome-unknown';
  end if;

  select column_default into v_default
    from information_schema.columns
   where table_schema = 'public' and table_name = 'notification_preferences'
     and column_name = 'sms_enabled';
  if v_default is distinct from 'false' then
    raise exception 'SMS must default to opt-out (found default: %)', v_default;
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'notification_preferences'
       and column_name = 'sms_consent_at'
  ) then
    raise exception 'explicit SMS consent timestamp is missing';
  end if;

  select count(*) into v_count
    from pg_trigger
   where not tgisinternal
     and tgname in (
       'bookings_notification_lifecycle',
       'payment_attempts_notification_failure',
       'refunds_notification_lifecycle',
       'payout_requests_notification_lifecycle',
       'verification_cases_notification_decision',
       'verification_case_assignment_notifications',
       'property_agent_assignment_notifications',
       'student_agent_message_notification',
       'property_inspections_notification_lifecycle',
       'maintenance_requests_notification_lifecycle',
       'maintenance_assignments_notification_lifecycle',
       'tenant_complaints_notification_lifecycle',
       'tenant_complaint_updates_notification',
       'property_team_tasks_notification_lifecycle',
       'property_team_task_updates_notification',
       'maintenance_work_updates_notification'
     );
  if v_count <> 16 then
    raise exception 'expected 16 business notification triggers, found %', v_count;
  end if;
end;
$$;

rollback;
