-- ===========================================================================
-- NetLodge Schema Migration — Part 42: KYC Provider Integration
-- ===========================================================================
-- Integrates an external KYC provider (VerifyMe, Youverify, or NIBSS) for
-- automated NIN / government ID verification.
--
-- When a student submits Tier 2 verification (NIN), the system calls the
-- provider's verify endpoint. The provider response is stored for audit.
-- If the provider is unreachable or unconfigured, the case falls back to
-- manual review by a verification officer.
--
-- This migration:
--   1. Creates kyc_provider_responses table (audit log of provider calls)
--   2. Creates record_kyc_response() RPC (stores provider response)
--   3. RLS: officers + super_admin read; system inserts via service role
--
-- The actual provider API call happens in the application layer
-- (src/lib/supabase/kyc-provider.ts) — this migration only stores
-- the responses for audit.
--
-- Related: NL-M-EXT-001 (Integrate NIN verification provider)
-- ===========================================================================

-- ===========================================================================
-- 1. kyc_provider_responses table
-- ===========================================================================

do $$ begin
  create type kyc_provider as enum ('verifyme', 'youverify', 'nibss', 'manual');
exception when duplicate_object then null; end $$;

do $$ begin
  create type kyc_verification_status as enum (
    'pending',        -- request sent to provider, awaiting response
    'verified',       -- provider confirmed identity match
    'mismatch',       -- provider returned partial match (name variation)
    'rejected',       -- provider returned no match
    'error',          -- provider API error
    'manual_review'   -- provider unreachable/unconfigured → manual fallback
  );
exception when duplicate_object then null; end $$;

create table if not exists public.kyc_provider_responses (
  id uuid primary key default uuid_generate_v4(),
  verification_case_id uuid references public.verification_cases(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete restrict,
  provider kyc_provider not null,
  status kyc_verification_status not null default 'pending',
  nin_submitted text,  -- masked: only last 4 digits stored
  submitted_at timestamptz not null default now(),
  responded_at timestamptz,
  provider_reference text,  -- provider's transaction reference
  raw_response jsonb,  -- full provider response (PII-safe: no NIN stored)
  match_score numeric,  -- 0.00 - 1.00 (provider-specific)
  name_match boolean,
  dob_match boolean,
  failure_reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_kyc_user on public.kyc_provider_responses(user_id, created_at desc);
create index if not exists idx_kyc_case on public.kyc_provider_responses(verification_case_id);
create index if not exists idx_kyc_status on public.kyc_provider_responses(status);

-- ===========================================================================
-- 2. record_kyc_response() RPC
-- ===========================================================================

create or replace function public.record_kyc_response(
  p_verification_case_id uuid,
  p_provider kyc_provider,
  p_status kyc_verification_status,
  p_nin_masked text default null,
  p_provider_reference text default null,
  p_raw_response jsonb default null,
  p_match_score numeric default null,
  p_name_match boolean default null,
  p_dob_match boolean default null,
  p_failure_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  -- Allow service_role (auth.uid() is null) OR super_admin / verification_officer
  if v_user is not null then
    if not exists (
      select 1 from public.user_roles ur
      where ur.user_id = v_user
      and ur.role in ('super_admin', 'verification_officer')
    ) then
      raise exception 'Not authorized: requires verification_officer or super_admin role'
        using errcode = '42501';
    end if;
  end if;

  -- Get user_id from the verification case
  if p_verification_case_id is not null then
    select submitter_id into v_user
    from public.verification_cases
    where id = p_verification_case_id;
  end if;

  if v_user is null then
    raise exception 'Could not resolve user for KYC response' using errcode = 'P0002';
  end if;

  insert into public.kyc_provider_responses (
    verification_case_id, user_id, provider, status,
    nin_submitted, provider_reference, raw_response,
    match_score, name_match, dob_match, failure_reason,
    submitted_at, responded_at
  ) values (
    p_verification_case_id, v_user, p_provider, p_status,
    p_nin_masked, p_provider_reference, p_raw_response,
    p_match_score, p_name_match, p_dob_match, p_failure_reason,
    now(), now()
  )
  returning id into v_id;

  -- If verified, auto-approve the verification case (Tier 2)
  if p_status = 'verified' and p_verification_case_id is not null then
    update public.verification_cases
      set status = 'approved',
          updated_at = now()
      where id = p_verification_case_id and case_type = 'student_tier_2';
  end if;

  return v_id;
end;
$$;

revoke execute on function public.record_kyc_response(uuid, kyc_provider, kyc_verification_status, text, text, jsonb, numeric, boolean, boolean, text) from anon;

-- ===========================================================================
-- 3. RLS policies
-- ===========================================================================

alter table public.kyc_provider_responses enable row level security;

-- Users can read their own KYC responses (so they can see verification status)
drop policy if exists "KYC: users read own" on public.kyc_provider_responses;
create policy "KYC: users read own"
  on public.kyc_provider_responses for select to authenticated
  using (user_id = auth.uid());

-- Officers + super_admin read all
drop policy if exists "KYC: officers read all" on public.kyc_provider_responses;
create policy "KYC: officers read all"
  on public.kyc_provider_responses for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('super_admin', 'verification_officer')
    )
  );

-- Only service_role (via RPC) can insert
drop policy if exists "KYC: no direct insert" on public.kyc_provider_responses;
create policy "KYC: no direct insert"
  on public.kyc_provider_responses for insert to authenticated
  with check (false);

-- ===========================================================================
-- 4. Comment
-- ===========================================================================

comment on table public.kyc_provider_responses is
  'Audit log of KYC provider (VerifyMe, Youverify, NIBSS) API responses. NINs are masked — only last 4 digits stored.';
