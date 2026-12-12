-- NetLodge migration 0138: keep security-event ingestion on trusted server paths.
-- No application client calls this RPC; user-originated audit events go through
-- log_audit_event(), which enforces a strict user-event allowlist and derives
-- the actor from auth.uid(). Security-event ingestion is service-side only.

BEGIN;
REVOKE EXECUTE ON FUNCTION public.log_security_event(
  public.security_event_category,
  text,
  public.security_event_outcome,
  public.audit_severity,
  uuid,
  text,
  text,
  uuid,
  inet,
  text,
  uuid,
  jsonb
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.log_security_event(
  public.security_event_category,
  text,
  public.security_event_outcome,
  public.audit_severity,
  uuid,
  text,
  text,
  uuid,
  inet,
  text,
  uuid,
  jsonb
) TO service_role;
COMMIT;
