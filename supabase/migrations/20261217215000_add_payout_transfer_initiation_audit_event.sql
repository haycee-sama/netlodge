-- Record the beginning of an approved payout transfer separately from
-- the later provider-confirmed settlement/reversal events.
ALTER TYPE public.audit_event_type
  ADD VALUE IF NOT EXISTS 'finance.payout_transfer_initiated';
