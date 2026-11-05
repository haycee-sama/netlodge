-- ===========================================================================
-- 0083_user_bank_accounts.sql
-- ===========================================================================
-- Universal bank accounts table for ALL users (not just agents/landlords).
--
-- With the referral system expanded to all users (migration 0081), students
-- and other users who refer others can earn commissions. They need a bank
-- account to receive those payouts.
--
-- This table mirrors agent_bank_accounts but uses `user_id` instead of
-- `agent_id` so any user role can have bank details.
-- ===========================================================================

create table if not exists public.user_bank_accounts (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  account_holder_name text not null,
  bank_code text not null,
  bank_name text not null default '',
  account_number_masked text not null,
  account_last_four text not null,
  paystack_recipient_code text,
  paystack_resolved_name text,
  is_verified boolean not null default false,
  is_active boolean not null default true,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_bank_accounts_user
  on public.user_bank_accounts(user_id);

-- RLS: users read/update their own; finance_admin/super_admin read all
alter table public.user_bank_accounts enable row level security;

drop policy if exists "User bank accounts: users read own" on public.user_bank_accounts;
create policy "User bank accounts: users read own"
  on public.user_bank_accounts for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin', 'super_admin'))
  );

drop policy if exists "User bank accounts: users insert own" on public.user_bank_accounts;
create policy "User bank accounts: users insert own"
  on public.user_bank_accounts for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "User bank accounts: users update own" on public.user_bank_accounts;
create policy "User bank accounts: users update own"
  on public.user_bank_accounts for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Grant to authenticated
GRANT INSERT, UPDATE, SELECT ON public.user_bank_accounts TO authenticated;

-- Trigger for updated_at
create trigger if not exists user_bank_accounts_updated_at
  before update on public.user_bank_accounts
  for each row execute function public.handle_updated_at();

comment on table public.user_bank_accounts is
  'Universal bank accounts for any user role. Used for referral commission payouts for non-agent users (students, landlords, etc.). Mirrors agent_bank_accounts schema.';

NOTIFY pgrst, 'reload schema';
