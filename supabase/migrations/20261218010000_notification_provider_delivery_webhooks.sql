-- Phase 6: provider delivery receipts with authenticated, idempotent callbacks.
alter table public.notification_delivery_logs
  drop constraint if exists notification_delivery_logs_status_check;
alter table public.notification_delivery_logs
  add constraint notification_delivery_logs_status_check
  check (status = any (array['pending','processing','sent','delivered','failed','skipped']::text[]));

alter table public.notification_delivery_logs
  add column if not exists delivered_at timestamptz,
  add column if not exists provider_status text;

create table if not exists public.notification_provider_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('resend','termii')),
  provider_event_id text not null,
  provider_message_id text not null,
  event_type text not null,
  event_status text not null check (event_status in ('delivered','failed')),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

alter table public.notification_provider_webhook_events enable row level security;
revoke all on public.notification_provider_webhook_events from anon, authenticated;
grant select, insert, update on public.notification_provider_webhook_events to service_role;

create or replace function public.apply_notification_delivery_webhook(
  p_provider text,
  p_event_id text,
  p_message_id text,
  p_event_type text,
  p_event_status text
) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inserted uuid;
  v_updated integer;
begin
  if p_provider not in ('resend','termii')
    or p_event_id is null or length(p_event_id) < 1 or length(p_event_id) > 255
    or p_message_id is null or length(p_message_id) < 1 or length(p_message_id) > 255
    or p_event_type is null or length(p_event_type) > 100
    or p_event_status not in ('delivered','failed') then
    raise exception 'Invalid notification provider event';
  end if;

  insert into public.notification_provider_webhook_events
    (provider, provider_event_id, provider_message_id, event_type, event_status)
  values (p_provider, p_event_id, p_message_id, p_event_type, p_event_status)
  on conflict (provider, provider_event_id) do nothing
  returning id into v_inserted;

  -- Always retry the matching update, including duplicate callbacks. This
  -- safely handles a webhook arriving just before the sender records its ID.
  update public.notification_delivery_logs
  set status = case
        when p_event_status = 'delivered' then 'delivered'
        else 'failed'
      end,
      delivered_at = case when p_event_status = 'delivered' then coalesce(delivered_at, now()) else delivered_at end,
      provider_status = p_event_type,
      failure_code = case when p_event_status = 'failed' then lower(replace(p_event_type,'.','_')) else null end,
      failure_message = case when p_event_status = 'failed' then 'Provider reported a final delivery failure.' else null end,
      lease_expires_at = null,
      next_retry_at = null,
      updated_at = now()
  where provider = p_provider
    and provider_message_id = p_message_id
    and channel = case when p_provider = 'resend' then 'email' else 'sms' end
    and status in ('sent','failed','delivered');

  get diagnostics v_updated = row_count;
  if v_updated > 0 then
    update public.notification_provider_webhook_events
      set processed_at = coalesce(processed_at, now())
      where provider = p_provider and provider_event_id = p_event_id;
    return case when v_inserted is null then 'duplicate_applied' else 'applied' end;
  end if;

  return 'unmatched';
end;
$$;

revoke all on function public.apply_notification_delivery_webhook(text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.apply_notification_delivery_webhook(text,text,text,text,text) to service_role;
