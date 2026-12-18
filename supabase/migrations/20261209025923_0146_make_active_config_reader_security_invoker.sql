-- NetLodge migration 0146: get_active_config_value is a read-only invoker.
-- Authenticated already has SELECT on active config versions and definitions,
-- with RLS limiting versions to active/effective rows. The key allowlist stays.

BEGIN;
ALTER FUNCTION public.get_active_config_value(text) SECURITY INVOKER;
COMMIT;
