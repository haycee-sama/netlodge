-- ===========================================================================
-- NetLodge Schema Migration — Part 44: SMS Notifications Log
-- ===========================================================================
-- Tracks SMS messages sent via Termii (or fallback provider).
--
-- SMS is sent ONLY for critical events:
--   - Booking confirmation
--   - Payment failure
--   - Booking cancellation by landlord
--   - Verification decision (approved/rejected)
--   - Payout settlement
--
-- Marketing SMS is NEVER sent (NDPA compliance — marketing requires
-- explicit opt-in via consent_records, and SMS is too intrusive for
-- marketing in the Nigerian market).
--
-- Related: NL-P-SMS-001 (Send critical SMS notifications)
-- ===========================================================================

do $$ begin
  create type sms_status as enum ('queued', 'sent', 'delivered', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type sms_category as enum (
    'booking_confirmation',
    'payment_failure',
    'booking_cancellation',
    'verification_decision',
    'payout_settlement',
    'dispute_update',
    'account_deletion_warning',
    'critical_alert'
  );
exception when duplicate_object then null; end $$;

create table if not exists public.sms_log (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references public.profiles(id) on delete set null,
  phone text not null,
  message text not null,
  category sms_category not null,
  status sms_status not null default 'queued',
  provider text not null default 'termii',
  provider_message_id text,
  queued_at timestamptz not null default now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  failure_reason text,
  retry_count integer not null default 0,
  max_retries integer not null default 3,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_sms_user on public.sms_log(user_id, created_at desc);
create index if not exists idx_sms_status on public.sms_log(status, queued_at);
create index if not exists idx_sms_category on public.sms_log(category);

alter table public.sms_log enable row level security;

-- Users can read their own SMS history
drop policy if exists "SMS: users read own" on public.sms_log;
create policy "SMS: users read own"
  on public.sms_log for select to authenticated
  using (user_id = auth.uid());

-- Admins read all
drop policy if exists "SMS: admins read all" on public.sms_log;
create policy "SMS: admins read all"
  on public.sms_log for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('super_admin', 'support_staff')
    )
  );

-- Only service role (via API) can insert
drop policy if exists "SMS: no direct insert" on public.sms_log;
create policy "SMS: no direct insert"
  on public.sms_log for insert to authenticated
  with check (false);

comment on table public.sms_log is
  'SMS messages sent via Termii. Critical notifications only — no marketing SMS (NDPA compliance).';
