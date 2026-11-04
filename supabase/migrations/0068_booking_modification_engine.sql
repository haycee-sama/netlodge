-- ===========================================================================
-- NetLodge Migration 0068: Booking Modification Engine (Milestone 6)
-- ===========================================================================
-- This migration:
--   1. Fixes request_booking_modification — correct 2-arg get_booking_pricing
--      call + record_audit
--   2. Fixes approve_booking_modification — record_audit + calls apply
--   3. Fixes reject_booking_modification — record_audit
--   4. Creates apply_booking_modification — the missing RPC that applies
--      approved modifications to the booking row with financial adjustments
--
-- The apply_booking_modification RPC:
--   - Locks the booking (FOR UPDATE)
--   - Verifies modification is 'approved'
--   - Verifies booking is in a modifiable state (confirmed/active)
--   - Checks room availability for new dates
--   - Recalculates pricing using get_booking_pricing(unit_id, student_id)
--   - Updates booking dates + pricing snapshot
--   - Creates payment adjustment or refund for price difference
--   - Preserves service fee (non-refundable)
--   - Updates modification status to 'applied'
--   - Records audit event
--   - All atomic (single transaction)
-- ===========================================================================

-- ===========================================================================
-- 1. Fix request_booking_modification
-- ===========================================================================

drop function if exists public.request_booking_modification(uuid, date, date, text) cascade;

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
  v_email text;
  v_ref text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found' using errcode = 'P0002'; end if;

  if v_booking.student_id <> v_user then
    raise exception 'Not authorized: you can only modify your own bookings' using errcode = '42501';
  end if;

  if v_booking.status not in ('confirmed', 'active') then
    raise exception 'Booking must be confirmed or active to modify (current: %)', v_booking.status using errcode = 'P0003';
  end if;

  v_days_to_checkin := v_booking.check_in - current_date;
  if v_days_to_checkin < 7 then
    raise exception 'Modifications only allowed > 7 days before check-in (current: % days)', v_days_to_checkin using errcode = 'P0003';
  end if;

  -- Check for existing pending modification
  select * into v_existing from public.booking_modifications
  where booking_id = p_booking_id and status = 'pending_landlord_approval' for update;
  if found then
    raise exception 'A pending modification request already exists for this booking' using errcode = 'P0003';
  end if;

  if p_requested_check_in >= p_requested_check_out then
    raise exception 'Check-out must be after check-in' using errcode = 'P0003';
  end if;
  if p_requested_check_in < current_date then
    raise exception 'New check-in cannot be in the past' using errcode = 'P0003';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required' using errcode = '23502';
  end if;

  -- Check room availability for new dates (excluding current booking)
  if exists (
    select 1 from public.bookings b
    where b.rentable_unit_id = v_booking.rentable_unit_id
      and b.id <> v_booking.id
      and b.status in ('held', 'pending_payment', 'confirmed', 'active')
      and daterange(b.check_in, b.check_out, '[]') && daterange(p_requested_check_in, p_requested_check_out, '[]')
  ) then
    raise exception 'Room is not available for the requested dates' using errcode = 'P0003';
  end if;

  -- FIX: Use correct 2-arg get_booking_pricing (not 3-arg)
  select * into v_pricing from public.get_booking_pricing(v_booking.rentable_unit_id, v_booking.student_id);

  if v_pricing is null then
    raise exception 'Could not calculate pricing for new dates' using errcode = 'P0003';
  end if;

  v_ref := 'BMOD-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || upper(substring(md5(random()::text) from 1 for 6));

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
    v_booking.total_kobo, v_pricing.total_kobo,
    v_pricing.total_kobo - v_booking.total_kobo,
    p_reason,
    'pending_landlord_approval'::public.modification_status,
    now(), now() + interval '48 hours'
  )
  returning id into v_id;

  -- FIX: use record_audit
  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := 'student'::public.user_role,
    p_category := 'finance'::public.audit_category,
    p_action := 'booking_modification_requested',
    p_resource_type := 'booking_modification',
    p_resource_id := v_id::text,
    p_summary := 'Modification requested for booking ' || v_booking.reference || ': ' ||
                 v_booking.check_in::text || ' → ' || p_requested_check_in::text || ', ' ||
                 v_booking.check_out::text || ' → ' || p_requested_check_out::text ||
                 '. Price diff: ₦' || ((v_pricing.total_kobo - v_booking.total_kobo) / 100)::text,
    p_severity := 'info'::public.audit_severity,
    p_before_data := jsonb_build_object('check_in', v_booking.check_in, 'check_out', v_booking.check_out, 'total_kobo', v_booking.total_kobo),
    p_after_data := jsonb_build_object('requested_check_in', p_requested_check_in, 'requested_check_out', p_requested_check_out,
      'new_total_kobo', v_pricing.total_kobo, 'price_difference_kobo', v_pricing.total_kobo - v_booking.total_kobo)
  );

  return v_id;
end;
$$;

revoke execute on function public.request_booking_modification(uuid, date, date, text) from anon;
grant execute on function public.request_booking_modification(uuid, date, date, text) to authenticated, service_role;

-- ===========================================================================
-- 2. Fix approve_booking_modification — now calls apply automatically
-- ===========================================================================

drop function if exists public.approve_booking_modification(uuid, text) cascade;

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
  v_user_roles text[];
  v_mod public.booking_modifications;
  v_booking public.bookings;
  v_landlord uuid;
  v_email text;
  v_apply_result text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;

  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;

  select * into v_mod from public.booking_modifications where id = p_modification_id for update;
  if not found then raise exception 'Modification request not found' using errcode = 'P0002'; end if;

  if v_mod.status <> 'pending_landlord_approval' then
    raise exception 'Modification is not pending (current: %)', v_mod.status using errcode = 'P0003';
  end if;

  if v_mod.expires_at < now() then
    update public.booking_modifications set status = 'expired'::public.modification_status, responded_at = now()
    where id = p_modification_id;
    raise exception 'Modification request has expired' using errcode = 'P0003';
  end if;

  -- Verify caller is the landlord of the booking's property (or admin)
  select p.landlord_id into v_landlord
  from public.bookings b
  join public.rentable_units ru on ru.id = b.rentable_unit_id
  join public.properties p on p.id = ru.property_id
  where b.id = v_mod.booking_id;

  if v_user <> v_landlord and not (v_user_roles ? 'super_admin' or v_user_roles ? 'finance_admin') then
    raise exception 'Not authorized: only the property landlord or admin can approve modifications' using errcode = '42501';
  end if;

  -- Mark as approved
  update public.booking_modifications
    set status = 'approved'::public.modification_status, responded_at = now(),
        responded_by = v_user, response_notes = p_notes
    where id = p_modification_id;

  -- Audit the approval
  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'landlord'::public.user_role end,
    p_category := 'finance'::public.audit_category,
    p_action := 'booking_modification_approved',
    p_resource_type := 'booking_modification',
    p_resource_id := p_modification_id::text,
    p_summary := 'Modification approved' || coalesce(': ' || p_notes, ''),
    p_severity := 'info'::public.audit_severity,
    p_after_data := jsonb_build_object('status', 'approved', 'approved_by', v_user)
  );

  -- Automatically apply the modification
  v_apply_result := public.apply_booking_modification(p_modification_id);

  return 'approved_and_applied:' || v_apply_result;
end;
$$;

revoke execute on function public.approve_booking_modification(uuid, text) from anon;
grant execute on function public.approve_booking_modification(uuid, text) to authenticated, service_role;

-- ===========================================================================
-- 3. Fix reject_booking_modification
-- ===========================================================================

drop function if exists public.reject_booking_modification(uuid, text) cascade;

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
  v_user_roles text[];
  v_mod public.booking_modifications;
  v_landlord uuid;
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_notes is null or btrim(p_notes) = '' then
    raise exception 'Rejection reason is required' using errcode = '23502';
  end if;

  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;

  select * into v_mod from public.booking_modifications where id = p_modification_id for update;
  if not found then raise exception 'Modification request not found' using errcode = 'P0002'; end if;
  if v_mod.status <> 'pending_landlord_approval' then
    raise exception 'Modification is not pending (current: %)', v_mod.status using errcode = 'P0003';
  end if;

  select p.landlord_id into v_landlord
  from public.bookings b
  join public.rentable_units ru on ru.id = b.rentable_unit_id
  join public.properties p on p.id = ru.property_id
  where b.id = v_mod.booking_id;

  if v_user <> v_landlord and not (v_user_roles ? 'super_admin' or v_user_roles ? 'finance_admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  update public.booking_modifications
    set status = 'rejected'::public.modification_status, responded_at = now(),
        responded_by = v_user, response_notes = p_notes
    where id = p_modification_id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'landlord'::public.user_role end,
    p_category := 'finance'::public.audit_category,
    p_action := 'booking_modification_rejected',
    p_resource_type := 'booking_modification',
    p_resource_id := p_modification_id::text,
    p_summary := 'Modification rejected: ' || p_notes,
    p_severity := 'info'::public.audit_severity,
    p_after_data := jsonb_build_object('status', 'rejected', 'notes', p_notes)
  );

  return 'rejected';
end;
$$;

revoke execute on function public.reject_booking_modification(uuid, text) from anon;
grant execute on function public.reject_booking_modification(uuid, text) to authenticated, service_role;

-- ===========================================================================
-- 4. Create apply_booking_modification — the missing RPC
-- ===========================================================================

create or replace function public.apply_booking_modification(
  p_modification_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mod public.booking_modifications;
  v_booking public.bookings;
  v_pricing record;
  v_price_diff bigint;
  v_refund_id uuid;
  v_refund_ref text;
  v_old_total bigint;
  v_old_base_rent bigint;
  v_old_service_fee bigint;
  v_old_caution bigint;
  v_old_legal bigint;
begin
  -- Load modification (FOR UPDATE)
  select * into v_mod from public.booking_modifications where id = p_modification_id for update;
  if not found then raise exception 'Modification not found' using errcode = 'P0002'; end if;

  -- Must be approved
  if v_mod.status <> 'approved' then
    raise exception 'Modification must be approved before applying (current: %)', v_mod.status using errcode = 'P0003';
  end if;

  -- Idempotency: already applied
  if v_mod.applied_at is not null then
    return 'already_applied';
  end if;

  -- Load booking (FOR UPDATE — locks against concurrent modifications)
  select * into v_booking from public.bookings where id = v_mod.booking_id for update;
  if not found then raise exception 'Booking not found' using errcode = 'P0002'; end if;

  -- Verify booking is in a modifiable state
  if v_booking.status not in ('confirmed', 'active') then
    raise exception 'Booking must be confirmed or active (current: %)', v_booking.status using errcode = 'P0003';
  end if;

  -- Check room availability for new dates (excluding current booking)
  if exists (
    select 1 from public.bookings b
    where b.rentable_unit_id = v_booking.rentable_unit_id
      and b.id <> v_booking.id
      and b.status in ('held', 'pending_payment', 'confirmed', 'active')
      and daterange(b.check_in, b.check_out, '[]') && daterange(v_mod.requested_check_in, v_mod.requested_check_out, '[]')
  ) then
    raise exception 'Room is not available for the requested dates' using errcode = 'P0003';
  end if;

  -- Recalculate pricing using authoritative get_booking_pricing (2-arg)
  select * into v_pricing from public.get_booking_pricing(v_booking.rentable_unit_id, v_booking.student_id);
  if v_pricing is null then
    raise exception 'Could not calculate pricing for the modification' using errcode = 'P0003';
  end if;

  -- Calculate price difference
  v_price_diff := v_pricing.total_kobo - v_booking.total_kobo;

  -- Snapshot old values for audit
  v_old_total := v_booking.total_kobo;
  v_old_base_rent := v_booking.base_rent_kobo;
  v_old_service_fee := v_booking.service_fee_kobo;
  v_old_caution := v_booking.caution_deposit_kobo;
  v_old_legal := v_booking.legal_fee_kobo;

  -- Update the booking with new dates + pricing
  update public.bookings set
    check_in = v_mod.requested_check_in,
    check_out = v_mod.requested_check_out,
    base_rent_kobo = v_pricing.base_rent_kobo,
    caution_deposit_kobo = v_pricing.caution_deposit_kobo,
    legal_fee_kobo = v_pricing.legal_fee_kobo,
    service_fee_kobo = v_pricing.service_fee_kobo,
    service_fee_rate_pct = v_pricing.service_fee_rate_pct,
    legal_fee_rate_pct = v_pricing.legal_fee_rate_pct,
    additional_charges_kobo = v_pricing.additional_charges_kobo,
    total_kobo = v_pricing.total_kobo,
    outstanding_kobo = greatest(0, v_pricing.total_kobo - v_booking.paid_kobo),
    updated_at = now()
  where id = v_booking.id;

  -- Handle financial adjustments
  if v_price_diff > 0 then
    -- Student owes more — increase outstanding (no new payment record yet;
    -- student will initiate a new payment for the outstanding amount)
    -- The outstanding_kobo is already updated above.
    null; -- No additional action needed — outstanding reflects the difference

  elsif v_price_diff < 0 then
    -- Student is owed a refund — but SERVICE FEE IS NON-REFUNDABLE
    -- Calculate refundable amount: total_diff minus service_fee_diff
    declare
      v_service_fee_diff bigint;
      v_refundable_diff bigint;
    begin
      v_service_fee_diff := v_pricing.service_fee_kobo - v_old_service_fee;
      -- If service fee decreased, that decrease is NOT refundable
      -- Refundable = total_diff - service_fee_diff (when both are negative)
      -- = (new_total - old_total) - (new_service_fee - old_service_fee)
      -- = (new_total - new_service_fee) - (old_total - old_service_fee)
      v_refundable_diff := v_price_diff - v_service_fee_diff;

      if v_refundable_diff < 0 then
        -- Create a refund record for the refundable amount
        v_refund_ref := 'NLG-RFD-MOD-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' ||
                        upper(substring(md5(random()::text) from 1 for 6));

        insert into public.refunds (
          reference, payment_id, booking_id, student_id,
          amount_kobo, currency, reason, reason_detail, status
        ) values (
          v_refund_ref,
          (select id from public.payments where booking_id = v_booking.id and status = 'successful' order by confirmed_at desc limit 1),
          v_booking.id, v_booking.student_id,
          abs(v_refundable_diff), 'NGN',
          'mutual_agreement'::public.refund_reason,
          'Refund due to booking modification: ₦' || (abs(v_refundable_diff) / 100)::text ||
          ' (service fee ₦' || (abs(v_service_fee_diff) / 100)::text || ' retained as non-refundable)',
          'requested'
        )
        returning id into v_refund_id;

        -- Proportional commission reversal for the rent reduction
        if v_pricing.base_rent_kobo < v_old_base_rent then
          perform public.reverse_commission(
            p_booking_id := v_booking.id,
            p_reversal_type := 'proportional',
            p_refunded_rent_kobo := v_old_base_rent - v_pricing.base_rent_kobo,
            p_refund_id := v_refund_id,
            p_reason := 'Booking modification reduced rent by ₦' || ((v_old_base_rent - v_pricing.base_rent_kobo) / 100)::text
          );
        end if;
      end if;
    end;
  end if;

  -- Mark modification as applied
  update public.booking_modifications
    set status = 'applied'::public.modification_status, applied_at = now()
    where id = p_modification_id;

  -- Record audit
  perform public.record_audit(
    p_actor_id := null,
    p_actor_email := 'system@netlodge.test',
    p_actor_role := 'super_admin'::public.user_role,
    p_category := 'finance'::public.audit_category,
    p_action := 'booking_modification_applied',
    p_resource_type := 'booking_modification',
    p_resource_id := p_modification_id::text,
    p_summary := 'Modification applied to booking ' || v_booking.reference ||
                 '. Dates: ' || v_old_total::text || ' → ' || v_pricing.total_kobo::text ||
                 '. Price diff: ₦' || (v_price_diff / 100)::text ||
                 '. Refund: ' || coalesce(v_refund_ref, 'none'),
    p_severity := 'info'::public.audit_severity,
    p_before_data := jsonb_build_object(
      'check_in', v_booking.check_in, 'check_out', v_booking.check_out,
      'total_kobo', v_old_total, 'base_rent_kobo', v_old_base_rent,
      'service_fee_kobo', v_old_service_fee, 'caution_deposit_kobo', v_old_caution,
      'legal_fee_kobo', v_old_legal
    ),
    p_after_data := jsonb_build_object(
      'check_in', v_mod.requested_check_in, 'check_out', v_mod.requested_check_out,
      'total_kobo', v_pricing.total_kobo, 'base_rent_kobo', v_pricing.base_rent_kobo,
      'service_fee_kobo', v_pricing.service_fee_kobo, 'caution_deposit_kobo', v_pricing.caution_deposit_kobo,
      'legal_fee_kobo', v_pricing.legal_fee_kobo, 'price_difference_kobo', v_price_diff,
      'refund_reference', v_refund_ref
    )
  );

  return 'applied:price_diff=' || v_price_diff::text || ':refund=' || coalesce(v_refund_ref, 'none');
end;
$$;

revoke execute on function public.apply_booking_modification(uuid) from anon;
grant execute on function public.apply_booking_modification(uuid) to authenticated, service_role;

comment on function public.apply_booking_modification(uuid) is
  'Milestone 6: Applies an approved booking modification. Updates dates + pricing snapshot. Handles price difference (additional payment owed or refund created). Service fee is non-refundable. Proportional commission reversal for rent reduction. All atomic.';
