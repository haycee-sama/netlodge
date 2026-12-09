-- Prevent concurrent submissions from creating multiple active KYC cases.
-- Property verification is unique per property; person verification is unique
-- per entity type and profile. Historical/closed cases remain unrestricted.
CREATE UNIQUE INDEX IF NOT EXISTS verification_cases_one_active_per_person_idx
  ON public.verification_cases (entity_type, entity_user_id)
  WHERE entity_type <> 'property'
    AND status IN ('pending', 'under_review', 'resubmission_required');

CREATE UNIQUE INDEX IF NOT EXISTS verification_cases_one_active_per_property_idx
  ON public.verification_cases (entity_property_id)
  WHERE entity_type = 'property'
    AND entity_property_id IS NOT NULL
    AND status IN ('pending', 'under_review', 'resubmission_required');
