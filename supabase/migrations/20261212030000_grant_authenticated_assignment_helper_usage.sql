-- Allow authenticated callers to execute narrowly granted private assignment
-- predicates used by SECURITY INVOKER public authorization helpers and RLS.
-- Schema USAGE does not grant table access or EXECUTE on other private routines.
BEGIN;

GRANT USAGE ON SCHEMA private TO authenticated;

DO $assert$
BEGIN
  IF NOT has_schema_privilege('authenticated', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Authenticated role must be able to resolve private assignment predicates';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'private.agent_assignment_has_current_grant(uuid,uuid,uuid)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Authenticated role must retain the explicit current-owner assignment predicate grant';
  END IF;

  IF has_table_privilege('authenticated', 'public.property_agent_assignment_permissions', 'SELECT') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Assignment grant visibility must remain governed by its existing RLS policy';
  END IF;
END;
$assert$;

COMMENT ON SCHEMA private IS
  'Internal authorization helpers. Authenticated schema USAGE is required for explicitly granted SECURITY INVOKER predicates; table access and function execution remain separately controlled.';

COMMIT;
