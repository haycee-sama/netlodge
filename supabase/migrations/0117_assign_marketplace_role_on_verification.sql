-- NetLodge migration 0117: trusted marketplace role assignment on email verification.
-- This consolidated replacement includes the phone_confirmed_at correction and
-- account activation-on-confirmation behavior previously tracked as 0118/0119.
-- Only the non-privileged marketplace roles student/landlord/agent are allowed.

CREATE OR REPLACE FUNCTION public.assign_marketplace_role(
  p_profile_id uuid,
  p_user_meta jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_requested_role text;
  v_role_id uuid;
BEGIN
  IF p_profile_id IS NULL THEN
    RAISE EXCEPTION 'Profile id is required';
  END IF;

  v_requested_role := lower(coalesce(nullif(p_user_meta->>'role', ''), 'student'));
  IF v_requested_role NOT IN ('student', 'landlord', 'agent') THEN
    v_requested_role := 'student';
  END IF;

  SELECT id INTO v_role_id
  FROM public.roles
  WHERE name = v_requested_role;

  IF v_role_id IS NULL THEN
    RAISE EXCEPTION 'Marketplace role is not configured: %', v_requested_role;
  END IF;

  INSERT INTO public.user_roles (user_id, role_id, status, assigned_at)
  VALUES (p_profile_id, v_role_id, 'active', now())
  ON CONFLICT DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_auth_user_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_profile_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.profiles (
      auth_user_id, email, first_name, last_name,
      account_status, email_verified_at, phone_verified_at
    )
    VALUES (
      NEW.id,
      NEW.email,
      nullif(coalesce(NEW.raw_user_meta_data->>'first_name',
                      NEW.raw_user_meta_data->>'firstName'), ''),
      nullif(coalesce(NEW.raw_user_meta_data->>'last_name',
                      NEW.raw_user_meta_data->>'lastName'), ''),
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
      SELECT id INTO v_profile_id
      FROM public.profiles
      WHERE auth_user_id = NEW.id;

      IF v_profile_id IS NOT NULL THEN
        PERFORM public.assign_marketplace_role(v_profile_id, NEW.raw_user_meta_data);
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

-- These SECURITY DEFINER helpers are trigger-internal, not public RPCs.
REVOKE ALL ON FUNCTION public.assign_marketplace_role(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_auth_user_change() FROM PUBLIC, anon, authenticated;
