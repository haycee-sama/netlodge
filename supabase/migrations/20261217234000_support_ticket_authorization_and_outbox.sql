-- Harden support ticket RPC grants, assignee scope, requester references,
-- supervisor-only operational queues, and creation notifications.
BEGIN;

-- The support_admin role is staff, not supervisor. It keeps ticket read,
-- assignment and lifecycle permissions but must not access global workload,
-- SLA and operations queues. Those remain for support_supervisor and admins.
DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND r.name = 'support_admin'
  AND p.code = 'support.tickets.manage_all';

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

  -- Do not route requester tickets to arbitrary marketplace users or inactive
  -- staff. Resolve the capability directly because has_permission() is
  -- intentionally actor-scoped for authenticated callers.
  IF p_assigned_to IS NULL
     OR p_assigned_to = v_ticket.requester_id
     OR NOT EXISTS (
       SELECT 1
       FROM public.profiles u
       WHERE u.id = p_assigned_to
         AND u.account_status = 'active'
         AND NOT EXISTS (
           SELECT 1
           FROM public.user_permissions up
           JOIN public.permissions perm ON perm.id = up.permission_id
           WHERE up.user_id = u.id
             AND perm.code = 'support.tickets.read'
             AND up.granted = false
             AND up.revoked_at IS NULL
         )
         AND (
           EXISTS (
             SELECT 1
             FROM public.user_permissions up
             JOIN public.permissions perm ON perm.id = up.permission_id
             WHERE up.user_id = u.id
               AND perm.code = 'support.tickets.read'
               AND up.granted = true
               AND up.revoked_at IS NULL
           )
           OR EXISTS (
             SELECT 1
             FROM public.user_roles ur
             JOIN public.role_permissions rp ON rp.role_id = ur.role_id
             JOIN public.permissions perm ON perm.id = rp.permission_id
             WHERE ur.user_id = u.id
               AND ur.status = 'active'
               AND (ur.expires_at IS NULL OR ur.expires_at > now())
               AND perm.code = 'support.tickets.read'
           )
         )
     ) THEN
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

REVOKE ALL ON FUNCTION public.assign_ticket(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_ticket(uuid, uuid, text) TO authenticated, service_role;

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
SET search_path = pg_catalog, public, auth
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
  IF p_requester_role IS NULL OR p_requester_role NOT IN ('student', 'landlord', 'agent')
     OR NOT public.has_role(v_actor, p_requester_role) THEN
    RAISE EXCEPTION 'Requester does not hold the selected role' USING ERRCODE = '42501';
  END IF;

  v_resolved_priority := p_priority;
  IF p_priority IN ('high', 'urgent')
     AND NOT public.has_permission(v_actor, 'support.tickets.assign') THEN
    v_resolved_priority := 'normal';
  END IF;

  -- Every optional resource reference is checked against the authenticated
  -- requester's own booking/payment/review/case or delegated property scope.
  IF p_booking_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.id = p_booking_id
      AND (
        (p_requester_role = 'student' AND b.student_id = v_actor)
        OR (p_requester_role = 'landlord' AND public.owns_property(v_actor, b.property_id))
        OR (p_requester_role = 'agent' AND public.has_agent_assignment_permission(v_actor, b.property_id, 'agent.bookings.read_assigned'))
      )
  ) THEN
    RAISE EXCEPTION 'Referenced booking is not available' USING ERRCODE = '42501';
  END IF;

  IF p_payment_attempt_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.payment_attempts pa
    JOIN public.bookings b ON b.id = pa.booking_id
    WHERE pa.id = p_payment_attempt_id
      AND (
        (p_requester_role = 'student' AND pa.student_id = v_actor AND b.student_id = v_actor)
        OR (p_requester_role = 'landlord' AND public.owns_property(v_actor, b.property_id))
        OR (p_requester_role = 'agent' AND public.has_agent_assignment_permission(v_actor, b.property_id, 'agent.bookings.read_assigned'))
      )
      AND (p_booking_id IS NULL OR pa.booking_id = p_booking_id)
  ) THEN
    RAISE EXCEPTION 'Referenced payment is not available' USING ERRCODE = '42501';
  END IF;

  IF p_property_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.properties pr
    WHERE pr.id = p_property_id
      AND (
        (p_requester_role = 'student' AND (
          pr.status = 'published'
          OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.property_id = pr.id AND b.student_id = v_actor)
        ))
        OR (p_requester_role = 'landlord' AND public.owns_property(v_actor, pr.id))
        OR (p_requester_role = 'agent' AND (
          public.has_agent_assignment_permission(v_actor, pr.id, 'agent.bookings.read_assigned')
          OR public.has_agent_assignment_permission(v_actor, pr.id, 'agent.maintenance.read_assigned')
          OR public.has_agent_assignment_permission(v_actor, pr.id, 'agent.inspections.read_assigned')
          OR public.has_agent_assignment_permission(v_actor, pr.id, 'agent.tenants.read_assigned')
          OR public.has_agent_assignment_permission(v_actor, pr.id, 'agent.team.read_assigned')
        ))
      )
  ) THEN
    RAISE EXCEPTION 'Referenced property is not available' USING ERRCODE = '42501';
  END IF;

  IF p_booking_id IS NOT NULL AND p_property_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.id = p_booking_id AND b.property_id = p_property_id
  ) THEN
    RAISE EXCEPTION 'Referenced booking and property do not match' USING ERRCODE = '22023';
  END IF;

  IF p_review_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.reviews rv
    WHERE rv.id = p_review_id
      AND (
        (p_requester_role = 'student' AND rv.student_id = v_actor)
        OR (p_requester_role = 'landlord' AND public.owns_property(v_actor, rv.property_id))
        OR (p_requester_role = 'agent' AND public.has_agent_assignment_permission(v_actor, rv.property_id, 'agent.properties.update_assigned'))
      )
      AND (p_property_id IS NULL OR rv.property_id = p_property_id)
  ) THEN
    RAISE EXCEPTION 'Referenced review is not available' USING ERRCODE = '42501';
  END IF;

  IF p_verification_case_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.verification_cases vc
    WHERE vc.id = p_verification_case_id
      AND (
        vc.entity_user_id = v_actor
        OR (p_requester_role = 'landlord' AND vc.entity_property_id IS NOT NULL
            AND public.owns_property(v_actor, vc.entity_property_id))
      )
      AND (p_property_id IS NULL OR vc.entity_property_id = p_property_id OR vc.entity_user_id = v_actor)
  ) THEN
    RAISE EXCEPTION 'Referenced verification case is not available' USING ERRCODE = '42501';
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
    requester_id, requester_role, booking_id, payment_attempt_id,
    property_id, review_id, verification_case_id, sla_due_at
  )
  VALUES (
    v_reference, p_subject, p_description, p_category, v_resolved_priority, 'open',
    v_actor, p_requester_role, p_booking_id, p_payment_attempt_id,
    p_property_id, p_review_id, p_verification_case_id,
    CASE v_resolved_priority::text
      WHEN 'urgent' THEN now() + interval '4 hours'
      WHEN 'high' THEN now() + interval '24 hours'
      WHEN 'normal' THEN now() + interval '48 hours'
      WHEN 'low' THEN now() + interval '72 hours'
    END
  )
  RETURNING id INTO v_ticket_id;

  INSERT INTO public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
  VALUES (v_ticket_id, NULL, 'open'::public.ticket_status, v_actor, 'Ticket created');

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES (
    'support.ticket.created', v_actor, 'support_ticket', v_ticket_id, 'info',
    jsonb_build_object('reference', v_reference, 'category', p_category::text, 'priority', v_resolved_priority::text)
  );

  -- has_permission() is deliberately actor-scoped for authenticated callers.
  -- Resolve staff recipients from the role/direct-permission tables instead of
  -- asking it to authorize a different user's profile id.
  INSERT INTO public.notification_outbox (
    event_type, resource_type, resource_id, recipient_id, payload
  )
  SELECT
    'support.ticket.created', 'support_ticket', v_ticket_id, u.id,
    jsonb_build_object(
      'title', 'New support ticket',
      'message', 'A new ticket was created: ' || v_reference,
      'ticket_id', v_ticket_id,
      'reference', v_reference,
      'category', p_category::text,
      'priority', v_resolved_priority::text
    )
  FROM public.profiles u
  WHERE u.account_status = 'active'
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_permissions up
      JOIN public.permissions perm ON perm.id = up.permission_id
      WHERE up.user_id = u.id
        AND perm.code = 'support.tickets.read'
        AND up.granted = false
        AND up.revoked_at IS NULL
    )
    AND (
      EXISTS (
        SELECT 1
        FROM public.user_permissions up
        JOIN public.permissions perm ON perm.id = up.permission_id
        WHERE up.user_id = u.id
          AND perm.code = 'support.tickets.read'
          AND up.granted = true
          AND up.revoked_at IS NULL
      )
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.role_permissions rp ON rp.role_id = ur.role_id
        JOIN public.permissions perm ON perm.id = rp.permission_id
        WHERE ur.user_id = u.id
          AND ur.status = 'active'
          AND (ur.expires_at IS NULL OR ur.expires_at > now())
          AND perm.code = 'support.tickets.read'
      )
    );

  RETURN v_ticket_id;
END;
$function$;

DO $assert$
BEGIN
  IF has_function_privilege('anon', 'public.assign_ticket(uuid,uuid,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.assign_ticket(uuid,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'assign_ticket must be executable by authenticated callers only after its internal permission checks';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'support_admin' AND p.code = 'support.tickets.manage_all'
  ) THEN
    RAISE EXCEPTION 'support_admin must not retain supervisor-only operations access';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name IN ('support_supervisor', 'super_admin', 'root_admin')
      AND p.code = 'support.tickets.manage_all'
  ) THEN
    RAISE EXCEPTION 'Supervisor/admin operations permission mapping is missing';
  END IF;

  IF position('public.has_role(v_actor, p_requester_role)' IN
       pg_get_functiondef('public.create_ticket(text,text,public.ticket_category,public.ticket_priority,text,uuid,uuid,uuid,uuid,uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'create_ticket must validate requester role';
  END IF;
  IF position('public.has_permission(u.id' IN
       pg_get_functiondef('public.create_ticket(text,text,public.ticket_category,public.ticket_priority,text,uuid,uuid,uuid,uuid,uuid)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'create_ticket must not use actor-scoped has_permission for other staff profiles';
  END IF;
END;
$assert$;

COMMIT;
