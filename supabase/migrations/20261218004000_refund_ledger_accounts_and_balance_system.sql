BEGIN;

-- Refunds must reverse the immutable booking allocation and reserve related payables.
BEGIN;

INSERT INTO public.financial_accounts(code,name,type,description)
VALUES ('6100','Paystack Processing Fee Expense','expense'::public.account_type,
  'Non-refundable Paystack transaction fees absorbed when a full refund is processed')
ON CONFLICT (code) DO NOTHING;

DO $account_assert$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_accounts
    WHERE code='6100' AND type='expense'::public.account_type
  ) THEN
    RAISE EXCEPTION 'Paystack processing fee expense account 6100 is missing or has the wrong account type';
  END IF;
END;
$account_assert$;

CREATE OR REPLACE FUNCTION private.get_user_balance_system(
  p_user_id uuid,
  p_party_type public.payout_party_type
)
RETURNS TABLE(
  gross_allocated_kobo bigint,
  pending_payout_kobo bigint,
  approved_payout_kobo bigint,
  paid_kobo bigint,
  refund_reserved_kobo bigint,
  available_kobo bigint
)
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_gross bigint := 0;
  v_pending bigint := 0;
  v_approved bigint := 0;
  v_paid bigint := 0;
  v_refund_reserved bigint := 0;
BEGIN
  IF p_user_id IS NULL OR p_party_type IS NULL THEN
    RAISE EXCEPTION 'A user and payout party type are required' USING ERRCODE='22023';
  END IF;

  IF p_party_type = 'landlord' THEN
    -- Split each landlord payable by the current ownership shares. Non-primary
    -- owners receive floored shares; the primary owner receives the exact
    -- remainder so rounding can never create or destroy kobo.
    WITH base AS (
      SELECT e.id, po.landlord_user_id, po.is_primary_owner,
        CASE
          WHEN e.source_type = 'refund_reversal' THEN -e.debit_kobo
          WHEN e.reversal_of_id IS NULL THEN e.credit_kobo
          ELSE 0
        END::numeric AS signed_amount,
        po.ownership_share
      FROM public.financial_ledger_entries e
      JOIN public.bookings b ON b.id = e.booking_id
      JOIN public.property_ownerships po ON po.property_id = b.property_id
      WHERE e.account_code IN ('3000','3100')
    ), shares AS (
      SELECT *,
        CASE WHEN signed_amount < 0
          THEN -floor(abs(signed_amount) * ownership_share / 100)::bigint
          ELSE floor(signed_amount * ownership_share / 100)::bigint
        END AS floor_share,
        sum(CASE WHEN signed_amount < 0
          THEN -floor(abs(signed_amount) * ownership_share / 100)
          ELSE floor(signed_amount * ownership_share / 100)
        END) FILTER (WHERE NOT is_primary_owner) OVER (PARTITION BY id) AS non_primary_floor_total
      FROM base
    )
    SELECT coalesce(sum(
      CASE WHEN is_primary_owner
        THEN (signed_amount - coalesce(non_primary_floor_total,0))::bigint
        ELSE floor_share
      END
    ),0)::bigint
    INTO v_gross
    FROM shares
    WHERE landlord_user_id = p_user_id;

    WITH base AS (
      SELECT r.id, components.component, po.landlord_user_id, po.is_primary_owner,
        components.reserved_amount::numeric AS reserved_amount,
        po.ownership_share
      FROM public.refunds r
      JOIN public.booking_financial_allocations a ON a.booking_id = r.booking_id
      JOIN public.bookings b ON b.id = r.booking_id
      JOIN public.property_ownerships po ON po.property_id = b.property_id
      CROSS JOIN LATERAL (VALUES
        ('rent', a.rent_kobo),
        ('legal', a.legal_fee_kobo)
      ) AS components(component,reserved_amount)
      WHERE r.status = 'approved'
        AND r.provider_status IS DISTINCT FROM 'processed'
        AND r.provider_status IS DISTINCT FROM 'failed'
    ), shares AS (
      SELECT *,
        floor(reserved_amount * ownership_share / 100)::bigint AS floor_share,
        sum(floor(reserved_amount * ownership_share / 100))
          FILTER (WHERE NOT is_primary_owner) OVER (PARTITION BY id,component) AS non_primary_floor_total
      FROM base
    )
    SELECT coalesce(sum(
      CASE WHEN is_primary_owner
        THEN (reserved_amount - coalesce(non_primary_floor_total,0))::bigint
        ELSE floor_share
      END
    ),0)::bigint
    INTO v_refund_reserved
    FROM shares
    WHERE landlord_user_id = p_user_id;
  ELSE
    SELECT coalesce(sum(
      CASE
        WHEN e.source_type = 'refund_reversal' THEN -e.debit_kobo
        WHEN e.reversal_of_id IS NULL THEN e.credit_kobo
        ELSE 0
      END
    ), 0)::bigint
    INTO v_gross
    FROM public.financial_ledger_entries e
    JOIN public.booking_financial_allocations a ON a.booking_id = e.booking_id
    WHERE e.account_code = '4000'
      AND a.referrer_user_id = p_user_id
      AND a.referrer_attributed = true;

    SELECT coalesce(sum(a.finding_fee_kobo),0)::bigint
    INTO v_refund_reserved
    FROM public.refunds r
    JOIN public.booking_financial_allocations a ON a.booking_id = r.booking_id
    WHERE r.status = 'approved'
      AND r.provider_status IS DISTINCT FROM 'processed'
        AND r.provider_status IS DISTINCT FROM 'failed'
      AND a.referrer_user_id = p_user_id
      AND a.referrer_attributed = true;
  END IF;

  SELECT
    coalesce(sum(amount_kobo) FILTER (WHERE status = 'pending'),0)::bigint,
    coalesce(sum(amount_kobo) FILTER (WHERE status = 'approved'),0)::bigint,
    coalesce(sum(amount_kobo) FILTER (WHERE status = 'executed'),0)::bigint
  INTO v_pending, v_approved, v_paid
  FROM public.payout_requests
  WHERE request_user_id = p_user_id
    AND party_type = p_party_type;

  RETURN QUERY SELECT
    v_gross, v_pending, v_approved, v_paid, v_refund_reserved,
    v_gross - v_pending - v_approved - v_paid - v_refund_reserved;
END;
$function$;

REVOKE ALL ON FUNCTION private.get_user_balance_system(uuid,public.payout_party_type)
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
