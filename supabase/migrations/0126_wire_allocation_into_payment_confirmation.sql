-- ===========================================================================
-- NetLodge — Migration 0126: Wire allocate_booking_finances into payment
-- confirmation (closes audit finding FZ-1 / L-1).
-- ===========================================================================
-- Problem (FZ-1): process_verified_payment (0078) flips bookings.status to
--   'confirmed' but NEVER calls allocate_booking_finances, so confirmed
--   bookings get ZERO ledger entries. The §19E financial lifecycle is
--   severed between LEDGER POSTED and REVENUE ALLOCATION.
--
-- Fix: re-create process_verified_payment so that, immediately after the
--   booking is confirmed (and ONLY on the confirm path — not on the
--   late-payment / mismatch / unit-unavailable paths), it calls
--   allocate_booking_finances(booking_id) inside the SAME transaction.
--   allocate_booking_finances already:
--     - is idempotent (returns existing transaction_id if already allocated),
--     - verifies the booking status is in the confirmed-family,
--     - verifies a successful payment exists with amount == cost snapshot,
--     - posts balanced double-entry ledger rows,
--     - records the booking_financial_allocations + referral_attribution
--       snapshot + audit + notification.
--   Calling it from inside process_verified_payment means any allocation
--   failure rolls back the booking confirmation too (fail-closed: there is
--   no "confirmed without ledger" state).
--
-- Why not a trigger? A trigger would fire on every status UPDATE, including
--   the late-payment path that must NOT allocate. Calling explicitly inside
--   the RPC is precise and auditable.
--
-- Note on the actor: process_verified_payment runs as service_role (the
--   webhook calls it). allocate_booking_finances checks
--   `if v_actor is not null then has_permission('finance.ledger.read')`.
--   Because self_profile_id() returns NULL under service_role, the
--   permission check is skipped — exactly the trusted-system path we want.
--   The audit rows written by allocate_booking_finances will have
--   actor_user_id = NULL, consistent with the existing payment.success
--   audit row.
--
-- Scope: re-creates ONE function. No schema changes. No RLS changes.
-- Forward-only and additive. Idempotent (create or replace).
-- ===========================================================================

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
  v_transaction_id uuid;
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
  -- process it) but flag for manual resolution. Do NOT confirm the booking
  -- and therefore do NOT allocate.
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

  -- If the booking has already reached a terminal status
  -- (cancelled / expired / checked_out / completed), the payment can no
  -- longer confirm it. Record the payment as success with reconciliation
  -- flag and do NOT attempt the booking UPDATE (which would violate the
  -- bookings_cancellation_consistent_check constraint) and do NOT allocate.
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
    -- Late payment: do NOT confirm the booking, do NOT allocate.
    -- Flag for manual resolution.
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

  -- =====================================================================
  -- FZ-1 FIX: post the double-entry ledger + revenue allocation in the
  -- SAME transaction as the booking confirmation. Any allocation failure
  -- rolls back the confirmation too (fail-closed — no confirmed-without-
  -- ledger state can ever exist). allocate_booking_finances is idempotent
  -- (returns the existing transaction_id if already allocated).
  -- =====================================================================
  v_transaction_id := public.allocate_booking_finances(v_attempt.booking_id);

  return v_attempt.booking_id;
end;
$$;

grant execute on function public.process_verified_payment(uuid, jsonb) to service_role;
revoke execute on function public.process_verified_payment(uuid, jsonb) from anon, public, authenticated;

comment on function public.process_verified_payment(uuid, jsonb) is
  'Migration 0126: now calls allocate_booking_finances() in the same transaction as the booking confirmation, closing FZ-1 (confirmed bookings had zero ledger entries). Fail-closed: an allocation exception rolls back the confirmation. Late-payment / mismatch / unit-unavailable paths still do NOT allocate.';
