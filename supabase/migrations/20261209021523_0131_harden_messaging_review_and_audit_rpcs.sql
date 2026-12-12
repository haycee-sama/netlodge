-- NetLodge migration 0131: close messaging/review/operations authorization gaps.

BEGIN;

-- Prevent concurrent duplicate agent-to-student conversations for one property.
CREATE UNIQUE INDEX IF NOT EXISTS conversations_student_agent_unique_idx
  ON public.conversations (property_id, student_id, agent_id)
  WHERE type = 'student_agent'
    AND property_id IS NOT NULL
    AND student_id IS NOT NULL
    AND agent_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.create_agent_conversation(
  p_property_id uuid,
  p_student_id uuid,
  p_subject text DEFAULT 'Property inquiry'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_agent uuid := public.self_profile_id();
  v_property_status public.property_status;
  v_conversation_id uuid;
BEGIN
  IF v_agent IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_agent) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF p_student_id IS NULL OR p_student_id = v_agent THEN
    RAISE EXCEPTION 'A different student account is required';
  END IF;
  IF NOT public.is_account_active(p_student_id) OR NOT public.has_role(p_student_id, 'student') THEN
    RAISE EXCEPTION 'Student account is not eligible for messaging';
  END IF;
  IF p_subject IS NULL OR btrim(p_subject) = '' OR length(p_subject) > 200 THEN
    RAISE EXCEPTION 'Subject is required and must be 200 characters or fewer';
  END IF;
  IF NOT public.has_active_assignment(v_agent, p_property_id) THEN
    RAISE EXCEPTION 'No active assignment for this property' USING ERRCODE = '42501';
  END IF;

  SELECT p.status INTO v_property_status
  FROM public.properties p
  WHERE p.id = p_property_id;
  IF NOT FOUND OR v_property_status <> 'published' THEN
    RAISE EXCEPTION 'Property is not available for new conversations';
  END IF;

  INSERT INTO public.conversations (type, property_id, student_id, agent_id, subject)
  VALUES ('student_agent', p_property_id, p_student_id, v_agent, btrim(p_subject))
  ON CONFLICT (property_id, student_id, agent_id)
    WHERE type = 'student_agent'
      AND property_id IS NOT NULL
      AND student_id IS NOT NULL
      AND agent_id IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_conversation_id;

  IF v_conversation_id IS NULL THEN
    SELECT c.id INTO v_conversation_id
    FROM public.conversations c
    WHERE c.type = 'student_agent'
      AND c.property_id = p_property_id
      AND c.student_id = p_student_id
      AND c.agent_id = v_agent
    LIMIT 1;
  END IF;

  RETURN v_conversation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_conversation_read(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.conversations c
    WHERE c.id = p_conversation_id
      AND (
        c.student_id = v_actor
        OR c.landlord_id = v_actor
        OR (c.agent_id = v_actor AND public.has_active_assignment(v_actor, c.property_id))
        OR public.owns_property(v_actor, c.property_id)
      )
  ) THEN
    RAISE EXCEPTION 'Conversation not available' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.conversation_read_state (conversation_id, user_id, last_read_at)
  VALUES (p_conversation_id, v_actor, now())
  ON CONFLICT (conversation_id, user_id)
  DO UPDATE SET last_read_at = EXCLUDED.last_read_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_message_delivered(p_message_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;

  UPDATE public.messages m
  SET status = 'delivered'
  WHERE m.id = p_message_id
    AND m.status = 'sent'
    AND m.sender_id <> v_actor
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = m.conversation_id
        AND (
          c.student_id = v_actor
          OR c.landlord_id = v_actor
          OR (c.agent_id = v_actor AND public.has_active_assignment(v_actor, c.property_id))
          OR public.owns_property(v_actor, c.property_id)
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_message_read(p_message_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;

  UPDATE public.messages m
  SET status = 'read'
  WHERE m.id = p_message_id
    AND m.status IN ('sent', 'delivered')
    AND m.sender_id <> v_actor
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = m.conversation_id
        AND (
          c.student_id = v_actor
          OR c.landlord_id = v_actor
          OR (c.agent_id = v_actor AND public.has_active_assignment(v_actor, c.property_id))
          OR public.owns_property(v_actor, c.property_id)
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.edit_review(
  p_review_id uuid,
  p_rating integer DEFAULT NULL,
  p_title text DEFAULT NULL,
  p_body text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_review public.reviews;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_permission(v_actor, 'student.reviews.update_own') THEN
    RAISE EXCEPTION 'Missing permission: student.reviews.update_own' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_review FROM public.reviews WHERE id = p_review_id FOR UPDATE;
  IF NOT FOUND OR v_review.student_id <> v_actor THEN
    RAISE EXCEPTION 'Review not available' USING ERRCODE = '42501';
  END IF;
  IF now() - v_review.created_at > interval '7 days' THEN
    RAISE EXCEPTION 'Editing window has expired (7 days)';
  END IF;
  IF v_review.status IN ('hidden', 'removed') THEN
    RAISE EXCEPTION 'Cannot edit a moderated review';
  END IF;
  IF p_rating IS NOT NULL AND p_rating NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'Rating must be 1-5';
  END IF;
  IF p_title IS NOT NULL AND length(p_title) > 200 THEN
    RAISE EXCEPTION 'Review title is too long';
  END IF;
  IF p_body IS NOT NULL AND length(p_body) > 5000 THEN
    RAISE EXCEPTION 'Review body is too long';
  END IF;

  UPDATE public.reviews
  SET rating = coalesce(p_rating, rating),
      title = coalesce(p_title, title),
      body = coalesce(p_body, body),
      updated_at = now()
  WHERE id = p_review_id;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES (
    'review.submitted', v_actor, 'review', p_review_id, 'info',
    jsonb_build_object('action', 'edit', 'rating', p_rating,
      'title_changed', p_title IS NOT NULL, 'body_changed', p_body IS NOT NULL)
  );
END;
$$;

-- Never trust caller-supplied actor identity for a user-originated security event.
CREATE OR REPLACE FUNCTION public.log_security_event(
  p_category public.security_event_category,
  p_description text,
  p_outcome public.security_event_outcome DEFAULT 'blocked',
  p_severity public.audit_severity DEFAULT 'warning',
  p_actor_user_id uuid DEFAULT NULL,
  p_actor_type text DEFAULT 'user',
  p_resource_type text DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL,
  p_ip_address inet DEFAULT NULL,
  p_user_agent text DEFAULT NULL,
  p_correlation_id uuid DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_id uuid;
  v_meta jsonb := coalesce(p_metadata, '{}'::jsonb);
  v_self uuid;
  v_role text := auth.role();
BEGIN
  IF v_role = 'authenticated' THEN
    v_self := public.self_profile_id();
    IF v_self IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
    p_actor_user_id := v_self;
    p_actor_type := 'user';
  ELSIF v_role = 'service_role' THEN
    NULL;
  ELSIF NOT (session_user = 'postgres' AND current_user = 'postgres') THEN
    RAISE EXCEPTION 'Not authorized to write security events' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(v_meta) <> 'object' THEN
    RAISE EXCEPTION 'Security event metadata must be a JSON object';
  END IF;

  SELECT jsonb_object_agg(key,
    CASE
      WHEN lower(key) ~ '(password|secret|token|cvv|pan|card|key|authorization)'
        THEN to_jsonb('***REDACTED***'::text)
      ELSE value
    END
  ) INTO v_meta
  FROM jsonb_each(v_meta);

  INSERT INTO public.security_events
    (category, outcome, severity, description, actor_user_id, actor_type,
     resource_type, resource_id, ip_address, user_agent, correlation_id, metadata)
  VALUES
    (p_category, p_outcome, p_severity, p_description, p_actor_user_id, p_actor_type,
     p_resource_type, p_resource_id, p_ip_address, p_user_agent, p_correlation_id,
     coalesce(v_meta, '{}'::jsonb))
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- For authenticated dry-runs, the actor is always the authenticated caller.
-- Only service_role may supply a worker actor identifier.
CREATE OR REPLACE FUNCTION public.run_retention_dry_run(p_initiated_by uuid DEFAULT NULL)
RETURNS TABLE(
  p_policy_id uuid,
  p_data_category text,
  p_records_examined bigint,
  p_records_affected bigint,
  p_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  r record;
  v_count bigint;
  v_self uuid;
  v_run_id uuid;
  v_msg text;
  v_aff bigint := 0;
  v_actor uuid;
  v_role text := auth.role();
BEGIN
  IF v_role = 'service_role' THEN
    v_actor := p_initiated_by;
  ELSIF v_role = 'authenticated' THEN
    v_self := public.self_profile_id();
    IF v_self IS NULL OR NOT public.has_permission(v_self, 'admin.compliance.manage') THEN
      RAISE EXCEPTION 'Unauthorized: admin.compliance.manage required to run retention dry-run'
        USING ERRCODE = '42501';
    END IF;
    v_actor := v_self;
  ELSE
    RAISE EXCEPTION 'Not authorized to run retention dry-run' USING ERRCODE = '42501';
  END IF;

  FOR r IN
    SELECT id, data_category, target_table, eligibility_predicate
    FROM public.retention_policies
    WHERE approved_at IS NOT NULL
      AND retention_period_days IS NOT NULL
  LOOP
    IF r.target_table !~ '^[a-z_]+\.[a-z_]+$' THEN
      v_msg := 'Invalid target_table format: ' || r.target_table;
      INSERT INTO public.retention_runs
        (policy_id, mode, status, started_at, completed_at, initiated_by, error_message)
      VALUES (r.id, 'dry_run', 'failed', now(), now(), v_actor, v_msg);
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := 0; p_records_affected := 0;
      p_status := 'failed:' || v_msg;
      RETURN NEXT;
      CONTINUE;
    END IF;

    BEGIN
      EXECUTE format('select count(*) from %s', r.target_table) INTO v_count;
      v_aff := 0;
      IF r.eligibility_predicate IS NOT NULL AND r.eligibility_predicate <> '' THEN
        IF r.eligibility_predicate ~ '[;]|(--|/\*|\*/)' THEN
          RAISE EXCEPTION 'Eligibility predicate contains forbidden characters';
        END IF;
        EXECUTE format('select count(*) from %s where %s', r.target_table, r.eligibility_predicate)
          INTO v_aff;
      END IF;

      INSERT INTO public.retention_runs
        (policy_id, mode, status, started_at, completed_at, initiated_by, records_examined, records_affected)
      VALUES (r.id, 'dry_run', 'completed', now(), now(), v_actor, v_count::integer, v_aff::integer)
      RETURNING id INTO v_run_id;

      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := v_count; p_records_affected := v_aff;
      p_status := 'completed';
      RETURN NEXT;
    EXCEPTION WHEN OTHERS THEN
      v_msg := SQLERRM;
      INSERT INTO public.retention_runs
        (policy_id, mode, status, started_at, completed_at, initiated_by, records_examined, records_affected, error_message)
      VALUES (r.id, 'dry_run', 'failed', now(), now(), v_actor, 0, 0, v_msg);
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := 0; p_records_affected := 0;
      p_status := 'failed:' || v_msg;
      RETURN NEXT;
    END;
  END LOOP;
END;
$$;

COMMIT;
