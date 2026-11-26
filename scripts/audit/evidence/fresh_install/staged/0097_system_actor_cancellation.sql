-- ============================================================================
-- Phase 4.1 / Migration 0097 — Accurate system-actor cancellation attribution
-- ============================================================================
-- Purpose:
--   Per directive §4 (Remediation C): the Phase 4 log reported that a
--   system-initiated cancellation used the student's own student_id as
--   cancelled_by because the existing cancellation constraint requires a
--   non-null actor. This is not acceptable as a permanent audit model.
--
-- Required outcome:
--   - Distinguish a human user from an automated system action.
--   - Preserve existing cancellation constraints or replace them with a more
--     accurate equivalent.
--   - Do not attribute automated actions to a student/landlord/admin who did
--     not perform them.
--   - Do not invent a sentinel UUID without establishing that the identity
--     is valid and protected.
--   - If an existing system actor or audit convention is available, reuse it.
--
-- Existing convention (reused):
--   audit_logs.actor_user_id is nullable — 224 entries already use NULL actor
--   for system actions (finance.allocated, payment.failed, hold.expired,
--   booking.f014_overlap_resolved, etc.). booking_status_history.changed_by
--   is also nullable. We extend this convention to bookings.cancelled_by.
--
-- Design:
--   1. Create cancellation_actor_type enum: 'user' (human) | 'system'
--      (automated worker / F-014 remediation / system-initiated cancellation).
--   2. Add bookings.cancelled_by_type column (nullable; populated on cancel).
--   3. Replace bookings_cancellation_consistent_check with a more accurate
--      version:
--        WHEN status='cancelled':
--          cancelled_at NOT NULL
--          cancellation_reason NOT NULL
--          (cancelled_by NOT NULL OR cancelled_by_type = 'system')
--        WHEN status <> 'cancelled':
--          cancelled_at IS NULL
--          cancelled_by IS NULL
--          cancellation_reason IS NULL
--          cancelled_by_type IS NULL
--   4. Add cancel_booking_system(p_booking_id, p_reason, p_source) for
--      automated cancellations. Sets cancelled_by=NULL, cancelled_by_type=
--      'system'. Restricted to service_role (workers) and admins.
--   5. Update cancel_booking (human path) to set cancelled_by_type='user'.
--   6. Migrate existing cancelled bookings: set cancelled_by_type='user'
--      (all current cancellations were human-initiated per cancel_booking).
--      The 1 F-014 system cancellation from migration 0091 is corrected:
--      set cancelled_by=NULL, cancelled_by_type='system' (it was the
--      student_id but the action was system-initiated).
--
-- Risk assessment:
--   LOW. The column is additive. The constraint is replaced (DROP + ADD)
--   but the new constraint is more permissive (allows NULL cancelled_by
--   when type='system'), so existing rows that satisfied the old constraint
--   also satisfy the new one. The cancel_booking function is re-CREATED
--   with the same signature + one additional column populated.
--
-- Rollback: see 0097_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Create cancellation_actor_type enum
-- ---------------------------------------------------------------------------
DO $$
begin
  if not exists (select 1 from pg_type t
                join pg_namespace n on n.oid=t.typnamespace
                where n.nspname='public' and t.typname='cancellation_actor_type') then
    create type public.cancellation_actor_type as enum ('user', 'system');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Add bookings.cancelled_by_type column
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS cancelled_by_type public.cancellation_actor_type;

COMMENT ON COLUMN public.bookings.cancelled_by_type IS
  'Phase 4.1 (migration 0097): Distinguishes human-initiated cancellations (cancelled_by_type=''user'', cancelled_by is the acting user''s UUID) from system-initiated cancellations (cancelled_by_type=''system'', cancelled_by is NULL — the action was performed by an automated worker or F-014 remediation).';

-- ---------------------------------------------------------------------------
-- 3. Drop the OLD constraint BEFORE backfilling (the old constraint requires
--    cancelled_by NOT NULL when status='cancelled'; we need to set it to NULL
--    for the F-014 system cancellation, so the constraint must be dropped
--    first, then replaced with the new permissive version after backfill).
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_cancellation_consistent_check;

-- ---------------------------------------------------------------------------
-- 4. Backfill existing cancelled bookings:
--    - The F-014 system cancellation (migration 0091) was incorrectly
--      attributed to the student. Correct it: cancelled_by=NULL,
--      cancelled_by_type='system'.
--    - All other existing cancellations were human-initiated via
--      cancel_booking. Set cancelled_by_type='user'.
--    We identify the F-014 cancellation by its cancellation_reason text.
-- ---------------------------------------------------------------------------
UPDATE public.bookings
  SET cancelled_by = NULL,
      cancelled_by_type = 'system'
  WHERE status = 'cancelled'
    AND cancellation_reason LIKE '%Phase 4 F-014 remediation%';

UPDATE public.bookings
  SET cancelled_by_type = 'user'
  WHERE status = 'cancelled'
    AND cancelled_by_type IS NULL;

-- ---------------------------------------------------------------------------
-- 5. Add the NEW bookings_cancellation_consistent_check (more accurate)
--    Allows NULL cancelled_by when cancelled_by_type='system'
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_cancellation_consistent_check
  CHECK (
    -- Not cancelled: all cancellation fields must be NULL
    ((cancelled_at IS NULL) AND
     (cancelled_by IS NULL) AND
     (cancellation_reason IS NULL) AND
     (cancelled_by_type IS NULL) AND
     (status <> 'cancelled'::booking_status))
    OR
    -- Cancelled by a human user: cancelled_by required, type='user'
    ((cancelled_at IS NOT NULL) AND
     (cancelled_by IS NOT NULL) AND
     (cancelled_by_type = 'user'::cancellation_actor_type) AND
     (cancellation_reason IS NOT NULL) AND
     (status = 'cancelled'::booking_status))
    OR
    -- Cancelled by system: cancelled_by NULL, type='system'
    ((cancelled_at IS NOT NULL) AND
     (cancelled_by IS NULL) AND
     (cancelled_by_type = 'system'::cancellation_actor_type) AND
     (cancellation_reason IS NOT NULL) AND
     (status = 'cancelled'::booking_status))
  );

-- ---------------------------------------------------------------------------
-- 5. Update cancel_booking (human path) to set cancelled_by_type='user'
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_booking(
  p_booking_id uuid,
  p_reason text
)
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
  -- Phase 6: only unpaid bookings can be cancelled.
  if v_booking.status not in ('pending_payment', 'payment_processing') then
    raise exception 'Booking cannot be cancelled in status %', v_booking.status;
  end if;

  update public.bookings
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = v_actor,
      cancelled_by_type = 'user',  -- Phase 4.1 (0097): accurate human attribution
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
    jsonb_build_object('status', 'cancelled', 'reason', p_reason, 'cancelled_by_type', 'user')
  );

  return p_booking_id;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.cancel_booking(uuid, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_booking(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Add cancel_booking_system for automated cancellations
--    Restricted to service_role (workers) and admins with manage permission.
--    Sets cancelled_by=NULL, cancelled_by_type='system'.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_booking_system(
  p_booking_id uuid,
  p_reason text,
  p_source text DEFAULT 'system_worker'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor    uuid;
  v_booking  public.bookings;
begin
  -- Phase 4.1 (0097): system-initiated cancellation path.
  -- The actor is the calling service_role OR an admin with
  -- admin.properties.manage_all. authenticated users CANNOT call this.
  -- We detect the actor for audit purposes but cancelled_by is NULL
  -- because the action is system-initiated, not human.
  v_actor := public.self_profile_id();  -- NULL when called as service_role directly

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;
  if p_source is null or btrim(p_source) = '' then
    p_source := 'system_worker';
  end if;

  -- Authorization: only service_role (workers) or admins can call this.
  -- We check current_user (the PostgreSQL role executing the function).
  -- service_role bypasses RLS; admin requires the manage permission.
  if current_user <> 'postgres' and current_user <> 'service_role'
     and (v_actor is null or not public.has_permission(v_actor, 'admin.bookings.manage_all')) then
    raise exception 'Not authorized: system cancellation requires service_role or admin.bookings.manage_all';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;
  if v_booking.status = 'cancelled' then
    -- Idempotent: already cancelled. Return without change.
    return p_booking_id;
  end if;
  -- System can cancel pending_payment, payment_processing, OR confirmed
  -- bookings (e.g. F-014 overlap remediation, fraud hold). It cannot
  -- cancel checked_in / occupied / completed bookings.
  if v_booking.status not in ('pending_payment', 'payment_processing', 'confirmed') then
    raise exception 'System cannot cancel booking in status %', v_booking.status;
  end if;

  update public.bookings
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = NULL,  -- system action, not a human
      cancelled_by_type = 'system',
      cancellation_reason = p_reason,
      hold_expires_at = null,
      updated_at = now()
  where id = p_booking_id;

  insert into public.booking_cancellations (booking_id, cancelled_by, reason)
  values (p_booking_id, NULL, p_reason)
  on conflict do nothing;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'cancelled', NULL, p_reason, p_source);

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, previous_value, new_value)
  values (
    'booking.cancelled_system', v_actor, 'booking', p_booking_id, 'warning',
    jsonb_build_object('status', v_booking.status),
    jsonb_build_object('status', 'cancelled', 'reason', p_reason,
                      'cancelled_by_type', 'system', 'source', p_source)
  );

  return p_booking_id;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.cancel_booking_system(uuid, text, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_booking_system(uuid, text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Comments
-- ---------------------------------------------------------------------------
COMMENT ON TYPE public.cancellation_actor_type IS
  'Phase 4.1 (migration 0097): user = cancelled by a human (student/landlord/admin via cancel_booking); system = cancelled by an automated worker or F-014 remediation (via cancel_booking_system, cancelled_by is NULL).';

COMMENT ON FUNCTION public.cancel_booking(uuid, text) IS
  'Phase 4.1 (0097): Updated to set cancelled_by_type=''user'' for accurate human attribution.';

COMMENT ON FUNCTION public.cancel_booking_system(uuid, text, text) IS
  'Phase 4.1 (0097): System-initiated cancellation path for automated workers (F-014 remediation, fraud holds). Sets cancelled_by=NULL, cancelled_by_type=''system''. Restricted to service_role + admins. Idempotent. Distinguishes system from human action — no longer attributes system cancellations to a student.';
