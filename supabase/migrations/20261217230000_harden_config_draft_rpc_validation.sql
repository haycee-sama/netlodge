-- Enforce platform-config type/range rules inside the SECURITY DEFINER RPC
-- as well as at the API boundary. Grant authenticated callers only after the
-- RPC's active-account and permission checks; anonymous execution stays denied.

BEGIN;

CREATE OR REPLACE FUNCTION public.create_config_draft(
  p_config_key text,
  p_value jsonb,
  p_change_reason text,
  p_effective_from timestamp with time zone DEFAULT now()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_def public.platform_config_definitions;
  v_rules jsonb;
  v_number numeric;
  v_string text;
  v_version_num integer;
  v_draft_id uuid;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF NOT public.has_permission(v_actor, 'admin.platform.settings.manage') THEN
    RAISE EXCEPTION 'Not authorized to manage platform settings';
  END IF;

  SELECT * INTO v_def
  FROM public.platform_config_definitions
  WHERE key = p_config_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown configuration key'; END IF;

  IF NOT v_def.can_edit_in_production THEN
    RAISE EXCEPTION 'This setting cannot be edited in production';
  END IF;

  IF p_change_reason IS NULL OR length(btrim(p_change_reason)) < 10 THEN
    RAISE EXCEPTION 'Change reason must contain at least 10 characters';
  END IF;
  IF length(p_change_reason) > 2000 THEN
    RAISE EXCEPTION 'Change reason too long';
  END IF;

  IF p_value IS NULL OR jsonb_typeof(p_value) = 'null' THEN
    RAISE EXCEPTION 'Value required';
  END IF;

  v_rules := COALESCE(v_def.validation_rules, '{}'::jsonb);
  CASE v_def.value_type::text
    WHEN 'number' THEN
      IF jsonb_typeof(p_value) <> 'number' THEN
        RAISE EXCEPTION 'Value must be a number';
      END IF;
      v_number := (p_value #>> '{}')::numeric;
      IF v_rules ? 'min' AND v_number < (v_rules->>'min')::numeric THEN
        RAISE EXCEPTION 'Value is below the allowed minimum';
      END IF;
      IF v_rules ? 'max' AND v_number > (v_rules->>'max')::numeric THEN
        RAISE EXCEPTION 'Value is above the allowed maximum';
      END IF;
    WHEN 'integer' THEN
      IF jsonb_typeof(p_value) <> 'number' THEN
        RAISE EXCEPTION 'Value must be an integer';
      END IF;
      v_number := (p_value #>> '{}')::numeric;
      IF trunc(v_number) <> v_number THEN
        RAISE EXCEPTION 'Value must be an integer';
      END IF;
      IF v_rules ? 'min' AND v_number < (v_rules->>'min')::numeric THEN
        RAISE EXCEPTION 'Value is below the allowed minimum';
      END IF;
      IF v_rules ? 'max' AND v_number > (v_rules->>'max')::numeric THEN
        RAISE EXCEPTION 'Value is above the allowed maximum';
      END IF;
    WHEN 'string' THEN
      IF jsonb_typeof(p_value) <> 'string' THEN
        RAISE EXCEPTION 'Value must be a string';
      END IF;
      v_string := p_value #>> '{}';
      IF v_rules ? 'max_length' AND char_length(v_string) > (v_rules->>'max_length')::integer THEN
        RAISE EXCEPTION 'String exceeds the allowed length';
      END IF;
      IF v_rules ? 'pattern' AND v_string !~ (v_rules->>'pattern') THEN
        RAISE EXCEPTION 'Value does not match the required format';
      END IF;
    WHEN 'boolean' THEN
      IF jsonb_typeof(p_value) <> 'boolean' THEN
        RAISE EXCEPTION 'Value must be boolean';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported configuration value type';
  END CASE;

  IF p_effective_from IS NULL OR p_effective_from < now() - interval '1 minute' THEN
    RAISE EXCEPTION 'Effective date cannot be in the past';
  END IF;

  SELECT COALESCE(max(version_number), 0) + 1 INTO v_version_num
  FROM public.platform_config_versions
  WHERE config_key = p_config_key;

  IF EXISTS (
    SELECT 1 FROM public.platform_config_versions
    WHERE config_key = p_config_key
      AND status IN ('draft', 'pending_approval', 'approved')
  ) THEN
    RAISE EXCEPTION 'A draft or pending version already exists for this key';
  END IF;

  INSERT INTO public.platform_config_versions (
    config_key, version_number, value, status, effective_from,
    change_reason, created_by
  ) VALUES (
    p_config_key, v_version_num, p_value, 'draft', p_effective_from,
    p_change_reason, v_actor
  )
  RETURNING id INTO v_draft_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'config.draft_created', v_actor, 'platform_config', v_draft_id, 'info',
    jsonb_build_object(
      'config_key', p_config_key,
      'version', v_version_num,
      'value', p_value,
      'reason', p_change_reason
    )
  );

  RETURN v_draft_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_config_draft(text, jsonb, text, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_config_draft(text, jsonb, text, timestamp with time zone) TO authenticated;

COMMIT;
