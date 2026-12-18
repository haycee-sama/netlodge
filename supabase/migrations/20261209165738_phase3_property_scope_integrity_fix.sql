-- Phase 3 property-scope integrity correction.
-- Repairs RLS checks that previously compared property ids to themselves.

DROP POLICY IF EXISTS property_inspections_insert_authorized ON public.property_inspections;
CREATE POLICY property_inspections_insert_authorized
ON public.property_inspections FOR INSERT TO authenticated
WITH CHECK (
  created_by_profile_id = public.self_profile_id()
  AND (
    public.owns_property(public.self_profile_id(), property_id)
    OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.inspections.schedule_assigned')
  )
  AND (
    assigned_agent_profile_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_agent_assignment_permissions ap ON ap.assignment_id = a.id
      JOIN public.permissions p ON p.id = ap.permission_id
      WHERE a.agent_user_id = property_inspections.assigned_agent_profile_id
        AND a.property_id = property_inspections.property_id
        AND a.status = 'approved'::public.assignment_status
        AND a.starts_at <= CURRENT_DATE
        AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
        AND ap.revoked_at IS NULL
        AND p.code = ANY (ARRAY['agent.inspections.read_assigned','agent.inspections.perform_assigned']::text[])
        AND private.agent_profile_is_active_agent(property_inspections.assigned_agent_profile_id)
        AND private.agent_assignment_is_current(a.id, property_inspections.property_id, ap.granted_by)
      GROUP BY a.id
      HAVING count(DISTINCT p.code) = 2
    )
  )
);

DROP POLICY IF EXISTS property_team_tasks_insert_authorized ON public.property_team_tasks;
CREATE POLICY property_team_tasks_insert_authorized
ON public.property_team_tasks FOR INSERT TO authenticated
WITH CHECK (
  created_by_profile_id = public.self_profile_id()
  AND (
    public.owns_property(public.self_profile_id(), property_id)
    OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.team.assign_tasks_assigned')
  )
  AND (
    assigned_agent_profile_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_agent_assignment_permissions ap ON ap.assignment_id = a.id
      JOIN public.permissions p ON p.id = ap.permission_id
      WHERE a.agent_user_id = property_team_tasks.assigned_agent_profile_id
        AND a.property_id = property_team_tasks.property_id
        AND a.status = 'approved'::public.assignment_status
        AND a.starts_at <= CURRENT_DATE
        AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
        AND ap.revoked_at IS NULL
        AND p.code = 'agent.team.read_assigned'
        AND private.agent_profile_is_active_agent(property_team_tasks.assigned_agent_profile_id)
        AND private.agent_assignment_is_current(a.id, property_team_tasks.property_id, ap.granted_by)
    )
  )
);

DROP POLICY IF EXISTS tenant_complaints_insert_requester ON public.tenant_complaints;
CREATE POLICY tenant_complaints_insert_requester
ON public.tenant_complaints FOR INSERT TO authenticated
WITH CHECK (
  requester_profile_id = public.self_profile_id()
  AND booking_id IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.id = tenant_complaints.booking_id
      AND b.property_id = tenant_complaints.property_id
      AND b.student_id = tenant_complaints.requester_profile_id
      AND (
        tenant_complaints.unit_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.booking_items bi
          WHERE bi.booking_id = b.id AND bi.unit_id = tenant_complaints.unit_id
        )
      )
  )
);

-- Keep maintenance intake bound to a unit actually present in the booking.
DROP POLICY IF EXISTS maintenance_requests_insert_authorized ON public.maintenance_requests;
CREATE POLICY maintenance_requests_insert_authorized
ON public.maintenance_requests FOR INSERT TO authenticated
WITH CHECK (
  created_by = public.self_profile_id()
  AND (
    (
      requester_profile_id = public.self_profile_id()
      AND booking_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.id = maintenance_requests.booking_id
          AND b.property_id = maintenance_requests.property_id
          AND b.student_id = maintenance_requests.requester_profile_id
          AND (
            maintenance_requests.unit_id IS NULL
            OR EXISTS (
              SELECT 1 FROM public.booking_items bi
              WHERE bi.booking_id = b.id AND bi.unit_id = maintenance_requests.unit_id
            )
          )
      )
    )
    OR (
      public.owns_property(public.self_profile_id(), property_id)
      AND (
        booking_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.id = maintenance_requests.booking_id
            AND b.property_id = maintenance_requests.property_id
            AND b.student_id = maintenance_requests.requester_profile_id
            AND (
              maintenance_requests.unit_id IS NULL
              OR EXISTS (
                SELECT 1 FROM public.booking_items bi
                WHERE bi.booking_id = b.id AND bi.unit_id = maintenance_requests.unit_id
              )
            )
        )
      )
    )
    OR (
      public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.maintenance.create_assigned')
      AND (
        (booking_id IS NULL AND requester_profile_id = public.self_profile_id())
        OR EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.id = maintenance_requests.booking_id
            AND b.property_id = maintenance_requests.property_id
            AND b.student_id = maintenance_requests.requester_profile_id
            AND (
              maintenance_requests.unit_id IS NULL
              OR EXISTS (
                SELECT 1 FROM public.booking_items bi
                WHERE bi.booking_id = b.id AND bi.unit_id = maintenance_requests.unit_id
              )
            )
        )
      )
    )
  )
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='property_inspections' AND policyname='property_inspections_insert_authorized' AND with_check LIKE '%a.property_id = a.property_id%') THEN
    RAISE EXCEPTION 'inspection target Agent property binding is tautological';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='property_inspections' AND policyname='property_inspections_insert_authorized' AND with_check LIKE '%a.property_id = property_inspections.property_id%') THEN
    RAISE EXCEPTION 'inspection target Agent property binding missing';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='property_team_tasks' AND policyname='property_team_tasks_insert_authorized' AND with_check LIKE '%a.property_id = a.property_id%') THEN
    RAISE EXCEPTION 'team task target Agent property binding is tautological';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='property_team_tasks' AND policyname='property_team_tasks_insert_authorized' AND with_check LIKE '%a.property_id = property_team_tasks.property_id%') THEN
    RAISE EXCEPTION 'team task target Agent property binding missing';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='tenant_complaints' AND policyname='tenant_complaints_insert_requester' AND with_check LIKE '%b.property_id = b.property_id%') THEN
    RAISE EXCEPTION 'complaint booking property binding is tautological';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='tenant_complaints' AND policyname='tenant_complaints_insert_requester' AND with_check LIKE '%b.property_id = tenant_complaints.property_id%') THEN
    RAISE EXCEPTION 'complaint booking property binding missing';
  END IF;
END
$$;
