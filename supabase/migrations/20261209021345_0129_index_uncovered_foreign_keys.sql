-- NetLodge migration 0129: add FK-supporting indexes identified by Supabase lint.
-- These indexes support joins and parent-row UPDATE/DELETE checks. They are
-- intentionally retained even while the freshly reset database has no workload.

BEGIN;

CREATE INDEX IF NOT EXISTS admin_invitations_accepted_by_idx ON public.admin_invitations (accepted_by);
CREATE INDEX IF NOT EXISTS admin_invitations_rejected_by_idx ON public.admin_invitations (rejected_by);
CREATE INDEX IF NOT EXISTS admin_invitations_revoked_by_idx ON public.admin_invitations (revoked_by);
CREATE INDEX IF NOT EXISTS campuses_city_id_idx ON public.campuses (city_id);
CREATE INDEX IF NOT EXISTS conversation_read_state_user_id_idx ON public.conversation_read_state (user_id);
CREATE INDEX IF NOT EXISTS message_attachments_uploaded_by_idx ON public.message_attachments (uploaded_by);
CREATE INDEX IF NOT EXISTS message_reports_reviewed_by_idx ON public.message_reports (reviewed_by);
CREATE INDEX IF NOT EXISTS property_documents_uploaded_by_idx ON public.property_documents (uploaded_by);
CREATE INDEX IF NOT EXISTS property_ownership_transfers_initiated_by_idx ON public.property_ownership_transfers (initiated_by);
CREATE INDEX IF NOT EXISTS referral_attribution_snapshots_referral_id_idx ON public.referral_attribution_snapshots (referral_id);
CREATE INDEX IF NOT EXISTS referrals_referral_code_id_idx ON public.referrals (referral_code_id);
CREATE INDEX IF NOT EXISTS retention_runs_initiated_by_idx ON public.retention_runs (initiated_by);
CREATE INDEX IF NOT EXISTS review_images_uploaded_by_idx ON public.review_images (uploaded_by);
CREATE INDEX IF NOT EXISTS review_reports_reviewed_by_idx ON public.review_reports (reviewed_by);
CREATE INDEX IF NOT EXISTS review_responses_responder_id_idx ON public.review_responses (responder_id);
CREATE INDEX IF NOT EXISTS risk_flags_raised_by_idx ON public.risk_flags (raised_by);
CREATE INDEX IF NOT EXISTS risk_flags_resolved_by_idx ON public.risk_flags (resolved_by);
CREATE INDEX IF NOT EXISTS risk_notes_author_id_idx ON public.risk_notes (author_id);
CREATE INDEX IF NOT EXISTS risk_status_history_changed_by_idx ON public.risk_status_history (changed_by);
CREATE INDEX IF NOT EXISTS ticket_assignments_assigned_by_idx ON public.ticket_assignments (assigned_by);

COMMIT;
