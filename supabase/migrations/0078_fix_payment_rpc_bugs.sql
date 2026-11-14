-- 0078_fix_payment_rpc_bugs.sql
-- ============================================================================
-- Fixes two confirmed bugs in the payment RPCs:
--
-- Bug #5 (Critical): create_payment_attempt idempotent path returns citext in
--   a text column → Postgres error 42804 "structure of query does not match
--   function result type" → POST /payment returns HTTP 500 on every retry.
--   Fix: cast p.email::text.
--
-- Bug #7 (High): process_verified_payment tries to UPDATE a cancelled/expired
--   booking to 'confirmed', violating the bookings_cancellation_consistent_check
--   constraint → RPC raises exception → webhook returns {status:error}.
--   Fix: check booking status is still payable BEFORE the update; if the booking
--   has reached a terminal state (cancelled/expired/checked_out/completed),
--   record the payment as success with reconciliation_status='late_payment'
--   (or 'unit_unavailable') and do NOT confirm.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Re-create create_payment_attempt with the citext→text cast.
-- ---------------------------------------------------------------------------
create or replace function public.create_payment_attempt(
  p_booking_id uuid
) returns table(
  attempt_id uuid,
  reference text,
  amount_kobo bigint,
  currency text,
  student_email text
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_booking     public.bookings;
  v_cost        public.booking_cost_breakdowns;
  v_attempt_id  uuid;
  v_reference   text;
  v_email       text;
  v_next_seq    bigint;
  v_existing_pending uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'student.bookings.create') then
    raise exception 'Missing permission: student.bookings.create';
  end if;

  -- Lock the booking row.
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_booking.student_id <> v_actor then raise exception 'Not your booking'; end if;

  -- Booking must be in an eligible payment state.
  if v_booking.status not in ('pending_payment', 'payment_processing') then
    raise exception 'Booking is not in a payable state (status: %)', v_booking.status;
  end if;

  -- Hold must not have expired.
  if v_booking.hold_expires_at is not null and v_booking.hold_expires_at <= now() then
    raise exception 'Booking hold has expired';
  end if;

  -- Check for an existing pending/init/pending_payment attempt that hasn't
  -- been resolved. If one exists, return it (idempotent replay).
  select id into v_existing_pending
  from public.payment_attempts
  where booking_id = p_booking_id
    and status in ('initialized', 'pending', 'processing')
  order by created_at desc
  limit 1;
  if v_existing_pending is not null then
    -- Return the existing pending attempt (idempotent).
    -- Cast p.email (citext) to text to match the function's declared return
    -- type — without this Postgres raises 42804 on the idempotent replay path.
    return query select
      pa.id, pa.reference, pa.amount_kobo, pa.currency, p.email::text
    from public.payment_attempts pa
    join public.profiles p on p.id = pa.student_id
    where pa.id = v_existing_pending;
    return;
  end if;

  -- Read the immutable cost snapshot.
  select * into v_cost from public.booking_cost_breakdowns where booking_id = p_booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  -- Check for an already-successful payment on this booking.
  if exists (
    select 1 from public.payment_attempts
    where booking_id = p_booking_id and status = 'success'
  ) then
    raise exception 'Booking has already been paid';
  end if;

  -- Generate a unique reference.
  v_next_seq := nextval('public.payment_reference_seq');
  v_reference := 'NL-PAY-' || to_char(now(), 'YYYY') || '-' || lpad(v_next_seq::text, 8, '0');

  -- Get the student's email.
  select email into v_email from public.profiles where id = v_actor;

  -- Insert the attempt.
  insert into public.payment_attempts (
    booking_id, student_id, reference, amount_kobo, currency, status
  ) values (
    p_booking_id, v_actor, v_reference, v_cost.total_kobo, 'NGN', 'initialized'
  ) returning id into v_attempt_id;

  -- Audit.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'payment.attempt_created', v_actor, 'payment_attempt', v_attempt_id, 'info',
    jsonb_build_object('booking_id', p_booking_id, 'reference', v_reference, 'amount_kobo', v_cost.total_kobo)
  );

  return query select v_attempt_id, v_reference, v_cost.total_kobo, 'NGN'::text, v_email;
end;
$$;

-- Grant unchanged.
grant execute on function public.create_payment_attempt(uuid) to authenticated;
revoke execute on function public.create_payment_attempt(uuid) from anon, public;
grant execute on function public.create_payment_attempt(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Re-create process_verified_payment with the terminal-status guard.
-- ---------------------------------------------------------------------------
create or replace function public.process_verified_payment(
  p_attempt_id uuid,
  p_provider_data jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_attempt        public.payment_attempts;
  v_booking        public.bookings;
  v_cost           public.booking_cost_breakdowns;
  v_provider_amt   bigint;
  v_provider_cur   text;
  v_provider_ref   text;
  v_provider_status text;
  v_unit_available boolean;
  v_overlap_count  bigint;
  v_item           public.booking_items;
  v_recon          public.reconciliation_status := 'ok';
  v_recon_notes    text;
  v_late           boolean := false;
begin
  -- Lock the attempt row.
  select * into v_attempt from public.payment_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;

  -- Idempotency: if already success, no-op.
  if v_attempt.status = 'success' then
    return v_attempt.booking_id;
  end if;

  -- Extract provider data.
  v_provider_amt    := (p_provider_data->>'amount')::bigint;
  v_provider_cur    := upper(p_provider_data->>'currency');
  v_provider_ref    := p_provider_data->>'reference';
  v_provider_status := lower(p_provider_data->>'status');

  -- Lock the booking row.
  select * into v_booking from public.bookings where id = v_attempt.booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  -- Read the cost snapshot.
  select * into v_cost from public.booking_cost_breakdowns where booking_id = v_attempt.booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  -- Verify amount.
  if v_provider_amt <> v_cost.total_kobo then
    v_recon := 'amount_mismatch';
    v_recon_notes := 'Expected ' || v_cost.total_kobo || ' kobo, got ' || v_provider_amt || ' kobo';
  end if;

  -- Verify currency.
  if v_provider_cur <> 'NGN' then
    v_recon := 'currency_mismatch';
    v_recon_notes := coalesce(v_recon_notes, '') || '; Expected NGN, got ' || v_provider_cur;
  end if;

  -- If there's a mismatch, record the payment as 'success' (the provider did
  -- process it) but flag for manual resolution. Do NOT confirm the booking.
  if v_recon <> 'ok' then
    update public.payment_attempts
    set status = 'success',
        provider_response = p_provider_data,
        provider_verified_at = now(),
        reconciliation_status = v_recon,
        reconciliation_notes = v_recon_notes,
        updated_at = now()
    where id = p_attempt_id;

    insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
    values ('payment.mismatch', null, 'payment_attempt', p_attempt_id, 'critical',
            jsonb_build_object('reconciliation_status', v_recon, 'notes', v_recon_notes));
    return v_attempt.booking_id;
  end if;

  -- Amount + currency match. Now check if the booking can be confirmed.

  -- Bug #7 fix: if the booking has already reached a terminal status
  -- (cancelled / expired / checked_out / completed), the payment can no
  -- longer confirm it. Record the payment as success with reconciliation
  -- flag and do NOT attempt the booking UPDATE (which would violate the
  -- bookings_cancellation_consistent_check constraint and raise an error).
  if v_booking.status in ('cancelled', 'expired', 'checked_out', 'completed') then
    v_late := true;
    v_recon := 'late_payment';
    v_recon_notes := 'Booking already in terminal status: ' || v_booking.status;
  else
    -- Check if the hold has expired (but booking still pending_payment).
    if v_booking.hold_expires_at is not null and v_booking.hold_expires_at <= now() then
      v_late := true;
      v_recon := 'late_payment';
      v_recon_notes := 'Payment received after hold expired';
    end if;
  end if;

  -- Check if the unit is still available (no overlapping confirmed booking).
  select * into v_item from public.booking_items where booking_id = v_attempt.booking_id;
  if v_item.id is null then raise exception 'Booking item not found'; end if;

  select count(*) into v_overlap_count
  from public.bookings b
  join public.booking_items bi on bi.booking_id = b.id
  where bi.unit_id = v_item.unit_id
    and b.id <> v_attempt.booking_id
    and b.status in ('confirmed', 'checked_in', 'occupied')
    and b.check_in_date < v_booking.check_out_date
    and b.check_out_date > v_booking.check_in_date;

  if v_overlap_count > 0 then
    v_late := true;
    v_recon := 'unit_unavailable';
    v_recon_notes := coalesce(v_recon_notes, '') || '; Unit already booked by another confirmed booking';
  end if;

  -- Record the payment as success.
  update public.payment_attempts
  set status = 'success',
      provider_response = p_provider_data,
      provider_verified_at = now(),
      reconciliation_status = v_recon,
      reconciliation_notes = v_recon_notes,
      updated_at = now()
  where id = p_attempt_id;

  if v_late then
    -- Late payment: do NOT confirm the booking. Flag for manual resolution.
    insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
    values ('payment.late_success', null, 'payment_attempt', p_attempt_id, 'warning',
            jsonb_build_object('reconciliation_status', v_recon, 'notes', v_recon_notes));
    return v_attempt.booking_id;
  end if;

  -- Confirm the booking.
  update public.bookings
  set status = 'confirmed',
      hold_expires_at = null,
      updated_at = now()
  where id = v_attempt.booking_id;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (v_attempt.booking_id, v_booking.status, 'confirmed', null, 'Payment verified by provider', 'system');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('payment.success', null, 'booking', v_attempt.booking_id, 'info',
          jsonb_build_object('payment_attempt_id', p_attempt_id, 'reference', v_provider_ref, 'amount_kobo', v_provider_amt));

  return v_attempt.booking_id;
end;
$$;

grant execute on function public.process_verified_payment(uuid, jsonb) to service_role;
revoke execute on function public.process_verified_payment(uuid, jsonb) from anon, public, authenticated;
