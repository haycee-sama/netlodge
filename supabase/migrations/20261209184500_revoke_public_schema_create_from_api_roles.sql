-- API roles need schema USAGE for PostgREST access, not CREATE.
-- DDL must be performed by the migration/database owner, never anon,
-- authenticated clients or the service_role API key.
REVOKE CREATE ON SCHEMA public FROM anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

DO $assert$
BEGIN
  IF has_schema_privilege('anon','public','CREATE')
     OR has_schema_privilege('authenticated','public','CREATE')
     OR has_schema_privilege('service_role','public','CREATE') THEN
    RAISE EXCEPTION 'API role retains CREATE on exposed public schema';
  END IF;
  IF NOT has_schema_privilege('anon','public','USAGE')
     OR NOT has_schema_privilege('authenticated','public','USAGE')
     OR NOT has_schema_privilege('service_role','public','USAGE') THEN
    RAISE EXCEPTION 'API role lost required public schema USAGE';
  END IF;
END
$assert$;
