ALTER TYPE public.audit_event_type ADD VALUE IF NOT EXISTS 'user.avatar_update';

CREATE OR REPLACE FUNCTION public.log_audit_event(
  p_action text,
  p_resource_type text DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL,
  p_severity public.audit_severity DEFAULT 'info',
  p_metadata jsonb DEFAULT '{}'::jsonb,
  p_actor_user_id uuid DEFAULT NULL,
  p_user_agent text DEFAULT NULL,
  p_correlation_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_event public.audit_event_type;
  v_actor uuid;
  v_uid uuid := auth.uid();
  v_user_events text[] := ARRAY[
    'user.login','user.logout','user.profile_update','user.password_change',
    'user.preferences_update','user.account_deletion_requested','user.avatar_update'
  ];
  v_id uuid;
BEGIN
  v_event := p_action::public.audit_event_type;

  IF v_uid IS NOT NULL THEN
    SELECT id INTO v_actor FROM public.profiles WHERE auth_user_id = v_uid;
    IF v_actor IS NULL THEN
      RAISE EXCEPTION 'authenticated caller has no profile';
    END IF;
    IF NOT (v_event::text = ANY(v_user_events)) THEN
      RAISE EXCEPTION 'authenticated callers may only log user-level audit events; % requires service_role', p_action;
    END IF;
  ELSE
    v_actor := p_actor_user_id;
    IF v_actor IS NULL THEN
      RAISE EXCEPTION 'service_role audit call requires p_actor_user_id';
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id,
    severity, new_value, ip_address, user_agent, correlation_id
  ) VALUES (
    p_action, v_actor, p_resource_type, p_resource_id, p_severity, p_metadata,
    nullif(inet_client_addr(), '::0.0.0.0'::inet),
    p_user_agent, p_correlation_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

DO $assert$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
    WHERE t.typname='audit_event_type' AND e.enumlabel='user.avatar_update'
  ) THEN RAISE EXCEPTION 'user.avatar_update audit enum missing'; END IF;
  IF pg_get_functiondef('public.log_audit_event(text,text,uuid,audit_severity,jsonb,uuid,text,uuid)'::regprocedure)
       NOT ILIKE '%user.avatar_update%' THEN
    RAISE EXCEPTION 'avatar audit event not allowlisted';
  END IF;
END
$assert$;