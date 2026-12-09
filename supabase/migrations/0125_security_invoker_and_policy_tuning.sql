-- NetLodge migration 0125: security-invoker views and RLS policy initplan tuning.

-- Views must enforce the querying role's privileges and underlying-table RLS.
ALTER VIEW public.v_duplicate_provider_refs SET (security_invoker = true);
ALTER VIEW public.v_financial_reconciliation_summary SET (security_invoker = true);
ALTER VIEW public.v_refunds_exceeding_captured SET (security_invoker = true);
ALTER VIEW public.v_unbalanced_journals SET (security_invoker = true);

-- This aggregate is intentionally public for published reviews. It does not
-- need SECURITY DEFINER because the reviews RLS policy exposes published rows.
CREATE OR REPLACE FUNCTION public.get_property_review_aggregate(p_property_id uuid)
RETURNS TABLE(avg_rating numeric, review_count integer)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
BEGIN
  RETURN QUERY
  SELECT round(avg(rating)::numeric, 1), count(*)::integer
  FROM public.reviews
  WHERE property_id = p_property_id
    AND status = 'published';
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_property_review_aggregate(uuid) TO anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.get_property_review_aggregate(uuid) FROM PUBLIC;

-- Pin search_path on trigger-only functions. Their behavior is unchanged.
ALTER FUNCTION public.prevent_booking_status_history_modification()
  SET search_path = pg_catalog, public, auth;
ALTER FUNCTION public.prevent_delete()
  SET search_path = pg_catalog, public, auth;
ALTER FUNCTION public.prevent_ledger_modification()
  SET search_path = pg_catalog, public, auth;
ALTER FUNCTION public.prevent_property_ownership_transfer_modification()
  SET search_path = pg_catalog, public, auth;
ALTER FUNCTION public.prevent_update()
  SET search_path = pg_catalog, public, auth;
ALTER FUNCTION public.set_updated_at()
  SET search_path = pg_catalog, public, auth;

-- Remove the duplicate partial index; retain the *_reviewed_by_idx index.
DROP INDEX IF EXISTS public.payout_requests_reviewed_idx;

-- Cache auth context once per statement rather than once per row.
ALTER POLICY notification_templates_insert_admin ON public.notification_templates
  WITH CHECK (public.has_permission((SELECT auth.uid()), 'admin.platform.settings.manage'));
ALTER POLICY notification_templates_update_admin ON public.notification_templates
  USING (public.has_permission((SELECT auth.uid()), 'admin.platform.settings.manage'))
  WITH CHECK (public.has_permission((SELECT auth.uid()), 'admin.platform.settings.manage'));

ALTER POLICY refunds_select_own_or_admin ON public.refunds
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = refunds.booking_id
        AND b.student_id = (SELECT public.self_profile_id())
    )
    OR public.has_permission((SELECT auth.uid()), 'finance.refunds.approve')
    OR public.has_permission((SELECT auth.uid()), 'admin.finance.read_all')
  );

ALTER POLICY retention_policies_select_admin ON public.retention_policies
  USING (public.has_permission((SELECT auth.uid()), 'admin.compliance.read'));
ALTER POLICY retention_runs_select_admin ON public.retention_runs
  USING (public.has_permission((SELECT auth.uid()), 'admin.compliance.read'));
ALTER POLICY roles_select_auth ON public.roles
  USING (
    is_assignable_via_api
    OR public.has_permission((SELECT auth.uid()), 'admin.users.read_all')
  );
ALTER POLICY security_events_select_admin ON public.security_events
  USING (public.has_permission((SELECT auth.uid()), 'admin.security.read'));
ALTER POLICY units_insert_owner_or_agent ON public.units
  WITH CHECK (
    (
      public.owns_property((SELECT public.self_profile_id()), property_id)
      OR public.has_assignment_with_scope(
        (SELECT public.self_profile_id()), property_id, 'property_manager'::public.assignment_scope
      )
    )
    AND public.has_permission((SELECT auth.uid()), 'landlord.units.create_own')
  );
