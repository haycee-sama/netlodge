-- ============================================================================
-- Phase 4 / Migration 0094 — Update create_booking + add expire_holds_batch
-- ============================================================================
-- Purpose:
--   Per directive §7 (Booking transactions) and §8 (Reservation expiry).
--
--   (1) Update create_booking to populate the snapshot columns
--       (check_in_date_snapshot, check_out_date_snapshot, status_snapshot)
--       on the booking_items INSERT directly, so the GiST exclusion
--       constraint (added in 0092) fires at INSERT time. The existing
--       booking_items_populate_snapshot trigger is a safety net, but
--       populating directly means the constraint check happens before
--       the trigger runs (cleaner error semantics).
--
--   (2) Add expire_holds_batch(p_limit int default 100) — an idempotent
--       batch expiry function that finds pending_payment holds whose
--       hold_expires_at <= now() and calls expire_hold on each. Since
--       pg_cron is not installed on the Supabase TEST database, this
--       function is invoked by the application's worker (a Next.js API
--       route or Vercel Cron). The function is safe to call repeatedly
--       (idempotent — re-running on already-expired bookings is a no-op).
--
-- Existing state:
--   * create_booking already does SELECT FOR UPDATE on the unit row and
--     counts overlaps via SQL. The GiST constraint (0092) is now the
--     authoritative backstop; the SELECT-count check remains as a
--     friendlier error message (it raises a clear 'Unit is not available'
--     exception before the INSERT would fail with exclusion_violation).
--   * expire_hold(p_booking_id) already exists and is idempotent.
--   * No batch expiry function exists.
--
-- Risk assessment:
--   MEDIUM. create_booking is a critical application function; this migration
--   CREATE OR REPLACEs it with an updated body. The signature, return type,
--   and search_path are unchanged. The only change is the booking_items
--   INSERT now explicitly sets the snapshot columns. If the snapshot
--   columns are missing (e.g., 0092 was rolled back), the INSERT will
--   fail with "column does not exist" — this is the desired safety
--   behaviour (forces 0092 to be applied before 0094).
--
-- Rollback: see 0094_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. CREATE OR REPLACE create_booking with snapshot column population
--    (Re-creates the function with the booking_items INSERT updated to
--    include the snapshot columns. All other logic preserved.)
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

  -- Phase 4: the GiST exclusion constraint (migration 0092) is now the
  -- authoritative backstop. This SELECT count remains as a friendlier
  -- error message — it catches overlaps BEFORE the INSERT would fail
  -- with exclusion_violation.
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

  -- Phase 4 (migration 0094): populate snapshot columns directly so the
  -- GiST exclusion constraint fires at INSERT time. This closes the
  -- TOCTOU race — two concurrent create_booking calls cannot both succeed
  -- because the second INSERT will block on the GiST index and then fail
  -- with exclusion_violation.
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
                       'rental_period', p_rental_period, 'hold_expires_at', v_hold_expires_at)
  );

  return v_booking_id;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Add expire_holds_batch — idempotent batch expiry function
--    Returns the number of holds expired. Safe to call repeatedly.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_holds_batch(p_limit integer DEFAULT 100)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_expired_count integer := 0;
  v_booking_id   uuid;
  v_cursor       refcursor;
begin
  -- Phase 4 (migration 0094): batch expiry function for the application's
  -- worker. Idempotent: re-running on already-expired bookings is a no-op
  -- (expire_hold itself checks status and returns gracefully).
  --
  -- We process in batches of p_limit (default 100) to avoid long-running
  -- transactions. Each expiry is its own implicit transaction; if one
  -- fails, the others still succeed (we catch and continue).
  --
  -- The SELECT uses FOR UPDATE SKIP LOCKED so multiple worker instances
  -- can run concurrently without picking up the same holds.
  OPEN v_cursor FOR
    select id from public.bookings
    where status = 'pending_payment'
      and hold_expires_at is not null
      and hold_expires_at <= now()
    order by hold_expires_at
    limit p_limit
    for update skip locked;

  LOOP
    FETCH v_cursor INTO v_booking_id;
    EXIT WHEN v_booking_id IS NULL;
    BEGIN
      PERFORM public.expire_hold(v_booking_id);
      v_expired_count := v_expired_count + 1;
    EXCEPTION WHEN others THEN
      -- Log and continue; do not abort the whole batch on one failure.
      INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
      VALUES ('hold.expire_batch_error', null, 'booking', v_booking_id, 'error',
              jsonb_build_object('error', SQLERRM, 'sqlstate', SQLSTATE));
    END;
  END LOOP;

  CLOSE v_cursor;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES ('hold.expire_batch_completed', null, 'system', null, 'info',
          jsonb_build_object('expired_count', v_expired_count, 'limit', p_limit));

  RETURN v_expired_count;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.expire_holds_batch(integer) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_holds_batch(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Comments
-- ---------------------------------------------------------------------------
COMMENT ON FUNCTION public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer) IS
  'Phase 4 (migration 0094): Updated to populate booking_items snapshot columns directly, so the GiST exclusion constraint (0092) fires at INSERT time — closes the TOCTOU race.';

COMMENT ON FUNCTION public.expire_holds_batch(integer) IS
  'Phase 4 (migration 0094): Idempotent batch expiry function for the application worker. Uses FOR UPDATE SKIP LOCKED so multiple worker instances can run concurrently. Returns count of expired holds.';
