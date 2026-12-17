-- Internal permission resolution for notification recipients.
-- The public has_permission() helper is actor-scoped by design; notification
-- fan-out must resolve other users without exposing a cross-user permission
-- oracle to authenticated or anonymous clients.
BEGIN;

CREATE OR REPLACE FUNCTION private.has_permission_for_notification_recipient(
  p_user_id uuid,
  p_permission_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT CASE
    WHEN p_user_id IS NULL OR p_permission_code IS NULL THEN false
    WHEN NOT EXISTS (
      SELECT 1 FROM public.profiles u
      WHERE u.id = p_user_id AND u.account_status = 'active'
    ) THEN false
    WHEN EXISTS (
      SELECT 1
      FROM public.user_permissions up
      JOIN public.permissions perm ON perm.id = up.permission_id
      WHERE up.user_id = p_user_id
        AND perm.code = p_permission_code
        AND up.granted = false
        AND up.revoked_at IS NULL
    ) THEN false
    ELSE (
      EXISTS (
        SELECT 1
        FROM public.user_permissions up
        JOIN public.permissions perm ON perm.id = up.permission_id
        WHERE up.user_id = p_user_id
          AND perm.code = p_permission_code
          AND up.granted = true
          AND up.revoked_at IS NULL
      )
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.role_permissions rp ON rp.role_id = ur.role_id
        JOIN public.permissions perm ON perm.id = rp.permission_id
        WHERE ur.user_id = p_user_id
          AND ur.status = 'active'
          AND (ur.expires_at IS NULL OR ur.expires_at > now())
          AND perm.code = p_permission_code
      )
    )
  END;
$function$;

REVOKE ALL ON FUNCTION private.has_permission_for_notification_recipient(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION private.has_permission_for_notification_recipient(uuid, text)
IS 'Private notification fan-out helper. Resolves another profile permission with explicit-deny precedence; not executable by API roles.';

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
  v_audit_action text;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;

  SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found'; END IF;

  v_is_staff := public.has_permission(v_actor, 'support.tickets.read');

  IF v_ticket.requester_id <> v_actor
     AND v_ticket.assigned_to <> v_actor
     AND NOT v_is_staff THEN
    RAISE EXCEPTION 'Not authorized to change this ticket' USING ERRCODE = '42501';
  END IF;

  IF v_ticket.requester_id = v_actor AND NOT v_is_staff THEN
    IF p_new_status <> 'reopened' THEN
      RAISE EXCEPTION 'Requesters can only reopen tickets';
    END IF;
    IF v_ticket.status NOT IN ('resolved', 'closed') THEN
      RAISE EXCEPTION 'Can only reopen resolved or closed tickets';
    END IF;
  ELSE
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
        IF NOT public.has_permission(v_actor, 'support.tickets.update') THEN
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
  END IF;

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

DO $assert$
BEGIN
  IF has_function_privilege('authenticated', 'private.has_permission_for_notification_recipient(uuid,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.has_permission_for_notification_recipient(uuid,text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.has_permission_for_notification_recipient(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Cross-user notification permission helper must remain private to API roles';
  END IF;
  IF position('private.has_permission_for_notification_recipient' IN
      pg_get_functiondef('public.change_ticket_status(uuid,public.ticket_status,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Ticket status notifications must use the private recipient permission resolver';
  END IF;
END;
$assert$;

COMMIT;
