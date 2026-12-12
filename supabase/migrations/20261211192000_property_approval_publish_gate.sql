-- Property approval moves a listing to verified; the landlord explicitly publishes it.
BEGIN;

INSERT INTO public.permissions(code, description, category)
VALUES ('landlord.properties.publish_own', 'Publish an individually verified property owned by the landlord', 'landlord')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions(role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code = 'landlord.properties.publish_own'
WHERE r.name = 'landlord'
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.sync_property_verification_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.entity_type <> 'property' OR NEW.entity_property_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'approved' THEN
    UPDATE public.properties
    SET verification_status = 'approved', status = 'verified', updated_at = now()
    WHERE id = NEW.entity_property_id;
  ELSIF NEW.status = 'rejected' THEN
    UPDATE public.properties
    SET verification_status = 'rejected', status = 'rejected', updated_at = now()
    WHERE id = NEW.entity_property_id;
  ELSIF NEW.status IN ('pending','under_review','resubmission_required') THEN
    UPDATE public.properties
    SET verification_status = NEW.status::text, status = 'pending_verification', updated_at = now()
    WHERE id = NEW.entity_property_id;
  ELSIF NEW.status = 'expired' THEN
    UPDATE public.properties
    SET verification_status = 'expired', status = 'draft', updated_at = now()
    WHERE id = NEW.entity_property_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.ensure_property_verification_case(p_property_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case_id uuid;
BEGIN
  IF v_actor IS NULL
     OR NOT public.owns_property(v_actor, p_property_id)
     OR NOT public.has_permission(v_actor, 'landlord.properties.submit_verification') THEN
    RAISE EXCEPTION 'Not authorized to prepare this property for verification' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.landlord_profiles lp
    WHERE lp.user_id = v_actor AND lp.verification_status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Complete landlord identity verification before verifying a property' USING ERRCODE = '55000';
  END IF;
  PERFORM 1 FROM public.properties WHERE id = p_property_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Property not found' USING ERRCODE = 'P0002'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.verification_cases
    WHERE entity_type = 'property' AND entity_property_id = p_property_id AND status = 'approved'
  ) THEN
    RAISE EXCEPTION 'This property is already verified. Contact support if a formal re-review is required.' USING ERRCODE = '55000';
  END IF;

  SELECT id INTO v_case_id
  FROM public.verification_cases
  WHERE entity_type = 'property' AND entity_property_id = p_property_id
    AND status IN ('not_submitted','pending','under_review','resubmission_required')
  ORDER BY created_at DESC LIMIT 1;
  IF v_case_id IS NULL THEN
    INSERT INTO public.verification_cases(entity_type, entity_property_id, status, submitted_at)
    VALUES ('property', p_property_id, 'not_submitted', now())
    ON CONFLICT (entity_property_id)
      WHERE entity_type = 'property' AND entity_property_id IS NOT NULL AND status = 'not_submitted'
    DO NOTHING
    RETURNING id INTO v_case_id;

    IF v_case_id IS NULL THEN
      SELECT id INTO v_case_id
      FROM public.verification_cases
      WHERE entity_type = 'property' AND entity_property_id = p_property_id AND status = 'not_submitted'
      ORDER BY created_at DESC LIMIT 1;
    END IF;
  END IF;
  UPDATE public.properties
  SET status = 'draft', verification_status = 'not_submitted', updated_at = now()
  WHERE id = p_property_id AND status = 'rejected';
  RETURN v_case_id;
END;
$$;

COMMIT;
