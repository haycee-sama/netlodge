-- NetLodge migration 0143: separate security-event disposition permission and
-- tighten requester context and verification submission.

BEGIN;

INSERT INTO public.permissions (code, description, category)
VALUES ('admin.security.disposition', 'Record analyst dispositions for security events', 'security')
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description, category = EXCLUDED.category;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code = 'admin.security.disposition'
WHERE r.name IN ('risk_admin', 'root_admin', 'super_admin')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.record_security_event_disposition(
  p_original_event_id uuid,
  p_disposition text,
  p_note text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_actor uuid;
  v_id uuid;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF NOT public.has_permission(v_actor, 'admin.security.disposition') THEN
    RAISE EXCEPTION 'Unauthorized: admin.security.disposition required' USING ERRCODE = '42501';
  END IF;
  IF p_original_event_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.security_events WHERE id = p_original_event_id
  ) THEN
    RAISE EXCEPTION 'Original security event not found';
  END IF;
  IF p_disposition NOT IN ('confirmed_threat', 'false_positive', 'accepted_risk') THEN
    RAISE EXCEPTION 'Invalid disposition: %', p_disposition;
  END IF;
  IF p_note IS NOT NULL AND length(p_note) > 2000 THEN
    RAISE EXCEPTION 'Disposition note exceeds 2000 characters';
  END IF;

  INSERT INTO public.security_events (
    category, outcome, severity, description,
    actor_user_id, actor_type, resource_type, resource_id, metadata
  )
  VALUES (
    'other', 'system', 'info',
    'Disposition recorded for security_event ' || p_original_event_id::text ||
      ': ' || p_disposition || ' — ' || coalesce(p_note, ''),
    v_actor, 'user', 'security_event', p_original_event_id,
    jsonb_build_object(
      'disposition', p_disposition,
      'disposition_note', p_note,
      'original_event_id', p_original_event_id
    )
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_verification_case(p_case_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_case public.verification_cases%rowtype;
  v_actor uuid := public.self_profile_id();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;

  SELECT * INTO v_case
  FROM public.verification_cases
  WHERE id = p_case_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Case not found' USING ERRCODE = 'P0002'; END IF;

  IF v_case.entity_user_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Not your case' USING ERRCODE = '42501';
  END IF;
  IF v_case.status <> 'not_submitted' THEN
    RAISE EXCEPTION 'Case is not in a submittable state (current: %)', v_case.status
      USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.verification_documents vd
    WHERE vd.verification_case_id = p_case_id
  ) THEN
    RAISE EXCEPTION 'Cannot submit a case with no uploaded documents'
      USING ERRCODE = '23502';
  END IF;

  UPDATE public.verification_cases
  SET status = 'pending', submitted_at = now(), updated_at = now()
  WHERE id = p_case_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity
  )
  VALUES ('verification.submitted', v_actor, 'verification_case', p_case_id, 'info');

  RETURN p_case_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_ticket(
  p_subject text,
  p_description text,
  p_category public.ticket_category,
  p_priority public.ticket_priority DEFAULT 'normal'::public.ticket_priority,
  p_requester_role text DEFAULT NULL::text,
  p_booking_id uuid DEFAULT NULL::uuid,
  p_payment_attempt_id uuid DEFAULT NULL::uuid,
  p_property_id uuid DEFAULT NULL::uuid,
  p_review_id uuid DEFAULT NULL::uuid,
  p_verification_case_id uuid DEFAULT NULL::uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_actor uuid;
  v_ticket_id uuid;
  v_reference text;
  v_seq integer;
  v_resolved_priority public.ticket_priority;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF NOT public.has_permission(v_actor, 'support.tickets.create') THEN
    RAISE EXCEPTION 'Not authorized to create tickets' USING ERRCODE = '42501';
  END IF;
  IF p_subject IS NULL OR btrim(p_subject) = '' THEN RAISE EXCEPTION 'Subject required'; END IF;
  IF length(p_subject) > 200 THEN RAISE EXCEPTION 'Subject too long (max 200 chars)'; END IF;
  IF p_description IS NULL OR btrim(p_description) = '' THEN RAISE EXCEPTION 'Description required'; END IF;
  IF length(p_description) > 5000 THEN RAISE EXCEPTION 'Description too long (max 5000 chars)'; END IF;

  v_resolved_priority := p_priority;
  IF p_priority IN ('high', 'urgent')
     AND NOT public.has_permission(v_actor, 'support.tickets.assign') THEN
    v_resolved_priority := 'normal';
  END IF;

  IF p_requester_role IS NULL OR p_requester_role NOT IN ('student', 'landlord', 'agent') THEN
    RAISE EXCEPTION 'Invalid requester_role';
  END IF;
  IF NOT public.has_role(v_actor, p_requester_role) THEN
    RAISE EXCEPTION 'Requester does not hold the selected role' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(max(seq), 0) + 1 INTO v_seq
  FROM (
    SELECT substring(reference FROM 9)::integer AS seq
    FROM public.support_tickets
    WHERE reference ~ '^NL-SUP-[0-9]+$'
  ) sub;
  v_reference := 'NL-SUP-' || lpad(v_seq::text, 6, '0');

  INSERT INTO public.support_tickets (
    reference, subject, description, category, priority, status,
    requester_id, requester_role,
    booking_id, payment_attempt_id, property_id, review_id, verification_case_id,
    sla_due_at
  )
  VALUES (
    v_reference, p_subject, p_description, p_category, v_resolved_priority, 'open',
    v_actor, p_requester_role,
    p_booking_id, p_payment_attempt_id, p_property_id, p_review_id, p_verification_case_id,
    CASE v_resolved_priority::text
      WHEN 'urgent' THEN now() + interval '4 hours'
      WHEN 'high' THEN now() + interval '24 hours'
      WHEN 'normal' THEN now() + interval '48 hours'
      WHEN 'low' THEN now() + interval '72 hours'
    END
  )
  RETURNING id INTO v_ticket_id;

  INSERT INTO public.ticket_status_history (
    ticket_id, from_status, to_status, changed_by, reason
  )
  VALUES (v_ticket_id, NULL, 'open'::public.ticket_status, v_actor, 'Ticket created');

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  VALUES (
    'support.ticket.created', v_actor, 'support_ticket', v_ticket_id, 'info',
    jsonb_build_object('reference', v_reference, 'category', p_category::text, 'priority', v_resolved_priority::text)
  );

  INSERT INTO public.notification_outbox (
    event_type, resource_type, resource_id, recipient_id, payload
  )
  SELECT 'support.ticket.created', 'support_ticket', v_ticket_id, u.id,
         jsonb_build_object(
           'title', 'New support ticket',
           'message', 'A new ticket was created: ' || v_reference,
           'ticket_id', v_ticket_id,
           'reference', v_reference,
           'category', p_category::text,
           'priority', v_resolved_priority::text
         )
  FROM public.profiles u
  WHERE public.has_permission(u.id, 'support.tickets.read')
    AND u.account_status = 'active';

  RETURN v_ticket_id;
END;
$function$;

COMMIT;
