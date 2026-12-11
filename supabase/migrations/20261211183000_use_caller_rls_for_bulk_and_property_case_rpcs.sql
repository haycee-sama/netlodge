-- Keep authenticated bulk/property-case RPCs under caller RLS; hide trigger-only functions.
BEGIN;

ALTER FUNCTION public.bulk_create_property_inventory(uuid, jsonb) SECURITY INVOKER;
ALTER FUNCTION public.ensure_property_verification_case(uuid) SECURITY INVOKER;

DROP POLICY IF EXISTS verification_cases_insert_property_owner ON public.verification_cases;
CREATE POLICY verification_cases_insert_property_owner
ON public.verification_cases
FOR INSERT TO authenticated
WITH CHECK (
  entity_type = 'property'
  AND entity_property_id IS NOT NULL
  AND entity_user_id IS NULL
  AND status = 'not_submitted'
  AND public.is_account_active(public.self_profile_id())
  AND public.owns_property(public.self_profile_id(), entity_property_id)
  AND public.has_permission(public.self_profile_id(), 'landlord.properties.submit_verification')
  AND EXISTS (
    SELECT 1 FROM public.landlord_profiles lp
    WHERE lp.user_id = public.self_profile_id()
      AND lp.verification_status = 'approved'
  )
);

GRANT INSERT ON public.verification_cases TO authenticated;

REVOKE ALL ON FUNCTION public.record_first_referral_booking_after_booking() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_first_referral_booking_after_payment() FROM PUBLIC, anon, authenticated;

COMMIT;
