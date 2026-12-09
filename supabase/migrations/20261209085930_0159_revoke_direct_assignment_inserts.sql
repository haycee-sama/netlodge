-- NetLodge migration 0159: assignment creation must use the audited invitation RPC.
BEGIN;

DROP POLICY IF EXISTS assignments_insert_landlord ON public.property_agent_assignments;
REVOKE INSERT ON public.property_agent_assignments FROM authenticated;

-- The table-level INSERT policy was the only caller of this helper. The
-- SECURITY DEFINER create_property_agent_assignment RPC performs the same
-- target-agent checks and additionally serializes duplicate invitations and
-- writes the audit record in the same transaction.
DROP FUNCTION IF EXISTS public.can_invite_agent(uuid, uuid);

COMMIT;
