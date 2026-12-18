-- Prevent a second draft verification case after a property has already been approved.
BEGIN;
CREATE OR REPLACE FUNCTION public.ensure_property_verification_case(p_property_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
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
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF v_case_id IS NULL THEN
    INSERT INTO public.verification_cases(entity_type, entity_property_id, status, submitted_at)
    VALUES ('property', p_property_id, 'not_submitted', now())
    RETURNING id INTO v_case_id;
  END IF;
  RETURN v_case_id;
END;
$$;
COMMIT;
