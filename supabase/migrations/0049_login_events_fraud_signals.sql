-- Migration 0049: Login events + alerts + fraud signals
-- B1: Suspicious login detection (4 rules)
-- C3/C4: Fraud detection + anomaly detection

-- Login events table
create table if not exists public.login_events (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references public.profiles(id) on delete set null,
  email text not null,
  ip_address inet,
  user_agent text,
  country text,
  city text,
  success boolean not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_login_events_email_time
  on public.login_events(email, created_at desc);
create index if not exists idx_login_events_ip_time
  on public.login_events(ip_address, created_at desc);
create index if not exists idx_login_events_user
  on public.login_events(user_id, created_at desc)
  where user_id is not null;

alter table public.login_events enable row level security;
drop policy if exists "Login events: users read own" on public.login_events;
create policy "Login events: users read own"
  on public.login_events for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Login events: admins read all" on public.login_events;
create policy "Login events: admins read all"
  on public.login_events for select to authenticated
  using (
    exists (select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('super_admin', 'support_staff'))
  );
drop policy if exists "Login events: service insert" on public.login_events;
create policy "Login events: service insert"
  on public.login_events for insert to authenticated, anon
  with check (true);

-- Login alerts table (rule fires)
create table if not exists public.login_alerts (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references public.profiles(id) on delete set null,
  email text not null,
  rule text not null,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  evidence jsonb not null default '{}'::jsonb,
  ip_address inet,
  country text,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolution_notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_login_alerts_unresolved
  on public.login_alerts(created_at desc)
  where resolved_at is null;
create index if not exists idx_login_alerts_user
  on public.login_alerts(user_id, created_at desc)
  where user_id is not null;

alter table public.login_alerts enable row level security;
drop policy if exists "Login alerts: admins read all" on public.login_alerts;
create policy "Login alerts: admins read all"
  on public.login_alerts for select to authenticated
  using (
    exists (select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('super_admin', 'support_staff'))
  );
drop policy if exists "Login alerts: admins update" on public.login_alerts;
create policy "Login alerts: admins update"
  on public.login_alerts for update to authenticated
  using (
    exists (select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('super_admin', 'support_staff'))
  )
  with check (
    exists (select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('super_admin', 'support_staff'))
  );
drop policy if exists "Login alerts: service insert" on public.login_alerts;
create policy "Login alerts: service insert"
  on public.login_alerts for insert to authenticated, anon
  with check (true);

-- Add login_locked_until column to profiles
alter table public.profiles add column if not exists login_locked_until timestamptz;

-- Fraud signals table (C3/C4)
create table if not exists public.fraud_signals (
  id uuid primary key default uuid_generate_v4(),
  signal_type text not null,
  user_id uuid references public.profiles(id) on delete set null,
  booking_id uuid references public.bookings(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  evidence jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'dismissed', 'confirmed')),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolution_notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_fraud_signals_status
  on public.fraud_signals(status, created_at desc)
  where status = 'open';
create index if not exists idx_fraud_signals_type
  on public.fraud_signals(signal_type, created_at desc);
create index if not exists idx_fraud_signals_user
  on public.fraud_signals(user_id, created_at desc)
  where user_id is not null;

alter table public.fraud_signals enable row level security;
drop policy if exists "Fraud signals: admins read all" on public.fraud_signals;
create policy "Fraud signals: admins read all"
  on public.fraud_signals for select to authenticated
  using (
    exists (select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('super_admin', 'support_staff', 'finance_admin'))
  );
drop policy if exists "Fraud signals: admins update" on public.fraud_signals;
create policy "Fraud signals: admins update"
  on public.fraud_signals for update to authenticated
  using (
    exists (select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('super_admin', 'support_staff'))
  )
  with check (
    exists (select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('super_admin', 'support_staff'))
  );
drop policy if exists "Fraud signals: service insert" on public.fraud_signals;
create policy "Fraud signals: service insert"
  on public.fraud_signals for insert to authenticated, anon
  with check (true);

comment on table public.login_events is 'Tracks all login attempts (success + failure) for suspicious activity detection.';
comment on table public.login_alerts is 'Alerts generated by login rules engine (brute force, distributed failure, new country, impossible travel).';
comment on table public.fraud_signals is 'Signals generated by fraud rules engine (velocity, amount anomaly, chargeback, identity mismatch, shared device, impossible travel, unusual booking).';
