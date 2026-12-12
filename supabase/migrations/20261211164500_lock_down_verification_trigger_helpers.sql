-- NetLodge: keep trigger-only verification helpers off the Data API.
BEGIN;

-- This legacy overload is no longer referenced by a policy or API route.
-- The replacement upload policy calls the private, evidence-type-aware helper.
REVOKE ALL ON FUNCTION public.can_register_verification_document(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- Trigger functions are invoked by PostgreSQL, not by clients. They must not
-- be callable through PostgREST RPC by anon or authenticated users.
REVOKE ALL ON FUNCTION public.mark_verification_case_replacement_uploaded()
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
