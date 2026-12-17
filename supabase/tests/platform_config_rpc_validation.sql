-- Regression: direct authenticated RPC calls must not bypass the
-- platform-config definition's type/range/format validation.

DO $test$
DECLARE
  v_definition text;
BEGIN
  IF NOT has_function_privilege(
    'authenticated',
    'public.create_config_draft(text,jsonb,text,timestamp with time zone)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'FAIL: authenticated admin route cannot execute config draft RPC';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.create_config_draft(text,jsonb,text,timestamp with time zone)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'FAIL: anonymous callers can execute config draft RPC';
  END IF;

  v_definition := pg_get_functiondef(
    'public.create_config_draft(text,jsonb,text,timestamp with time zone)'::regprocedure
  );

  IF position('validation_rules' IN v_definition) = 0
     OR position('trunc(v_number)' IN v_definition) = 0
     OR position('max_length' IN v_definition) = 0
     OR position('v_string !~' IN v_definition) = 0
     OR position('has_permission' IN v_definition) = 0
     OR position('is_account_active' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: config draft RPC is missing server-side type/range/permission validation';
  END IF;
END;
$test$;
