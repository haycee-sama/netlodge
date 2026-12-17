-- Agent messaging is a delegated tenant operation. A role-level
-- agent.messaging.send grant plus an active assignment is insufficient:
-- the landlord must also grant tenant coordination on that exact property.
BEGIN;

CREATE OR REPLACE FUNCTION public.create_agent_conversation(
  p_property_id uuid,
  p_student_id uuid,
  p_subject text DEFAULT 'Property inquiry'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_agent uuid := public.self_profile_id();
  v_student_active boolean;
  v_property_status public.property_status;
  v_conversation_id uuid;
BEGIN
  IF v_agent IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_agent) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_role(v_agent, 'agent')
     OR NOT public.has_permission(v_agent, 'agent.messaging.send') THEN
    RAISE EXCEPTION 'Agent messaging permission required' USING ERRCODE = '42501';
  END IF;
  IF p_student_id IS NULL OR p_student_id = v_agent THEN
    RAISE EXCEPTION 'A different student account is required';
  END IF;

  SELECT (p.account_status = 'active') INTO v_student_active
  FROM public.profiles p WHERE p.id = p_student_id;
  IF coalesce(v_student_active, false) IS NOT TRUE OR NOT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_student_id AND r.name = 'student'
      AND ur.status = 'active' AND (ur.expires_at IS NULL OR ur.expires_at > now())
  ) THEN
    RAISE EXCEPTION 'Student account is not eligible for messaging';
  END IF;
  IF p_subject IS NULL OR btrim(p_subject) = '' OR length(p_subject) > 200 THEN
    RAISE EXCEPTION 'Subject is required and must be 200 characters or fewer';
  END IF;
  IF NOT public.has_agent_assignment_permission(
    v_agent, p_property_id, 'agent.tenants.coordinate_assigned'
  ) THEN
    RAISE EXCEPTION 'Agent tenant coordination is not delegated for this property'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.status INTO v_property_status FROM public.properties p WHERE p.id = p_property_id;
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
    SELECT c.id INTO v_conversation_id FROM public.conversations c
    WHERE c.type = 'student_agent' AND c.property_id = p_property_id
      AND c.student_id = p_student_id AND c.agent_id = v_agent LIMIT 1;
  END IF;
  RETURN v_conversation_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_message(
  p_conversation_id uuid,
  p_body text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_conversation public.conversations;
  v_permission text;
  v_message_id uuid;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF p_body IS NULL OR btrim(p_body) = '' THEN RAISE EXCEPTION 'Message body required'; END IF;
  IF length(p_body) > 5000 THEN RAISE EXCEPTION 'Message too long (max 5000 chars)'; END IF;

  SELECT * INTO v_conversation
  FROM public.conversations
  WHERE id = p_conversation_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation not found'; END IF;

  IF v_conversation.student_id = v_actor THEN
    v_permission := 'student.messaging.send';
  ELSIF v_conversation.landlord_id = v_actor
     OR public.owns_property(v_actor, v_conversation.property_id) THEN
    v_permission := 'landlord.messaging.send';
  ELSIF v_conversation.agent_id = v_actor
     AND public.has_agent_assignment_permission(
       v_actor, v_conversation.property_id, 'agent.tenants.coordinate_assigned'
     ) THEN
    v_permission := 'agent.messaging.send';
  ELSE
    RAISE EXCEPTION 'Not authorized to send messages in this conversation' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_permission(v_actor, v_permission) THEN
    RAISE EXCEPTION 'Missing permission: %', v_permission USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.messages (conversation_id, sender_id, body)
  VALUES (p_conversation_id, v_actor, p_body)
  RETURNING id INTO v_message_id;

  UPDATE public.conversations SET updated_at = now() WHERE id = p_conversation_id;

  IF v_conversation.student_id IS NOT NULL AND v_conversation.student_id <> v_actor THEN
    INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    VALUES ('message.sent', 'conversation', p_conversation_id, v_conversation.student_id,
      jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  END IF;

  IF v_conversation.landlord_id IS NOT NULL AND v_conversation.landlord_id <> v_actor THEN
    INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    VALUES ('message.sent', 'conversation', p_conversation_id, v_conversation.landlord_id,
      jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  END IF;

  IF v_conversation.agent_id IS NOT NULL
     AND v_conversation.agent_id <> v_actor
     AND public.has_active_assignment(v_conversation.agent_id, v_conversation.property_id) THEN
    INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    VALUES ('message.sent', 'conversation', p_conversation_id, v_conversation.agent_id,
      jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  END IF;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  VALUES ('message.sent', v_actor, 'message', v_message_id, 'info');

  RETURN v_message_id;
END;
$function$;

DO $assert$
DECLARE v_create text; v_send text;
BEGIN
  v_create := pg_get_functiondef('public.create_agent_conversation(uuid,uuid,text)'::regprocedure);
  v_send := pg_get_functiondef('public.send_message(uuid,text)'::regprocedure);
  IF position('agent.tenants.coordinate_assigned' in v_create)=0
     OR position('has_agent_assignment_permission' in v_create)=0 THEN
    RAISE EXCEPTION 'Agent conversation creation lacks delegated tenant-coordination guard';
  END IF;
  IF position('agent.tenants.coordinate_assigned' in v_send)=0
     OR position('has_agent_assignment_permission' in v_send)=0 THEN
    RAISE EXCEPTION 'Agent message sending lacks delegated tenant-coordination guard';
  END IF;
END;
$assert$;

COMMIT;
