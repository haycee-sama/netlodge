-- Phase 3B: inspections, tenant complaints and property team tasks.
-- Additive TEST-first workflow foundation. Mutations use narrowly scoped RPCs;
-- authenticated clients never receive direct UPDATE/DELETE on workflow records.

CREATE TABLE public.property_inspections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  unit_id uuid,
  inspection_type text NOT NULL CHECK (inspection_type IN ('routine','move_in','move_out','maintenance','safety','other')),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','in_progress','completed','cancelled')),
  scheduled_at timestamptz NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 160),
  instructions text CHECK (instructions IS NULL OR length(btrim(instructions)) <= 4000),
  outcome text CHECK (outcome IS NULL OR length(btrim(outcome)) <= 8000),
  created_by_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assigned_agent_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT property_inspection_unit_property_fk
    FOREIGN KEY (unit_id, property_id) REFERENCES public.units(id, property_id)
    DEFERRABLE INITIALLY IMMEDIATE
);
CREATE INDEX property_inspections_property_schedule_idx
  ON public.property_inspections(property_id, scheduled_at DESC);
CREATE INDEX property_inspections_agent_schedule_idx
  ON public.property_inspections(assigned_agent_profile_id, scheduled_at DESC)
  WHERE assigned_agent_profile_id IS NOT NULL;

CREATE TABLE public.inspection_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_id uuid NOT NULL REFERENCES public.property_inspections(id) ON DELETE RESTRICT,
  area text NOT NULL CHECK (length(btrim(area)) BETWEEN 1 AND 100),
  item text NOT NULL CHECK (length(btrim(item)) BETWEEN 1 AND 200),
  condition text NOT NULL CHECK (condition IN ('good','fair','poor','not_applicable','not_checked')),
  notes text CHECK (notes IS NULL OR length(btrim(notes)) <= 2000),
  created_by_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inspection_checklist_items_inspection_idx
  ON public.inspection_checklist_items(inspection_id, created_at);

CREATE TABLE public.tenant_complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  unit_id uuid,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE RESTRICT,
  requester_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (category IN ('noise','cleanliness','safety','utilities','staff_conduct','billing_query','neighbor_dispute','other')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  subject text NOT NULL CHECK (length(btrim(subject)) BETWEEN 5 AND 160),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 10 AND 8000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','investigating','resolved','closed','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_complaint_unit_property_fk
    FOREIGN KEY (unit_id, property_id) REFERENCES public.units(id, property_id)
    DEFERRABLE INITIALLY IMMEDIATE
);
CREATE INDEX tenant_complaints_property_status_created_idx
  ON public.tenant_complaints(property_id, status, created_at DESC);
CREATE INDEX tenant_complaints_requester_created_idx
  ON public.tenant_complaints(requester_profile_id, created_at DESC);
CREATE INDEX tenant_complaints_booking_idx
  ON public.tenant_complaints(booking_id) WHERE booking_id IS NOT NULL;

CREATE TABLE public.tenant_complaint_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES public.tenant_complaints(id) ON DELETE RESTRICT,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  visibility text NOT NULL DEFAULT 'tenant_visible' CHECK (visibility IN ('tenant_visible','internal')),
  update_type text NOT NULL CHECK (update_type IN ('note','acknowledged','investigation_started','status_change','resolution')),
  message text NOT NULL CHECK (length(btrim(message)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tenant_complaint_updates_timeline_idx
  ON public.tenant_complaint_updates(complaint_id, created_at);

CREATE TABLE public.property_team_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 160),
  description text CHECK (description IS NULL OR length(btrim(description)) <= 4000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','blocked','completed','cancelled')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  due_at timestamptz,
  assigned_agent_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_by_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX property_team_tasks_property_status_idx
  ON public.property_team_tasks(property_id, status, due_at);
CREATE INDEX property_team_tasks_agent_status_idx
  ON public.property_team_tasks(assigned_agent_profile_id, status, due_at)
  WHERE assigned_agent_profile_id IS NOT NULL;

-- All workflow tables are protected against owner-bypass behavior from table owners.
ALTER TABLE public.property_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_inspections FORCE ROW LEVEL SECURITY;
ALTER TABLE public.inspection_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inspection_checklist_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_complaints FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_complaint_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_complaint_updates FORCE ROW LEVEL SECURITY;
ALTER TABLE public.property_team_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_team_tasks FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.property_inspections, public.inspection_checklist_items,
  public.tenant_complaints, public.tenant_complaint_updates, public.property_team_tasks
  FROM anon, authenticated;
GRANT SELECT, INSERT ON public.property_inspections TO authenticated;
GRANT SELECT, INSERT ON public.inspection_checklist_items TO authenticated;
GRANT SELECT, INSERT ON public.tenant_complaints TO authenticated;
GRANT SELECT, INSERT ON public.tenant_complaint_updates TO authenticated;
GRANT SELECT, INSERT ON public.property_team_tasks TO authenticated;

CREATE POLICY property_inspections_select_authorized ON public.property_inspections
FOR SELECT TO authenticated USING (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.inspections.read_assigned')
);
CREATE POLICY property_inspections_insert_authorized ON public.property_inspections
FOR INSERT TO authenticated WITH CHECK (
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
      WHERE a.agent_user_id = assigned_agent_profile_id
        AND a.property_id = property_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND ap.revoked_at IS NULL
        AND p.code IN ('agent.inspections.read_assigned','agent.inspections.perform_assigned')
        AND private.agent_profile_is_active_agent(assigned_agent_profile_id)
        AND private.agent_assignment_is_current(a.id, a.property_id, ap.granted_by)
      GROUP BY a.id
      HAVING count(DISTINCT p.code) = 2
    )
  )
);
CREATE POLICY inspection_checklist_select_authorized ON public.inspection_checklist_items
FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.property_inspections i
    WHERE i.id = inspection_id
      AND (public.owns_property(public.self_profile_id(), i.property_id)
        OR public.has_agent_assignment_permission(public.self_profile_id(), i.property_id, 'agent.inspections.read_assigned'))
  )
);
CREATE POLICY inspection_checklist_insert_authorized ON public.inspection_checklist_items
FOR INSERT TO authenticated WITH CHECK (
  created_by_profile_id = public.self_profile_id()
  AND EXISTS (
    SELECT 1 FROM public.property_inspections i
    WHERE i.id = inspection_id
      AND (public.owns_property(public.self_profile_id(), i.property_id)
        OR public.has_agent_assignment_permission(public.self_profile_id(), i.property_id, 'agent.inspections.perform_assigned'))
  )
);

CREATE POLICY tenant_complaints_select_authorized ON public.tenant_complaints
FOR SELECT TO authenticated USING (
  requester_profile_id = public.self_profile_id()
  OR public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.tenants.complaints.manage_assigned')
);
CREATE POLICY tenant_complaints_insert_requester ON public.tenant_complaints
FOR INSERT TO authenticated WITH CHECK (
  requester_profile_id = public.self_profile_id()
  AND booking_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.id = booking_id
      AND b.property_id = property_id
      AND b.student_id = requester_profile_id
  )
);
CREATE POLICY tenant_complaint_updates_select_authorized ON public.tenant_complaint_updates
FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.tenant_complaints c
    WHERE c.id = complaint_id
      AND (
        (c.requester_profile_id = public.self_profile_id() AND visibility = 'tenant_visible')
        OR public.owns_property(public.self_profile_id(), c.property_id)
        OR public.has_agent_assignment_permission(public.self_profile_id(), c.property_id, 'agent.tenants.complaints.manage_assigned')
      )
  )
);
CREATE POLICY tenant_complaint_updates_insert_staff ON public.tenant_complaint_updates
FOR INSERT TO authenticated WITH CHECK (
  actor_profile_id = public.self_profile_id()
  AND EXISTS (
    SELECT 1 FROM public.tenant_complaints c
    WHERE c.id = complaint_id
      AND (public.owns_property(public.self_profile_id(), c.property_id)
        OR public.has_agent_assignment_permission(public.self_profile_id(), c.property_id, 'agent.tenants.complaints.manage_assigned'))
  )
);

CREATE POLICY property_team_tasks_select_authorized ON public.property_team_tasks
FOR SELECT TO authenticated USING (
  public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(public.self_profile_id(), property_id, 'agent.team.read_assigned')
);
CREATE POLICY property_team_tasks_insert_authorized ON public.property_team_tasks
FOR INSERT TO authenticated WITH CHECK (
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
      WHERE a.agent_user_id = assigned_agent_profile_id
        AND a.property_id = property_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
        AND ap.revoked_at IS NULL
        AND p.code = 'agent.team.read_assigned'
        AND private.agent_profile_is_active_agent(assigned_agent_profile_id)
        AND private.agent_assignment_is_current(a.id, a.property_id, ap.granted_by)
    )
  )
);

-- Inspection lifecycle: owners or Agents with the perform capability may record results.
CREATE OR REPLACE FUNCTION public.transition_property_inspection(
  p_inspection_id uuid,
  p_to_status text,
  p_outcome text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, private
AS $function$
DECLARE v_actor uuid; v_property uuid; v_from text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION USING errcode='28000', message='Authentication required'; END IF;
  v_actor := public.self_profile_id();
  IF v_actor IS NULL OR p_inspection_id IS NULL OR p_to_status NOT IN ('in_progress','completed','cancelled')
    OR (p_outcome IS NOT NULL AND length(btrim(p_outcome)) > 8000) THEN
    RAISE EXCEPTION USING errcode='22023', message='Invalid inspection transition input';
  END IF;
  SELECT property_id,status INTO v_property,v_from FROM public.property_inspections WHERE id=p_inspection_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode='P0002', message='Inspection not found'; END IF;
  IF NOT (public.owns_property(v_actor,v_property)
    OR public.has_agent_assignment_permission(v_actor,v_property,'agent.inspections.perform_assigned')) THEN
    RAISE EXCEPTION USING errcode='42501', message='Inspection operation not authorized';
  END IF;
  IF NOT ((v_from='scheduled' AND p_to_status IN ('in_progress','cancelled'))
    OR (v_from='in_progress' AND p_to_status IN ('completed','cancelled'))) THEN
    RAISE EXCEPTION USING errcode='23514', message='Invalid inspection status transition';
  END IF;
  UPDATE public.property_inspections SET status=p_to_status,
    outcome=coalesce(nullif(btrim(p_outcome),''),outcome),
    completed_at=CASE WHEN p_to_status='completed' THEN now() ELSE completed_at END,
    updated_at=now() WHERE id=p_inspection_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.transition_property_inspection(uuid,text,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.transition_property_inspection(uuid,text,text) TO authenticated;

-- Complaint lifecycle and timeline are changed atomically.
CREATE OR REPLACE FUNCTION public.transition_tenant_complaint(
  p_complaint_id uuid,
  p_to_status text,
  p_message text,
  p_visibility text DEFAULT 'tenant_visible'
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE v_actor uuid; v_property uuid; v_from text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION USING errcode='28000', message='Authentication required'; END IF;
  v_actor := public.self_profile_id();
  IF v_actor IS NULL OR p_complaint_id IS NULL
    OR p_to_status NOT IN ('acknowledged','investigating','resolved','closed','rejected')
    OR p_message IS NULL OR length(btrim(p_message)) NOT BETWEEN 1 AND 4000
    OR p_visibility NOT IN ('tenant_visible','internal') THEN
    RAISE EXCEPTION USING errcode='22023', message='Invalid complaint transition input';
  END IF;
  SELECT property_id,status INTO v_property,v_from FROM public.tenant_complaints WHERE id=p_complaint_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode='P0002', message='Complaint not found'; END IF;
  IF NOT (public.owns_property(v_actor,v_property)
    OR public.has_agent_assignment_permission(v_actor,v_property,'agent.tenants.complaints.manage_assigned')) THEN
    RAISE EXCEPTION USING errcode='42501', message='Complaint operation not authorized';
  END IF;
  IF NOT ((v_from='open' AND p_to_status IN ('acknowledged','investigating','rejected'))
    OR (v_from='acknowledged' AND p_to_status IN ('investigating','resolved','rejected'))
    OR (v_from='investigating' AND p_to_status IN ('resolved','rejected'))
    OR (v_from='resolved' AND p_to_status IN ('closed','investigating'))) THEN
    RAISE EXCEPTION USING errcode='23514', message='Invalid complaint status transition';
  END IF;
  UPDATE public.tenant_complaints SET status=p_to_status,updated_at=now() WHERE id=p_complaint_id;
  INSERT INTO public.tenant_complaint_updates(complaint_id,actor_profile_id,visibility,update_type,message)
  VALUES (p_complaint_id,v_actor,p_visibility,
    CASE p_to_status WHEN 'acknowledged' THEN 'acknowledged' WHEN 'investigating' THEN 'investigation_started'
      WHEN 'resolved' THEN 'resolution' ELSE 'status_change' END,btrim(p_message));
END;
$function$;
REVOKE ALL ON FUNCTION public.transition_tenant_complaint(uuid,text,text,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.transition_tenant_complaint(uuid,text,text,text) TO authenticated;

-- A task can be updated by its current owner or the Agent to whom it is assigned,
-- provided that Agent still has current team-read authority for the property.
CREATE OR REPLACE FUNCTION public.transition_property_team_task(
  p_task_id uuid,
  p_to_status text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE v_actor uuid; v_property uuid; v_from text; v_assignee uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION USING errcode='28000', message='Authentication required'; END IF;
  v_actor := public.self_profile_id();
  IF v_actor IS NULL OR p_task_id IS NULL OR p_to_status NOT IN ('in_progress','blocked','completed','cancelled') THEN
    RAISE EXCEPTION USING errcode='22023', message='Invalid team task transition input';
  END IF;
  SELECT property_id,status,assigned_agent_profile_id INTO v_property,v_from,v_assignee
  FROM public.property_team_tasks WHERE id=p_task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode='P0002', message='Team task not found'; END IF;
  IF NOT (public.owns_property(v_actor,v_property)
    OR (v_assignee=v_actor AND public.has_agent_assignment_permission(v_actor,v_property,'agent.team.read_assigned'))) THEN
    RAISE EXCEPTION USING errcode='42501', message='Team task operation not authorized';
  END IF;
  IF NOT ((v_from='open' AND p_to_status IN ('in_progress','cancelled'))
    OR (v_from='in_progress' AND p_to_status IN ('blocked','completed','cancelled'))
    OR (v_from='blocked' AND p_to_status IN ('in_progress','cancelled'))) THEN
    RAISE EXCEPTION USING errcode='23514', message='Invalid team task status transition';
  END IF;
  UPDATE public.property_team_tasks SET status=p_to_status,
    completed_at=CASE WHEN p_to_status='completed' THEN now() ELSE completed_at END,
    updated_at=now() WHERE id=p_task_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.transition_property_team_task(uuid,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.transition_property_team_task(uuid,text) TO authenticated;

COMMENT ON TABLE public.property_inspections IS 'Property-scoped inspections; lifecycle changes require transition_property_inspection.';
COMMENT ON TABLE public.tenant_complaints IS 'Tenant complaints bound to a booking and property; lifecycle changes append a visibility-scoped timeline.';
COMMENT ON TABLE public.property_team_tasks IS 'Property-scoped team tasks; assignment targets require an active Agent with current team-read delegation.';
