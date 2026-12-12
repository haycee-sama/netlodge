-- NetLodge migration 0133: avoid cross-user helper checks in authorized workflows.
-- The caller-scoped is_account_active() helper intentionally returns false
-- for arbitrary targets. These SECURITY DEFINER RPCs already authorize their
-- actor and therefore validate target rows directly inside their own boundary.

BEGIN;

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
  IF NOT public.has_active_assignment(v_agent, p_property_id) THEN
    RAISE EXCEPTION 'No active assignment for this property' USING ERRCODE = '42501';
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
$$;

CREATE OR REPLACE FUNCTION public.transfer_property_ownership(
  p_property_id uuid,
  p_current_owner_id uuid,
  p_new_owner_id uuid,
  p_share numeric DEFAULT 100,
  p_reason text DEFAULT NULL,
  p_user_agent text DEFAULT NULL,
  p_correlation_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_ownership public.property_ownerships;
  v_property public.properties;
  v_new_profile public.profiles;
  v_existing_new_owner uuid;
  v_transfer_id uuid;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF v_actor <> p_current_owner_id
     AND NOT public.has_permission(v_actor, 'admin.properties.manage_all') THEN
    RAISE EXCEPTION 'Not authorized to transfer this property' USING ERRCODE = '42501';
  END IF;
  IF p_share IS NULL OR p_share <= 0 OR p_share > 100 THEN
    RAISE EXCEPTION 'ownership_share must be in (0, 100]';
  END IF;
  IF p_current_owner_id = p_new_owner_id THEN
    RAISE EXCEPTION 'Cannot transfer ownership to the same user';
  END IF;

  SELECT * INTO v_property FROM public.properties WHERE id = p_property_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Property not found'; END IF;

  SELECT * INTO v_ownership
  FROM public.property_ownerships
  WHERE property_id = p_property_id AND landlord_user_id = p_current_owner_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Current owner does not own this property'; END IF;
  IF v_ownership.ownership_share < p_share THEN
    RAISE EXCEPTION 'Cannot transfer more share than owned (% > %)', p_share, v_ownership.ownership_share;
  END IF;

  SELECT * INTO v_new_profile FROM public.profiles WHERE id = p_new_owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'New owner profile not found'; END IF;
  IF v_new_profile.account_status <> 'active' THEN
    RAISE EXCEPTION 'New owner account is not active';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_new_owner_id
      AND r.name = 'landlord'
      AND ur.status = 'active'
      AND (ur.expires_at IS NULL OR ur.expires_at > now())
  ) THEN
    RAISE EXCEPTION 'New owner does not hold the landlord role';
  END IF;

  SELECT po.id INTO v_existing_new_owner
  FROM public.property_ownerships po
  WHERE po.property_id = p_property_id AND po.landlord_user_id = p_new_owner_id
  FOR UPDATE;
  IF v_existing_new_owner IS NOT NULL THEN
    RAISE EXCEPTION 'New owner already holds a share; consolidate ownership before transfer';
  END IF;

  v_transfer_id := gen_random_uuid();
  INSERT INTO public.property_ownership_transfers (
    id, property_id, from_user_id, to_user_id, ownership_share,
    was_primary, reason, initiated_by, transferred_at
  ) VALUES (
    v_transfer_id, p_property_id, p_current_owner_id, p_new_owner_id, p_share,
    v_ownership.is_primary_owner, p_reason, v_actor, now()
  );

  IF p_share = v_ownership.ownership_share THEN
    UPDATE public.property_ownerships
    SET landlord_user_id = p_new_owner_id, assigned_at = now()
    WHERE id = v_ownership.id;
  ELSE
    UPDATE public.property_ownerships
    SET ownership_share = ownership_share - p_share
    WHERE id = v_ownership.id;

    INSERT INTO public.property_ownerships (
      property_id, landlord_user_id, ownership_share, is_primary_owner
    ) VALUES (p_property_id, p_new_owner_id, p_share, false);
  END IF;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  ) VALUES (
    'property.ownership_transferred', v_actor, 'property', p_property_id, 'warning',
    jsonb_build_object('from_user', p_current_owner_id, 'share', p_share, 'was_primary', v_ownership.is_primary_owner),
    jsonb_build_object('to_user', p_new_owner_id, 'reason', p_reason, 'transfer_id', v_transfer_id),
    p_user_agent, p_correlation_id
  );

  RETURN v_transfer_id;
END;
$$;

COMMIT;
