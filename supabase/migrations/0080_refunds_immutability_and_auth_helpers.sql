-- ===========================================================================
-- NetLodge — Migration 0080: Refunds immutability + authorization helpers
-- ===========================================================================
-- Closes two gaps surfaced by the RBAC audit:
--
--   1. FINANCIAL IMMUTABILITY — the `refunds` table exposed UPDATE and
--      DELETE RLS policies scoped to service_role (migration 0071). The
--      approve/reject flow was migrated to SECURITY DEFINER RPCs in 0072
--      (approve_refund_request / reject_refund_request), which run as
--      `postgres` and bypass RLS — so those service_role UPDATE/DELETE
--      policies are now dead code that contradicts the append-only
--      financial-record principle. Removing them ensures refunds can
--      only ever be INSERTed (created) and SELECTed (read), never
--      mutated or hard-deleted by any role. Corrections are recorded as
--      reversing ledger entries, per the spec's accounting model.
--
--   2. AUTHORIZATION HELPERS — the spec recommends 11 centralized
--      authorization helper functions. 7 exist (0012, refined in 0021);
--      4 are missing: can_access_booking, can_access_conversation,
--      can_access_financial_record, is_authorized_admin. They are added
--      here as SECURITY DEFINER read-only boolean functions so RLS
--      policies and server code can centralize relationship-based checks
--      instead of inlining them.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Refunds: append-only. Remove UPDATE and DELETE policies.
--    INSERT (service_role) and SELECT (own-or-admin) remain unchanged.
-- ---------------------------------------------------------------------------

drop policy if exists refunds_update_service_role on public.refunds;
drop policy if exists refunds_delete_service_role on public.refunds;

-- Revoke UPDATE/DELETE from service_role to make the immutability explicit
-- at the grant level too (defence-in-depth — the policy drop alone would
-- already block authenticated, but service_role bypasses RLS via GRANT ALL).
revoke update, delete on public.refunds from service_role;
-- Keep service_role able to INSERT (refund creation) and SELECT (audit).
grant insert, select on public.refunds to service_role;

-- ---------------------------------------------------------------------------
-- 2. Authorization helper RPCs.
--    All are SECURITY DEFINER, owned by postgres, with a fixed search_path
--    to prevent search-path injection. Read-only (RETURNS boolean).
--    [PHASE 10 REPAIR 2026-11-26: The original committed file was truncated
--     at line 111 (mid-statement in can_access_conversation) and the last
--     two functions (can_access_financial_record, is_authorized_admin) were
--     completely missing. The complete function bodies are sourced from the
--     TEST database. Parameter defaults corrected: DEFAULT NULL::uuid added
--     to the second parameter of can_access_booking and can_access_conversation
--     to satisfy PostgreSQL's parameter-default ordering rule. Existing
--     TEST/PROD environments are protected by migration 0113.]

CREATE OR REPLACE FUNCTION public.can_access_booking(p_user_id uuid DEFAULT auth.uid(), p_booking_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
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

  -- Booking student always has access.
  if v_booking.student_id = p_user_id then return true; end if;

  -- Landlord who owns the property has access.
  if public.owns_property(p_user_id, v_booking.property_id) then return true; end if;

  -- Agent with an active assignment to the property has access.
  if public.has_active_assignment(p_user_id, v_booking.property_id) then return true; end if;

  -- Admins with read-all bookings permission.
  return public.has_permission(p_user_id, 'admin.bookings.read_all');
end;
$function$;

CREATE OR REPLACE FUNCTION public.can_access_conversation(p_user_id uuid DEFAULT auth.uid(), p_conversation_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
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

  -- Direct participant.
  if v_conv.student_id = p_user_id then return true; end if;
  if v_conv.landlord_id = p_user_id then return true; end if;
  if v_conv.agent_id = p_user_id then return true; end if;

  -- Landlord who owns the property (in case landlord_id was not set).
  if v_conv.property_id is not null and public.owns_property(p_user_id, v_conv.property_id) then
    return true;
  end if;

  -- Agent with an active assignment to the property.
  if v_conv.property_id is not null and public.has_active_assignment(p_user_id, v_conv.property_id) then
    return true;
  end if;

  return false;
end;
$function$;

CREATE OR REPLACE FUNCTION public.can_access_financial_record(p_user_id uuid DEFAULT auth.uid(), p_record_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_entry record;
begin
  if p_user_id is null or p_record_id is null then return false; end if;

  select e.actor_user_id, e.booking_id
    into v_entry
    from public.financial_ledger_entries e
    where e.id = p_record_id;
  if not found then return false; end if;

  -- The actor who triggered the entry (e.g. the referrer credited).
  if v_entry.actor_user_id = p_user_id then return true; end if;

  -- Owner/manager of the linked booking.
  if v_entry.booking_id is not null and public.can_access_booking(p_user_id, v_entry.booking_id) then
    return true;
  end if;

  -- Finance / super-admin with read-all.
  return public.has_permission(p_user_id, 'finance.transactions.read_all')
      or public.has_permission(p_user_id, 'admin.finance.read_all');
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_authorized_admin(p_user_id uuid DEFAULT auth.uid(), p_permission text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if p_user_id is null or p_permission is null then return false; end if;

  -- Account must be active.
  if not public.is_account_active(p_user_id) then return false; end if;

  -- Must hold at least one admin role.
  if not exists (
    select 1 from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user_id
      and ur.status = 'active'
      and r.name in ('support_admin','operations_admin','verification_officer',
                     'finance_admin','risk_admin','super_admin','root_admin')
  ) then return false; end if;

  -- Must hold the specific permission.
  return public.has_permission(p_user_id, p_permission);
end;
$function$;
