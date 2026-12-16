-- Trigger functions are invoked by PostgreSQL through their registered
-- triggers, not as client-callable RPCs. Remove inherited/direct API-role
-- EXECUTE grants while preserving the one boolean helper intentionally used
-- by public-property RLS.

BEGIN;

DO $revoke$
DECLARE
  v_function regprocedure;
BEGIN
  FOR v_function IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND p.prorettype = 'trigger'::regtype
      AND EXISTS (
        SELECT 1 FROM pg_trigger t
        WHERE t.tgfoid = p.oid AND NOT t.tgisinternal
      )
  LOOP
    EXECUTE format(
      'REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated',
      v_function
    );
    EXECUTE format(
      'GRANT EXECUTE ON FUNCTION %s TO service_role',
      v_function
    );
  END LOOP;
END;
$revoke$;

-- Public listing RLS intentionally calls this narrowly-scoped boolean helper
-- for anonymous property discovery. It exposes no document, owner, or case data.
REVOKE ALL ON FUNCTION private.property_has_approved_verification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.property_has_approved_verification(uuid)
  TO anon, authenticated, service_role;

DO $assert$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND p.prorettype = 'trigger'::regtype
      AND EXISTS (
        SELECT 1 FROM pg_trigger t
        WHERE t.tgfoid = p.oid AND NOT t.tgisinternal
      )
      AND (
        has_function_privilege('anon', p.oid, 'EXECUTE')
        OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
      )
  ) THEN
    RAISE EXCEPTION 'Client roles retain EXECUTE on a SECURITY DEFINER trigger function';
  END IF;

  IF NOT has_function_privilege(
    'anon',
    'private.property_has_approved_verification(uuid)'::regprocedure,
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Public property RLS helper must remain executable by anon';
  END IF;
END;
$assert$;

COMMIT;
