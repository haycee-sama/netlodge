-- ===========================================================================
-- NetLodge — Migration 0031: Booking Engine schema (Phase 6)
-- ===========================================================================
-- Introduces the booking domain: bookings, booking_items, booking_cost_breakdowns,
-- booking_status_history, booking_cancellations, booking_checkins,
-- booking_checkouts, booking_idempotency_keys.
--
-- Deferred: booking_documents (Phase 6 §15 — not required for the initial
-- booking lifecycle; documented as deferred).
--
-- Design decisions:
--   * One unit per booking (booking_items has a UNIQUE constraint on booking_id).
--     The blueprint's primary lifecycle operates on individual bookable units;
--     multi-unit bookings would add complexity without a real requirement.
--   * Cost snapshot is immutable once written (no UPDATE policy on
--     booking_cost_breakdowns; only the SECURITY DEFINER RPC inserts it).
--   * Status history is append-only (no UPDATE/DELETE policy; trigger
--     prevents modification).
--   * Double-booking prevention uses SELECT ... FOR UPDATE on the units row
--     + a count of overlapping active bookings inside the same transaction
--     (see migration 0032 create_booking). The btree_gist extension is NOT
--     installed — we avoid exclusion constraints to keep the migration
--     dependency-free.
--   * Hold expiry is a TIMESTAMP on the booking row. Availability queries
--     treat pending_payment bookings with hold_expires_at <= now() as
--     expired EVEN IF the expiry worker has not yet transitioned them to
--     'expired' status. This keeps availability correct without a worker.
--
-- All amounts are stored in kobo (integer). The API/UI converts to naira
-- for display. Currency is recorded per snapshot (default NGN).
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. New enum types
-- ---------------------------------------------------------------------------
create type public.booking_status as enum (
  'draft',
  'pending_payment',
  'payment_processing',
  'confirmed',
  'checked_in',
  'occupied',
  'checked_out',
  'completed',
  'cancelled',
  'expired'
);

create type public.booking_status_source as enum (
  'student_api',
  'landlord_api',
  'agent_api',
  'system',
  'rpc'
);

create type public.rental_period as enum (
  'annual',
  'quarterly',
  'semester',
  'monthly'
);

-- Add new audit event types for booking lifecycle.
-- Existing audit_event_type enum already covers payment.* / refund.* / payout.*;
-- we only add booking.* + hold.* events.
alter type public.audit_event_type add value if not exists 'booking.created';
alter type public.audit_event_type add value if not exists 'booking.cancelled';
alter type public.audit_event_type add value if not exists 'booking.checked_in';
alter type public.audit_event_type add value if not exists 'booking.checked_out';
alter type public.audit_event_type add value if not exists 'hold.created';
alter type public.audit_event_type add value if not exists 'hold.expired';

-- ---------------------------------------------------------------------------
-- 2. bookings
-- ---------------------------------------------------------------------------
create table public.bookings (
  id                  uuid primary key default uuid_generate_v4(),
  reference           text not null unique,
  student_id          uuid not null references public.profiles(id) on delete restrict,
  property_id         uuid not null references public.properties(id) on delete restrict,
  status              public.booking_status not null default 'pending_payment',
  check_in_date       date not null,
  check_out_date      date not null,
  rental_period       public.rental_period not null default 'annual',
  hold_expires_at     timestamptz,
  cancellation_reason text,
  cancelled_at        timestamptz,
  cancelled_by        uuid references public.profiles(id) on delete restrict,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- check_in_date must be before check_out_date
  constraint bookings_date_order_check
    check (check_in_date < check_out_date),
  -- hold_expires_at is only meaningful in pending_payment / payment_processing
  constraint bookings_hold_expires_when_pending_check
    check (
      (hold_expires_at is not null and status in ('pending_payment', 'payment_processing'))
      or hold_expires_at is null
    ),
  -- cancellation fields are consistent: if cancelled_at is set, status='cancelled'
  -- and cancelled_by is set.
  constraint bookings_cancellation_consistent_check
    check (
      (cancelled_at is null and cancelled_by is null and cancellation_reason is null and status <> 'cancelled')
      or (cancelled_at is not null and cancelled_by is not null and cancellation_reason is not null and status = 'cancelled')
    )
);

create index bookings_student_idx          on public.bookings (student_id);
create index bookings_property_idx         on public.bookings (property_id);
create index bookings_status_idx           on public.bookings (status);
create index bookings_hold_expires_idx     on public.bookings (hold_expires_at) where hold_expires_at is not null;
create index bookings_check_in_date_idx    on public.bookings (check_in_date);
create index bookings_reference_idx        on public.bookings (reference);

-- Composite index for the availability overlap query:
--   SELECT count(*) FROM bookings
--   WHERE unit_id-related-via-booking_items AND status IN (...)
--   AND check_in_date < p_check_out AND check_out_date > p_check_in
-- The unit_id lookup goes through booking_items; we index bookings by
-- (status, check_in_date, check_out_date) to support that join efficiently.
create index bookings_availability_idx on public.bookings (status, check_in_date, check_out_date);

-- ---------------------------------------------------------------------------
-- 3. booking_items — one unit per booking (UNIQUE on booking_id)
-- ---------------------------------------------------------------------------
create table public.booking_items (
  id                   uuid primary key default uuid_generate_v4(),
  booking_id           uuid not null unique references public.bookings(id) on delete cascade,
  property_id          uuid not null references public.properties(id) on delete restrict,
  unit_id              uuid not null references public.units(id) on delete restrict,
  unit_name_snapshot   text not null,
  unit_type_snapshot   text not null,
  rent_kobo_snapshot   bigint not null,
  created_at           timestamptz not null default now()
  -- The "unit belongs to property" rule is enforced by a trigger below
  -- (PostgreSQL CHECK constraints cannot contain subqueries).
);

create index booking_items_unit_idx    on public.booking_items (unit_id);
create index booking_items_property_idx on public.booking_items (property_id);

-- Trigger: validate that the unit belongs to the property named on the item.
create or replace function public.validate_booking_item_unit_property()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_unit_property_id uuid;
begin
  select property_id into v_unit_property_id from public.units where id = new.unit_id;
  if v_unit_property_id is null then
    raise exception 'unit_id % does not exist', new.unit_id;
  end if;
  if v_unit_property_id <> new.property_id then
    raise exception 'unit_id % does not belong to property_id %', new.unit_id, new.property_id;
  end if;
  return new;
end;
$$;

create trigger booking_items_validate_unit_property
  before insert on public.booking_items
  for each row execute function public.validate_booking_item_unit_property();

-- ---------------------------------------------------------------------------
-- 4. booking_cost_breakdowns — immutable financial snapshot (1 per booking)
-- ---------------------------------------------------------------------------
create table public.booking_cost_breakdowns (
  id                       uuid primary key default uuid_generate_v4(),
  booking_id               uuid not null unique references public.bookings(id) on delete cascade,
  rent_kobo                bigint not null,
  service_fee_kobo         bigint not null,
  finding_fee_kobo         bigint not null,
  legal_fee_kobo           bigint not null,
  caution_fee_kobo         bigint not null,
  total_kobo               bigint not null,
  currency                 text not null default 'NGN',
  rental_period            public.rental_period not null,
  service_fee_rate_pct     numeric(5,4) not null,
  finding_fee_rate_pct     numeric(5,4) not null,
  referrer_user_id         uuid references public.profiles(id) on delete restrict,
  fee_rule_version         text not null,
  created_at               timestamptz not null default now(),
  -- all amounts non-negative
  constraint booking_cost_non_negative_check
    check (rent_kobo >= 0 and service_fee_kobo >= 0 and finding_fee_kobo >= 0
           and legal_fee_kobo >= 0 and caution_fee_kobo >= 0 and total_kobo >= 0),
  -- total = rent + service + finding + legal + caution
  constraint booking_cost_total_check
    check (total_kobo = rent_kobo + service_fee_kobo + finding_fee_kobo + legal_fee_kobo + caution_fee_kobo)
);

create index booking_cost_referrer_idx on public.booking_cost_breakdowns (referrer_user_id) where referrer_user_id is not null;

-- ---------------------------------------------------------------------------
-- 5. booking_status_history — append-only transition log
-- ---------------------------------------------------------------------------
create table public.booking_status_history (
  id              uuid primary key default uuid_generate_v4(),
  booking_id      uuid not null references public.bookings(id) on delete cascade,
  previous_status public.booking_status,
  new_status      public.booking_status not null,
  changed_by      uuid not null references public.profiles(id) on delete restrict,
  reason          text,
  source          public.booking_status_source not null,
  changed_at      timestamptz not null default now()
);

create index booking_status_history_booking_idx on public.booking_status_history (booking_id, changed_at desc);

-- Append-only trigger: prevent UPDATE and DELETE on status history.
create or replace function public.prevent_booking_status_history_modification()
returns trigger
language plpgsql
as $$
begin
  raise exception 'booking_status_history is append-only; UPDATE and DELETE are not permitted';
end;
$$;

create trigger booking_status_history_no_update
  before update on public.booking_status_history
  for each row execute function public.prevent_booking_status_history_modification();

create trigger booking_status_history_no_delete
  before delete on public.booking_status_history
  for each row execute function public.prevent_booking_status_history_modification();

-- ---------------------------------------------------------------------------
-- 6. booking_cancellations — 1 row per cancelled booking
-- ---------------------------------------------------------------------------
create table public.booking_cancellations (
  id            uuid primary key default uuid_generate_v4(),
  booking_id    uuid not null unique references public.bookings(id) on delete cascade,
  cancelled_by  uuid not null references public.profiles(id) on delete restrict,
  reason        text not null,
  cancelled_at  timestamptz not null default now()
);

create index booking_cancellations_booking_idx on public.booking_cancellations (booking_id);

-- ---------------------------------------------------------------------------
-- 7. booking_checkins — 1 row per checked-in booking
-- ---------------------------------------------------------------------------
create table public.booking_checkins (
  id              uuid primary key default uuid_generate_v4(),
  booking_id      uuid not null unique references public.bookings(id) on delete cascade,
  checked_in_by   uuid not null references public.profiles(id) on delete restrict,
  checked_in_at   timestamptz not null default now(),
  notes           text
);

create index booking_checkins_booking_idx on public.booking_checkins (booking_id);

-- ---------------------------------------------------------------------------
-- 8. booking_checkouts — 1 row per checked-out booking
-- ---------------------------------------------------------------------------
create table public.booking_checkouts (
  id              uuid primary key default uuid_generate_v4(),
  booking_id      uuid not null unique references public.bookings(id) on delete cascade,
  checked_out_by  uuid not null references public.profiles(id) on delete restrict,
  checked_out_at  timestamptz not null default now(),
  notes           text
);

create index booking_checkouts_booking_idx on public.booking_checkouts (booking_id);

-- ---------------------------------------------------------------------------
-- 9. booking_idempotency_keys — duplicate-submission prevention
-- ---------------------------------------------------------------------------
create table public.booking_idempotency_keys (
  id            uuid primary key default uuid_generate_v4(),
  key           text not null,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  operation     text not null,
  booking_id    uuid references public.bookings(id) on delete set null,
  request_hash  text not null,
  created_at    timestamptz not null default now(),
  -- one operation per (user, key)
  unique (user_id, key, operation)
);

create index booking_idempotency_user_key_idx on public.booking_idempotency_keys (user_id, key, operation);

-- ---------------------------------------------------------------------------
-- 10. Grants
-- ---------------------------------------------------------------------------
-- authenticated gets SELECT on all booking tables (RLS will gate row access).
-- INSERT/UPDATE/DELETE are granted to authenticated for the tables that the
-- SECURITY DEFINER RPCs write into — BUT RLS will have no INSERT/UPDATE/DELETE
-- policies, so authenticated cannot write directly. The RPCs (owned by postgres)
-- bypass RLS and are the sole write path.
grant select on
  public.bookings,
  public.booking_items,
  public.booking_cost_breakdowns,
  public.booking_status_history,
  public.booking_cancellations,
  public.booking_checkins,
  public.booking_checkouts,
  public.booking_idempotency_keys
  to authenticated, anon;

-- anon gets SELECT on bookings/items/cost/history ONLY for published-property
-- bookings (RLS). anon gets NO access to idempotency_keys (private).
revoke select on public.booking_idempotency_keys from anon;

-- service_role retains all privileges (trusted server-side path).
grant all on
  public.bookings,
  public.booking_items,
  public.booking_cost_breakdowns,
  public.booking_status_history,
  public.booking_cancellations,
  public.booking_checkins,
  public.booking_checkouts,
  public.booking_idempotency_keys
  to service_role;

-- ---------------------------------------------------------------------------
-- 11. RLS policies
-- ---------------------------------------------------------------------------
alter table public.bookings                  enable row level security;
alter table public.booking_items             enable row level security;
alter table public.booking_cost_breakdowns   enable row level security;
alter table public.booking_status_history    enable row level security;
alter table public.booking_cancellations     enable row level security;
alter table public.booking_checkins          enable row level security;
alter table public.booking_checkouts         enable row level security;
alter table public.booking_idempotency_keys  enable row level security;

-- bookings: student sees own; landlord/agent see bookings for properties they manage;
-- admin sees all (operations.properties.read_all); anon sees only bookings for
-- published properties (limited public discovery of a booking's existence).
create policy bookings_select_own_or_manager on public.bookings
  for select to authenticated
  using (
    student_id = public.self_profile_id()
    or public.owns_property(public.self_profile_id(), property_id)
    or public.has_active_assignment(public.self_profile_id(), property_id)
    or public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
  );

create policy bookings_select_published_anon on public.bookings
  for select to anon
  using (
    exists (select 1 from public.properties p where p.id = bookings.property_id and p.status = 'published')
  );

-- No INSERT/UPDATE/DELETE policies for authenticated on bookings — all writes
-- go through the SECURITY DEFINER RPCs (owned by postgres, bypass RLS).
-- (service_role bypasses RLS by default.)

-- booking_items / booking_cost_breakdowns / booking_status_history /
-- booking_cancellations / booking_checkins / booking_checkouts:
-- SELECT gated by parent booking visibility.
create policy booking_items_select_inherit on public.booking_items
  for select to authenticated
  using (
    exists (select 1 from public.bookings b where b.id = booking_items.booking_id
            and (b.student_id = public.self_profile_id()
                 or public.owns_property(public.self_profile_id(), b.property_id)
                 or public.has_active_assignment(public.self_profile_id(), b.property_id)
                 or public.has_permission(public.self_profile_id(), 'operations.properties.read_all')))
  );

create policy booking_items_select_published_anon on public.booking_items
  for select to anon
  using (
    exists (select 1 from public.bookings b
            join public.properties p on p.id = b.property_id
            where b.id = booking_items.booking_id and p.status = 'published')
  );

create policy booking_cost_select_inherit on public.booking_cost_breakdowns
  for select to authenticated
  using (
    exists (select 1 from public.bookings b where b.id = booking_cost_breakdowns.booking_id
            and (b.student_id = public.self_profile_id()
                 or public.owns_property(public.self_profile_id(), b.property_id)
                 or public.has_active_assignment(public.self_profile_id(), b.property_id)
                 or public.has_permission(public.self_profile_id(), 'operations.properties.read_all')))
  );

create policy booking_cost_select_published_anon on public.booking_cost_breakdowns
  for select to anon
  using (
    exists (select 1 from public.bookings b
            join public.properties p on p.id = b.property_id
            where b.id = booking_cost_breakdowns.booking_id and p.status = 'published')
  );

create policy booking_history_select_inherit on public.booking_status_history
  for select to authenticated
  using (
    exists (select 1 from public.bookings b where b.id = booking_status_history.booking_id
            and (b.student_id = public.self_profile_id()
                 or public.owns_property(public.self_profile_id(), b.property_id)
                 or public.has_active_assignment(public.self_profile_id(), b.property_id)
                 or public.has_permission(public.self_profile_id(), 'operations.properties.read_all')))
  );

create policy booking_history_select_published_anon on public.booking_status_history
  for select to anon
  using (
    exists (select 1 from public.bookings b
            join public.properties p on p.id = b.property_id
            where b.id = booking_status_history.booking_id and p.status = 'published')
  );

create policy booking_cancellations_select_inherit on public.booking_cancellations
  for select to authenticated
  using (
    exists (select 1 from public.bookings b where b.id = booking_cancellations.booking_id
            and (b.student_id = public.self_profile_id()
                 or public.owns_property(public.self_profile_id(), b.property_id)
                 or public.has_active_assignment(public.self_profile_id(), b.property_id)
                 or public.has_permission(public.self_profile_id(), 'operations.properties.read_all')))
  );

create policy booking_checkins_select_inherit on public.booking_checkins
  for select to authenticated
  using (
    exists (select 1 from public.bookings b where b.id = booking_checkins.booking_id
            and (b.student_id = public.self_profile_id()
                 or public.owns_property(public.self_profile_id(), b.property_id)
                 or public.has_active_assignment(public.self_profile_id(), b.property_id)
                 or public.has_permission(public.self_profile_id(), 'operations.properties.read_all')))
  );

create policy booking_checkouts_select_inherit on public.booking_checkouts
  for select to authenticated
  using (
    exists (select 1 from public.bookings b where b.id = booking_checkouts.booking_id
            and (b.student_id = public.self_profile_id()
                 or public.owns_property(public.self_profile_id(), b.property_id)
                 or public.has_active_assignment(public.self_profile_id(), b.property_id)
                 or public.has_permission(public.self_profile_id(), 'operations.properties.read_all')))
  );

-- booking_idempotency_keys: only the owning user sees their own keys.
create policy booking_idempotency_select_own on public.booking_idempotency_keys
  for select to authenticated
  using (user_id = public.self_profile_id());

-- No INSERT/UPDATE/DELETE policies on any booking table for authenticated —
-- the SECURITY DEFINER RPCs (migration 0032) are the sole write path.

-- ---------------------------------------------------------------------------
-- 12. Permissions for booking management
-- ---------------------------------------------------------------------------
insert into public.permissions (code, description, category)
values
  ('student.bookings.create',  'Create a booking as a student', 'student'),
  ('student.bookings.read_own', 'Read own bookings', 'student'),
  ('student.bookings.cancel_own', 'Cancel own unpaid bookings', 'student'),
  ('landlord.bookings.read_managed', 'Read bookings for managed properties', 'landlord'),
  ('landlord.bookings.checkin', 'Check in a booking', 'landlord'),
  ('landlord.bookings.checkout', 'Check out a booking', 'landlord'),
  ('agent.bookings.read_assigned', 'Read bookings for assigned properties', 'agent')
on conflict do nothing;

-- Map the new permissions to the appropriate roles.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (r.name = 'student' and p.code in (
     'student.bookings.create',
     'student.bookings.read_own',
     'student.bookings.cancel_own'))
  or (r.name = 'landlord' and p.code in (
     'landlord.bookings.read_managed',
     'landlord.bookings.checkin',
     'landlord.bookings.checkout'))
  or (r.name = 'agent' and p.code in (
     'agent.bookings.read_assigned'))
on conflict do nothing;

-- ===========================================================================
-- End of migration 0031
-- ===========================================================================
