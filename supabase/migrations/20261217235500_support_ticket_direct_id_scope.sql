-- Prevent support staff from using direct ticket IDs to read or mutate
-- tickets assigned to another staff member. Supervisors with manage_all retain
-- cross-queue authority; ordinary staff are limited to their own assignments.
BEGIN;

CREATE OR REPLACE FUNCTION public.assign_ticket(
  p_ticket_id uuid,
  p_assigned_to uuid,
  p_reason text DEFAULT NULL::text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_ticket public.support_tickets;
  v_prev_assignee uuid;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_permission(v_actor, 'support.tickets.assign') THEN
    RAISE EXCEPTION 'Not authorized to assign tickets' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NOT NULL AND length(p_reason) > 1000 THEN
    RAISE EXCEPTION 'Reason too long (max 1000 chars)' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_ticket
  FROM public.support_tickets
  WHERE id = p_ticket_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found' USING ERRCODE = 'P0002'; END IF;

  IF v_ticket.assigned_to IS NOT NULL
     AND v_ticket.assigned_to IS DISTINCT FROM v_actor
     AND NOT public.has_permission(v_actor, 'support.tickets.manage_all') THEN
    RAISE EXCEPTION 'Not authorized to reassign a ticket assigned to another staff member' USING ERRCODE = '42501';
  END IF;

  IF p_assigned_to IS NULL
     OR p_assigned_to = v_ticket.requester_id
     OR NOT private.has_permission_for_notification_recipient(p_assigned_to, 'support.tickets.read') THEN
    RAISE EXCEPTION 'Assignee must be an active support staff member' USING ERRCODE = '42501';
  END IF;

  v_prev_assignee := v_ticket.assigned_to;
  IF v_prev_assignee = p_assigned_to THEN
    RAISE EXCEPTION 'Ticket already assigned to this user' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.ticket_assignments (ticket_id, assigned_by, assigned_to, reason)
  VALUES (p_ticket_id, v_actor, p_assigned_to, p_reason);

  UPDATE public.support_tickets
  SET assigned_to = p_assigned_to,
      escalated_by = CASE WHEN status = 'escalated' THEN escalated_by ELSE NULL END,
      status = CASE
        WHEN status IN ('open', 'reopened', 'escalated') THEN 'assigned'::public.ticket_status
        ELSE status
      END,
      updated_at = now()
  WHERE id = p_ticket_id;

  IF v_ticket.status IN ('open', 'reopened', 'escalated') THEN
    INSERT INTO public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
    VALUES (p_ticket_id, v_ticket.status, 'assigned'::public.ticket_status, v_actor, p_reason);
  END IF;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES (
    CASE WHEN v_prev_assignee IS NULL THEN 'support.ticket.assigned' ELSE 'support.ticket.reassigned' END,
    v_actor, 'support_ticket', p_ticket_id, 'info',
    jsonb_build_object('previous_assignee', v_prev_assignee, 'new_assignee', p_assigned_to, 'reason', p_reason)
  );

  IF p_assigned_to <> v_actor THEN
    INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    VALUES (
      CASE WHEN v_prev_assignee IS NULL THEN 'support.ticket.assigned' ELSE 'support.ticket.reassigned' END,
      'support_ticket', p_ticket_id, p_assigned_to,
      jsonb_build_object(
        'title', 'Ticket assigned to you',
        'message', 'Ticket ' || v_ticket.reference || ' was assigned to you',
        'ticket_id', p_ticket_id
      )
    );
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.change_ticket_status(
  p_ticket_id uuid,
  p_new_status public.ticket_status,
  p_reason text DEFAULT NULL::text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_ticket public.support_tickets;
  v_is_staff boolean;
  v_can_manage_all boolean;
  v_audit_action text;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;

  SELECT * INTO v_ticket
  FROM public.support_tickets
  WHERE id = p_ticket_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found'; END IF;

  v_is_staff := public.has_permission(v_actor, 'support.tickets.read');
  v_can_manage_all := public.has_permission(v_actor, 'support.tickets.manage_all');

  IF v_ticket.requester_id = v_actor THEN
    IF v_is_staff THEN
      RAISE EXCEPTION 'Staff cannot process their own support ticket' USING ERRCODE = '42501';
    END IF;
    IF p_new_status <> 'reopened' THEN
      RAISE EXCEPTION 'Requesters can only reopen tickets';
    END IF;
    IF v_ticket.status NOT IN ('resolved', 'closed') THEN
      RAISE EXCEPTION 'Can only reopen resolved or closed tickets';
    END IF;
  ELSIF v_ticket.assigned_to IS DISTINCT FROM v_actor AND NOT v_can_manage_all THEN
    RAISE EXCEPTION 'Not authorized to change this ticket' USING ERRCODE = '42501';
  END IF;

  CASE p_new_status::text
    WHEN 'escalated' THEN
      IF NOT public.has_permission(v_actor, 'support.tickets.escalate') THEN
        RAISE EXCEPTION 'Not authorized to escalate tickets' USING ERRCODE = '42501';
      END IF;
    WHEN 'resolved' THEN
      IF NOT public.has_permission(v_actor, 'support.tickets.resolve') THEN
        RAISE EXCEPTION 'Not authorized to resolve tickets' USING ERRCODE = '42501';
      END IF;
      IF p_reason IS NULL OR btrim(p_reason) = '' THEN
        RAISE EXCEPTION 'Resolution reason required';
      END IF;
    WHEN 'closed' THEN
      IF NOT public.has_permission(v_actor, 'support.tickets.close') THEN
        RAISE EXCEPTION 'Not authorized to close tickets' USING ERRCODE = '42501';
      END IF;
    WHEN 'reopened' THEN
      IF v_ticket.requester_id <> v_actor
         AND NOT public.has_permission(v_actor, 'support.tickets.update') THEN
        RAISE EXCEPTION 'Not authorized to reopen this ticket' USING ERRCODE = '42501';
      END IF;
      IF v_ticket.status NOT IN ('resolved', 'closed') THEN
        RAISE EXCEPTION 'Can only reopen resolved or closed tickets';
      END IF;
    ELSE
      IF NOT public.has_permission(v_actor, 'support.tickets.assign') THEN
        RAISE EXCEPTION 'Not authorized to change ticket status' USING ERRCODE = '42501';
      END IF;
  END CASE;

  IF v_ticket.status = p_new_status THEN RAISE EXCEPTION 'Ticket already in requested status'; END IF;
  IF p_reason IS NOT NULL AND length(p_reason) > 2000 THEN
    RAISE EXCEPTION 'Reason too long (max 2000 chars)';
  END IF;

  UPDATE public.support_tickets
  SET status = p_new_status,
      resolved_at = CASE WHEN p_new_status = 'resolved' THEN now() ELSE resolved_at END,
      closed_at = CASE WHEN p_new_status = 'closed' THEN now() ELSE closed_at END,
      resolution_note = CASE WHEN p_new_status IN ('resolved','closed') THEN coalesce(p_reason, resolution_note) ELSE resolution_note END,
      escalated_by = CASE WHEN p_new_status = 'escalated' THEN v_actor ELSE escalated_by END,
      updated_at = now()
  WHERE id = p_ticket_id;

  INSERT INTO public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
  VALUES (p_ticket_id, v_ticket.status, p_new_status, v_actor, p_reason);

  v_audit_action := CASE p_new_status::text
    WHEN 'escalated' THEN 'support.ticket.escalated'
    WHEN 'resolved' THEN 'support.ticket.resolved'
    WHEN 'reopened' THEN 'support.ticket.reopened'
    WHEN 'closed' THEN 'support.ticket.closed'
    ELSE 'support.ticket.responded'
  END;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES (
    v_audit_action, v_actor, 'support_ticket', p_ticket_id,
    (CASE p_new_status::text WHEN 'escalated' THEN 'warning' ELSE 'info' END)::public.audit_severity,
    jsonb_build_object('from_status', v_ticket.status::text, 'to_status', p_new_status::text, 'reason', p_reason)
  );

  IF p_new_status = 'escalated' THEN
    INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    SELECT 'support.ticket.escalated', 'support_ticket', p_ticket_id, u.id,
           jsonb_build_object('title', 'Ticket escalated', 'message', 'Ticket ' || v_ticket.reference || ' was escalated', 'ticket_id', p_ticket_id)
    FROM public.profiles u
    WHERE private.has_permission_for_notification_recipient(u.id, 'support.tickets.manage_all');
  END IF;

  IF p_new_status = 'resolved' THEN
    INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    VALUES ('support.ticket.resolved', 'support_ticket', p_ticket_id, v_ticket.requester_id,
            jsonb_build_object('title', 'Ticket resolved', 'message', 'Your ticket ' || v_ticket.reference || ' was resolved', 'ticket_id', p_ticket_id));
  END IF;

  IF p_new_status = 'closed' THEN
    INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    VALUES ('support.ticket.closed', 'support_ticket', p_ticket_id, v_ticket.requester_id,
            jsonb_build_object('title', 'Ticket closed', 'message', 'Your ticket ' || v_ticket.reference || ' was closed', 'ticket_id', p_ticket_id));
  END IF;

  IF p_new_status = 'reopened' THEN
    IF v_ticket.assigned_to IS NOT NULL THEN
      INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
      VALUES ('support.ticket.reopened', 'support_ticket', p_ticket_id, v_ticket.assigned_to,
              jsonb_build_object('title', 'Ticket reopened', 'message', 'Ticket ' || v_ticket.reference || ' was reopened', 'ticket_id', p_ticket_id));
    ELSE
      INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
      SELECT 'support.ticket.reopened', 'support_ticket', p_ticket_id, u.id,
             jsonb_build_object('title', 'Ticket reopened', 'message', 'Ticket ' || v_ticket.reference || ' was reopened', 'ticket_id', p_ticket_id)
      FROM public.profiles u
      WHERE private.has_permission_for_notification_recipient(u.id, 'support.tickets.read');
    END IF;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.add_ticket_message(
  p_ticket_id uuid,
  p_body text,
  p_visibility public.ticket_message_visibility DEFAULT 'public'::public.ticket_message_visibility
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_ticket public.support_tickets;
  v_msg_id uuid;
  v_can_manage_all boolean;
  v_is_staff boolean;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF p_body IS NULL OR btrim(p_body) = '' THEN RAISE EXCEPTION 'Message body required'; END IF;
  IF length(p_body) > 5000 THEN RAISE EXCEPTION 'Message too long (max 5000 chars)'; END IF;

  SELECT * INTO v_ticket
  FROM public.support_tickets
  WHERE id = p_ticket_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found'; END IF;

  v_can_manage_all := public.has_permission(v_actor, 'support.tickets.manage_all');
  v_is_staff := v_ticket.requester_id IS DISTINCT FROM v_actor
    AND (v_ticket.assigned_to IS NOT DISTINCT FROM v_actor OR v_can_manage_all);

  -- Requesters can write only to their own ticket. Staff must be assigned to
  -- the ticket or hold the supervisor-wide manage_all permission.
  IF v_ticket.requester_id = v_actor THEN
    IF p_visibility = 'internal' THEN
      RAISE EXCEPTION 'Not authorized to add internal notes' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT v_is_staff THEN
    RAISE EXCEPTION 'Not authorized to message this ticket' USING ERRCODE = '42501';
  END IF;

  IF p_visibility = 'internal' THEN
    IF NOT public.has_permission(v_actor, 'support.tickets.internal_notes') THEN
      RAISE EXCEPTION 'Not authorized to add internal notes' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_ticket.status = 'closed' THEN
    RAISE EXCEPTION 'Ticket is closed; reopen it first';
  END IF;

  INSERT INTO public.ticket_messages (ticket_id, sender_id, body, visibility)
  VALUES (p_ticket_id, v_actor, p_body, p_visibility)
  RETURNING id INTO v_msg_id;

  UPDATE public.support_tickets SET updated_at = now() WHERE id = p_ticket_id;

  IF v_is_staff AND v_ticket.first_response_at IS NULL THEN
    UPDATE public.support_tickets SET first_response_at = now() WHERE id = p_ticket_id;
  END IF;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES (
    'support.ticket.responded', v_actor, 'support_ticket', p_ticket_id, 'info',
    jsonb_build_object('message_id', v_msg_id, 'visibility', p_visibility::text)
  );

  -- Internal notes are audited but never sent to the requester or staff.
  IF p_visibility = 'public' THEN
    IF v_ticket.requester_id = v_actor THEN
      IF v_ticket.assigned_to IS NOT NULL THEN
        INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
        VALUES ('support.ticket.responded', 'support_ticket', p_ticket_id, v_ticket.assigned_to,
                jsonb_build_object('title', 'Ticket update', 'message', 'The requester replied to ticket ' || v_ticket.reference, 'ticket_id', p_ticket_id));
      ELSE
        INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
        SELECT 'support.ticket.responded', 'support_ticket', p_ticket_id, u.id,
               jsonb_build_object('title', 'Ticket update', 'message', 'A requester replied to ticket ' || v_ticket.reference, 'ticket_id', p_ticket_id)
        FROM public.profiles u
        WHERE private.has_permission_for_notification_recipient(u.id, 'support.tickets.read');
      END IF;
    ELSE
      INSERT INTO public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
      VALUES ('support.ticket.responded', 'support_ticket', p_ticket_id, v_ticket.requester_id,
              jsonb_build_object('title', 'Support update', 'message', 'Support replied to your ticket ' || v_ticket.reference, 'ticket_id', p_ticket_id));
    END IF;
  END IF;

  RETURN v_msg_id;
END;
$function$;

DO $assert$
BEGIN
  IF position('IS DISTINCT FROM v_actor' IN
      pg_get_functiondef('public.change_ticket_status(uuid,public.ticket_status,text)'::regprocedure)) = 0
     OR position('v_ticket.assigned_to' IN
      pg_get_functiondef('public.change_ticket_status(uuid,public.ticket_status,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Support status changes must enforce assigned-ticket scope';
  END IF;
  IF position('private.has_permission_for_notification_recipient' IN
      pg_get_functiondef('public.add_ticket_message(uuid,text,public.ticket_message_visibility)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Support message notifications must use the private recipient resolver';
  END IF;
  IF position('IS NOT DISTINCT FROM v_actor' IN
      pg_get_functiondef('public.add_ticket_message(uuid,text,public.ticket_message_visibility)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Support message authorization must handle unassigned tickets without NULL bypass';
  END IF;
  IF has_function_privilege('anon', 'public.add_ticket_message(uuid,text,public.ticket_message_visibility)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.add_ticket_message(uuid,text,public.ticket_message_visibility)', 'EXECUTE') THEN
    RAISE EXCEPTION 'add_ticket_message must remain authenticated-only';
  END IF;
END;
$assert$;

COMMIT;
