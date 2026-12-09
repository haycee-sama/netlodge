-- NetLodge migration 0136: enforce role permissions inside review and messaging RPCs.

BEGIN;

CREATE OR REPLACE FUNCTION public.submit_review(
  p_property_id uuid,
  p_booking_id uuid,
  p_rating integer,
  p_title text DEFAULT NULL,
  p_body text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_booking public.bookings;
  v_review_id uuid;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_role(v_actor, 'student')
     OR NOT public.has_permission(v_actor, 'student.reviews.submit') THEN
    RAISE EXCEPTION 'Student review permission required' USING ERRCODE = '42501';
  END IF;
  IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Rating must be 1-5'; END IF;
  IF p_title IS NOT NULL AND length(p_title) > 200 THEN RAISE EXCEPTION 'Review title is too long'; END IF;
  IF p_body IS NOT NULL AND length(p_body) > 5000 THEN RAISE EXCEPTION 'Review body is too long'; END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;
  IF v_booking.student_id <> v_actor THEN RAISE EXCEPTION 'Not your booking' USING ERRCODE = '42501'; END IF;
  IF v_booking.property_id <> p_property_id THEN RAISE EXCEPTION 'Booking does not match property'; END IF;
  IF v_booking.status NOT IN ('completed', 'checked_out') THEN
    RAISE EXCEPTION 'Booking must be completed or checked out to review';
  END IF;
  IF EXISTS (SELECT 1 FROM public.reviews WHERE booking_id = p_booking_id) THEN
    RAISE EXCEPTION 'Review already exists for this booking';
  END IF;

  INSERT INTO public.reviews (property_id, booking_id, student_id, rating, title, body, status)
  VALUES (p_property_id, p_booking_id, v_actor, p_rating, p_title, p_body, 'published')
  RETURNING id INTO v_review_id;

  INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  SELECT 'review.submitted', 'review', v_review_id, po.landlord_user_id,
    jsonb_build_object('title', 'New review', 'message', 'Your property received a new review.', 'review_id', v_review_id)
  FROM public.property_ownerships po
  WHERE po.property_id = p_property_id AND po.is_primary_owner = true;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  VALUES ('review.submitted', v_actor, 'review', v_review_id, 'info');

  RETURN v_review_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_to_review(p_review_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_review public.reviews;
  v_response_id uuid;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_role(v_actor, 'landlord')
     OR NOT public.has_permission(v_actor, 'landlord.reviews.respond') THEN
    RAISE EXCEPTION 'Landlord review-response permission required' USING ERRCODE = '42501';
  END IF;
  IF p_body IS NULL OR btrim(p_body) = '' THEN RAISE EXCEPTION 'Response body required'; END IF;
  IF length(p_body) > 5000 THEN RAISE EXCEPTION 'Response too long'; END IF;

  SELECT * INTO v_review FROM public.reviews WHERE id = p_review_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review not found'; END IF;
  IF NOT public.owns_property(v_actor, v_review.property_id) THEN
    RAISE EXCEPTION 'Not authorized to respond to this review' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.review_responses WHERE review_id = p_review_id) THEN
    RAISE EXCEPTION 'Response already exists';
  END IF;

  INSERT INTO public.review_responses (review_id, responder_id, body)
  VALUES (p_review_id, v_actor, p_body)
  RETURNING id INTO v_response_id;

  INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  VALUES ('review.responded', 'review', p_review_id, v_review.student_id,
    jsonb_build_object('title', 'Review response', 'message', 'The landlord responded to your review.', 'review_id', p_review_id));

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  VALUES ('review.responded', v_actor, 'review', p_review_id, 'info');

  RETURN v_response_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.send_message(p_conversation_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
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
     AND public.has_active_assignment(v_actor, v_conversation.property_id) THEN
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
$$;

COMMIT;
