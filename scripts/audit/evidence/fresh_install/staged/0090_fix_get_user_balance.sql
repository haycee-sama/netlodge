-- ============================================================================
-- Phase 3 / Migration 0090 — Fix impersonation risk in get_user_balance
-- ============================================================================
-- Purpose:
--   Per directive §5 (Restricted database functions):
--     * "Ensure sensitive functions derive the acting identity from trusted
--        authentication context rather than trusting caller-supplied user IDs."
--     * "Whether callers can impersonate another user."
--
-- Existing state (verified by Phase 3 function audit):
--   public.get_user_balance(p_user_id uuid, p_party_type payout_party_type)
--   is a SECURITY DEFINER function with search_path pinned to public,auth.
--   It takes p_user_id as a parameter and returns the user's payout balance
--   (gross allocated, pending, approved, paid, available) WITHOUT verifying
--   that the caller IS p_user_id or has permission to view on the user's
--   behalf.
--
--   This means any authenticated user could call:
--     select * from public.get_user_balance('<other_user_id>', 'landlord');
--   and learn another landlord's available balance.
--
-- Hardening applied:
--   Add a caller-identity check at the top of the function body. The function
--   now raises unless:
--     (a) the caller's profile id = p_user_id (self-access), OR
--     (b) the caller holds admin.finance.read_all permission.
--
--   The function signature is preserved (same name, same args, same return
--   type) so existing callers continue to work — the only change is that
--   cross-user access is now denied.
--
-- This migration MODIFIES one function body. It is reversible by re-creating
-- the original function body (rollback script contains the original).
--
-- Rollback: see 0090_rollback.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_user_balance(p_user_id uuid, p_party_type payout_party_type)
RETURNS TABLE(gross_allocated_kobo bigint, pending_payout_kobo bigint, approved_payout_kobo bigint, paid_kobo bigint, available_kobo bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor      uuid;
  v_gross      bigint := 0;
  v_pending    bigint := 0;
  v_approved   bigint := 0;
  v_paid       bigint := 0;
begin
  -- Phase 3 hardening (migration 0090): caller-identity check.
  -- The caller must either be querying their own balance or hold
  -- admin.finance.read_all permission to view another user's balance.
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if p_user_id <> v_actor
     and not public.has_permission(v_actor, 'admin.finance.read_all')
  then
    raise exception 'Not authorized to view this user''s balance';
  end if;

  -- Gross allocated = sum of credits to the user's payable account.
  if p_party_type = 'landlord' then
    -- Landlord: rent + legal fee credits for bookings on their properties.
    select coalesce(sum(e.credit_kobo), 0) into v_gross
    from public.financial_ledger_entries e
    join public.bookings b on b.id = e.booking_id
    where e.account_code in ('3000', '3100')
      and public.owns_property(p_user_id, b.property_id)
      and e.reversal_of_id is null;
  else -- referrer
    select coalesce(sum(e.credit_kobo), 0) into v_gross
    from public.financial_ledger_entries e
    join public.booking_financial_allocations a on a.booking_id = e.booking_id
    where e.account_code = '4000'
      and a.referrer_user_id = p_user_id
      and e.reversal_of_id is null;
  end if;

  -- Pending/approved/paid payouts
  select
    coalesce(sum(case when status = 'pending' then amount_kobo else 0 end), 0),
    coalesce(sum(case when status = 'approved' then amount_kobo else 0 end), 0),
    coalesce(sum(case when status = 'executed' then amount_kobo else 0 end), 0)
  into v_pending, v_approved, v_paid
  from public.payout_requests
  where request_user_id = p_user_id and party_type = p_party_type;

  -- Available = gross - pending - approved - paid
  return query select v_gross, v_pending, v_approved, v_paid, v_gross - v_pending - v_approved - v_paid;
end;
$function$;

-- ---------------------------------------------------------------------------
-- Comment
-- ---------------------------------------------------------------------------
COMMENT ON FUNCTION public.get_user_balance(uuid, payout_party_type) IS
  'Phase 3 (migration 0090): Added caller-identity check. The caller must be p_user_id or hold admin.finance.read_all. Prevents cross-user balance disclosure.';
