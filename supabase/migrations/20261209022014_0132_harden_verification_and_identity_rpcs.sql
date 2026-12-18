-- NetLodge migration 0132: close verification, agent-assignment and conversation RPC gaps.

BEGIN;

-- has_role is a self-check for application authorization. Cross-user role
-- checks are performed only inside explicitly authorized SECURITY DEFINER RPCs.
CREATE OR REPLACE FUNCTION public.has_role(
  p_user uuid DEFAULT auth.uid(),
  p_role text DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT CASE
    WHEN auth.role() = 'authenticated'
      AND p_user IS DISTINCT FROM public.self_profile_id()
      AND p_user IS DISTINCT FROM auth.uid()
    THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE (p.id = p_user OR p.auth_user_id = p_user)
        AND r.name = p_role
        AND ur.status = 'active'
        AND (ur.expires_at IS NULL OR ur.expires_at > now())
    )
  END;
$$;

-- Agent assignment transitions require an active agent account and the
-- agent's own assignment-read permission in addition to row ownership.
CREATE OR REPLACE FUNCTION public.accept_assignment(p_assignment_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_row public.property_agent_assignments;
  v_id uuid;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_role(v_actor, 'agent')
     OR NOT public.has_permission(v_actor, 'agent.assignments.read_own') THEN
    RAISE EXCEPTION 'Agent assignment permission required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row
  FROM public.property_agent_assignments
  WHERE id = p_assignment_id
    AND agent_user_id = v_actor
    AND status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not found'; END IF;

  UPDATE public.property_agent_assignments
  SET status = 'approved', approved_at = now(), approved_by = v_actor, updated_at = now()
  WHERE id = p_assignment_id AND agent_user_id = v_actor AND status = 'pending'
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Assignment is no longer pending'; END IF;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES ('assignment.accepted', v_actor, 'property_agent_assignment', v_id, 'info',
    jsonb_build_object('property_id', v_row.property_id, 'landlord_user_id', v_row.landlord_user_id,
      'agent_user_id', v_actor, 'scope', v_row.scope));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_assignment(p_assignment_id uuid, p_reason text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_row public.property_agent_assignments;
  v_id uuid;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_role(v_actor, 'agent')
     OR NOT public.has_permission(v_actor, 'agent.assignments.read_own') THEN
    RAISE EXCEPTION 'Agent assignment permission required' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'Reason is required'; END IF;
  IF length(p_reason) > 1000 THEN RAISE EXCEPTION 'Reason exceeds 1000 characters'; END IF;

  SELECT * INTO v_row
  FROM public.property_agent_assignments
  WHERE id = p_assignment_id AND agent_user_id = v_actor AND status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not found'; END IF;

  UPDATE public.property_agent_assignments
  SET status = 'rejected', rejection_reason = p_reason, updated_at = now()
  WHERE id = p_assignment_id AND agent_user_id = v_actor AND status = 'pending'
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Assignment is no longer pending'; END IF;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES ('assignment.rejected', v_actor, 'property_agent_assignment', v_id, 'warning',
    jsonb_build_object('property_id', v_row.property_id, 'landlord_user_id', v_row.landlord_user_id,
      'agent_user_id', v_actor, 'scope', v_row.scope, 'reason', p_reason));
  RETURN v_id;
END;
$$;

-- Agents may initiate conversations only when they have both an active
-- assignment and the messaging-send permission.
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
  IF NOT public.has_role(v_agent, 'agent')
     OR NOT public.has_permission(v_agent, 'agent.messaging.send') THEN
    RAISE EXCEPTION 'Agent messaging permission required' USING ERRCODE = '42501';
  END IF;
  IF p_student_id IS NULL OR p_student_id = v_agent THEN RAISE EXCEPTION 'A different student account is required'; END IF;
  IF NOT public.is_account_active(p_student_id) OR NOT EXISTS (
    SELECT 1 FROM public.user_roles ur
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

-- Student-originated conversations require a verified student identity,
-- messaging permission, a published property, and race-safe deduplication.
CREATE UNIQUE INDEX IF NOT EXISTS conversations_student_landlord_unique_idx
  ON public.conversations (property_id, student_id, landlord_id)
  WHERE type = 'student_landlord'
    AND property_id IS NOT NULL
    AND student_id IS NOT NULL
    AND landlord_id IS NOT NULL
    AND agent_id IS NULL;

CREATE OR REPLACE FUNCTION public.create_conversation(
  p_property_id uuid,
  p_subject text DEFAULT 'Property inquiry'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_property public.properties;
  v_landlord uuid;
  v_conversation_id uuid;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_role(v_actor, 'student')
     OR NOT public.has_permission(v_actor, 'student.messaging.send') THEN
    RAISE EXCEPTION 'Student messaging permission required' USING ERRCODE = '42501';
  END IF;
  IF p_subject IS NULL OR btrim(p_subject) = '' OR length(p_subject) > 200 THEN
    RAISE EXCEPTION 'Subject is required and must be 200 characters or fewer';
  END IF;

  SELECT * INTO v_property FROM public.properties WHERE id = p_property_id;
  IF NOT FOUND OR v_property.status <> 'published' THEN
    RAISE EXCEPTION 'Property is not available for new conversations';
  END IF;

  SELECT po.landlord_user_id INTO v_landlord
  FROM public.property_ownerships po
  WHERE po.property_id = p_property_id AND po.is_primary_owner = true
  LIMIT 1;
  IF v_landlord IS NULL THEN RAISE EXCEPTION 'No primary owner for property'; END IF;

  INSERT INTO public.conversations (type, property_id, student_id, landlord_id, subject)
  VALUES ('student_landlord', p_property_id, v_actor, v_landlord, btrim(p_subject))
  ON CONFLICT (property_id, student_id, landlord_id)
    WHERE type = 'student_landlord'
      AND property_id IS NOT NULL
      AND student_id IS NOT NULL
      AND landlord_id IS NOT NULL
      AND agent_id IS NULL
  DO NOTHING
  RETURNING id INTO v_conversation_id;

  IF v_conversation_id IS NULL THEN
    SELECT c.id INTO v_conversation_id FROM public.conversations c
    WHERE c.type = 'student_landlord' AND c.property_id = p_property_id
      AND c.student_id = v_actor AND c.landlord_id = v_landlord
      AND c.agent_id IS NULL LIMIT 1;
  END IF;
  RETURN v_conversation_id;
END;
$$;

-- Verification decisions are privileged actions. Require the entity-specific
-- approve/reject permission inside the SECURITY DEFINER RPC, not only in RLS.
CREATE OR REPLACE FUNCTION public.approve_verification_case_atomic(
  p_case_id uuid,
  p_decision_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case public.verification_cases;
  v_allowed boolean := false;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_case FROM public.verification_cases WHERE id = p_case_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification case not found'; END IF;
  IF v_case.status <> 'under_review' THEN RAISE EXCEPTION 'Case must be under review to approve'; END IF;

  v_allowed := CASE v_case.entity_type
    WHEN 'student' THEN public.has_permission(v_actor, 'verification.students.approve')
    WHEN 'landlord' THEN public.has_permission(v_actor, 'verification.landlords.approve')
    WHEN 'agent' THEN public.has_permission(v_actor, 'verification.agents.approve')
    WHEN 'property' THEN public.has_permission(v_actor, 'verification.properties.approve')
    ELSE false
  END;
  IF NOT v_allowed THEN RAISE EXCEPTION 'Not authorized to approve this verification case' USING ERRCODE = '42501'; END IF;

  UPDATE public.verification_cases
  SET status = 'approved', decision_notes = p_decision_notes,
      reviewed_at = now(), reviewed_by = v_actor, updated_at = now()
  WHERE id = p_case_id;

  IF v_case.entity_type = 'student' AND v_case.entity_user_id IS NOT NULL THEN
    UPDATE public.student_profiles SET verification_status = 'approved', verified_at = now()
    WHERE user_id = v_case.entity_user_id;
  ELSIF v_case.entity_type = 'landlord' AND v_case.entity_user_id IS NOT NULL THEN
    UPDATE public.landlord_profiles SET verification_status = 'approved', verified_at = now()
    WHERE user_id = v_case.entity_user_id;
  ELSIF v_case.entity_type = 'agent' AND v_case.entity_user_id IS NOT NULL THEN
    UPDATE public.agent_profiles SET verification_status = 'approved', verified_at = now()
    WHERE user_id = v_case.entity_user_id;
  ELSIF v_case.entity_type = 'property' AND v_case.entity_property_id IS NOT NULL THEN
    UPDATE public.properties SET verification_status = 'approved', updated_at = now()
    WHERE id = v_case.entity_property_id;
  END IF;

  INSERT INTO public.verification_decisions
    (verification_case_id, decision, decided_by, reason, decided_at)
  VALUES (p_case_id, 'approved', v_actor, p_decision_notes, now());

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  VALUES ('verification.approved', v_actor, 'verification_case', p_case_id, 'info');
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_verification_case(
  p_case_id uuid,
  p_decision public.verification_decision,
  p_decision_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case public.verification_cases;
  v_new_status public.verification_status;
  v_allowed boolean := false;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_case FROM public.verification_cases WHERE id = p_case_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification case not found'; END IF;
  IF v_case.status <> 'under_review' THEN
    RAISE EXCEPTION 'Case must be under review to decide (current: %)', v_case.status;
  END IF;
  IF p_decision NOT IN ('rejected','resubmission_required','additional_documents_required') THEN
    RAISE EXCEPTION 'Invalid rejection decision';
  END IF;

  v_allowed := CASE v_case.entity_type
    WHEN 'student' THEN public.has_permission(v_actor, 'verification.students.reject')
    WHEN 'landlord' THEN public.has_permission(v_actor, 'verification.landlords.reject')
    WHEN 'agent' THEN public.has_permission(v_actor, 'verification.agents.reject')
    WHEN 'property' THEN public.has_permission(v_actor, 'verification.properties.reject')
    ELSE false
  END;
  IF NOT v_allowed THEN RAISE EXCEPTION 'Not authorized to reject this verification case' USING ERRCODE = '42501'; END IF;

  v_new_status := CASE p_decision
    WHEN 'rejected' THEN 'rejected'::public.verification_status
    WHEN 'resubmission_required' THEN 'resubmission_required'::public.verification_status
    WHEN 'additional_documents_required' THEN 'resubmission_required'::public.verification_status
  END;

  UPDATE public.verification_cases
  SET status = v_new_status, decision_notes = p_decision_notes,
      reviewed_at = now(), reviewed_by = v_actor, updated_at = now()
  WHERE id = p_case_id;

  IF v_case.entity_type = 'student' AND v_case.entity_user_id IS NOT NULL THEN
    UPDATE public.student_profiles SET verification_status = v_new_status, verified_at = NULL
    WHERE user_id = v_case.entity_user_id;
  ELSIF v_case.entity_type = 'landlord' AND v_case.entity_user_id IS NOT NULL THEN
    UPDATE public.landlord_profiles SET verification_status = v_new_status, verified_at = NULL
    WHERE user_id = v_case.entity_user_id;
  ELSIF v_case.entity_type = 'agent' AND v_case.entity_user_id IS NOT NULL THEN
    UPDATE public.agent_profiles SET verification_status = v_new_status, verified_at = NULL
    WHERE user_id = v_case.entity_user_id;
  ELSIF v_case.entity_type = 'property' AND v_case.entity_property_id IS NOT NULL THEN
    UPDATE public.properties SET verification_status = v_new_status::text, updated_at = now()
    WHERE id = v_case.entity_property_id;
  END IF;

  INSERT INTO public.verification_decisions
    (verification_case_id, decision, decided_by, reason, decided_at)
  VALUES (p_case_id, p_decision, v_actor, p_decision_notes, now());

  INSERT INTO public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES (
    CASE p_decision WHEN 'rejected' THEN 'verification.rejected'
      ELSE 'verification.resubmission_required' END,
    v_actor, 'verification_case', p_case_id, 'warning',
    jsonb_build_object('decision', p_decision::text, 'notes', p_decision_notes)
  );
END;
$$;

-- Replace the role lookup in the ownership-transfer RPC with a private
-- catalog query, allowing has_role itself to become self-scoped.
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
  IF NOT public.is_account_active(p_new_owner_id) THEN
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
    -- The ownership row retains its primary flag; no second primary row is created.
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
