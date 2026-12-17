-- Use the private cross-user permission resolver only for notification fan-out.
-- Public has_permission() remains actor-scoped for request authorization.
BEGIN;

CREATE OR REPLACE FUNCTION private.has_permission_for_other_user(
  p_user_id uuid,
  p_permission_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
  SELECT private.has_permission_for_notification_recipient(p_user_id, p_permission_code);
$function$;

REVOKE ALL ON FUNCTION private.has_permission_for_other_user(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION private.has_permission_for_other_user(uuid, text)
IS 'Private cross-user permission resolver for trusted SECURITY DEFINER workflows such as reviewer candidate listing.';

CREATE OR REPLACE FUNCTION public.assign_verification_cases(
  p_case_ids uuid[],
  p_reviewer_id uuid,
  p_note text DEFAULT NULL::text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_case public.verification_cases;
  v_previous uuid;
  v_count integer := 0;
  v_requested integer;
  v_distinct_types integer;
  v_read_permission text;
  v_review_permission text;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'verification.cases.assign') THEN
    RAISE EXCEPTION 'Not authorized to assign verification cases' USING ERRCODE = '42501';
  END IF;

  IF p_case_ids IS NULL OR cardinality(p_case_ids) < 1 OR cardinality(p_case_ids) > 50 THEN
    RAISE EXCEPTION 'Select between 1 and 50 cases' USING ERRCODE = '22023';
  END IF;
  SELECT count(DISTINCT case_id) INTO v_requested FROM unnest(p_case_ids) AS ids(case_id);
  IF v_requested <> cardinality(p_case_ids) THEN
    RAISE EXCEPTION 'Duplicate case IDs are not allowed' USING ERRCODE = '22023';
  END IF;
  IF p_note IS NOT NULL AND length(btrim(p_note)) > 500 THEN
    RAISE EXCEPTION 'Assignment note is too long' USING ERRCODE = '22023';
  END IF;

  IF (SELECT count(*) FROM public.verification_cases WHERE id = ANY(p_case_ids)) <> cardinality(p_case_ids) THEN
    RAISE EXCEPTION 'One or more selected cases are unavailable' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(DISTINCT entity_type) INTO v_distinct_types
  FROM public.verification_cases
  WHERE id = ANY(p_case_ids);
  IF v_distinct_types <> 1 THEN
    RAISE EXCEPTION 'Bulk assignment must contain cases of one applicant type' USING ERRCODE = '22023';
  END IF;

  FOR v_case IN
    SELECT *
    FROM public.verification_cases
    WHERE id = ANY(p_case_ids)
    ORDER BY id
    FOR UPDATE
  LOOP
    IF v_case.status NOT IN ('pending', 'under_review') THEN
      RAISE EXCEPTION 'Only pending or in-review cases can be assigned' USING ERRCODE = '55006';
    END IF;

    v_read_permission := CASE v_case.entity_type
      WHEN 'student' THEN 'verification.students.read'
      WHEN 'landlord' THEN 'verification.landlords.read'
      WHEN 'agent' THEN 'verification.agents.read'
      WHEN 'property' THEN 'verification.properties.read'
    END;
    IF NOT public.has_permission(v_actor, v_read_permission)
       AND NOT public.has_permission(v_actor, 'admin.users.read_all') THEN
      RAISE EXCEPTION 'Not authorized to access every selected case' USING ERRCODE = '42501';
    END IF;

    IF p_reviewer_id IS NOT NULL THEN
      v_review_permission := CASE v_case.entity_type
        WHEN 'student' THEN 'verification.students.review'
        WHEN 'landlord' THEN 'verification.landlords.review'
        WHEN 'agent' THEN 'verification.agents.review'
        WHEN 'property' THEN 'verification.properties.review'
      END;
      IF NOT private.has_permission_for_other_user(p_reviewer_id, v_review_permission)
         OR v_case.entity_user_id = p_reviewer_id THEN
        RAISE EXCEPTION 'Selected reviewer is not eligible for every selected case' USING ERRCODE = '42501';
      END IF;
    END IF;

    SELECT reviewer_id INTO v_previous
    FROM public.verification_case_assignments
    WHERE verification_case_id = v_case.id
    FOR UPDATE;

    IF v_previous IS NOT DISTINCT FROM p_reviewer_id THEN
      CONTINUE;
    END IF;

    IF p_reviewer_id IS NULL THEN
      DELETE FROM public.verification_case_assignments
      WHERE verification_case_id = v_case.id;
    ELSE
      INSERT INTO public.verification_case_assignments
        (verification_case_id, reviewer_id, assigned_by, assigned_at, updated_at)
      VALUES (v_case.id, p_reviewer_id, v_actor, now(), now())
      ON CONFLICT (verification_case_id) DO UPDATE
        SET reviewer_id = EXCLUDED.reviewer_id,
            assigned_by = EXCLUDED.assigned_by,
            assigned_at = now(),
            updated_at = now();
    END IF;

    INSERT INTO public.verification_case_assignment_history
      (verification_case_id, previous_reviewer_id, new_reviewer_id, changed_by, action, note)
    VALUES (
      v_case.id,
      v_previous,
      p_reviewer_id,
      v_actor,
      CASE
        WHEN p_reviewer_id IS NULL THEN 'unassigned'
        WHEN v_previous IS NULL THEN 'assigned'
        ELSE 'reassigned'
      END,
      NULLIF(btrim(p_note), '')
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

-- These additional admin RPCs are also called with authenticated clients.
-- Each SECURITY DEFINER function independently checks the actor's active
-- account and permission before mutating its target resource.
REVOKE ALL ON FUNCTION public.activate_scheduled_config(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_scheduled_config(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.moderate_review(uuid, public.review_status, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.moderate_review(uuid, public.review_status, text) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_review_report(uuid, public.review_report_status, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_review_report(uuid, public.review_report_status, text) TO authenticated;

-- These RPCs are called with the user's authenticated client. They perform
-- their own actor permission checks (and maker-checker validation), so grant
-- authenticated execution explicitly while keeping anonymous execution denied.
REVOKE ALL ON FUNCTION public.submit_config_for_approval(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_config_for_approval(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.approve_config_version(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_config_version(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.reject_config_version(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_config_version(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_verification_reviewers(
  p_entity_type public.verification_entity_type
)
RETURNS TABLE(id uuid, first_name text, last_name text, email text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_permission text;
  v_read_permission text;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'verification.cases.assign') THEN
    RAISE EXCEPTION 'Not authorized to list verification reviewers' USING ERRCODE = '42501';
  END IF;

  v_read_permission := CASE p_entity_type
    WHEN 'student' THEN 'verification.students.read'
    WHEN 'landlord' THEN 'verification.landlords.read'
    WHEN 'agent' THEN 'verification.agents.read'
    WHEN 'property' THEN 'verification.properties.read'
  END;
  IF NOT public.has_permission(v_actor, v_read_permission)
     AND NOT public.has_permission(v_actor, 'admin.users.read_all') THEN
    RAISE EXCEPTION 'Not authorized to view reviewers for this applicant type' USING ERRCODE = '42501';
  END IF;

  v_permission := CASE p_entity_type
    WHEN 'student' THEN 'verification.students.review'
    WHEN 'landlord' THEN 'verification.landlords.review'
    WHEN 'agent' THEN 'verification.agents.review'
    WHEN 'property' THEN 'verification.properties.review'
  END;

  RETURN QUERY
  SELECT p.id, p.first_name::text, p.last_name::text, p.email::text
  FROM public.profiles p
  WHERE private.has_permission_for_other_user(p.id, v_permission)
  ORDER BY p.first_name, p.last_name, p.email;
END;
$function$;

create or replace function public.report_review(
  p_review_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor      uuid;
  v_review     public.reviews;
  v_report_id  uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'student.reviews.report') then
    raise exception 'Not authorized to report reviews';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason required'; end if;
  if length(p_reason) > 2000 then raise exception 'Reason too long (max 2000 chars)'; end if;

  select * into v_review from public.reviews where id = p_review_id;
  if not found then raise exception 'Review not found'; end if;
  -- Only published reviews can be reported. Hidden/removed reviews are
  -- already outside the public surface; reporting them is meaningless.
  if v_review.status <> 'published' then
    raise exception 'Only published reviews can be reported';
  end if;
  -- A student cannot report their own review.
  if v_review.student_id = v_actor then
    raise exception 'Cannot report your own review';
  end if;

  insert into public.review_reports (review_id, reporter_id, reason, status)
  values (p_review_id, v_actor, p_reason, 'pending')
  returning id into v_report_id;

  -- Notify moderators (one outbox event per moderator with the permission).
  -- The worker fans these out individually. Recipient list is bounded by the
  -- set of users currently holding admin.reviews.moderate.
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  select 'review.reported', 'review_report', v_report_id, u.id,
         jsonb_build_object(
           'title', 'Review reported',
           'message', 'A review was reported and needs moderation.',
           'report_id', v_report_id,
           'review_id', p_review_id
         )
  from public.profiles u
  where private.has_permission_for_notification_recipient(u.id, 'admin.reviews.moderate')
    and u.account_status = 'active';

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('review.reported', v_actor, 'review_report', v_report_id, 'info');

  return v_report_id;
end;
$$;

create or replace function public.create_risk_flag(
  p_category      public.risk_flag_category,
  p_severity      public.risk_severity,
  p_title         text,
  p_description   text,
  p_subject_type  text,
  p_subject_id    uuid default null,
  p_evidence      jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor      uuid;
  v_flag_id    uuid;
  v_reference  text;
  v_seq        integer;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'risk.flags.read') then
    raise exception 'Not authorized to create risk flags';
  end if;
  if p_title is null or btrim(p_title) = '' then raise exception 'Title required'; end if;
  if length(p_title) > 200 then raise exception 'Title too long (max 200 chars)'; end if;
  if p_description is null or btrim(p_description) = '' then raise exception 'Description required'; end if;
  if length(p_description) > 5000 then raise exception 'Description too long (max 5000 chars)'; end if;
  if p_subject_type not in ('booking','payment','payout','user','property','support_ticket') then
    raise exception 'Invalid subject_type';
  end if;

  select coalesce(max(seq), 0) + 1 into v_seq
  from (
    select substring(reference from 9)::integer as seq
    from public.risk_flags
    where reference ~ '^NL-RISK-[0-9]+$'
  ) sub;
  v_reference := 'NL-RISK-' || lpad(v_seq::text, 6, '0');

  insert into public.risk_flags (
    reference, category, severity, status, title, description,
    subject_type, subject_id, raised_by, evidence
  )
  values (
    v_reference, p_category, p_severity, 'open', p_title, p_description,
    p_subject_type, p_subject_id, v_actor, p_evidence
  )
  returning id into v_flag_id;

  insert into public.risk_status_history (flag_id, from_status, to_status, changed_by, reason)
  values (v_flag_id, null, 'open'::public.risk_flag_status, v_actor, 'Flag created');

  -- Audit — CRITICAL FIX: cast CASE result to audit_severity explicitly.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'risk.flag.created', v_actor, 'risk_flag', v_flag_id,
    (case p_severity::text when 'critical' then 'critical' when 'high' then 'warning' else 'info' end)::public.audit_severity,
    jsonb_build_object('reference', v_reference, 'category', p_category::text, 'severity', p_severity::text, 'subject_type', p_subject_type)
  );

  if p_severity in ('high', 'critical') then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'risk.flag.created', 'risk_flag', v_flag_id, u.id,
           jsonb_build_object(
             'title', 'New risk flag: ' || p_severity,
             'message', 'Risk flag ' || v_reference || ' was created',
             'flag_id', v_flag_id,
             'reference', v_reference,
             'severity', p_severity::text
           )
    from public.profiles u
    where private.has_permission_for_notification_recipient(u.id, 'risk.flags.manage_all') and u.account_status = 'active';
  end if;

  return v_flag_id;
end;
$$;

create or replace function public.change_risk_flag_status(
  p_flag_id    uuid,
  p_new_status public.risk_flag_status,
  p_reason     text default null,
  p_assigned_to uuid default null
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_flag    public.risk_flags;
  v_audit_action text;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_flag from public.risk_flags where id = p_flag_id for update;
  if not found then raise exception 'Risk flag not found'; end if;

  if v_flag.assigned_to <> v_actor
     and not public.has_permission(v_actor, 'risk.flags.investigate')
     and not public.has_permission(v_actor, 'risk.flags.resolve')
  then
    raise exception 'Not authorized to change this flag';
  end if;

  case p_new_status::text
    when 'investigating' then
      if not public.has_permission(v_actor, 'risk.flags.investigate') then
        raise exception 'Not authorized to investigate flags';
      end if;
      if p_assigned_to is not null then
        update public.risk_flags set assigned_to = p_assigned_to, updated_at = now() where id = p_flag_id;
      end if;
    when 'escalated' then
      if not public.has_permission(v_actor, 'risk.flags.investigate') then
        raise exception 'Not authorized to escalate flags';
      end if;
    when 'resolved' then
      if not public.has_permission(v_actor, 'risk.flags.resolve') then
        raise exception 'Not authorized to resolve flags';
      end if;
      if p_reason is null or btrim(p_reason) = '' then
        raise exception 'Resolution reason required';
      end if;
    when 'dismissed' then
      if not public.has_permission(v_actor, 'risk.flags.resolve') then
        raise exception 'Not authorized to dismiss flags';
      end if;
      if p_reason is null or btrim(p_reason) = '' then
        raise exception 'Dismissal reason required';
      end if;
    else
      raise exception 'Invalid target status';
  end case;

  if v_flag.status = p_new_status then
    raise exception 'Flag already in requested status';
  end if;

  if p_reason is not null and length(p_reason) > 2000 then
    raise exception 'Reason too long (max 2000 chars)';
  end if;

  update public.risk_flags
  set status = p_new_status,
      resolved_at = case when p_new_status in ('resolved','dismissed') then now() else resolved_at end,
      resolved_by = case when p_new_status in ('resolved','dismissed') then v_actor else resolved_by end,
      resolution_note = case when p_new_status in ('resolved','dismissed') then coalesce(p_reason, resolution_note) else resolution_note end,
      updated_at = now()
  where id = p_flag_id;

  insert into public.risk_status_history (flag_id, from_status, to_status, changed_by, reason)
  values (p_flag_id, v_flag.status, p_new_status, v_actor, p_reason);

  v_audit_action := case p_new_status::text
    when 'escalated' then 'risk.flag.escalated'
    when 'resolved' then 'risk.flag.resolved'
    when 'dismissed' then 'risk.flag.dismissed'
    else 'risk.flag.investigated'
  end;

  -- Audit — CRITICAL FIX: cast CASE result to audit_severity explicitly.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    v_audit_action, v_actor, 'risk_flag', p_flag_id,
    (case p_new_status::text when 'escalated' then 'warning' else 'info' end)::public.audit_severity,
    jsonb_build_object('from_status', v_flag.status::text, 'to_status', p_new_status::text, 'reason', p_reason)
  );

  if p_new_status = 'escalated' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'risk.flag.escalated', 'risk_flag', p_flag_id, u.id,
           jsonb_build_object('title', 'Risk flag escalated', 'message', 'Risk flag ' || v_flag.reference || ' was escalated', 'flag_id', p_flag_id)
    from public.profiles u
    where private.has_permission_for_notification_recipient(u.id, 'risk.flags.manage_all') and u.account_status = 'active';
  end if;
end;
$$;

create or replace function public.submit_config_for_approval(
  p_version_id uuid
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_version public.platform_config_versions;
  v_def     public.platform_config_definitions;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  select * into v_version from public.platform_config_versions where id = p_version_id for update;
  if not found then raise exception 'Config version not found'; end if;
  if v_version.status <> 'draft' then raise exception 'Can only submit drafts'; end if;

  select * into v_def from public.platform_config_definitions where key = v_version.config_key;

  update public.platform_config_versions
  set status = 'pending_approval', submitted_at = now(), updated_at = now()
  where id = p_version_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'config.submitted', v_actor, 'platform_config', p_version_id, 'info',
    jsonb_build_object('config_key', v_version.config_key, 'version', v_version.version_number, 'requires_approval', v_def.requires_approval)
  );

  -- Notify other super_admins if approval required
  if v_def.requires_approval then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'config.submitted', 'platform_config', p_version_id, u.id,
           jsonb_build_object('title', 'Config approval required', 'message', 'A configuration change requires your approval.', 'version_id', p_version_id, 'config_key', v_version.config_key)
    from public.profiles u
    where private.has_permission_for_notification_recipient(u.id, 'admin.platform.settings.manage')
      and u.id <> v_actor
      and u.account_status = 'active';
  end if;
end;
$$;

DO $assert$
BEGIN
  IF position('private.has_permission_for_notification_recipient' IN pg_get_functiondef('public.report_review(uuid,text)'::regprocedure)) = 0
     OR position('public.has_permission(u.id' IN pg_get_functiondef('public.report_review(uuid,text)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'Review-report moderator notification scope is not hardened';
  END IF;
  IF position('private.has_permission_for_notification_recipient' IN pg_get_functiondef('public.create_risk_flag(public.risk_flag_category,public.risk_severity,text,text,text,uuid,jsonb)'::regprocedure)) = 0
     OR position('public.has_permission(u.id' IN pg_get_functiondef('public.create_risk_flag(public.risk_flag_category,public.risk_severity,text,text,text,uuid,jsonb)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'Risk-flag notification scope is not hardened';
  END IF;
  IF position('private.has_permission_for_notification_recipient' IN pg_get_functiondef('public.change_risk_flag_status(uuid,public.risk_flag_status,text,uuid)'::regprocedure)) = 0
     OR position('public.has_permission(u.id' IN pg_get_functiondef('public.change_risk_flag_status(uuid,public.risk_flag_status,text,uuid)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'Risk escalation notification scope is not hardened';
  END IF;
  IF position('private.has_permission_for_notification_recipient' IN pg_get_functiondef('public.submit_config_for_approval(uuid)'::regprocedure)) = 0
     OR position('public.has_permission(u.id' IN pg_get_functiondef('public.submit_config_for_approval(uuid)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'Platform config approval notification scope is not hardened';
  END IF;

  IF position('private.has_permission_for_other_user' IN
      pg_get_functiondef('public.list_verification_reviewers(public.verification_entity_type)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Verification reviewer lookup must use the private cross-user permission resolver';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.submit_config_for_approval(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.approve_config_version(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.reject_config_version(uuid,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.submit_config_for_approval(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.approve_config_version(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.reject_config_version(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Platform config lifecycle RPCs must be authenticated-only with internal permission checks';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.activate_scheduled_config(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.moderate_review(uuid,public.review_status,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.resolve_review_report(uuid,public.review_report_status,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.activate_scheduled_config(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.moderate_review(uuid,public.review_status,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.resolve_review_report(uuid,public.review_report_status,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Guarded admin lifecycle RPCs must be authenticated-only with internal permission checks';
  END IF;
  IF position('private.has_permission_for_other_user(p_reviewer_id, v_review_permission)' IN
      pg_get_functiondef('public.assign_verification_cases(uuid[],uuid,text)'::regprocedure)) = 0
     OR position('public.has_permission(p_reviewer_id' IN
      pg_get_functiondef('public.assign_verification_cases(uuid[],uuid,text)'::regprocedure)) > 0
     OR position('public.is_account_active(p_reviewer_id' IN
      pg_get_functiondef('public.assign_verification_cases(uuid[],uuid,text)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'Verification case assignment must validate reviewer eligibility through the private cross-user resolver';
  END IF;
  IF has_function_privilege('authenticated', 'private.has_permission_for_other_user(uuid,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.has_permission_for_other_user(uuid,text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.has_permission_for_other_user(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Private cross-user permission resolver must not be executable by API roles';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (
        p.prosrc ~* 'has_permission[[:space:]]*[(][[:space:]]*[a-z_][a-z0-9_]*[.]id'
        OR p.prosrc ~* 'is_account_active[[:space:]]*[(][[:space:]]*[a-z_][a-z0-9_]*[.]id'
      )
  ) THEN
    RAISE EXCEPTION 'Cross-user permission/account checks remain in public functions; use a private system-scoped resolver';
  END IF;
END;
$assert$;

COMMIT;
