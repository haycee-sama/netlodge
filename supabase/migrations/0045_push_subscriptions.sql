-- ===========================================================================
-- NetLodge Schema Migration — Part 45: Web Push Subscriptions
-- ===========================================================================
-- Stores browser push notification subscriptions for the Web Push API.
--
-- Users opt in to push notifications via the browser's permission prompt.
-- Subscriptions are per-device (one user can have multiple subscriptions
-- across devices).
--
-- Push notifications are sent for high-priority events only:
--   - New message from landlord/student
--   - Booking status change
--   - Payment confirmation
--   - Verification decision
--
-- Related: NL-P-PUSH-001 (Send web push notifications)
-- ===========================================================================

create table if not exists public.push_subscriptions (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null,
  p256dh_key text not null,
  auth_key text not null,
  user_agent text,
  is_active boolean not null default true,
  subscribed_at timestamptz not null default now(),
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

-- One active subscription per endpoint per user
create unique index if not exists uq_push_subscription
  on public.push_subscriptions(user_id, endpoint)
  where is_active = true;

create index if not exists idx_push_user_active
  on public.push_subscriptions(user_id)
  where is_active = true;

alter table public.push_subscriptions enable row level security;

-- Users manage their own subscriptions
drop policy if exists "Push: users manage own" on public.push_subscriptions;
create policy "Push: users manage own"
  on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

comment on table public.push_subscriptions is
  'Browser push notification subscriptions. Per-device. Users opt in via browser permission prompt.';
