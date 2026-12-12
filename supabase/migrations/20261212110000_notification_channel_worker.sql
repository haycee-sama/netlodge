-- Durable per-channel notification delivery.
-- Safe to replay; not applied to any Supabase project by this commit.
begin;

alter table public.notification_delivery_logs
  add column if not exists lease_expires_at timestamptz,
  add column if not exists last_error_at timestamptz;

-- SMS requires explicit user opt-in; historical default-true rows are not
-- treated as consent until the user confirms the preference again.
alter table public.notification_preferences
  add column if not exists sms_consent_at timestamptz;
alter table public.notification_preferences
  alter column sms_enabled set default false;

-- Consolidate duplicate inbox rows created by the previous at-least-once worker.
-- Keep the oldest row and preserve its read state if any duplicate was read.
with ranked as (
  select id, user_id, data ->> 'outbox_event_id' as event_id,
         row_number() over (partition by user_id, data ->> 'outbox_event_id' order by created_at, id) as rn,
         bool_or(read_at is not null) over (partition by user_id, data ->> 'outbox_event_id') as any_read
    from public.notifications
   where data ? 'outbox_event_id'
)
update public.notifications n
   set read_at = coalesce(n.read_at, case when ranked.any_read then now() else null end)
  from ranked
 where n.id = ranked.id and ranked.rn = 1;

with ranked as (
  select id,
         row_number() over (partition by user_id, data ->> 'outbox_event_id' order by created_at, id) as rn
    from public.notifications
   where data ? 'outbox_event_id'
)
delete from public.notifications n
 using ranked
 where n.id = ranked.id and ranked.rn > 1;

create unique index if not exists notifications_outbox_event_id_uidx
  on public.notifications (user_id, ((data ->> 'outbox_event_id')))
  where data ? 'outbox_event_id';

create index if not exists notification_delivery_logs_claim_idx
  on public.notification_delivery_logs (status, next_retry_at, lease_expires_at, created_at)
  where status in ('pending', 'failed', 'processing');

create or replace function public.claim_notification_delivery_logs(
  p_limit integer default 25,
  p_lease_seconds integer default 90
)
returns table (
  id uuid,
  outbox_event_id uuid,
  recipient_id uuid,
  channel text,
  provider text,
  attempts integer,
  metadata jsonb
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_limit < 1 or p_limit > 100 then
    raise exception 'p_limit must be between 1 and 100';
  end if;
  if p_lease_seconds < 30 or p_lease_seconds > 600 then
    raise exception 'p_lease_seconds must be between 30 and 600';
  end if;

  -- A worker crash releases the lease. Retry only when the lease has expired.
  update public.notification_delivery_logs d
     set status = 'failed',
         lease_expires_at = null,
         next_retry_at = case when d.channel = 'sms' then null else coalesce(d.next_retry_at, now()) end,
         failure_code = case when d.channel = 'sms' then 'provider_outcome_unknown' else coalesce(d.failure_code, 'worker_lease_expired') end,
         failure_message = case when d.channel = 'sms' then 'SMS provider outcome is unknown after worker lease expiry; reconcile before retrying' else coalesce(d.failure_message, 'Delivery worker lease expired') end,
         last_error_at = now(),
         updated_at = now()
   where d.status = 'processing'
     and d.lease_expires_at < now()
     and d.attempts < 5;

  update public.notification_delivery_logs d
     set status = 'failed',
         lease_expires_at = null,
         next_retry_at = null,
         failure_code = 'max_attempts_exceeded',
         failure_message = 'Maximum delivery attempts exceeded',
         last_error_at = now(),
         updated_at = now()
   where d.status = 'processing'
     and d.lease_expires_at < now()
     and d.attempts >= 5;

  return query
  with candidates as (
    select d.id
      from public.notification_delivery_logs d
     where (
       d.status = 'pending'
       or (d.status = 'failed' and d.attempts < 5
           and d.next_retry_at is not null and d.next_retry_at <= now())
     )
     order by d.created_at
     limit p_limit
     for update skip locked
  )
  update public.notification_delivery_logs d
     set status = 'processing',
         attempts = d.attempts + 1,
         last_attempt_at = now(),
         lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         next_retry_at = null,
         updated_at = now()
    from candidates c
   where d.id = c.id
  returning d.id, d.outbox_event_id, d.recipient_id, d.channel,
            d.provider, d.attempts, d.metadata;
end;
$$;

revoke all on function public.claim_notification_delivery_logs(integer, integer) from public, anon, authenticated;
grant execute on function public.claim_notification_delivery_logs(integer, integer) to service_role;

-- Service-role only: delivery records contain operational diagnostics.
alter table public.notification_delivery_logs enable row level security;
revoke all on public.notification_delivery_logs from public, anon, authenticated;
grant all on public.notification_delivery_logs to service_role;

commit;
