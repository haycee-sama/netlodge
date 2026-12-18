-- Do not expose Paystack transfer references/codes or internal ledger IDs
-- through the user-facing payout_requests table API. RLS remains row-scoped;
-- column grants additionally prevent payout recipients from reading execution
-- credentials and internal reconciliation identifiers.
BEGIN;

REVOKE SELECT ON public.payout_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payout_requests TO service_role;

GRANT SELECT (
  id,
  request_user_id,
  party_type,
  amount_kobo,
  currency,
  status,
  requested_at,
  bank_account_ref,
  notes,
  created_at,
  updated_at,
  reviewed_by,
  reviewed_at,
  rejection_reason,
  cancellation_reason,
  transfer_status,
  transfer_error,
  executed_at
) ON public.payout_requests TO authenticated;

COMMENT ON COLUMN public.payout_requests.transfer_code IS
  'Internal Paystack transfer code. Never expose through authenticated table SELECT; retrieve only inside privileged finalization workflows.';
COMMENT ON COLUMN public.payout_requests.transfer_reference IS
  'Internal Paystack transfer reference. Never expose through authenticated table SELECT.';
COMMENT ON COLUMN public.payout_requests.ledger_transaction_id IS
  'Latest immutable execution or reversal ledger transaction for this payout.';

COMMIT;
