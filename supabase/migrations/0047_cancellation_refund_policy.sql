-- ===========================================================================
-- NetLodge Schema Migration — Part 47: Configurable Cancellation Refund Policy
-- ===========================================================================
-- Updates cancel_booking() to automatically calculate refund amounts based
-- on configurable platform settings:
--
--   cancellation.full_refund_days (default 7): cancel > 7 days before
--     check-in → 100% refund
--   cancellation.partial_refund_days (default 1): cancel 1-7 days before
--     check-in → partial_refund_percentage% refund (default 50%)
--   cancellation.partial_refund_percentage (default 50): percentage for
--     partial refund window
--
-- Landlord-initiated cancellations always get 100% refund regardless of
-- timing (the landlord chose to cancel, not the student).
--
-- Creates a refund record automatically (status='requested') which the
-- finance admin can then approve via the refund workflow.
-- ===========================================================================

-- ===========================================================================
-- 1. Add platform settings for refund policy
-- ===========================================================================

insert into public.platform_settings (key, label, description, type, value, unit, category, requires_reauth)
values
  ('cancellation.full_refund_days', 'Full refund window', 'Cancel more than this many days before check-in for a full (100%) refund.', 'number', '7', 'days', 'payments', true),
  ('cancellation.partial_refund_days', 'Partial refund window', 'Cancel within this many days before check-in for a partial refund. Below this = no refund.', 'number', '1', 'days', 'payments', true),
  ('cancellation.partial_refund_percentage', 'Partial refund percentage', 'Percentage refunded in the partial refund window (between partial_refund_days and full_refund_days).', 'percentage', '50', '%', 'payments', true)
on conflict (key) do nothing;

-- ===========================================================================
-- 2. Updated cancel_booking() with automatic refund calculation
-- ===========================================================================

create or replace function public.cancel_booking(p_booking_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_user uuid := auth.uid();
  v_is_student boolean := false;
  v_is_landlord boolean := false;
  v_check_in date;
  v_days_to_checkin integer;
  v_full_refund_days integer := 7;
  v_partial_refund_days integer := 1;
  v_partial_pct integer := 50;
  v_refund_amount bigint := 0;
  v_refund_percentage integer := 0;
  v_payment public.payments;
  v_refund_reason text;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Load booking (FOR UPDATE lock)
  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  -- Determine who is cancelling
  v_is_student := v_booking.student_id = v_user;
  v_is_landlord := exists (
    select 1 from public.rentable_units ru
    join public.properties p on p.id = ru.property_id
    where ru.id = v_booking.rentable_unit_id
      and p.landlord_id = v_user
  );

  if not v_is_student and not v_is_landlord and not public.is_admin(v_user) then
    raise exception 'Not authorized: only the student, landlord, or admin can cancel' using errcode = '42501';
  end if;

  -- Validate booking is in a cancellable state
  if v_booking.status not in ('confirmed', 'pending_payment', 'held', 'payment_initiated', 'active') then
    raise exception 'Booking cannot be cancelled from status: %', v_booking.status using errcode = 'P0003';
  end if;

  -- Load refund policy settings (fall back to defaults if not set)
  select value::integer into v_full_refund_days
  from public.platform_settings where key = 'cancellation.full_refund_days';
  if v_full_refund_days is null then v_full_refund_days := 7; end if;

  select value::integer into v_partial_refund_days
  from public.platform_settings where key = 'cancellation.partial_refund_days';
  if v_partial_refund_days is null then v_partial_refund_days := 1; end if;

  select value::integer into v_partial_pct
  from public.platform_settings where key = 'cancellation.partial_refund_percentage';
  if v_partial_pct is null then v_partial_pct := 50; end if;

  -- Calculate refund amount
  if v_booking.status in ('confirmed', 'active') then
    -- Only calculate refund for confirmed/active bookings with a payment
    select * into v_payment
    from public.payments
    where booking_id = p_booking_id
      and status = 'successful'
    order by confirmed_at desc
    limit 1;

    if found then
      if v_is_landlord then
        -- Landlord cancellation → always full refund
        v_refund_amount := v_payment.amount_kobo;
        v_refund_percentage := 100;
        v_refund_reason := 'landlord_failed_to_confirm';
      elsif v_is_student then
        -- Student cancellation → calculate based on policy
        v_check_in := v_booking.check_in;

        if v_check_in is not null then
          v_days_to_checkin := v_check_in - current_date;

          if v_days_to_checkin > v_full_refund_days then
            -- Full refund window
            v_refund_amount := v_payment.amount_kobo;
            v_refund_percentage := 100;
            v_refund_reason := 'booking_cancelled_within_24h'; -- closest enum value
          elsif v_days_to_checkin > v_partial_refund_days then
            -- Partial refund window
            v_refund_amount := (v_payment.amount_kobo * v_partial_pct) / 100;
            v_refund_percentage := v_partial_pct;
            v_refund_reason := 'mutual_agreement';
          else
            -- No refund window (< partial_refund_days before check-in)
            v_refund_amount := 0;
            v_refund_percentage := 0;
            v_refund_reason := 'policy_violation';
          end if;
        else
          -- No check-in date → full refund (shouldn't happen but defensive)
          v_refund_amount := v_payment.amount_kobo;
          v_refund_percentage := 100;
          v_refund_reason := 'booking_cancelled_within_24h';
        end if;
      end if;

      -- Create refund record if amount > 0
      if v_refund_amount > 0 then
        insert into public.refunds (
          reference, payment_id, payment_reference, booking_id, student_id,
          amount_kobo, currency, reason, reason_detail, status
        ) values (
          'RFD-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(md5(random()::text) from 1 for 6)),
          v_payment.id,
          v_payment.reference,
          p_booking_id,
          v_booking.student_id,
          v_refund_amount,
          coalesce(v_payment.currency, 'NGN'),
          v_refund_reason::public.refund_reason,
          'Automatic refund: ' || v_refund_percentage::text || '% of ' ||
          (v_payment.amount_kobo / 100)::text || ' NGN. Reason: ' || p_reason,
          'requested'
        );

        -- Update payment status
        if v_refund_percentage = 100 then
          update public.payments set status = 'refunded' where id = v_payment.id;
        else
          update public.payments set status = 'refunded' where id = v_payment.id;
        end if;
      end if;
    end if;
  end if;

  -- Update booking status
  update public.bookings
  set status = 'cancelled',
      cancelled_at = now(),
      cancellation_reason = p_reason ||
        case when v_refund_amount > 0 then ' (refund: ' || v_refund_percentage::text || '% = ' || (v_refund_amount / 100)::text || ' NGN)' else '' end,
      updated_at = now()
  where id = p_booking_id;

  -- Release the room if it was held
  if v_booking.status in ('pending_payment', 'payment_initiated', 'held') then
    update public.rentable_units
    set status = 'available', active_hold_id = null, updated_at = now()
    where id = v_booking.rentable_unit_id and status = 'held';
  end if;

  -- Record status history
  insert into public.booking_status_history (booking_id, from_status, to_status, reason, changed_by)
  values (
    p_booking_id,
    v_booking.status,
    'cancelled',
    p_reason || case when v_refund_amount > 0 then ' [refund: ' || v_refund_percentage::text || '%]' else ' [no refund]' end,
    v_user
  );

  -- Audit log
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user,
    'booking_cancelled',
    'booking',
    p_booking_id::text,
    jsonb_build_object('status', v_booking.status::text),
    jsonb_build_object(
      'status', 'cancelled',
      'refund_amount_kobo', v_refund_amount,
      'refund_percentage', v_refund_percentage,
      'cancelled_by', case when v_is_student then 'student' when v_is_landlord then 'landlord' else 'admin' end
    ),
    p_reason
  );
end;
$$;

revoke execute on function public.cancel_booking(uuid, text) from anon;

comment on function public.cancel_booking(uuid, text) is
  'Cancel a booking + auto-calculate refund based on platform settings. Student: policy-based. Landlord: always full. Creates refund record + audit log.';
