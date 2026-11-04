-- ===========================================================================
-- NetLodge Schema Migration — Part 43: Booking Modification Workflow
-- ===========================================================================
-- Allows students to request date changes on confirmed bookings, subject
-- to landlord approval. Price differences are settled via additional
-- payment or partial refund.
--
-- Business rules:
--   - Modifications only allowed > 7 days before check-in
--   - Landlord must approve within 48 hours (else auto-expire)
--   - If new period is longer → student pays the difference
--   - If new period is shorter → partial refund issued
--   - Room must be available for the new dates
--   - Original booking remains in 'confirmed' status until modification
--     completes (no disruption to the student)
--
-- State machine:
--   none → pending_landlord_approval → approved → applied
--                              ↓
--                         rejected (with reason)
--                              ↓
--                       expired (48h auto)
--
-- Related: NL-C-BOOK-005 (Modify booking — date change)
-- ===========================================================================

-- ===========================================================================
-- 1. booking_modifications table
-- ===========================================================================

do $$ begin
  create type modification_status as enum (
    'pending_landlord_approval',
    'approved',
    'rejected',
    'expired',
    'applied'
  );
exception when duplicate_object then null; end $$;

create table if not exists public.booking_modifications (
  id uuid primary key default uuid_generate_v4(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  original_check_in date not null,
  original_check_out date not null,
  requested_check_in date not null,
  requested_check_out date not null,
  original_amount_kobo bigint not null,
  new_amount_kobo bigint not null,
  price_difference_kobo bigint not null,  -- positive = student pays more; negative = refund
  reason text not null,
  status modification_status not null default 'pending_landlord_approval',
  submitted_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '48 hours'),
  responded_at timestamptz,
  responded_by uuid references public.profiles(id) on delete set null,
  response_notes text,
  applied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_modifications_booking on public.booking_modifications(booking_id);
create index if not exists idx_modifications_status on public.booking_modifications(status, submitted_at desc);
create index if not exists idx_modifications_expires on public.booking_modifications(expires_at) where status = 'pending_landlord_approval';

drop trigger if exists booking_modifications_updated_at on public.booking_modifications;
create trigger booking_modifications_updated_at
  before update on public.booking_modifications
  for each row execute function public.handle_updated_at();

-- ===========================================================================
-- 2. request_booking_modification() RPC
-- ===========================================================================

create or replace function public.request_booking_modification(
  p_booking_id uuid,
  p_requested_check_in date,
  p_requested_check_out date,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_booking public.bookings;
  v_pricing record;
  v_id uuid;
  v_existing public.booking_modifications;
  v_days_to_checkin bigint;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Load booking
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  -- Must be the booking owner
  if v_booking.student_id <> v_user then
    raise exception 'Not authorized: you can only modify your own bookings' using errcode = '42501';
  end if;

  -- Booking must be confirmed
  if v_booking.status <> 'confirmed' then
    raise exception 'Booking must be confirmed to modify (current: %)', v_booking.status
      using errcode = 'P0003';
  end if;

  -- Must be > 7 days before check-in
  v_days_to_checkin := extract(day from (v_booking.check_in::timestamp - now()));
  if v_days_to_checkin < 7 then
    raise exception 'Modifications only allowed > 7 days before check-in (current: % days)',
      v_days_to_checkin using errcode = 'P0003';
  end if;

  -- Check for existing pending modification
  select * into v_existing
  from public.booking_modifications
  where booking_id = p_booking_id and status = 'pending_landlord_approval'
  for update;

  if found then
    raise exception 'A pending modification request already exists for this booking' using errcode = 'P0003';
  end if;

  -- Validate new dates
  if p_requested_check_in >= p_requested_check_out then
    raise exception 'Check-out must be after check-in' using errcode = 'P0003';
  end if;

  if p_requested_check_in < current_date then
    raise exception 'New check-in cannot be in the past' using errcode = 'P0003';
  end if;

  -- Validate reason
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required' using errcode = '23502';
  end if;

  -- Check room availability for new dates (excluding the current booking)
  if exists (
    select 1 from public.bookings b
    where b.rentable_unit_id = v_booking.rentable_unit_id
      and b.id <> v_booking.id
      and b.status in ('held', 'pending_payment', 'confirmed', 'active')
      and daterange(b.check_in::date, b.check_out::date, '[]')
        && daterange(p_requested_check_in, p_requested_check_out, '[]')
  ) then
    raise exception 'Room is not available for the requested dates' using errcode = 'P0003';
  end if;

  -- Calculate new pricing (using same RPC that create_booking uses)
  select * into v_pricing from public.get_booking_pricing(
    v_booking.rentable_unit_id,
    p_requested_check_in::text,
    p_requested_check_out::text
  );

  if v_pricing is null then
    raise exception 'Could not calculate pricing for new dates' using errcode = 'P0003';
  end if;

  -- Insert modification request
  insert into public.booking_modifications (
    booking_id, student_id,
    original_check_in, original_check_out,
    requested_check_in, requested_check_out,
    original_amount_kobo, new_amount_kobo, price_difference_kobo,
    reason, status, submitted_at, expires_at
  ) values (
    p_booking_id, v_user,
    v_booking.check_in, v_booking.check_out,
    p_requested_check_in, p_requested_check_out,
    v_booking.outstanding_kobo,
    v_pricing.total_kobo,
    v_pricing.total_kobo - v_booking.outstanding_kobo,
    p_reason,
    'pending_landlord_approval'::public.modification_status,
    now(), now() + interval '48 hours'
  )
  returning id into v_id;

  insert into public.audit_logs (
    actor_id, action, target_type, target_id, after_state, reason
  ) values (
    v_user,
    'booking_modification_requested',
    'booking_modification',
    v_id::text,
    jsonb_build_object(
      'booking_id', p_booking_id,
      'original_amount', v_booking.outstanding_kobo,
      'new_amount', v_pricing.total_kobo,
      'price_difference', v_pricing.total_kobo - v_booking.outstanding_kobo,
      'expires_at', now() + interval '48 hours'
    ),
    p_reason
  );

  return v_id;
end;
$$;

revoke execute on function public.request_booking_modification(uuid, date, date, text) from anon;

-- ===========================================================================
-- 3. approve_booking_modification() RPC (landlord)
-- ===========================================================================

create or replace function public.approve_booking_modification(
  p_modification_id uuid,
  p_notes text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_mod public.booking_modifications;
  v_booking public.bookings;
  v_landlord uuid;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_mod from public.booking_modifications where id = p_modification_id for update;
  if not found then
    raise exception 'Modification request not found' using errcode = 'P0002';
  end if;

  if v_mod.status <> 'pending_landlord_approval' then
    raise exception 'Modification is not pending (current: %)', v_mod.status using errcode = 'P0003';
  end if;

  -- Check expiry
  if v_mod.expires_at < now() then
    update public.booking_modifications
      set status = 'expired'::public.modification_status, responded_at = now()
      where id = p_modification_id;
    raise exception 'Modification request has expired' using errcode = 'P0003';
  end if;

  -- Verify caller is the landlord of the booking's property
  select p.landlord_id into v_landlord
  from public.bookings b
  join public.rentable_units ru on ru.id = b.rentable_unit_id
  join public.properties p on p.id = ru.property_id
  where b.id = v_mod.booking_id;

  if v_landlord is null or v_landlord <> v_user then
    -- super_admin can also approve
    if not exists (
      select 1 from public.user_roles ur
      where ur.user_id = v_user and ur.role = 'super_admin'
    ) then
      raise exception 'Not authorized: only the landlord or super_admin can approve' using errcode = '42501';
    end if;
  end if;

  -- Mark as approved
  update public.booking_modifications
    set status = 'approved'::public.modification_status,
        responded_at = now(),
        responded_by = v_user,
        response_notes = p_notes
    where id = p_modification_id;

  insert into public.audit_logs (
    actor_id, action, target_type, target_id, after_state, reason
  ) values (
    v_user, 'booking_modification_approved', 'booking_modification', p_modification_id::text,
    jsonb_build_object('status', 'approved', 'price_difference', v_mod.price_difference_kobo),
    coalesce(p_notes, 'Landlord approved')
  );

  return 'approved';
end;
$$;

revoke execute on function public.approve_booking_modification(uuid, text) from anon;

-- ===========================================================================
-- 4. reject_booking_modification() RPC (landlord)
-- ===========================================================================

create or replace function public.reject_booking_modification(
  p_modification_id uuid,
  p_notes text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_mod public.booking_modifications;
  v_landlord uuid;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_notes is null or btrim(p_notes) = '' then
    raise exception 'Rejection notes are required' using errcode = '23502';
  end if;

  select * into v_mod from public.booking_modifications where id = p_modification_id for update;
  if not found then
    raise exception 'Modification request not found' using errcode = 'P0002';
  end if;

  if v_mod.status <> 'pending_landlord_approval' then
    raise exception 'Modification is not pending' using errcode = 'P0003';
  end if;

  select p.landlord_id into v_landlord
  from public.bookings b
  join public.rentable_units ru on ru.id = b.rentable_unit_id
  join public.properties p on p.id = ru.property_id
  where b.id = v_mod.booking_id;

  if v_landlord is null or v_landlord <> v_user then
    if not exists (
      select 1 from public.user_roles ur
      where ur.user_id = v_user and ur.role = 'super_admin'
    ) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
  end if;

  update public.booking_modifications
    set status = 'rejected'::public.modification_status,
        responded_at = now(),
        responded_by = v_user,
        response_notes = p_notes
    where id = p_modification_id;

  insert into public.audit_logs (
    actor_id, action, target_type, target_id, after_state, reason
  ) values (
    v_user, 'booking_modification_rejected', 'booking_modification', p_modification_id::text,
    jsonb_build_object('status', 'rejected'), p_notes
  );

  return 'rejected';
end;
$$;

revoke execute on function public.reject_booking_modification(uuid, text) from anon;

-- ===========================================================================
-- 5. RLS policies
-- ===========================================================================

alter table public.booking_modifications enable row level security;

-- Students read their own modification requests
drop policy if exists "Modifications: students read own" on public.booking_modifications;
create policy "Modifications: students read own"
  on public.booking_modifications for select to authenticated
  using (student_id = auth.uid());

-- Landlords read modifications on their properties' bookings
drop policy if exists "Modifications: landlords read own" on public.booking_modifications;
create policy "Modifications: landlords read own"
  on public.booking_modifications for select to authenticated
  using (
    exists (
      select 1 from public.bookings b
      join public.rentable_units ru on ru.id = b.rentable_unit_id
      join public.properties p on p.id = ru.property_id
      where b.id = booking_modifications.booking_id
        and p.landlord_id = auth.uid()
    )
  );

-- Admins read all
drop policy if exists "Modifications: admins read all" on public.booking_modifications;
create policy "Modifications: admins read all"
  on public.booking_modifications for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('super_admin', 'support_staff')
    )
  );

-- Students insert their own modification requests
drop policy if exists "Modifications: students insert own" on public.booking_modifications;
create policy "Modifications: students insert own"
  on public.booking_modifications for insert to authenticated
  with check (student_id = auth.uid());

-- Landlords + admins update status (approve/reject)
drop policy if exists "Modifications: landlords update" on public.booking_modifications;
create policy "Modifications: landlords update"
  on public.booking_modifications for update to authenticated
  using (
    exists (
      select 1 from public.bookings b
      join public.rentable_units ru on ru.id = b.rentable_unit_id
      join public.properties p on p.id = ru.property_id
      where b.id = booking_modifications.booking_id
        and p.landlord_id = auth.uid()
    ) or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role in ('super_admin', 'support_staff')
    )
  );

-- ===========================================================================
-- 6. Comment
-- ===========================================================================

comment on table public.booking_modifications is
  'Booking date modification requests. Student requests → landlord approves (48h SLA) → price difference settled.';
