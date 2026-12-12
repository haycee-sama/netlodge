-- Backfill first-booking events and pause the unapproved 10% referral reward path.
BEGIN;

-- Existing qualified referrals with a completed, provider-verified booking get
-- a one-time tracking event. Those without one return to pending attribution.
WITH first_success AS (
  SELECT DISTINCT ON (r.id)
    r.id AS referral_id,
    r.referred_user_id,
    r.referrer_user_id,
    b.id AS booking_id,
    COALESCE(pa.provider_verified_at, b.updated_at, now()) AS first_successful_at
  FROM public.referrals r
  JOIN public.bookings b ON b.student_id = r.referred_user_id
  JOIN public.payment_attempts pa ON pa.booking_id = b.id
  WHERE r.status = 'qualified'
    AND b.status IN ('confirmed','checked_in','occupied','checked_out','completed')
    AND pa.status = 'success'
    AND pa.reconciliation_status IN ('ok','late_payment')
    AND pa.provider_verified_at IS NOT NULL
  ORDER BY r.id, pa.provider_verified_at, b.created_at, b.id
)
INSERT INTO public.referral_first_booking_events (
  referral_id, referred_user_id, referrer_user_id, booking_id, first_successful_at
)
SELECT referral_id, referred_user_id, referrer_user_id, booking_id, first_successful_at
FROM first_success
ON CONFLICT DO NOTHING;

UPDATE public.referrals r
SET status = 'locked'
WHERE r.status = 'qualified'
  AND EXISTS (
    SELECT 1 FROM public.referral_first_booking_events e
    WHERE e.referral_id = r.id
  );

UPDATE public.referrals r
SET status = 'pending'
WHERE r.status = 'qualified'
  AND NOT EXISTS (
    SELECT 1 FROM public.referral_first_booking_events e
    WHERE e.referral_id = r.id
  );

-- Payment provider records can be inserted already successful in recovery or
-- reconciliation paths. Catch that as well as normal status updates.
DROP TRIGGER IF EXISTS payment_attempts_record_first_referral_booking ON public.payment_attempts;
CREATE TRIGGER payment_attempts_record_first_referral_booking
AFTER INSERT OR UPDATE OF status ON public.payment_attempts
FOR EACH ROW
WHEN (NEW.status = 'success')
EXECUTE FUNCTION public.record_first_referral_booking_after_payment();

COMMIT;
