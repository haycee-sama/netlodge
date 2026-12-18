-- NetLodge: immutable referral attribution and first successful booking event.
BEGIN;

CREATE TABLE IF NOT EXISTS public.referral_first_booking_events (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  referral_id uuid NOT NULL UNIQUE REFERENCES public.referrals(id) ON DELETE RESTRICT,
  referred_user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  referrer_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE RESTRICT,
  first_successful_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referral_first_booking_distinct_users CHECK (referrer_user_id <> referred_user_id)
);
CREATE INDEX IF NOT EXISTS referral_first_booking_referrer_idx
  ON public.referral_first_booking_events(referrer_user_id, first_successful_at DESC);

ALTER TABLE public.referral_first_booking_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS referral_first_booking_select_participant ON public.referral_first_booking_events;
CREATE POLICY referral_first_booking_select_participant
ON public.referral_first_booking_events
FOR SELECT TO authenticated
USING (
  referrer_user_id = public.self_profile_id()
  OR referred_user_id = public.self_profile_id()
  OR public.has_permission(public.self_profile_id(), 'finance.ledger.read')
  OR public.has_permission(public.self_profile_id(), 'admin.finance.read_all')
);
GRANT SELECT ON public.referral_first_booking_events TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.referral_first_booking_events FROM anon, authenticated, PUBLIC;

-- Signup metadata contains only a referral code supplied by the visitor. The
-- trigger resolves it against the trusted referral_codes table and never
-- accepts a referrer user ID or role from client metadata.
CREATE OR REPLACE FUNCTION public.handle_auth_user_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_profile_id uuid;
  v_referral_code text;
  v_referrer_user_id uuid;
  v_referral_code_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.profiles (
      auth_user_id, email, first_name, last_name,
      account_status, email_verified_at, phone_verified_at
    )
    VALUES (
      NEW.id,
      NEW.email,
      nullif(coalesce(NEW.raw_user_meta_data->>'first_name', NEW.raw_user_meta_data->>'firstName'), ''),
      nullif(coalesce(NEW.raw_user_meta_data->>'last_name', NEW.raw_user_meta_data->>'lastName'), ''),
      CASE WHEN NEW.email_confirmed_at IS NOT NULL
        THEN 'active'::public.account_status
        ELSE 'pending_verification'::public.account_status END,
      NEW.email_confirmed_at,
      NEW.phone_confirmed_at
    )
    ON CONFLICT (auth_user_id) DO UPDATE
      SET email = EXCLUDED.email,
          email_verified_at = EXCLUDED.email_verified_at,
          phone_verified_at = EXCLUDED.phone_verified_at,
          updated_at = now()
    RETURNING id INTO v_profile_id;

    IF NEW.email_confirmed_at IS NOT NULL AND v_profile_id IS NOT NULL THEN
      PERFORM public.assign_marketplace_role(v_profile_id, NEW.raw_user_meta_data);
    END IF;

    v_referral_code := upper(btrim(coalesce(NEW.raw_user_meta_data->>'referral_code','')));
    IF v_profile_id IS NOT NULL AND v_referral_code <> '' THEN
      SELECT rc.id, rc.user_id
        INTO v_referral_code_id, v_referrer_user_id
      FROM public.referral_codes rc
      WHERE upper(rc.code) = v_referral_code
      LIMIT 1;

      IF v_referral_code_id IS NOT NULL AND v_referrer_user_id <> v_profile_id THEN
        INSERT INTO public.referrals (
          referrer_user_id, referred_user_id, referral_code_id,
          attribution_source, status
        )
        VALUES (
          v_referrer_user_id, v_profile_id, v_referral_code_id,
          'registration_link', 'pending'
        )
        ON CONFLICT (referred_user_id) DO NOTHING;
      END IF;
    END IF;

    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL THEN
      UPDATE public.profiles
      SET email = NEW.email,
          email_verified_at = NEW.email_confirmed_at,
          phone_verified_at = NEW.phone_confirmed_at,
          account_status = CASE
            WHEN account_status = 'pending_verification'::public.account_status
              THEN 'active'::public.account_status
            ELSE account_status
          END,
          updated_at = now()
      WHERE auth_user_id = NEW.id;
    ELSE
      UPDATE public.profiles
      SET email = NEW.email,
          email_verified_at = NEW.email_confirmed_at,
          phone_verified_at = NEW.phone_confirmed_at,
          updated_at = now()
      WHERE auth_user_id = NEW.id;
    END IF;

    IF OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL THEN
      SELECT id INTO v_profile_id FROM public.profiles WHERE auth_user_id = NEW.id;
      IF v_profile_id IS NOT NULL THEN
        PERFORM public.assign_marketplace_role(v_profile_id, NEW.raw_user_meta_data);
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

-- First conversion is recorded only after both a confirmed booking and a
-- provider-verified successful payment exist. A unique referred_user_id makes
-- this a one-time event, even if the person books in later academic years.
CREATE OR REPLACE FUNCTION public.record_first_referral_booking(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_booking public.bookings;
  v_payment public.payment_attempts;
  v_referral public.referrals;
  v_prior_success boolean;
BEGIN
  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;
  IF NOT FOUND OR v_booking.status NOT IN ('confirmed','checked_in','occupied','checked_out','completed') THEN
    RETURN;
  END IF;

  SELECT * INTO v_payment
  FROM public.payment_attempts
  WHERE booking_id = p_booking_id
    AND status = 'success'
    AND reconciliation_status IN ('ok','late_payment')
    AND provider_verified_at IS NOT NULL
  ORDER BY provider_verified_at DESC
  LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT * INTO v_referral
  FROM public.referrals
  WHERE referred_user_id = v_booking.student_id
    AND status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.bookings b
    JOIN public.payment_attempts pa ON pa.booking_id = b.id
    WHERE b.student_id = v_booking.student_id
      AND b.id <> p_booking_id
      AND b.status IN ('confirmed','checked_in','occupied','checked_out','completed')
      AND pa.status = 'success'
      AND pa.reconciliation_status IN ('ok','late_payment')
      AND pa.provider_verified_at IS NOT NULL
  ) INTO v_prior_success;
  IF v_prior_success THEN RETURN; END IF;

  INSERT INTO public.referral_first_booking_events (
    referral_id, referred_user_id, referrer_user_id, booking_id, first_successful_at
  )
  VALUES (
    v_referral.id, v_booking.student_id, v_referral.referrer_user_id,
    p_booking_id, COALESCE(v_payment.provider_verified_at, now())
  )
  ON CONFLICT (referred_user_id) DO NOTHING;

  IF FOUND THEN
    -- Lock the attribution after the first successful booking. The existing
    -- 10% reward path only pays rows in 'qualified'; 'locked' prevents any
    -- automatic reward accrual while the product reward model is undecided.
    UPDATE public.referrals SET status = 'locked' WHERE id = v_referral.id AND status = 'pending';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.record_first_referral_booking(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_first_referral_booking_after_booking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM public.record_first_referral_booking(NEW.id);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_first_referral_booking_after_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.status = 'success' THEN
    PERFORM public.record_first_referral_booking(NEW.booking_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS bookings_record_first_referral_booking ON public.bookings;
CREATE TRIGGER bookings_record_first_referral_booking
AFTER UPDATE OF status ON public.bookings
FOR EACH ROW
WHEN (NEW.status IN ('confirmed','checked_in','occupied','checked_out','completed'))
EXECUTE FUNCTION public.record_first_referral_booking_after_booking();

DROP TRIGGER IF EXISTS payment_attempts_record_first_referral_booking ON public.payment_attempts;
CREATE TRIGGER payment_attempts_record_first_referral_booking
AFTER UPDATE OF status ON public.payment_attempts
FOR EACH ROW
WHEN (NEW.status = 'success')
EXECUTE FUNCTION public.record_first_referral_booking_after_payment();

COMMIT;
