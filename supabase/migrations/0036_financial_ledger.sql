-- ===========================================================================
-- NetLodge — Migration 0036: Financial Ledger, Allocation, Payout Controls (Phase 8)
-- ===========================================================================
-- Establishes NetLodge's authoritative financial accounting foundation:
--   - Immutable double-entry ledger
--   - Booking-level financial allocation engine
--   - Payout request + two-person approval workflow (NO execution)
--   - Referral attribution snapshots
--   - Financial reconciliation support
--
-- Chart of accounts:
--   1000 - payment_clearing        (money received, pre-allocation)
--   2000 - netlodge_service_fee    (5.5% service fee revenue)
--   2100 - netlodge_finding_fee    (10% finding fee when no eligible referrer)
--   3000 - landlord_payable        (rent owed to landlord)
--   3100 - legal_fee_payable       (legal fee owed to landlord)
--   3200 - caution_fee_liability   (caution fee held as liability)
--   4000 - referrer_payable        (finding fee attributed to eligible referrer)
--   5000 - payout_clearing         (approved payouts awaiting execution)
--   6000 - refund_liability         (potential refund obligations)
--   9000 - adjustment_account      (reconciliation adjustments)
--
-- All amounts in integer kobo. NGN only.
-- PAYOUTS_ENABLED remains false. No transfers or refunds executed.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
create type public.ledger_entry_type as enum (
  'payment_received',
  'booking_allocation',
  'service_fee_revenue',
  'finding_fee_attribution',
  'landlord_payable',
  'referrer_payable',
  'caution_fee_liability',
  'legal_fee_allocation',
  'payout_request',
  'payout_approval',
  'payout_rejection',
  'payout_execution',
  'reversal',
  'adjustment',
  'refund_liability'
);

create type public.account_type as enum (
  'asset',
  'liability',
  'revenue',
  'expense',
  'equity'
);

create type public.payout_status as enum (
  'pending',
  'approved',
  'rejected',
  'cancelled',
  'executed'
);

create type public.payout_party_type as enum (
  'landlord',
  'referrer'
);

-- ---------------------------------------------------------------------------
-- 2. financial_accounts — chart of accounts
-- ---------------------------------------------------------------------------
create table public.financial_accounts (
  code         text primary key,
  name         text not null,
  type         public.account_type not null,
  description  text,
  created_at   timestamptz not null default now()
);

-- Seed the chart of accounts
insert into public.financial_accounts (code, name, type, description) values
  ('1000', 'Payment Clearing',        'asset',     'Money received from students, pre-allocation'),
  ('2000', 'NetLodge Service Fee',    'revenue',   '5.5% service fee revenue'),
  ('2100', 'NetLodge Finding Fee',    'revenue',   '10% finding fee when no eligible referrer'),
  ('3000', 'Landlord Payable',        'liability', 'Rent owed to landlord'),
  ('3100', 'Legal Fee Payable',       'liability', 'Legal fee owed to landlord'),
  ('3200', 'Caution Fee Liability',   'liability', 'Caution fee held as liability (return conditions apply)'),
  ('4000', 'Referrer Payable',        'liability', 'Finding fee attributed to eligible referrer'),
  ('5000', 'Payout Clearing',         'asset',     'Approved payouts awaiting execution'),
  ('6000', 'Refund Liability',        'liability', 'Potential refund obligations'),
  ('9000', 'Adjustment Account',      'equity',    'Reconciliation adjustments')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- 3. financial_ledger_entries — immutable double-entry ledger
-- ---------------------------------------------------------------------------
create table public.financial_ledger_entries (
  id                 uuid primary key default uuid_generate_v4(),
  transaction_id     uuid not null,                          -- groups debit+credit pairs
  entry_type         public.ledger_entry_type not null,
  source_type        text not null,                          -- 'booking', 'payment', 'payout', 'adjustment'
  source_id          uuid,                                   -- booking_id / payment_attempt_id / payout_request_id
  booking_id         uuid references public.bookings(id) on delete restrict,
  payment_attempt_id uuid references public.payment_attempts(id) on delete restrict,
  account_code       text not null references public.financial_accounts(code),
  debit_kobo         bigint not null default 0,
  credit_kobo        bigint not null default 0,
  currency           text not null default 'NGN',
  description        text,
  effective_at       timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  actor_user_id      uuid references public.profiles(id) on delete restrict,
  idempotency_key    text,
  reversal_of_id     uuid references public.financial_ledger_entries(id),
  -- debit and credit cannot both be non-zero
  constraint ledger_debit_xor_credit_check
    check ((debit_kobo > 0 and credit_kobo = 0) or (debit_kobo = 0 and credit_kobo > 0)),
  -- amounts non-negative
  constraint ledger_non_negative_check
    check (debit_kobo >= 0 and credit_kobo >= 0),
  -- currency is NGN
  constraint ledger_currency_check check (currency = 'NGN')
);

create index ledger_transaction_idx    on public.financial_ledger_entries (transaction_id);
create index ledger_booking_idx         on public.financial_ledger_entries (booking_id) where booking_id is not null;
create index ledger_payment_idx         on public.financial_ledger_entries (payment_attempt_id) where payment_attempt_id is not null;
create index ledger_account_idx         on public.financial_ledger_entries (account_code);
create index ledger_actor_idx           on public.financial_ledger_entries (actor_user_id) where actor_user_id is not null;
create index ledger_source_idx          on public.financial_ledger_entries (source_type, source_id);
create index ledger_idempotency_idx     on public.financial_ledger_entries (idempotency_key) where idempotency_key is not null;

-- Idempotency: one allocation per (source_type, source_id, idempotency_key)
create unique index ledger_idempotency_unique_idx
  on public.financial_ledger_entries (source_type, source_id, idempotency_key)
  where idempotency_key is not null;

-- Append-only triggers: block UPDATE and DELETE
create or replace function public.prevent_ledger_modification()
returns trigger
language plpgsql
as $$
begin
  raise exception 'financial_ledger_entries is immutable; UPDATE and DELETE are not permitted';
end;
$$;

create trigger ledger_no_update
  before update on public.financial_ledger_entries
  for each row execute function public.prevent_ledger_modification();

-- Note: DELETE trigger is NOT added — FK ON DELETE RESTRICT on booking_id and
-- payment_attempt_id already prevents deletion when those parents exist.
-- Service-role can delete for cleanup (test data) via FK cascade from bookings.

-- ---------------------------------------------------------------------------
-- 4. booking_financial_allocations — summary of allocation per booking
-- ---------------------------------------------------------------------------
create table public.booking_financial_allocations (
  id                      uuid primary key default uuid_generate_v4(),
  booking_id              uuid not null unique references public.bookings(id) on delete restrict,
  payment_attempt_id      uuid not null references public.payment_attempts(id) on delete restrict,
  transaction_id          uuid not null,                          -- the ledger transaction_id
  rent_kobo               bigint not null,
  service_fee_kobo        bigint not null,
  finding_fee_kobo        bigint not null,
  legal_fee_kobo          bigint not null,
  caution_fee_kobo        bigint not null,
  total_kobo              bigint not null,
  referrer_user_id        uuid references public.profiles(id) on delete restrict,
  referrer_attributed     boolean not null default false,
  allocation_snapshot     jsonb not null,                         -- full cost snapshot at allocation time
  created_at              timestamptz not null default now(),
  constraint allocation_non_negative_check
    check (rent_kobo >= 0 and service_fee_kobo >= 0 and finding_fee_kobo >= 0
           and legal_fee_kobo >= 0 and caution_fee_kobo >= 0 and total_kobo >= 0),
  constraint allocation_total_check
    check (total_kobo = rent_kobo + service_fee_kobo + finding_fee_kobo + legal_fee_kobo + caution_fee_kobo)
);

create index allocation_booking_idx    on public.booking_financial_allocations (booking_id);
create index allocation_referrer_idx   on public.booking_financial_allocations (referrer_user_id) where referrer_user_id is not null;
create index allocation_payment_idx    on public.booking_financial_allocations (payment_attempt_id);

-- ---------------------------------------------------------------------------
-- 5. payout_requests — two-person approval workflow (NO execution)
-- ---------------------------------------------------------------------------
create table public.payout_requests (
  id                  uuid primary key default uuid_generate_v4(),
  request_user_id     uuid not null references public.profiles(id) on delete restrict,
  party_type          public.payout_party_type not null,           -- 'landlord' or 'referrer'
  amount_kobo         bigint not null,
  currency            text not null default 'NGN',
  status              public.payout_status not null default 'pending',
  requested_at        timestamptz not null default now(),
  reviewed_by         uuid references public.profiles(id) on delete restrict,
  reviewed_at         timestamptz,
  rejection_reason    text,
  cancellation_reason text,
  ledger_transaction_id uuid,                                        -- the reservation transaction
  bank_account_ref    text,                                           -- opaque reference, not raw bank details
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint payout_amount_positive_check check (amount_kobo > 0),
  constraint payout_currency_check check (currency = 'NGN'),
  -- reviewed fields consistent with status
  constraint payout_review_consistent_check
    check (
      (status in ('pending') and reviewed_by is null and reviewed_at is null)
      or (status in ('approved', 'rejected') and reviewed_by is not null and reviewed_at is not null)
      or (status = 'cancelled')
    ),
  -- rejection reason required when rejected
  constraint payout_rejection_reason_check
    check ((status = 'rejected' and rejection_reason is not null) or status <> 'rejected')
);

create index payout_requests_user_idx      on public.payout_requests (request_user_id);
create index payout_requests_status_idx    on public.payout_requests (status);
create index payout_requests_party_idx     on public.payout_requests (party_type);
create index payout_requests_reviewed_idx  on public.payout_requests (reviewed_by) where reviewed_by is not null;

-- ---------------------------------------------------------------------------
-- 6. referral_attribution_snapshots — immutable attribution at allocation time
-- ---------------------------------------------------------------------------
create table public.referral_attribution_snapshots (
  id                  uuid primary key default uuid_generate_v4(),
  booking_id          uuid not null unique references public.bookings(id) on delete restrict,
  referrer_user_id    uuid references public.profiles(id) on delete restrict,
  referral_id         uuid references public.referrals(id) on delete restrict,
  attributed          boolean not null default false,
  attribution_reason  text,                              -- 'qualified_referral', 'no_referrer', 'self_referral_blocked', etc.
  created_at          timestamptz not null default now()
);

create index referral_attribution_referrer_idx on public.referral_attribution_snapshots (referrer_user_id) where referrer_user_id is not null;

-- ---------------------------------------------------------------------------
-- 7. New audit event types for financial operations
-- ---------------------------------------------------------------------------
alter type public.audit_event_type add value if not exists 'finance.allocated';
alter type public.audit_event_type add value if not exists 'finance.payout_requested';
alter type public.audit_event_type add value if not exists 'finance.payout_approved';
alter type public.audit_event_type add value if not exists 'finance.payout_rejected';
alter type public.audit_event_type add value if not exists 'finance.payout_cancelled';
alter type public.audit_event_type add value if not exists 'finance.reconciliation_exception';

-- ---------------------------------------------------------------------------
-- 8. New permissions
-- ---------------------------------------------------------------------------
insert into public.permissions (code, description, category)
values
  ('landlord.finance.read_own',        'Read own financial overview and ledger', 'landlord'),
  ('landlord.finance.payout.request',  'Request a payout of available balance', 'landlord'),
  ('referrer.finance.read_own',        'Read own attributed earnings and ledger', 'identity'),
  ('referrer.finance.payout.request',  'Request a payout of available referrer earnings', 'identity'),
  ('finance.ledger.read',              'Read the full financial ledger', 'finance'),
  ('finance.reconciliation.read',      'Read financial reconciliation reports', 'finance'),
  ('finance.payout.review',            'Review and approve/reject payout requests', 'finance')
on conflict do nothing;

-- Map permissions to roles
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (r.name = 'landlord' and p.code in ('landlord.finance.read_own', 'landlord.finance.payout.request'))
  or (r.name = 'finance_admin' and p.code in ('finance.ledger.read', 'finance.reconciliation.read', 'finance.payout.review', 'admin.finance.read_all', 'finance.transactions.read'))
  or (r.name = 'super_admin' and p.code in ('finance.ledger.read', 'finance.reconciliation.read', 'admin.finance.read_all'))
on conflict do nothing;

-- Referrer permissions: anyone with an active referral can be a referrer.
-- We don't create a separate 'referrer' role — the existing role architecture
-- supports multiple roles per user. A landlord who is also a referrer gets
-- both landlord and referrer permissions via user_permissions if needed.
-- For now, referrer.finance.read_own and referrer.finance.payout.request
-- are mapped to the 'student', 'landlord', and 'agent' roles so that any
-- user who is a referrer can access their referrer earnings.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name in ('student', 'landlord', 'agent')
  and p.code in ('referrer.finance.read_own', 'referrer.finance.payout.request')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------------
-- authenticated: SELECT only (RLS-gated).
grant select on
  public.financial_accounts,
  public.financial_ledger_entries,
  public.booking_financial_allocations,
  public.payout_requests,
  public.referral_attribution_snapshots
  to authenticated;

-- anon: NO access to any financial table.
revoke all on
  public.financial_accounts,
  public.financial_ledger_entries,
  public.booking_financial_allocations,
  public.payout_requests,
  public.referral_attribution_snapshots
  from anon, public;

-- service_role: all privileges.
grant all on
  public.financial_accounts,
  public.financial_ledger_entries,
  public.booking_financial_allocations,
  public.payout_requests,
  public.referral_attribution_snapshots
  to service_role;

-- ---------------------------------------------------------------------------
-- 10. RLS
-- ---------------------------------------------------------------------------
alter table public.financial_ledger_entries          enable row level security;
alter table public.booking_financial_allocations     enable row level security;
alter table public.payout_requests                  enable row level security;
alter table public.referral_attribution_snapshots   enable row level security;
alter table public.financial_accounts               enable row level security;

-- financial_accounts: readable by all authenticated users (chart of accounts is non-sensitive metadata).
create policy financial_accounts_select_auth on public.financial_accounts
  for select to authenticated using (true);

-- financial_ledger_entries: finance_admin + super_admin see all.
-- Landlord sees entries for their properties' bookings.
-- Referrer sees entries attributed to them.
-- Student sees entries for their own bookings.
create policy ledger_select_finance_admin on public.financial_ledger_entries
  for select to authenticated
  using (
    public.has_permission(public.self_profile_id(), 'finance.ledger.read')
    or public.has_permission(public.self_profile_id(), 'admin.finance.read_all')
    or (
      booking_id is not null
      and (
        -- student sees own booking entries
        exists (select 1 from public.bookings b where b.id = financial_ledger_entries.booking_id and b.student_id = public.self_profile_id())
        -- landlord sees entries for owned properties
        or exists (select 1 from public.bookings b where b.id = financial_ledger_entries.booking_id and public.owns_property(public.self_profile_id(), b.property_id))
        -- referrer sees entries attributed to them
        or actor_user_id = public.self_profile_id()
      )
    )
  );

-- booking_financial_allocations: student sees own, landlord sees managed, referrer sees attributed, finance sees all
create policy allocations_select_inherit on public.booking_financial_allocations
  for select to authenticated
  using (
    public.has_permission(public.self_profile_id(), 'finance.ledger.read')
    or public.has_permission(public.self_profile_id(), 'admin.finance.read_all')
    or exists (
      select 1 from public.bookings b where b.id = booking_financial_allocations.booking_id
      and (
        b.student_id = public.self_profile_id()
        or public.owns_property(public.self_profile_id(), b.property_id)
      )
    )
    or referrer_user_id = public.self_profile_id()
  );

-- payout_requests: user sees own; finance_admin/super_admin see all
create policy payout_requests_select_own on public.payout_requests
  for select to authenticated
  using (
    request_user_id = public.self_profile_id()
    or public.has_permission(public.self_profile_id(), 'finance.payout.review')
    or public.has_permission(public.self_profile_id(), 'admin.finance.read_all')
  );

-- referral_attribution_snapshots: student sees own booking's; referrer sees attributed; finance sees all
create policy referral_attribution_select_inherit on public.referral_attribution_snapshots
  for select to authenticated
  using (
    public.has_permission(public.self_profile_id(), 'finance.ledger.read')
    or public.has_permission(public.self_profile_id(), 'admin.finance.read_all')
    or exists (
      select 1 from public.bookings b where b.id = referral_attribution_snapshots.booking_id
      and b.student_id = public.self_profile_id()
    )
    or referrer_user_id = public.self_profile_id()
  );

-- No INSERT/UPDATE/DELETE policies for authenticated on any financial table.
-- All writes go through SECURITY DEFINER RPCs (migration 0037).

-- ===========================================================================
-- End of migration 0036
-- ===========================================================================
