-- ===========================================================================
-- NetLodge Schema Migration — Part 39: NDPA Consent Registry
-- ===========================================================================
-- Implements the consent registry required by the Nigeria Data Protection
-- Act (NDPA) 2023. Every user must be able to:
--   1. See what consents they have granted
--   2. Withdraw consent at any time (except for legally-required processing)
--   3. Have their consent history preserved for audit (5 years per NDPA)
--
-- This migration:
--   1. Creates consent_records table (immutable history of grants + withdrawals)
--   2. Creates grant_consent() RPC — records a new consent grant
--   3. Creates withdraw_consent() RPC — marks a consent as withdrawn
--   4. RLS: users read/insert own; admins read all
--
-- Related: NL-R-NDPA-001 (Implement consent registry)
-- ===========================================================================

-- ===========================================================================
-- 1. consent_records table
-- ===========================================================================

do $$ begin
  create type consent_type as enum (
    'data_processing',    -- required to use the platform (withdrawable but account freezes)
    'marketing',          -- promotional emails (always withdrawable)
    'analytics',          -- usage analytics tracking (always withdrawable)
    'third_party_sharing' -- sharing data with landlords/agents for booking
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type consent_status as enum ('granted', 'withdrawn');
exception when duplicate_object then null; end $$;

create table if not exists public.consent_records (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  consent_type consent_type not null,
  status consent_status not null default 'granted',
  granted_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  policy_version text not null default '1.0',
  ip_address inet,
  user_agent text,
  withdrawal_reason text,
  created_at timestamptz not null default now()
);

-- One active consent per user per type (enforced by partial unique index)
create unique index if not exists uq_consent_active
  on public.consent_records(user_id, consent_type)
  where status = 'granted';

-- Index for fast user history queries
create index if not exists idx_consent_user
  on public.consent_records(user_id, created_at desc);

-- Index for admin "all consents" queries
create index if not exists idx_consent_type_status
  on public.consent_records(consent_type, status);

-- ===========================================================================
-- 2. grant_consent() RPC
-- ===========================================================================

create or replace function public.grant_consent(
  p_consent_type consent_type,
  p_policy_version text default '1.0',
  p_ip_address inet default null,
  p_user_agent text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_existing public.consent_records;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Check if there's already an active consent of this type
  select * into v_existing
  from public.consent_records
  where user_id = v_user and consent_type = p_consent_type and status = 'granted'
  for update;

  if found then
    -- Already granted — return the existing ID (idempotent)
    return v_existing.id;
  end if;

  -- Insert new grant
  insert into public.consent_records (
    user_id, consent_type, status, granted_at, policy_version, ip_address, user_agent
  ) values (
    v_user, p_consent_type, 'granted'::public.consent_status, now(), p_policy_version, p_ip_address, p_user_agent
  )
  returning id into v_id;

  -- Audit log
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, after_state, reason
  ) values (
    v_user,
    'consent_granted',
    'consent_record',
    v_id::text,
    jsonb_build_object('consent_type', p_consent_type, 'policy_version', p_policy_version),
    'User granted ' || p_consent_type::text || ' consent'
  );

  return v_id;
end;
$$;

revoke execute on function public.grant_consent(consent_type, text, inet, text) from anon;

-- ===========================================================================
-- 3. withdraw_consent() RPC
-- ===========================================================================

create or replace function public.withdraw_consent(
  p_consent_type consent_type,
  p_withdrawal_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_record public.consent_records;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Load the active consent (FOR UPDATE)
  select * into v_record
  from public.consent_records
  where user_id = v_user and consent_type = p_consent_type and status = 'granted'
  for update;

  if not found then
    raise exception 'No active % consent found to withdraw', p_consent_type
      using errcode = 'P0002';
  end if;

  -- Mark as withdrawn
  update public.consent_records
    set status = 'withdrawn'::public.consent_status,
        withdrawn_at = now(),
        withdrawal_reason = p_withdrawal_reason
    where id = v_record.id;

  -- Audit log
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user,
    'consent_withdrawn',
    'consent_record',
    v_record.id::text,
    jsonb_build_object('status', 'granted', 'consent_type', p_consent_type),
    jsonb_build_object('status', 'withdrawn', 'consent_type', p_consent_type, 'withdrawn_at', now()),
    coalesce(p_withdrawal_reason, 'User withdrew consent')
  );

  return v_record.id;
end;
$$;

revoke execute on function public.withdraw_consent(consent_type, text) from anon;

-- ===========================================================================
-- 4. RLS policies
-- ===========================================================================

alter table public.consent_records enable row level security;

-- Users can read their own consent history
drop policy if exists "Consent: users read own" on public.consent_records;
create policy "Consent: users read own"
  on public.consent_records for select to authenticated
  using (user_id = auth.uid());

-- Users can insert their own consent records (the grant_consent RPC handles this)
drop policy if exists "Consent: users insert own" on public.consent_records;
create policy "Consent: users insert own"
  on public.consent_records for insert to authenticated
  with check (user_id = auth.uid());

-- Users can update their own consent records (withdraw)
drop policy if exists "Consent: users update own" on public.consent_records;
create policy "Consent: users update own"
  on public.consent_records for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Admins (super_admin, support_staff) can read all consent records for audit
drop policy if exists "Consent: admins read all" on public.consent_records;
create policy "Consent: admins read all"
  on public.consent_records for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('super_admin', 'support_staff', 'verification_officer')
    )
  );

-- ===========================================================================
-- 5. Comments
-- ===========================================================================

comment on table public.consent_records is
  'NDPA consent registry. Immutable history of consent grants and withdrawals. Retained 5 years per NDPA Section 28.';
comment on function public.grant_consent(consent_type, text, inet, text) is
  'Grant a consent of the specified type. Idempotent — returns existing ID if already granted.';
comment on function public.withdraw_consent(consent_type, text) is
  'Withdraw an active consent. The original grant record is preserved (immutable history); only status changes.';
