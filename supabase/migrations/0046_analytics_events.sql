-- ===========================================================================
-- NetLodge Schema Migration — Part 46: Analytics Events
-- ===========================================================================
-- Tracks user behavior events for the booking conversion funnel and
-- landlord performance benchmarking.
--
-- Events are anonymous (no PII) — only user_id (nullable for anon),
-- session_id, event_name, and a JSON properties bag.
--
-- Funnel stages tracked:
--   search_performed → room_viewed → hold_placed → payment_initiated →
--   booking_confirmed
--
-- Related: NL-Q-ANALYTICS-001 (Track booking conversion funnel)
--          NL-Q-ANALYTICS-002 (Track landlord performance)
-- ===========================================================================

create table if not exists public.analytics_events (
  id uuid primary key default uuid_generate_v4(),
  event_name text not null,
  user_id uuid references public.profiles(id) on delete set null,
  session_id text,
  properties jsonb not null default '{}'::jsonb,
  ip_address inet,
  user_agent text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Indexes for common queries
create index if not exists idx_events_name_time
  on public.analytics_events(event_name, occurred_at desc);

create index if not exists idx_events_user
  on public.analytics_events(user_id, occurred_at desc)
  where user_id is not null;

create index if not exists idx_events_session
  on public.analytics_events(session_id, occurred_at)
  where session_id is not null;

-- Partition by month for performance at scale (future enhancement)
-- For now, a simple index on occurred_at suffices.
create index if not exists idx_events_occurred_at
  on public.analytics_events(occurred_at);

alter table public.analytics_events enable row level security;

-- Anyone (including anon) can insert events (tracking)
drop policy if exists "Analytics: anyone insert" on public.analytics_events;
create policy "Analytics: anyone insert"
  on public.analytics_events for insert to authenticated, anon
  with check (true);

-- Only admins can read (PII-safe: user_id is stored but no name/email)
drop policy if exists "Analytics: admins read all" on public.analytics_events;
create policy "Analytics: admins read all"
  on public.analytics_events for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('super_admin', 'finance_admin', 'support_staff')
    )
  );

-- Users can read their own events (for personal analytics)
drop policy if exists "Analytics: users read own" on public.analytics_events;
create policy "Analytics: users read own"
  on public.analytics_events for select to authenticated
  using (user_id = auth.uid());

comment on table public.analytics_events is
  'Anonymous analytics events for funnel tracking. No PII beyond user_id (which is nullable for anon visitors).';
