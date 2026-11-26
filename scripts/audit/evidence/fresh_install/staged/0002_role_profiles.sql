-- ===========================================================================
-- NetLodge — Migration 0002: Role-Specific Profiles
-- ===========================================================================
-- Student, landlord and agent profile tables. Each is 1:1 with profiles and
-- carries the role-specific verification_status (separate from account_status
-- and from role assignment). Having the role does NOT mean verified.
-- ===========================================================================

create type public.verification_status as enum
  ('not_submitted','pending','under_review','approved','rejected',
   'resubmission_required','expired');

-- student_profiles ----------------------------------------------------------
create table public.student_profiles (
  id                 uuid primary key default extensions.uuid_generate_v4(),
  user_id            uuid not null unique references public.profiles (id) on delete cascade,
  university_id      uuid,  -- FK added in migration 0003 (universities not yet created)
  matric_number      text,
  department         text,
  faculty            text,
  level              text,
  verification_status public.verification_status not null default 'not_submitted',
  verified_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index student_profiles_verification_status_idx
  on public.student_profiles (verification_status);
create trigger student_profiles_set_updated_at before update on public.student_profiles
  for each row execute function public.set_updated_at();

-- landlord_profiles ---------------------------------------------------------
create table public.landlord_profiles (
  id                 uuid primary key default extensions.uuid_generate_v4(),
  user_id            uuid not null unique references public.profiles (id) on delete cascade,
  company_name       text,
  verification_status public.verification_status not null default 'not_submitted',
  verified_at        timestamptz,
  payouts_enabled    boolean not null default false,  -- gated separately from verification
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index landlord_profiles_verification_status_idx
  on public.landlord_profiles (verification_status);
create trigger landlord_profiles_set_updated_at before update on public.landlord_profiles
  for each row execute function public.set_updated_at();

-- agent_profiles ------------------------------------------------------------
create table public.agent_profiles (
  id                 uuid primary key default extensions.uuid_generate_v4(),
  user_id            uuid not null unique references public.profiles (id) on delete cascade,
  professional_title text,
  agency_name        text,
  verification_status public.verification_status not null default 'not_submitted',
  verified_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index agent_profiles_verification_status_idx
  on public.agent_profiles (verification_status);
create trigger agent_profiles_set_updated_at before update on public.agent_profiles
  for each row execute function public.set_updated_at();
