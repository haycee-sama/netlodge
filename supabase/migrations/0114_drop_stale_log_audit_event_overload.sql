-- NetLodge migration 0114: remove the ambiguous legacy audit RPC overload.
-- The 8-argument signature from migration 0077 is a strict superset of the
-- original 6-argument signature and has the same first-six argument contract.
DROP FUNCTION IF EXISTS public.log_audit_event(
  text, text, uuid, public.audit_severity, jsonb, uuid
);

GRANT EXECUTE ON FUNCTION public.log_audit_event(
  text, text, uuid, public.audit_severity, jsonb, uuid, text, uuid
) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.log_audit_event(
  text, text, uuid, public.audit_severity, jsonb, uuid, text, uuid
) FROM anon, public;
