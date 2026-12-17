-- Structural regression for central audit coverage on automated and
-- maintenance assignment actions. Run only against a disposable local TEST DB.

DO $test$
DECLARE
  v_config text[];
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'maintenance_assignments'
      AND t.tgname = 'maintenance_assignment_central_audit'
      AND NOT t.tgisinternal
      AND p.proname = 'audit_maintenance_assignment_created'
  ) THEN
    RAISE EXCEPTION 'FAIL: maintenance assignment audit trigger is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'risk_flags'
      AND t.tgname = 'risk_flag_automatic_central_audit'
      AND NOT t.tgisinternal
      AND p.proname = 'audit_automatic_risk_flag_created'
  ) THEN
    RAISE EXCEPTION 'FAIL: automatic risk flag audit trigger is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'payout_transfer_attempts'
      AND t.tgname = 'payout_transfer_attempt_central_audit'
      AND NOT t.tgisinternal
      AND p.proname = 'audit_payout_transfer_attempt_created'
  ) THEN
    RAISE EXCEPTION 'FAIL: payout transfer initiation audit trigger is missing';
  END IF;

  SELECT proconfig INTO v_config
  FROM pg_proc
  WHERE oid = 'public.audit_maintenance_assignment_created()'::regprocedure;
  IF v_config IS NULL OR NOT EXISTS (
    SELECT 1 FROM unnest(v_config) cfg WHERE cfg LIKE 'search_path=pg_catalog, public, auth%'
  ) THEN
    RAISE EXCEPTION 'FAIL: maintenance audit trigger function search_path is not pinned';
  END IF;

  SELECT proconfig INTO v_config
  FROM pg_proc
  WHERE oid = 'public.audit_automatic_risk_flag_created()'::regprocedure;
  IF v_config IS NULL OR NOT EXISTS (
    SELECT 1 FROM unnest(v_config) cfg WHERE cfg LIKE 'search_path=pg_catalog, public, auth%'
  ) THEN
    RAISE EXCEPTION 'FAIL: risk audit trigger function search_path is not pinned';
  END IF;

  SELECT proconfig INTO v_config
  FROM pg_proc
  WHERE oid = 'public.audit_payout_transfer_attempt_created()'::regprocedure;
  IF v_config IS NULL OR NOT EXISTS (
    SELECT 1 FROM unnest(v_config) cfg WHERE cfg LIKE 'search_path=pg_catalog, public, auth%'
  ) THEN
    RAISE EXCEPTION 'FAIL: payout audit trigger function search_path is not pinned';
  END IF;

  IF has_function_privilege('anon', 'public.audit_maintenance_assignment_created()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.audit_maintenance_assignment_created()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.audit_automatic_risk_flag_created()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.audit_automatic_risk_flag_created()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.audit_payout_transfer_attempt_created()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.audit_payout_transfer_attempt_created()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: trigger-only audit functions are directly executable by API roles';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'audit_event_type' AND e.enumlabel = 'assignment.created'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'audit_event_type' AND e.enumlabel = 'risk.flag.created'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'audit_event_type' AND e.enumlabel = 'finance.payout_transfer_initiated'
  ) THEN
    RAISE EXCEPTION 'FAIL: expected central audit event types are not registered';
  END IF;
END;
$test$;
