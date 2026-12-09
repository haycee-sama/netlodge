-- ============================================================================
-- Phase 3 / Migration 0090 — ROLLBACK
-- ============================================================================
-- Restores the original get_user_balance body (without the caller-identity
-- check).
--
-- WARNING: this re-introduces the impersonation risk that 0090 fixed. Only
-- run rollback if 0090 was applied in error.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_user_balance(p_user_id uuid, p_party_type payout_party_type)
RETURNS TABLE(gross_allocated_kobo bigint, pending_payout_kobo bigint, approved_payout_kobo bigint, paid_kobo bigint, available_kobo bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_gross      bigint := 0;
  v_pending    bigint := 0;
  v_approved   bigint := 0;
  v_paid       bigint := 0;
begin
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
