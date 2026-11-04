-- ===========================================================================
-- NetLodge Migration 0063: Financial Schema Foundation (Phase 2B Milestone 1)
-- ===========================================================================
-- This migration establishes the foundational financial structures for Phase 2B.
-- It is purely additive — no existing tables are modified destructively.
-- No existing financial records are changed.
-- No unresolved business decisions are required to apply this migration.
--
-- Contents:
--   1. System users table + seeds (replaces sentinel UUID)
--   2. Agent commissions table (10% allocation tracking)
--   3. Student-property fees paid table (one-time fee tracking)
--   4. Chart of accounts table + seeds (double-entry foundation)
--   5. Journal entries table (balanced double-entry headers)
--   6. Journal lines table (debit/credit lines with balance enforcement)
--   7. Refund components table (component-based refund tracking)
--   8. Column additions on existing tables (snapshots + liability split)
--   9. New platform settings (payout fee, commission threshold)
--  10. RLS policies on all new tables
--  11. Immutability triggers on journal entries/lines + agent commissions
--  12. Journal balance enforcement trigger
-- ===========================================================================

-- ===========================================================================
-- 1. System users — replaces sentinel UUID in process_chargeback
-- ===========================================================================

create table if not exists public.system_users (
  id uuid primary key,
  email text not null unique,
  display_name text not null,
  role text not null check (role in ('system', 'cron', 'webhook')),
  created_at timestamptz not null default now()
);

-- Seed the system users (fixed UUIDs for reference/documentation)
insert into public.system_users (id, email, display_name, role) values
  ('00000000-0000-0000-0000-000000000001', 'system@netlodge.test', 'NetLodge System', 'system'),
  ('00000000-0000-0000-0000-000000000002', 'cron@netlodge.test', 'NetLodge Cron', 'cron'),
  ('00000000-0000-0000-0000-000000000003', 'webhook@netlodge.test', 'NetLodge Webhook', 'webhook')
on conflict (id) do nothing;

-- Make dispute_transitions.actor_id nullable so webhook/cron operations
-- (where auth.uid() is null) can insert rows without a FK violation.
-- The original 0036 migration defined it as NOT NULL, which forced the
-- sentinel UUID workaround in process_chargeback (migration 0062).
-- With this change, process_chargeback can set actor_id = null when
-- auth.uid() is null, and the audit log records the system identity
-- via actor_email and actor_role fields (which are already set).
alter table public.dispute_transitions alter column actor_id drop not null;

-- ===========================================================================
-- 2. Agent commissions — tracks the 10% allocation per booking
-- ===========================================================================

create table if not exists public.agent_commissions (
  id uuid primary key default uuid_generate_v4(),
  reference text not null unique,

  -- The booking that earned this commission
  booking_id uuid not null references public.bookings(id) on delete restrict,

  -- Who receives the commission
  agent_id uuid references public.profiles(id) on delete restrict,
  -- NULL if beneficiary='netlodge' (non-referred or different-property)
  -- NOT NULL if beneficiary='agent' (referred first booking)

  student_id uuid not null references public.profiles(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,

  -- The qualifying rent (base rent only — NOT total payment)
  base_rent_kobo bigint not null,

  -- Snapshot of the rate at time of creation (from platform_settings)
  commission_rate_pct numeric(5,2) not null,

  -- The calculated commission amount = round(base_rent * rate / 100)
  commission_kobo bigint not null,

  -- Who gets the money
  beneficiary text not null check (beneficiary in ('agent', 'netlodge')),

  -- Why this commission was created
  reason text not null check (reason in (
    'first_referral_booking',              -- referred student's first successful booking at qualifying property → agent
    'acquisition_fee_non_referred',        -- non-referred booking → NetLodge
    'acquisition_fee_different_property'   -- referred student books different property → NetLodge
  )),

  -- Lifecycle: earned → pending_payout → paid
  --             earned → reversed (cancellation/refund before payout)
  --             paid → clawed_back (chargeback/refund after payout)
  status text not null default 'earned'
    check (status in ('earned', 'pending_payout', 'paid', 'reversed', 'clawed_back')),

  -- Payout tracking
  payout_id uuid references public.payouts(id) on delete set null,
  paid_at timestamptz,

  -- Reversal tracking
  reversed_at timestamptz,
  reversal_reason text,
  reversal_refund_id uuid references public.refunds(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- ONE commission per booking — prevents duplicates
  unique (booking_id)
);

create index if not exists idx_agent_commissions_agent_id
  on public.agent_commissions(agent_id) where agent_id is not null;

create index if not exists idx_agent_commissions_beneficiary
  on public.agent_commissions(beneficiary);

create index if not exists idx_agent_commissions_status
  on public.agent_commissions(status);

create index if not exists idx_agent_commissions_property_id
  on public.agent_commissions(property_id);

-- Immutability: cannot DELETE agent_commissions (can UPDATE status only)
create or replace function public.prevent_agent_commission_delete()
returns trigger language plpgsql as $$
begin
  raise exception 'agent_commissions rows cannot be deleted — use reversal entries instead'
    using errcode = 'P0001';
end;
$$;

drop trigger if exists prevent_agent_commission_delete on public.agent_commissions;
create trigger prevent_agent_commission_delete
  before delete on public.agent_commissions
  for each row execute function public.prevent_agent_commission_delete();

-- ===========================================================================
-- 3. Student-property fees paid — tracks one-time caution + legal fees
-- ===========================================================================

create table if not exists public.student_property_fees_paid (
  id uuid primary key default uuid_generate_v4(),
  student_id uuid not null references public.profiles(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,

  -- Which one-time fee this tracks
  fee_type text not null check (fee_type in ('caution_deposit', 'legal_fee')),

  -- The booking that first charged this fee
  booking_id uuid not null references public.bookings(id) on delete restrict,

  -- Snapshot of the rate and amount at time of payment
  rate_pct numeric(5,2),                    -- landlord-defined % of rent (nullable if absolute)
  amount_kobo bigint not null,              -- actual amount charged
  rent_base_kobo bigint not null,           -- the rent used to calculate the fee

  -- Lifecycle: paid → refunded (if caution is refunded)
  --             paid → reversed (if booking cancelled before payment confirmed)
  status text not null default 'paid'
    check (status in ('paid', 'refunded', 'partially_refunded', 'reversed')),

  refunded_amount_kobo bigint not null default 0,
  refunded_at timestamptz,
  refund_id uuid references public.refunds(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- ONE record per (student, property, fee_type) — prevents re-charging
  unique (student_id, property_id, fee_type)
);

create index if not exists idx_student_property_fees_paid_student
  on public.student_property_fees_paid(student_id, property_id);

-- ===========================================================================
-- 4. Chart of accounts — double-entry foundation
-- ===========================================================================

create table if not exists public.chart_of_accounts (
  id uuid primary key default uuid_generate_v4(),
  code text not null unique,
  name text not null,
  type text not null check (type in ('asset', 'liability', 'revenue', 'expense', 'equity')),
  subtype text,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Seed the chart of accounts
insert into public.chart_of_accounts (code, name, type, subtype, description) values
  ('1000', 'Paystack Clearing', 'asset', 'current_asset', 'Funds received from Paystack, pending settlement'),
  ('1010', 'Bank Settlement Account', 'asset', 'current_asset', 'Funds settled to NetLodge bank account'),
  ('2000', 'Landlord Payable', 'liability', 'current_liability', 'Amount owed to landlords (gross minus platform fees)'),
  ('2010', 'Agent Commission Payable', 'liability', 'current_liability', 'Commissions owed to agents'),
  ('2020', 'Caution Deposit Liability', 'liability', 'current_liability', 'Refundable caution deposits held by landlords'),
  ('2030', 'Legal Fee Payable', 'liability', 'current_liability', 'Legal fees owed to landlords (pass-through)'),
  ('3000', 'Refund Liability', 'liability', 'current_liability', 'Estimated refund obligations'),
  ('4000', 'Service Fee Revenue', 'revenue', 'operating_revenue', 'NetLodge service fee income (5.5% of rent — NON-REFUNDABLE)'),
  ('4010', 'Acquisition Fee Revenue', 'revenue', 'operating_revenue', 'NetLodge acquisition fee income (10% of rent for non-referred/different-property)'),
  ('4020', 'Platform Commission Revenue', 'revenue', 'operating_revenue', 'Landlord payout commission (configurable %)'),
  ('4030', 'Payout Fee Revenue', 'revenue', 'operating_revenue', 'Landlord payout fee income (configurable)'),
  ('5000', 'Payment Processing Expense', 'expense', 'operating_expense', 'Paystack processing fees paid'),
  ('5010', 'Payout Transfer Expense', 'expense', 'operating_expense', 'Paystack transfer fees for payouts')
on conflict (code) do nothing;

-- ===========================================================================
-- 5. Journal entries — balanced double-entry headers
-- ===========================================================================

create table if not exists public.journal_entries (
  id uuid primary key default uuid_generate_v4(),
  reference text not null unique,

  -- What created this journal entry
  source_type text not null check (source_type in (
    'payment', 'refund', 'payout', 'commission', 'chargeback',
    'adjustment', 'modification', 'payout_fee', 'paystack_fee'
  )),
  source_id uuid,                          -- FK to the source entity (not enforced — polymorphic)

  -- Links to business entities
  booking_id uuid references public.bookings(id) on delete restrict,
  payment_id uuid references public.payments(id) on delete restrict,
  payout_id uuid references public.payouts(id) on delete restrict,
  refund_id uuid references public.refunds(id) on delete restrict,
  commission_id uuid references public.agent_commissions(id) on delete restrict,

  description text not null,

  -- Lifecycle: draft → posted → reversed
  status text not null default 'posted'
    check (status in ('draft', 'posted', 'reversed')),

  posted_at timestamptz not null default now(),

  -- Reversal support: if this entry reverses another, link to it
  reversal_of uuid references public.journal_entries(id) on delete restrict,
  reversed_by uuid references public.journal_entries(id) on delete restrict,

  -- Idempotency: prevents duplicate posting
  idempotency_key text not null,

  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),

  unique (idempotency_key)
);

create index if not exists idx_journal_entries_source
  on public.journal_entries(source_type, source_id);

create index if not exists idx_journal_entries_booking
  on public.journal_entries(booking_id) where booking_id is not null;

-- ===========================================================================
-- 6. Journal lines — debit/credit lines with balance enforcement
-- ===========================================================================

create table if not exists public.journal_lines (
  id uuid primary key default uuid_generate_v4(),
  journal_entry_id uuid not null references public.journal_entries(id) on delete restrict,
  account_id uuid not null references public.chart_of_accounts(id) on delete restrict,

  debit_kobo bigint not null default 0,
  credit_kobo bigint not null default 0,

  description text,
  created_at timestamptz not null default now(),

  -- A line cannot have both debit and credit > 0
  check (debit_kobo >= 0 and credit_kobo >= 0),
  check (debit_kobo = 0 or credit_kobo = 0)
);

create index if not exists idx_journal_lines_entry
  on public.journal_lines(journal_entry_id);

create index if not exists idx_journal_lines_account
  on public.journal_lines(account_id);

-- Balance enforcement: every journal entry must have equal total debits and credits
create or replace function public.verify_journal_balance()
returns trigger language plpgsql as $$
declare
  v_total_debit bigint;
  v_total_credit bigint;
  v_entry_status text;
begin
  -- Only enforce balance on 'posted' entries (draft entries may be incomplete)
  select status into v_entry_status
  from public.journal_entries
  where id = coalesce(new.journal_entry_id, old.journal_entry_id);

  if v_entry_status = 'draft' then
    return coalesce(new, old);
  end if;

  select coalesce(sum(debit_kobo), 0), coalesce(sum(credit_kobo), 0)
  into v_total_debit, v_total_credit
  from public.journal_lines
  where journal_entry_id = coalesce(new.journal_entry_id, old.journal_entry_id);

  if v_total_debit <> v_total_credit then
    raise exception 'Journal entry % is unbalanced: total debit=%, total credit=%',
      coalesce(new.journal_entry_id, old.journal_entry_id), v_total_debit, v_total_credit
      using errcode = 'P0001';
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_verify_journal_balance_insert on public.journal_lines;
create trigger trg_verify_journal_balance_insert
  after insert on public.journal_lines
  for each row execute function public.verify_journal_balance();

drop trigger if exists trg_verify_journal_balance_update on public.journal_lines;
create trigger trg_verify_journal_balance_update
  after update on public.journal_lines
  for each row execute function public.verify_journal_balance();

drop trigger if exists trg_verify_journal_balance_delete on public.journal_lines;
create trigger trg_verify_journal_balance_delete
  after delete on public.journal_lines
  for each row execute function public.verify_journal_balance();

-- Immutability: journal_lines cannot be UPDATEd or DELETEd
-- (balance trigger fires AFTER, so we need BEFORE triggers to block)
create or replace function public.prevent_journal_lines_update()
returns trigger language plpgsql as $$
begin
  raise exception 'journal_lines rows are immutable — cannot UPDATE. Use reversal entries.'
    using errcode = 'P0001';
end;
$$;

create or replace function public.prevent_journal_lines_delete()
returns trigger language plpgsql as $$
begin
  raise exception 'journal_lines rows are immutable — cannot DELETE. Use reversal entries.'
    using errcode = 'P0001';
end;
$$;

drop trigger if exists prevent_journal_lines_update on public.journal_lines;
create trigger prevent_journal_lines_update
  before update on public.journal_lines
  for each row execute function public.prevent_journal_lines_update();

drop trigger if exists prevent_journal_lines_delete on public.journal_lines;
create trigger prevent_journal_lines_delete
  before delete on public.journal_lines
  for each row execute function public.prevent_journal_lines_delete();

-- Also prevent UPDATE/DELETE on journal_entries (only status changes allowed via RPC)
create or replace function public.prevent_journal_entries_update()
returns trigger language plpgsql as $$
begin
  -- Allow only status field changes (for reversal marking)
  if new.reference = old.reference
     and new.source_type = old.source_type
     and new.source_id is not distinct from old.source_id
     and new.booking_id is not distinct from old.booking_id
     and new.payment_id is not distinct from old.payment_id
     and new.payout_id is not distinct from old.payout_id
     and new.refund_id is not distinct from old.refund_id
     and new.commission_id is not distinct from old.commission_id
     and new.description = old.description
     and new.idempotency_key = old.idempotency_key
     and new.created_by is not distinct from old.created_by then
    return new;
  end if;
  raise exception 'journal_entries rows are immutable (only status can change via RPC). Use reversal entries.'
    using errcode = 'P0001';
end;
$$;

create or replace function public.prevent_journal_entries_delete()
returns trigger language plpgsql as $$
begin
  raise exception 'journal_entries rows cannot be deleted. Use reversal entries.'
    using errcode = 'P0001';
end;
$$;

drop trigger if exists prevent_journal_entries_update on public.journal_entries;
create trigger prevent_journal_entries_update
  before update on public.journal_entries
  for each row execute function public.prevent_journal_entries_update();

drop trigger if exists prevent_journal_entries_delete on public.journal_entries;
create trigger prevent_journal_entries_delete
  before delete on public.journal_entries
  for each row execute function public.prevent_journal_entries_delete();

-- ===========================================================================
-- 7. Refund components — tracks each component's treatment in a refund
-- ===========================================================================

create table if not exists public.refund_components (
  id uuid primary key default uuid_generate_v4(),
  refund_id uuid not null references public.refunds(id) on delete restrict,

  component_type text not null check (component_type in (
    'base_rent', 'service_fee', 'agent_commission', 'caution_deposit',
    'legal_fee', 'paystack_fee', 'additional_charge'
  )),

  original_amount_kobo bigint not null,     -- amount originally charged
  refundable_amount_kobo bigint not null,    -- amount eligible for refund
  refunded_amount_kobo bigint not null default 0,  -- actual refund amount

  treatment text not null check (treatment in (
    'refunded', 'retained', 'not_refunded', 'reversed', 'pending'
  )),

  reason text,                               -- why this treatment was applied
  created_at timestamptz not null default now(),

  unique (refund_id, component_type)
);

create index if not exists idx_refund_components_refund
  on public.refund_components(refund_id);

-- ===========================================================================
-- 8. Column additions on existing tables
-- ===========================================================================

-- bookings: add rate snapshot columns + legal fee
alter table public.bookings
  add column if not exists service_fee_rate_pct numeric(5,2),
  add column if not exists commission_rate_pct numeric(5,2),
  add column if not exists legal_fee_kobo bigint not null default 0,
  add column if not exists legal_fee_rate_pct numeric(5,2);

-- rentable_units: add landlord-configured rate columns
alter table public.rentable_units
  add column if not exists legal_fee_rate_pct numeric(5,2) default 0,
  add column if not exists caution_deposit_rate_pct numeric(5,2) default 0;

-- referrals: add booking_id for deterministic commission attribution
alter table public.referrals
  add column if not exists booking_id uuid references public.bookings(id) on delete set null;

-- refunds: add liability split columns
alter table public.refunds
  add column if not exists landlord_liable_kobo bigint not null default 0,
  add column if not exists platform_liable_kobo bigint not null default 0;

-- payouts: add commission rate snapshot + second approver columns
alter table public.payouts
  add column if not exists commission_rate_pct numeric(5,2),
  add column if not exists approved_by_2 uuid references public.profiles(id),
  add column if not exists approved_at_2 timestamptz;

-- profiles: add referral_code (fix the lookup bug — code queries profiles, column was on agent_profiles only)
alter table public.profiles
  add column if not exists referral_code text unique;

-- Backfill referral_code from agent_profiles to profiles for existing agents
update public.profiles p
  set referral_code = ap.referral_code
  from public.agent_profiles ap
  where p.id = ap.user_id
    and p.referral_code is null
    and ap.referral_code is not null;

-- ===========================================================================
-- 9. New platform settings
-- ===========================================================================

insert into public.platform_settings (key, label, description, type, value, unit, category, requires_reauth)
values
  ('payout.fee_percentage', 'Landlord payout fee', 'Percentage deducted from landlord payout net amount. Default 0% (not charged). Super Admin can configure.', 'percentage', '0', '%', 'commission', true),
  ('agent_commission.payout_threshold_kobo', 'Agent commission payout threshold', 'Minimum commission balance (in kobo) required before monthly payout is processed. Default ₦10,000.', 'number', '1000000', 'kobo', 'commission', true),
  ('agent_commission.cooling_off_days', 'Agent commission cooling-off period', 'Days after commission is earned before it becomes eligible for payout (chargeback protection). Default 30 days.', 'number', '30', 'days', 'commission', false)
on conflict (key) do nothing;

-- ===========================================================================
-- 10. RLS policies on new tables
-- ===========================================================================

-- system_users: all authenticated can read; super_admin only can write
alter table public.system_users enable row level security;
drop policy if exists "system_users read" on public.system_users;
create policy "system_users read" on public.system_users for select to authenticated using (true);
drop policy if exists "system_users super_admin write" on public.system_users;
create policy "system_users super_admin write" on public.system_users for all to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role = 'super_admin'))
  with check (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role = 'super_admin'));

-- agent_commissions: agent sees own; finance_admin/super_admin see all; no direct INSERT/UPDATE/DELETE
alter table public.agent_commissions enable row level security;
drop policy if exists "agent_commissions agent read own" on public.agent_commissions;
create policy "agent_commissions agent read own" on public.agent_commissions for select to authenticated
  using (
    agent_id = auth.uid()
    or exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin', 'super_admin'))
  );
-- No INSERT/UPDATE/DELETE policy — only via SECURITY DEFINER RPCs

-- student_property_fees_paid: student sees own; admin sees all; no direct writes
alter table public.student_property_fees_paid enable row level security;
drop policy if exists "student_property_fees_paid student read own" on public.student_property_fees_paid;
create policy "student_property_fees_paid student read own" on public.student_property_fees_paid for select to authenticated
  using (
    student_id = auth.uid()
    or exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin', 'super_admin', 'landlord'))
  );

-- chart_of_accounts: all authenticated can read; super_admin only can write
alter table public.chart_of_accounts enable row level security;
drop policy if exists "chart_of_accounts read" on public.chart_of_accounts;
create policy "chart_of_accounts read" on public.chart_of_accounts for select to authenticated using (true);

-- journal_entries: finance_admin/super_admin only
alter table public.journal_entries enable row level security;
drop policy if exists "journal_entries finance read" on public.journal_entries;
create policy "journal_entries finance read" on public.journal_entries for select to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin', 'super_admin')));

-- journal_lines: finance_admin/super_admin only
alter table public.journal_lines enable row level security;
drop policy if exists "journal_lines finance read" on public.journal_lines;
create policy "journal_lines finance read" on public.journal_lines for select to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin', 'super_admin')));

-- refund_components: finance_admin/super_admin only (students see via refunds table)
alter table public.refund_components enable row level security;
drop policy if exists "refund_components finance read" on public.refund_components;
create policy "refund_components finance read" on public.refund_components for select to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin', 'super_admin')));

-- ===========================================================================
-- 11. Comments
-- ===========================================================================

comment on table public.system_users is
  'System user identities for audit attribution when auth.uid() is null (webhooks, cron jobs). Replaces the sentinel UUID.';
comment on table public.agent_commissions is
  'Tracks the 10% allocation per booking. Beneficiary is agent (referred first booking) or netlodge (non-referred/different-property). Unique on booking_id prevents duplicates.';
comment on table public.student_property_fees_paid is
  'Tracks one-time caution deposit and legal fee payments per student+property. Unique on (student_id, property_id, fee_type) prevents re-charging on renewal.';
comment on table public.chart_of_accounts is
  'Double-entry chart of accounts. 13 accounts covering assets, liabilities, revenue, and expenses.';
comment on table public.journal_entries is
  'Balanced double-entry journal headers. Immutable (only status can change). Reversal support via reversal_of/reversed_by self-reference.';
comment on table public.journal_lines is
  'Debit/credit lines. Each line has either debit or credit > 0 (not both). Balance enforced by trigger.';
comment on table public.refund_components is
  'Tracks each financial component treatment in a refund. Supports component-based refund architecture where service fee is non-refundable.';
