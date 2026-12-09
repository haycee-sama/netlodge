-- Phase 3B.1: append-only team task timeline and audited status transitions.
CREATE TABLE public.property_team_task_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.property_team_tasks(id) ON DELETE RESTRICT,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  from_status text NOT NULL CHECK (from_status IN ('open','in_progress','blocked','completed','cancelled')),
  to_status text NOT NULL CHECK (to_status IN ('open','in_progress','blocked','completed','cancelled')),
  message text NOT NULL CHECK (length(btrim(message)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX property_team_task_updates_timeline_idx
  ON public.property_team_task_updates(task_id,created_at);
ALTER TABLE public.property_team_task_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_team_task_updates FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.property_team_task_updates FROM anon,authenticated;
GRANT SELECT ON public.property_team_task_updates TO authenticated;
CREATE POLICY property_team_task_updates_select_authorized ON public.property_team_task_updates
FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.property_team_tasks t
    WHERE t.id=task_id AND (
      public.owns_property(public.self_profile_id(),t.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(),t.property_id,'agent.team.read_assigned')
    )
  )
);

DROP FUNCTION public.transition_property_team_task(uuid,text);
CREATE OR REPLACE FUNCTION public.transition_property_team_task(
  p_task_id uuid,
  p_to_status text,
  p_message text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE v_actor uuid; v_property uuid; v_from text; v_assignee uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION USING errcode='28000', message='Authentication required'; END IF;
  v_actor := public.self_profile_id();
  IF v_actor IS NULL OR p_task_id IS NULL
    OR p_to_status NOT IN ('in_progress','blocked','completed','cancelled')
    OR p_message IS NULL OR length(btrim(p_message)) NOT BETWEEN 1 AND 2000 THEN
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
  INSERT INTO public.property_team_task_updates(task_id,actor_profile_id,from_status,to_status,message)
  VALUES (p_task_id,v_actor,v_from,p_to_status,btrim(p_message));
END;
$function$;
REVOKE ALL ON FUNCTION public.transition_property_team_task(uuid,text,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.transition_property_team_task(uuid,text,text) TO authenticated;
COMMENT ON TABLE public.property_team_task_updates IS 'Append-only property team task status and work timeline.';
