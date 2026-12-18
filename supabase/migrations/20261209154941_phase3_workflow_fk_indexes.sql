-- Cover all currently unindexed Phase 3 operational foreign keys.
CREATE INDEX IF NOT EXISTS inspection_checklist_items_created_by_idx
  ON public.inspection_checklist_items(created_by_profile_id);
CREATE INDEX IF NOT EXISTS maintenance_assignments_assigned_by_idx
  ON public.maintenance_assignments(assigned_by_profile_id);
CREATE INDEX IF NOT EXISTS maintenance_attachments_uploaded_by_idx
  ON public.maintenance_attachments(uploaded_by_profile_id);
CREATE INDEX IF NOT EXISTS maintenance_requests_unit_property_idx
  ON public.maintenance_requests(unit_id,property_id);
CREATE INDEX IF NOT EXISTS maintenance_requests_created_by_idx
  ON public.maintenance_requests(created_by);
CREATE INDEX IF NOT EXISTS maintenance_work_updates_actor_idx
  ON public.maintenance_work_updates(actor_profile_id);
CREATE INDEX IF NOT EXISTS property_agent_assignment_permissions_granted_by_idx
  ON public.property_agent_assignment_permissions(granted_by);
CREATE INDEX IF NOT EXISTS property_agent_assignment_permissions_revoked_by_idx
  ON public.property_agent_assignment_permissions(revoked_by);
CREATE INDEX IF NOT EXISTS property_inspections_unit_property_idx
  ON public.property_inspections(unit_id,property_id);
CREATE INDEX IF NOT EXISTS property_inspections_created_by_idx
  ON public.property_inspections(created_by_profile_id);
CREATE INDEX IF NOT EXISTS property_team_task_updates_actor_idx
  ON public.property_team_task_updates(actor_profile_id);
CREATE INDEX IF NOT EXISTS property_team_tasks_created_by_idx
  ON public.property_team_tasks(created_by_profile_id);
CREATE INDEX IF NOT EXISTS tenant_complaint_updates_actor_idx
  ON public.tenant_complaint_updates(actor_profile_id);
CREATE INDEX IF NOT EXISTS tenant_complaints_unit_property_idx
  ON public.tenant_complaints(unit_id,property_id);
