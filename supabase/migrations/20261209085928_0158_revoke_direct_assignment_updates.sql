-- NetLodge migration 0158: assignment status changes must use audited RPCs.
BEGIN;

-- Accept/reject/approve/revoke transitions are now implemented by SECURITY
-- DEFINER RPCs that enforce actor, role, ownership and audit requirements.
-- Authenticated clients must not bypass those checks by updating table rows
-- directly (including changing agent_user_id, scope, status or approver fields).
DROP POLICY IF EXISTS assignments_update_landlord ON public.property_agent_assignments;
REVOKE UPDATE ON public.property_agent_assignments FROM authenticated;

COMMIT;
