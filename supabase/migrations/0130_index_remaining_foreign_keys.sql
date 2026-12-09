-- NetLodge migration 0130: finish the uncovered foreign-key index set.
BEGIN;
CREATE INDEX IF NOT EXISTS ticket_assignments_assigned_to_idx
  ON public.ticket_assignments (assigned_to);
CREATE INDEX IF NOT EXISTS ticket_attachments_uploaded_by_idx
  ON public.ticket_attachments (uploaded_by);
CREATE INDEX IF NOT EXISTS user_status_history_changed_by_idx
  ON public.user_status_history (changed_by);
COMMIT;
