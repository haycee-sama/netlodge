-- ============================================================================
-- Phase 4.1 / Migration 0096 — Expired-hold release inside create_booking
-- ============================================================================
-- Purpose:
--   Per directive §2 (Remediation A — Expired reservation holds):
--     "An expired hold cannot prevent a legitimate new booking."
--     "Booking creation handles expired holds safely, even if the cleanup
--      worker is delayed."
--     "Do not place now() or another volatile time-dependent expression in a
--      partial-index or exclusion-constraint predicate."
--
-- Root cause (proven by Phase 4.1 Part B bug investigation):
--   The GiST exclusion constraint booking_items_no_overlap_active (migration
--   0092) uses the predicate:
--     WHERE (status_snapshot IN ('draft','pending_payment','payment_processing',
--                                'confirmed','checked_in','occupied'))
--   This predicate does NOT check hold_expires_at. So a pending_payment hold
--   whose hold_expires_at has passed (but whose status has not yet been
--   transitioned to 'expired' by the delayed cleanup worker) STILL appears
--   in the constraint and STILL blocks new bookings for the same unit +
--   overlapping dates.
--
--   The create_booking overlap SELECT-count check DOES exclude such expired
--   holds (via "not (b.status = 'pending_payment' and b.hold_expires_at is
--   not null and b.hold_expires_at <= now())"), so the SELECT says "no
--   conflict" — but then the INSERT fails with exclusion_violation because
--   the GiST constraint disagrees. This is the bug.
--
-- Fix design (per directive: transactional, no time-dependent predicate):
--   1. Add a helper function expire_overlapping_holds_for_unit(p_unit_id,
--      p_check_in, p_check_out) that finds all pending_payment holds on the
--      given unit whose date range overlaps [p_check_in, p_check_out) and
--      whose hold_expires_at <= now(), and transitions each to 'expired'
--      via the existing expire_hold function (which is idempotent, uses
--      SELECT FOR UPDATE, and records audit logs + status history).
--   2. Update create_booking to call expire_overlapping_holds_for_unit
--      BEFORE the overlap SELECT-count check. This ensures that any stuck
--      expired holds are transitioned to 'expired' (status_snapshot
--      updated by the sync_booking_items_snapshot trigger) BEFORE the
--      GiST constraint is evaluated on the new INSERT.
--
--   The fix is transactional: expire_hold acquires a row lock on the
--   booking (SELECT FOR UPDATE), transitions the status, and the
--   sync_booking_items_snapshot trigger propagates the new status to
--   booking_items.status_snapshot. All within the same create_booking
--   transaction. If create_booking rolls back, the hold transitions are
--   also rolled back — but that's fine, because if create_booking fails
--   for another reason (e.g. overlap with a genuinely active booking),
--   the expired holds can be cleaned up by the next create_booking
--   attempt or by the batch worker.
--
-- Why not just remove the overlap SELECT-count and rely solely on the
-- GiST constraint?
--   The SELECT-count provides a friendlier error message ("Unit is not
--   available for the requested dates") before the INSERT fails with a
--   raw exclusion_violation. We keep it as a UX improvement, but it is
--   no longer the authority — the GiST constraint is.
--
-- Risk assessment:
--   LOW. The helper function is additive. The create_booking change is
--   a CREATE OR REPLACE with the same signature — the only addition is
--   a call to expire_overlapping_holds_for_unit before the existing
--   overlap check. expire_hold is already idempotent and audited.
--
-- Rollback: see 0096_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Helper: expire_overlapping_holds_for_unit
--    Finds all pending_payment holds on p_unit_id whose date range overlaps
--    [p_check_in, p_check_out) AND whose hold_expires_at <= now(), and
--    transitions each to 'expired' via the existing expire_hold function.
--    Returns the count of holds expired. Safe to call concurrently: each
--    expire_hold call acquires SELECT FOR UPDATE on its booking row.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_overlapping_holds_for_unit(
  p_unit_id uuid,
  p_check_in date,
  p_check_out date
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_expired_count integer := 0;
  v_booking_id    uuid;
  v_cursor        refcursor;
begin
  -- Phase 4.1 (migration 0096): release expired-but-unprocessed holds on
  -- the given unit that would block a new booking for [p_check_in, p_check_out).
  --
  -- We use FOR UPDATE SKIP LOCKED so that if two concurrent create_booking
  -- calls target the same unit, they don't fight over the same expired
  -- hold — each picks a disjoint set. (If both target the same hold, the
  -- first to acquire the lock expires it; the second's SKIP LOCKED skips
  -- it and the next create_booking step sees status_snapshot='expired'.)
  OPEN v_cursor FOR
    select b.id
    from public.bookings b
    join public.booking_items bi on bi.booking_id = b.id
    where bi.unit_id = p_unit_id
      and b.status = 'pending_payment'
      and b.hold_expires_at is not null
      and b.hold_expires_at <= now()
      and b.check_in_date < p_check_out
      and b.check_out_date > p_check_in
    for update of b skip locked;

  LOOP
    FETCH v_cursor INTO v_booking_id;
    EXIT WHEN v_booking_id IS NULL;
    BEGIN
      -- expire_hold is idempotent, uses SELECT FOR UPDATE internally,
      -- and records status_history + audit_logs. If it raises (e.g.
      -- because another worker already expired the hold between our
      -- SELECT and the call), we catch and continue.
      PERFORM public.expire_hold(v_booking_id);
      v_expired_count := v_expired_count + 1;
    EXCEPTION WHEN others THEN
      -- Log and continue; do not abort the whole create_booking attempt.
      INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
      VALUES ('hold.inline_expire_error', null, 'booking', v_booking_id, 'warning',
              jsonb_build_object('error', SQLERRM, 'sqlstate', SQLSTATE,
                                 'context', 'expire_overlapping_holds_for_unit'));
    END;
  END LOOP;

  CLOSE v_cursor;
  RETURN v_expired_count;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.expire_overlapping_holds_for_unit(uuid, date, date)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_overlapping_holds_for_unit(uuid, date, date)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Update create_booking to call expire_overlapping_holds_for_unit
--    BEFORE the overlap SELECT-count check. This transitions any stuck
--    expired holds to 'expired' (and the sync_booking_items_snapshot
--    trigger updates status_snapshot), so the GiST constraint predicate
--    no longer includes them.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_booking(
  p_unit_id uuid,
  p_property_id uuid,
  p_check_in date,
  p_check_out date,
  p_rental_period rental_period DEFAULT 'annual'::rental_period,
  p_idempotency_key text DEFAULT NULL::text,
  p_request_hash text DEFAULT NULL::text,
  p_hold_minutes integer DEFAULT 30
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor           uuid;
  v_unit            public.units;
  v_property        public.properties;
  v_booking_id      uuid;
  v_reference       text;
  v_existing_id     uuid;
  v_existing_hash   text;
  v_overlap_count   bigint;
  v_expired_released integer;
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
  v_is_repeat       boolean := false;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'student.bookings.create') then
    raise exception 'Missing permission: student.bookings.create';
  end if;

  if p_idempotency_key is not null then
    select booking_id, request_hash into v_existing_id, v_existing_hash
    from public.booking_idempotency_keys
    where user_id = v_actor and key = p_idempotency_key and operation = 'create_booking'
    for share;
    if v_existing_id is not null then
      if v_existing_hash = p_request_hash then return v_existing_id; end if;
      raise exception 'Idempotency key conflict';
    end if;
  end if;

  if p_check_in >= p_check_out then raise exception 'check_in_date must be before check_out_date'; end if;
  if p_check_in < current_date then raise exception 'check_in_date cannot be in the past'; end if;

  select * into v_property from public.properties where id = p_property_id;
  if not found then raise exception 'Property not found'; end if;
  if v_property.status <> 'published' then raise exception 'Property is not published'; end if;

  select * into v_unit from public.units where id = p_unit_id for update;
  if not found then raise exception 'Unit not found'; end if;
  if v_unit.property_id <> p_property_id then raise exception 'Unit does not belong to the specified property'; end if;
  if v_unit.status not in ('available', 'held') then raise exception 'Unit is not bookable (status: %)', v_unit.status; end if;

  -- Phase 4.1 (migration 0096): release any expired-but-unprocessed holds
  -- on this unit that overlap the requested dates. This transitions them
  -- to 'expired' (status_snapshot updated by the sync trigger), so the
  -- GiST exclusion constraint no longer includes them. This closes the
  -- bug where an expired hold blocked a legitimate new booking.
  v_expired_released := public.expire_overlapping_holds_for_unit(p_unit_id, p_check_in, p_check_out);

  -- Phase 4: the GiST exclusion constraint (migration 0092) is the
  -- authoritative backstop. This SELECT count remains as a friendlier
  -- error message — it catches overlaps with GENUINELY active bookings
  -- (not expired holds, which we just released above) BEFORE the INSERT
  -- would fail with exclusion_violation.
  select count(*) into v_overlap_count
  from public.bookings b
  join public.booking_items bi on bi.booking_id = b.id
  where bi.unit_id = p_unit_id
    and b.status in ('pending_payment', 'payment_processing', 'confirmed', 'checked_in', 'occupied')
    and not (b.status = 'pending_payment' and b.hold_expires_at is not null and b.hold_expires_at <= now())
    and b.check_in_date < p_check_out
    and b.check_out_date > p_check_in;
  if v_overlap_count > 0 then raise exception 'Unit is not available for the requested dates'; end if;

  -- Cost calculation
  v_rent    := v_unit.rent_kobo;
  v_service := round(v_rent::numeric * v_service_rate)::bigint;
  v_legal   := v_unit.legal_fee_kobo;
  v_caution := v_unit.caution_fee_kobo;

  v_is_repeat := public.has_prior_qualifying_booking(v_actor, p_property_id);
  if v_is_repeat then
    v_finding := 0;
  else
    v_finding := round(v_rent::numeric * v_finding_rate)::bigint;
  end if;

  v_total := v_rent + v_service + v_finding + v_legal + v_caution;

  if not v_is_repeat then
    select referrer_user_id into v_referrer
    from public.referrals
    where referred_user_id = v_actor and status = 'qualified'
    order by attributed_at desc limit 1;
  end if;

  v_next_ref_seq := nextval('public.booking_reference_seq');
  v_reference := 'NL-' || to_char(now(), 'YYYY') || '-' || lpad(v_next_ref_seq::text, 6, '0');
  v_hold_expires_at := now() + (p_hold_minutes || ' minutes')::interval;

  insert into public.bookings (
    reference, student_id, property_id, status,
    check_in_date, check_out_date, rental_period, hold_expires_at
  ) values (
    v_reference, v_actor, p_property_id, 'pending_payment',
    p_check_in, p_check_out, p_rental_period, v_hold_expires_at
  ) returning id into v_booking_id;

  insert into public.booking_items (
    booking_id, property_id, unit_id,
    unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot,
    check_in_date_snapshot, check_out_date_snapshot, status_snapshot
  ) values (
    v_booking_id, p_property_id, p_unit_id,
    v_unit.name, v_unit.unit_type::text, v_unit.rent_kobo,
    p_check_in, p_check_out, 'pending_payment'::booking_status
  );

  insert into public.booking_cost_breakdowns (
    booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo,
    legal_fee_kobo, caution_fee_kobo, total_kobo,
    service_rate, finding_rate, rule_version, is_repeat_booking
  ) values (
    v_booking_id, v_rent, v_service, v_finding, v_legal, v_caution, v_total,
    v_service_rate, v_finding_rate, v_rule_version, v_is_repeat
  );

  if p_idempotency_key is not null then
    insert into public.booking_idempotency_keys (user_id, key, operation, booking_id, request_hash)
    values (v_actor, p_idempotency_key, 'create_booking', v_booking_id, p_request_hash);
  end if;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (v_booking_id, null, 'pending_payment', v_actor, 'Booking created', 'student_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'booking.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object('unit_id', p_unit_id, 'check_in', p_check_in, 'check_out', p_check_out,
                       'rental_period', p_rental_period, 'hold_expires_at', v_hold_expires_at,
                       'expired_holds_released_inline', v_expired_released)
  );

  return v_booking_id;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Comments
-- ---------------------------------------------------------------------------
COMMENT ON FUNCTION public.expire_overlapping_holds_for_unit(uuid, date, date) IS
  'Phase 4.1 (migration 0096): Releases expired-but-unprocessed holds on a unit that would block a new booking. Uses FOR UPDATE SKIP LOCKED so concurrent create_booking calls do not fight over the same hold. Calls expire_hold (idempotent, audited) on each. Returns count of holds expired.';

COMMENT ON FUNCTION public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer) IS
  'Phase 4.1 (migration 0096): Updated to call expire_overlapping_holds_for_unit BEFORE the overlap check. This transitions any stuck expired holds to expired (status_snapshot updated by sync trigger), so the GiST exclusion constraint no longer includes them — closes the bug where an expired hold blocked a legitimate new booking.';
