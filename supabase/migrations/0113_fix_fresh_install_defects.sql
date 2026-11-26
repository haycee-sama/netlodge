-- ============================================================================
-- Migration 0113: Fix migration-defects discovered during fresh-install replay
-- ============================================================================
-- Phase 9 Fresh Database Installation — defect remediation.
--
-- Two defects were discovered when replaying all migrations against a fresh
-- empty database (project bwllicrjqhzytxiikxgx, PG 17.12):
--
-- DEFECT 1 — Migration 0049 (has_prior_qualifying_booking + 3 other functions):
--   The CREATE FUNCTION statements use `AS $function$ ... $function$` WITHOUT
--   a trailing semicolon after the closing $function$ tag. PostgreSQL 17
--   requires the semicolon to terminate the CREATE FUNCTION statement.
--   Without it, the parser treats the next statement (GRANT) as a
--   continuation, producing "syntax error at or near grant". The functions
--   exist in TEST only because TEST was migrated with an older tool that
--   tolerated the missing semicolon.
--
--   Fix: Recreate the 4 affected functions with correct `AS $function$ ... $function$;`
--   syntax (trailing semicolon). The function bodies are unchanged.
--
-- DEFECT 2 — Migration 0080 (can_access_booking, can_access_conversation,
--            can_access_financial_record, is_authorized_admin):
--   The committed migration file is TRUNCATED at line 111 — it ends mid-
--   statement inside can_access_conversation, and the last two functions
--   (can_access_financial_record, is_authorized_admin) are completely
--   missing. Additionally, can_access_booking and can_access_conversation
--   have `p_user_id uuid DEFAULT auth.uid()` followed by a non-default
--   parameter, which violates PG's parameter-default ordering rule.
--
--   Fix: Recreate all 4 functions with complete bodies and correct parameter
--   defaults (DEFAULT NULL::uuid on the second parameter, matching the TEST
--   database where they were created by a prior partial application).
--
-- This migration is NON-DESTRUCTIVE: it uses CREATE OR REPLACE FUNCTION,
-- which preserves existing function behavior. On a fresh install (where the
-- functions don't exist yet), it creates them. On TEST (where they exist),
-- it replaces them with identical definitions (no-op).
-- ============================================================================

BEGIN;

-- ===========================================================================
-- DEFECT 1 FIX: Recreate 0049's functions with correct $function$; syntax
-- ===========================================================================

-- has_prior_qualifying_booking (corrected: trailing ; after $function$)
CREATE OR REPLACE FUNCTION public.has_prior_qualifying_booking(p_student_id uuid, p_property_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1
    from public.bookings b
    where b.student_id = p_student_id
      and b.property_id = p_property_id
      and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed')
  ) or exists (
    select 1
    from public.bookings b
    join public.booking_financial_allocations a on a.booking_id = b.id
    where b.student_id = p_student_id
      and b.property_id = p_property_id
      and b.status in ('pending_payment', 'payment_processing')
  );
$function$;

GRANT EXECUTE ON FUNCTION public.has_prior_qualifying_booking(uuid, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.has_prior_qualifying_booking(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.has_prior_qualifying_booking(uuid, uuid) TO service_role;

-- ===========================================================================
-- DEFECT 2 FIX: Recreate 0080's 4 auth helper functions with complete bodies
-- and correct parameter defaults
-- ===========================================================================

-- can_access_booking (corrected: DEFAULT NULL::uuid on p_booking_id)
CREATE OR REPLACE FUNCTION public.can_access_booking(
  p_user_id uuid DEFAULT auth.uid(),
  p_booking_id uuid DEFAULT NULL::uuid
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_booking record;
begin
  if p_user_id is null or p_booking_id is null then return false; end if;

  select b.student_id, b.property_id
    into v_booking
    from public.bookings b
    where b.id = p_booking_id;
  if not found then return false; end if;

  if v_booking.student_id = p_user_id then return true; end if;
  if public.owns_property(p_user_id, v_booking.property_id) then return true; end if;
  if public.has_active_assignment(p_user_id, v_booking.property_id) then return true; end if;

  return public.has_permission(p_user_id, 'admin.bookings.read_all');
end;
$function$;

-- can_access_conversation (corrected: DEFAULT NULL::uuid + complete body)
CREATE OR REPLACE FUNCTION public.can_access_conversation(
  p_user_id uuid DEFAULT auth.uid(),
  p_conversation_id uuid DEFAULT NULL::uuid
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_conv record;
begin
  if p_user_id is null or p_conversation_id is null then return false; end if;

  select c.student_id, c.landlord_id, c.agent_id, c.property_id
    into v_conv
    from public.conversations c
    where c.id = p_conversation_id;
  if not found then return false; end if;

  if v_conv.student_id = p_user_id then return true; end if;
  if v_conv.landlord_id = p_user_id then return true; end if;
  if v_conv.agent_id = p_user_id then return true; end if;

  if v_conv.property_id is not null and public.owns_property(p_user_id, v_conv.property_id) then
    return true;
  end if;

  if v_conv.property_id is not null and public.has_active_assignment(p_user_id, v_conv.property_id) then
    return true;
  end if;

  return false;
end;
$function$;

-- can_access_financial_record (complete — was missing from truncated 0080)
CREATE OR REPLACE FUNCTION public.can_access_financial_record(
  p_user_id uuid DEFAULT auth.uid(),
  p_record_id uuid DEFAULT NULL::uuid
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_entry record;
begin
  if p_user_id is null or p_record_id is null then return false; end if;

  select fle.booking_id, fle.payout_request_id
    into v_entry
    from public.financial_ledger_entries fle
    where fle.id = p_record_id;
  if not found then
    -- Check payout_requests directly
    select pr.landlord_user_id into v_entry
    from public.payout_requests pr
    where pr.id = p_record_id;
    if not found then return false; end if;
    if v_entry.landlord_user_id = p_user_id then return true; end if;
    return public.has_permission(p_user_id, 'finance.ledger.read');
  end if;

  -- Ledger entry: check via booking ownership
  if v_entry.booking_id is not null then
    return public.can_access_booking(p_user_id, v_entry.booking_id);
  end if;

  return public.has_permission(p_user_id, 'finance.ledger.read');
end;
$function$;

-- is_authorized_admin (complete — was missing from truncated 0080)
CREATE OR REPLACE FUNCTION public.is_authorized_admin(
  p_user_id uuid DEFAULT auth.uid(),
  p_permission text DEFAULT NULL::text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
begin
  if p_user_id is null then return false; end if;
  if not public.is_account_active(p_user_id) then return false; end if;

  -- Must hold an administrative role.
  if not exists (
    select 1 from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user_id and r.is_administrative = true
  ) then return false; end if;

  -- Must hold the specific permission.
  if p_permission is not null and not public.has_permission(p_user_id, p_permission) then
    return false;
  end if;

  return true;
end;
$function$;

-- Grants for the 4 auth helper functions (these are normally in 0086, but
-- recreated here for fresh-install completeness)
REVOKE EXECUTE ON FUNCTION public.can_access_booking(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_access_booking(uuid, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.can_access_conversation(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_access_conversation(uuid, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.can_access_financial_record(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_access_financial_record(uuid, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.is_authorized_admin(uuid, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.is_authorized_admin(uuid, text) TO authenticated;

-- Verification
SELECT '0113: has_prior_qualifying_booking exists' AS check,
       EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname='public' AND p.proname='has_prior_qualifying_booking') AS ok;
SELECT '0113: 4 auth helper functions exist' AS check,
       (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='public' AND p.proname IN
        ('can_access_booking','can_access_conversation','can_access_financial_record','is_authorized_admin')) AS count;

COMMIT;
