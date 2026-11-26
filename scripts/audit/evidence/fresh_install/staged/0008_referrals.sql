-- ===========================================================================
-- NetLodge — Migration 0008: Referral Capability
-- ===========================================================================
-- Referrer is a CAPABILITY, not an exclusive role. Any user (student,
-- landlord, agent, or another eligible participant) may hold a referral code.
-- Referral attribution is kept separate from the role assignment system so a
-- student does not need a separate "referrer" role to participate.
--
-- Commission allocation is NOT implemented in Phase 3. The schema here ensures
-- the future booking/financial model can reliably associate a booking with its
-- referral attribution:
--   - referrals.referred_user_id is UNIQUE (one attribution per referred user)
--   - referral_codes.user_id is UNIQUE (one code per referrer)
--   - status supports locking attribution once a qualifying booking occurs.
-- ===========================================================================

create type public.referral_attribution_source as enum
  ('registration_link','manual_attribution','admin_attribution');

create type public.referral_status as enum
  ('pending','qualified','disqualified','locked');

-- referral_codes: one code per referrer ------------------------------------
create table public.referral_codes (
  id         uuid primary key default extensions.uuid_generate_v4(),
  user_id    uuid not null unique references public.profiles (id) on delete cascade,
  code       text not null unique,
  created_at timestamptz not null default now()
);
create index referral_codes_user_idx on public.referral_codes (user_id);
create index referral_codes_code_idx on public.referral_codes (code);

-- referrals: attribution of a referred user to a referrer ------------------
create table public.referrals (
  id                  uuid primary key default extensions.uuid_generate_v4(),
  referrer_user_id    uuid not null references public.profiles (id) on delete restrict,
  referred_user_id    uuid not null unique references public.profiles (id) on delete cascade,
  referral_code_id    uuid not null references public.referral_codes (id) on delete restrict,
  attribution_source  public.referral_attribution_source not null default 'registration_link',
  attributed_at       timestamptz not null default now(),
  status              public.referral_status not null default 'pending',
  created_at          timestamptz not null default now(),
  -- a user cannot refer themselves
  constraint referrals_no_self_referral check (referrer_user_id <> referred_user_id)
);
create index referrals_referrer_idx on public.referrals (referrer_user_id);
create index referrals_referred_idx on public.referrals (referred_user_id);
create index referrals_status_idx on public.referrals (status);
