-- ============================================================================
-- Phase 4.1 / Migration 0097 — ROLLBACK
-- ============================================================================
-- Reverses 0097. Restores the original cancel_booking body, drops
-- cancel_booking_system, restores the original bookings_cancellation_
-- consistent_check, drops the cancelled_by_type column + the enum.
--
-- WARNING: data loss on rollback — the cancelled_by_type values for
-- existing cancelled bookings are discarded. The F-014 system
-- cancellation (which 0097 set to cancelled_by=NULL + type='system')
-- will have cancelled_by=NULL after rollback, VIOLATING the original
-- CHECK constraint. To safely rollback, you must first re-populate
-- cancelled_by for the F-014 cancellation with a valid user UUID.
-- This is documented as the rollback's known limitation.
-- ============================================================================

-- 1. Restore the original cancel_booking body (without cancelled_by_type)
CREATE OR REPLACE FUNCTION public.cancel_booking(p_booking_id uuid, p_reason text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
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
  values (p_booking_id, v_actor, p_reason)
  on conflict do nothing;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'cancelled', v_actor, p_reason, 'student_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, previous_value, new_value)
  values (
    'booking.cancelled', v_actor, 'booking', p_booking_id, 'warning',
    jsonb_build_object('status', v_booking.status),
    jsonb_build_object('status', 'cancelled', 'reason', p_reason)
  );

  return p_booking_id;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.cancel_booking(uuid, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_booking(uuid, text) TO authenticated, service_role;

-- 2. Drop cancel_booking_system
DROP FUNCTION IF EXISTS public.cancel_booking_system(uuid, text, text) CASCADE;

-- 3. Restore the original bookings_cancellation_consistent_check
--    (the version that requires cancelled_by NOT NULL when status='cancelled')
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_cancellation_consistent_check;

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_cancellation_consistent_check
  CHECK (
    ((cancelled_at IS NULL) AND (cancelled_by IS NULL) AND (cancellation_reason IS NULL) AND (status <> 'cancelled'::booking_status))
    OR
    ((cancelled_at IS NOT NULL) AND (cancelled_by IS NOT NULL) AND (cancellation_reason IS NOT NULL) AND (status = 'cancelled'::booking_status))
  );

-- 4. Drop the cancelled_by_type column (data loss — see header warning)
ALTER TABLE public.bookings
  DROP COLUMN IF EXISTS cancelled_by_type;

-- 5. Drop the enum
DROP TYPE IF EXISTS public.cancellation_actor_type;
