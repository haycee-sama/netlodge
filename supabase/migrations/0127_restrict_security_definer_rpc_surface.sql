-- NetLodge migration 0127: reduce exposed SECURITY DEFINER RPC surface.
-- User-facing API routes must use server-derived identity and trusted service
-- credentials for the small set of internal pricing/reconciliation helpers.

BEGIN;

-- These helpers are implementation details, not public authenticated RPCs.
-- They accept arbitrary subject IDs or mutate booking state, so exposing them
-- directly would permit cross-user probing or unauthorized state transitions.
REVOKE EXECUTE ON FUNCTION public.can_access_booking(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.can_access_conversation(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.can_access_financial_record(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_authorized_admin(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_ticket_participant(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.has_prior_qualifying_booking(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_verified(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_overlapping_holds_for_unit(uuid, date, date) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.calculate_booking_cost(uuid, date, date, public.rental_period, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_booking_pricing(uuid, date, date, public.rental_period, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.run_financial_reconciliation() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.can_access_booking(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.can_access_conversation(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.can_access_financial_record(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_authorized_admin(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_ticket_participant(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.has_prior_qualifying_booking(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_verified(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.expire_overlapping_holds_for_unit(uuid, date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.calculate_booking_cost(uuid, date, date, public.rental_period, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_booking_pricing(uuid, date, date, public.rental_period, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.run_financial_reconciliation() TO service_role;

-- get_active_config_value is intentionally available to authenticated app
-- routes, but only for explicitly public runtime settings. New config keys
-- require an explicit allowlist decision before authenticated access.
CREATE OR REPLACE FUNCTION public.get_active_config_value(p_config_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_value jsonb;
  v_role text := auth.role();
BEGIN
  IF v_role IS DISTINCT FROM 'service_role'
     AND p_config_key NOT IN (
       'booking.expiry_hours',
       'booking.hold_duration_minutes',
       'feature.messaging_enabled',
       'feature.payouts_enabled',
       'feature.reviews_enabled',
       'finance.finding_fee_rate',
       'finance.service_fee_rate',
       'operational.sla_first_response_hours',
       'operational.sla_resolution_hours',
       'platform.name',
       'platform.support_email'
     )
  THEN
    RAISE EXCEPTION 'Configuration key is not exposed to application clients'
      USING ERRCODE = '42501';
  END IF;

  SELECT v.value INTO v_value
  FROM public.platform_config_versions v
  WHERE v.config_key = p_config_key
    AND v.status = 'active'
    AND v.effective_from <= now()
    AND (v.effective_to IS NULL OR v.effective_to > now())
  ORDER BY v.effective_from DESC
  LIMIT 1;

  IF v_value IS NULL THEN
    SELECT d.default_value INTO v_value
    FROM public.platform_config_definitions d
    WHERE d.key = p_config_key;
  END IF;

  RETURN v_value;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_active_config_value(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_config_value(text) TO authenticated, service_role;

COMMIT;
