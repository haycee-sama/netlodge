-- NetLodge notification delivery lifecycle.
-- Adds independent per-channel delivery state. In-app delivery must never depend
-- on email/SMS credentials, and a completed in-app channel must not hide a
-- failed external channel.
begin;

create table if not exists public.notification_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  outbox_event_id uuid not null references public.notification_outbox(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete restrict,
  channel text not null check (channel in ('in_app', 'email', 'sms', 'web_push')),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'failed', 'skipped')),
  provider text,
  provider_message_id text,
  attempts integer not null default 0 check (attempts >= 0),
  next_retry_at timestamptz,
  last_attempt_at timestamptz,
  sent_at timestamptz,
  failure_code text,
  failure_message text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_delivery_logs_event_channel_key
    unique (outbox_event_id, channel)
);

create index if not exists notification_delivery_logs_retry_idx
  on public.notification_delivery_logs (status, next_retry_at, created_at)
  where status in ('pending', 'failed');

create index if not exists notification_delivery_logs_recipient_idx
  on public.notification_delivery_logs (recipient_id, created_at desc);

alter table public.notification_delivery_logs enable row level security;
revoke all on public.notification_delivery_logs from anon, authenticated, public;
grant all on public.notification_delivery_logs to service_role;

comment on table public.notification_delivery_logs is
  'Per-channel delivery ledger. A row is unique per outbox event and channel; provider failures never roll back in-app delivery.';
comment on column public.notification_delivery_logs.metadata is
  'Non-sensitive provider diagnostics only. Never store message bodies, phone numbers, email addresses, API keys, or raw provider payloads here.';

commit;
