-- ===========================================================================
-- NetLodge — Migration 0032: Booking engine SECURITY DEFINER RPCs (Phase 6)
-- ===========================================================================
-- Atomic, transactional, safeguarded booking operations. All write paths for
-- the booking lifecycle go through these functions. RLS on the booking tables
-- has NO INSERT/UPDATE/DELETE policies for authenticated — only the RPCs
-- (owned by postgres, bypass RLS) can mutate booking state.
--
-- RPCs introduced:
--   1. create_booking(p_unit_id, p_property_id, p_check_in, p_check_out,
--                     p_rental_period, p_idempotency_key, p_request_hash)
--      - Atomic: locks the unit row, checks availability, inserts booking +
--        item + cost snapshot + status history + idempotency key + audit event.
--      - Returns the booking id (or the existing booking id on idempotent replay).
--   2. cancel_booking(p_booking_id, p_reason)
--      - Student cancels their own unpaid booking. Atomic.
--   3. landlord_check_in(p_booking_id)
--      - Landlord checks in a confirmed booking. Atomic.
--   4. landlord_check_out(p_booking_id)
--      - Landlord checks out a checked_in/occupied booking. Atomic.
--   5. expire_hold(p_booking_id)
--      - Idempotent expiry of a hold whose hold_expires_at <= now().
--      - Worker-safe (Phase 14 worker contract).
--   6. get_booking_pricing(p_unit_id, p_check_in, p_check_out, p_rental_period,
--                          p_student_id)
--      - Read-only cost preview. Computes the authoritative cost using the
--        same fee rules as create_booking. Used by the UI to display a quote
--        before the student confirms.
--
-- Fee rules (Phase 6):
--   rent        = unit.rent_kobo
--   service_fee = round(rent * 0.055)   — 5.5% to NetLodge
--   finding_fee = round(rent * 0.10)    — 10%; attributable to eligible referrer
--                                         if one exists, else to NetLodge
--   legal_fee   = unit.legal_fee_kobo   — landlord-defined
--   caution_fee = unit.caution_fee_kobo — landlord-defined
--   total       = rent + service + finding + legal + caution
--
-- Rounding policy: PostgreSQL round(numeric) uses round-half-away-from-zero.
-- All rates are NUMERIC(5,4) so 0.0550 and 0.1000 are exact.
--
-- Referral eligibility (Phase 6 — conservative):
--   A referral is "eligible" for finding-fee attribution only when:
--     - A row exists in public.referrals where referred_user_id = student_id
--     - AND referrals.status = 'qualified'
--   If eligible, referrer_user_id is recorded on the cost snapshot.
--   The actual payout allocation to the referrer belongs to Phase 8
--   (financial domain). Phase 6 only records the attribution.
--   If no eligible referral exists, referrer_user_id is NULL — the finding
--   fee is "attributable to NetLodge" but Phase 6 does not record this
--   explicitly (no payout is processed).
--
-- Double-booking prevention:
--   create_booking locks the unit row with SELECT ... FOR UPDATE, then counts
--   existing active bookings that overlap the requested date range. "Active"
--   = status IN ('pending_payment', 'payment_processing', 'confirmed',
--   'checked_in', 'occupied'). pending_payment rows whose hold_expires_at <=
--   now() are excluded (treated as expired even before the worker runs).
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. get_booking_pricing — read-only cost preview
-- ---------------------------------------------------------------------------
create or replace function public.get_booking_pricing(
  p_unit_id uuid,
  p_check_in date default null,
  p_check_out date default null,
  p_rental_period public.rental_period default 'annual',
  p_student_id uuid default null
) returns table(
  rent_kobo bigint,
  service_fee_kobo bigint,
  finding_fee_kobo bigint,
  legal_fee_kobo bigint,
  caution_fee_kobo bigint,
  total_kobo bigint,
  currency text,
  rental_period public.rental_period,
  service_fee_rate_pct numeric,
  finding_fee_rate_pct numeric,
  referrer_user_id uuid,
  fee_rule_version text
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_unit          public.units;
  v_rent          bigint;
  v_service       bigint;
  v_finding       bigint;
  v_legal         bigint;
  v_caution       bigint;
  v_total         bigint;
  v_referrer      uuid;
  v_service_rate  numeric := 0.0550;
  v_finding_rate  numeric := 0.1000;
  v_rule_version  text := '2026.01';
begin
  select * into v_unit from public.units where id = p_unit_id;
  if not found then
    raise exception 'unit not found';
  end if;

  v_rent    := v_unit.rent_kobo;
  v_service := round(v_rent::numeric * v_service_rate)::bigint;
  v_finding := round(v_rent::numeric * v_finding_rate)::bigint;
  v_legal   := v_unit.legal_fee_kobo;
  v_caution := v_unit.caution_fee_kobo;
  v_total   := v_rent + v_service + v_finding + v_legal + v_caution;

  -- Referral eligibility (conservative — see migration header).
  if p_student_id is not null then
    select referrer_user_id into v_referrer
    from public.referrals
    where referred_user_id = p_student_id
      and status = 'qualified'
    order by attributed_at desc
    limit 1;
  end if;

  return query select
    v_rent, v_service, v_finding, v_legal, v_caution, v_total,
    'NGN'::text, p_rental_period, v_service_rate, v_finding_rate,
    v_referrer, v_rule_version;
end;
$$;

grant execute on function public.get_booking_pricing(uuid, date, date, public.rental_period, uuid) to authenticated;
revoke execute on function public.get_booking_pricing(uuid, date, date, public.rental_period, uuid) from anon, public;
grant execute on function public.get_booking_pricing(uuid, date, date, public.rental_period, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. create_booking — atomic, safeguarded, idempotent
-- ---------------------------------------------------------------------------
create or replace function public.create_booking(
  p_unit_id uuid,
  p_property_id uuid,
  p_check_in date,
  p_check_out date,
  p_rental_period public.rental_period default 'annual',
  p_idempotency_key text default null,
  p_request_hash text default null,
  p_hold_minutes integer default 30
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor           uuid;
  v_unit            public.units;
  v_property        public.properties;
  v_booking_id      uuid;
  v_reference       text;
  v_existing_id     uuid;
  v_existing_hash   text;
  v_overlap_count   bigint;
  v_rent            bigint;
  v_service         bigint;
  v_finding         bigint;
  v_legal           bigint;
  v_caution         bigint;
  v_total           bigint;
  v_referrer        uuid;
  v_service_rate    numeric := 0.0550;
  v_finding_rate    numeric := 0.1000;
  v_rule_version    text := '2026.01';
  v_hold_expires_at timestamptz;
  v_next_ref_seq    bigint;
begin
  -- Actor from session — never from caller-supplied parameter.
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  -- Student must hold the student role + have permission to create bookings.
  if not public.has_permission(v_actor, 'student.bookings.create') then
    raise exception 'Missing permission: student.bookings.create';
  end if;

  -- Idempotency replay check.
  if p_idempotency_key is not null then
    select booking_id, request_hash into v_existing_id, v_existing_hash
    from public.booking_idempotency_keys
    where user_id = v_actor
      and key = p_idempotency_key
      and operation = 'create_booking'
    for share;
    if v_existing_id is not null then
      -- Same hash → idempotent replay (return existing booking id).
      if v_existing_hash = p_request_hash then
        return v_existing_id;
      end if;
      -- Different hash with same key → conflict.
      raise exception 'Idempotency key conflict';
    end if;
  end if;

  -- Validate dates.
  if p_check_in >= p_check_out then
    raise exception 'check_in_date must be before check_out_date';
  end if;
  if p_check_in < current_date then
    raise exception 'check_in_date cannot be in the past';
  end if;

  -- Validate property exists and is published.
  select * into v_property from public.properties where id = p_property_id;
  if not found then
    raise exception 'Property not found';
  end if;
  if v_property.status <> 'published' then
    raise exception 'Property is not published';
  end if;

  -- Validate unit exists, belongs to the property, and is bookable.
  -- SELECT ... FOR UPDATE locks the unit row for the duration of this
  -- transaction, serializing concurrent create_booking calls for the same unit.
  select * into v_unit from public.units where id = p_unit_id for update;
  if not found then
    raise exception 'Unit not found';
  end if;
  if v_unit.property_id <> p_property_id then
    raise exception 'Unit does not belong to the specified property';
  end if;
  if v_unit.status not in ('available', 'held') then
    -- 'available' = bookable; 'held' = temporarily held by another booking
    --  (will be caught by the overlap check below if it overlaps).
    -- 'occupied', 'maintenance', 'off_market' are not bookable.
    raise exception 'Unit is not bookable (status: %)', v_unit.status;
  end if;

  -- Double-booking prevention: count overlapping active bookings on THIS unit.
  -- Active = pending_payment/payment_processing/confirmed/checked_in/occupied,
  -- EXCLUDING pending_payment rows whose hold has already expired.
  select count(*) into v_overlap_count
  from public.bookings b
  join public.booking_items bi on bi.booking_id = b.id
  where bi.unit_id = p_unit_id
    and b.status in ('pending_payment', 'payment_processing', 'confirmed', 'checked_in', 'occupied')
    and not (b.status = 'pending_payment' and b.hold_expires_at is not null and b.hold_expires_at <= now())
    and b.check_in_date < p_check_out
    and b.check_out_date > p_check_in;

  if v_overlap_count > 0 then
    raise exception 'Unit is not available for the requested dates';
  end if;

  -- Compute cost snapshot.
  v_rent    := v_unit.rent_kobo;
  v_service := round(v_rent::numeric * v_service_rate)::bigint;
  v_finding := round(v_rent::numeric * v_finding_rate)::bigint;
  v_legal   := v_unit.legal_fee_kobo;
  v_caution := v_unit.caution_fee_kobo;
  v_total   := v_rent + v_service + v_finding + v_legal + v_caution;

  -- Referral eligibility check.
  select referrer_user_id into v_referrer
  from public.referrals
  where referred_user_id = v_actor
    and status = 'qualified'
  order by attributed_at desc
  limit 1;

  -- Generate a human-readable reference: NL-YYYY-NNNNNN
  v_next_ref_seq := nextval('public.booking_reference_seq');
  v_reference := 'NL-' || to_char(now(), 'YYYY') || '-' || lpad(v_next_ref_seq::text, 6, '0');

  -- Hold expiry timestamp.
  v_hold_expires_at := now() + (p_hold_minutes || ' minutes')::interval;

  -- Atomic INSERT of booking + item + cost + history.
  insert into public.bookings (
    reference, student_id, property_id, status,
    check_in_date, check_out_date, rental_period, hold_expires_at
  ) values (
    v_reference, v_actor, p_property_id, 'pending_payment',
    p_check_in, p_check_out, p_rental_period, v_hold_expires_at
  ) returning id into v_booking_id;

  insert into public.booking_items (
    booking_id, property_id, unit_id,
    unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot
  ) values (
    v_booking_id, p_property_id, p_unit_id,
    v_unit.name, v_unit.unit_type::text, v_unit.rent_kobo
  );

  insert into public.booking_cost_breakdowns (
    booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo,
    legal_fee_kobo, caution_fee_kobo, total_kobo, currency,
    rental_period, service_fee_rate_pct, finding_fee_rate_pct,
    referrer_user_id, fee_rule_version
  ) values (
    v_booking_id, v_rent, v_service, v_finding,
    v_legal, v_caution, v_total, 'NGN',
    p_rental_period, v_service_rate, v_finding_rate,
    v_referrer, v_rule_version
  );

  insert into public.booking_status_history (
    booking_id, previous_status, new_status, changed_by, reason, source
  ) values (
    v_booking_id, null, 'pending_payment', v_actor, 'Booking created', 'student_api'
  );

  -- Idempotency record.
  if p_idempotency_key is not null then
    insert into public.booking_idempotency_keys (key, user_id, operation, booking_id, request_hash)
    values (p_idempotency_key, v_actor, 'create_booking', v_booking_id, p_request_hash);
  end if;

  -- Trusted audit events (hardcoded action + session-derived actor).
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'booking.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object(
      'reference', v_reference,
      'unit_id', p_unit_id,
      'property_id', p_property_id,
      'check_in', p_check_in,
      'check_out', p_check_out,
      'total_kobo', v_total
    )
  );
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'hold.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object('hold_expires_at', v_hold_expires_at)
  );

  return v_booking_id;
end;
$$;

grant execute on function public.create_booking(uuid, uuid, date, date, public.rental_period, text, text, integer) to authenticated;
revoke execute on function public.create_booking(uuid, uuid, date, date, public.rental_period, text, text, integer) from anon, public;
grant execute on function public.create_booking(uuid, uuid, date, date, public.rental_period, text, text, integer) to service_role;

-- Sequence for booking references.
create sequence if not exists public.booking_reference_seq start 1;

-- ---------------------------------------------------------------------------
-- 3. cancel_booking — student cancels their own unpaid booking
-- ---------------------------------------------------------------------------
create or replace function public.cancel_booking(
  p_booking_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor    uuid;
  v_booking  public.bookings;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;
  if not public.has_permission(v_actor, 'student.bookings.cancel_own') then
    raise exception 'Missing permission: student.bookings.cancel_own';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;
  if v_booking.student_id <> v_actor then
    raise exception 'Not your booking';
  end if;
  -- Phase 6: only unpaid bookings can be cancelled.
  if v_booking.status not in ('pending_payment', 'payment_processing') then
    raise exception 'Booking cannot be cancelled in status %', v_booking.status;
  end if;

  update public.bookings
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = v_actor,
      cancellation_reason = p_reason,
      hold_expires_at = null,
      updated_at = now()
  where id = p_booking_id;

  insert into public.booking_cancellations (booking_id, cancelled_by, reason)
  values (p_booking_id, v_actor, p_reason);

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'cancelled', v_actor, p_reason, 'student_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'booking.cancelled', v_actor, 'booking', p_booking_id, 'warning',
    jsonb_build_object('previous_status', v_booking.status, 'reason', p_reason)
  );

  return p_booking_id;
end;
$$;

grant execute on function public.cancel_booking(uuid, text) to authenticated;
revoke execute on function public.cancel_booking(uuid, text) from anon, public;
grant execute on function public.cancel_booking(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. landlord_check_in — landlord checks in a confirmed booking
-- ---------------------------------------------------------------------------
create or replace function public.landlord_check_in(
  p_booking_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_booking public.bookings;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'landlord.bookings.checkin') then
    raise exception 'Missing permission: landlord.bookings.checkin';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if not public.owns_property(v_actor, v_booking.property_id) then
    raise exception 'Not your property';
  end if;
  if v_booking.status <> 'confirmed' then
    raise exception 'Booking cannot be checked in from status %', v_booking.status;
  end if;

  update public.bookings set status = 'checked_in', updated_at = now() where id = p_booking_id;

  insert into public.booking_checkins (booking_id, checked_in_by) values (p_booking_id, v_actor);

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'checked_in', v_actor, 'Landlord check-in', 'landlord_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('booking.checked_in', v_actor, 'booking', p_booking_id, 'info');

  return p_booking_id;
end;
$$;

grant execute on function public.landlord_check_in(uuid) to authenticated;
revoke execute on function public.landlord_check_in(uuid) from anon, public;
grant execute on function public.landlord_check_in(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. landlord_check_out — landlord checks out a checked-in/occupied booking
-- ---------------------------------------------------------------------------
create or replace function public.landlord_check_out(
  p_booking_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_booking public.bookings;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'landlord.bookings.checkout') then
    raise exception 'Missing permission: landlord.bookings.checkout';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if not public.owns_property(v_actor, v_booking.property_id) then
    raise exception 'Not your property';
  end if;
  if v_booking.status not in ('checked_in', 'occupied') then
    raise exception 'Booking cannot be checked out from status %', v_booking.status;
  end if;

  update public.bookings set status = 'checked_out', updated_at = now() where id = p_booking_id;

  insert into public.booking_checkouts (booking_id, checked_out_by) values (p_booking_id, v_actor);

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'checked_out', v_actor, 'Landlord check-out', 'landlord_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('booking.checked_out', v_actor, 'booking', p_booking_id, 'info');

  return p_booking_id;
end;
$$;

grant execute on function public.landlord_check_out(uuid) to authenticated;
revoke execute on function public.landlord_check_out(uuid) from anon, public;
grant execute on function public.landlord_check_out(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 6. expire_hold — idempotent expiry of an expired hold (Phase 14 worker contract)
-- ---------------------------------------------------------------------------
create or replace function public.expire_hold(
  p_booking_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_booking public.bookings;
begin
  -- Worker entry point. Authentication is NOT required (the worker runs as
  -- service_role or postgres). The function is idempotent: re-running on an
  -- already-expired booking is a no-op.
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;
  -- Only pending_payment holds with a past expiry timestamp can be expired.
  if v_booking.status <> 'pending_payment' then
    -- Not a hold — no-op (idempotent).
    return p_booking_id;
  end if;
  if v_booking.hold_expires_at is null or v_booking.hold_expires_at > now() then
    raise exception 'Hold has not expired yet';
  end if;

  update public.bookings
  set status = 'expired',
      hold_expires_at = null,
      updated_at = now()
  where id = p_booking_id;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'expired', null, 'Hold expired', 'system');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('hold.expired', null, 'booking', p_booking_id, 'info');

  return p_booking_id;
end;
$$;

-- expire_hold is granted to service_role only — the worker uses service_role.
-- It is NOT granted to authenticated (the expiry transition is system-initiated).
grant execute on function public.expire_hold(uuid) to service_role;
revoke execute on function public.expire_hold(uuid) from anon, public;

-- ===========================================================================
-- End of migration 0032
-- ===========================================================================
