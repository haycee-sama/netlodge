-- NetLodge database hardening regression assertions.
-- Run after applying the committed migration chain. This file is intentionally
-- read-only apart from transaction-local JWT claim simulation.

DO $$
DECLARE
  v_count integer;
  v_definition text;
  v_revoked_filter_count integer;
BEGIN
  -- Every public base/partitioned table must have RLS enabled and at least one policy.
  SELECT count(*) INTO v_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r','p')
    AND NOT c.relrowsecurity;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: % public tables have RLS disabled', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r','p')
    AND c.relrowsecurity
    AND NOT EXISTS (
      SELECT 1 FROM pg_policy pol WHERE pol.polrelid = c.oid
    );
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: % public RLS tables have no policies', v_count;
  END IF;

  -- No duplicate permissive policy group may remain.
  SELECT count(*) INTO v_count
  FROM (
    SELECT tablename, cmd, roles
    FROM pg_policies
    WHERE schemaname = 'public' AND permissive = 'PERMISSIVE'
    GROUP BY tablename, cmd, roles
    HAVING count(*) > 1
  ) overlap_groups;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: % multiple-permissive policy groups remain', v_count;
  END IF;

  -- SECURITY DEFINER functions must never be executable by anon or lack a pinned path.
  SELECT count(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: % public SECURITY DEFINER functions executable by anon', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND (
      p.proconfig IS NULL
      OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) s WHERE s LIKE 'search_path=%')
    );
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: % public SECURITY DEFINER functions have unpinned search_path', v_count;
  END IF;

  -- Internal-only RPCs must not be callable by authenticated users.
  IF has_function_privilege('authenticated', 'public.run_financial_reconciliation()'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.calculate_booking_cost(uuid,date,date,public.rental_period,uuid)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.get_booking_pricing(uuid,date,date,public.rental_period,uuid)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.expire_overlapping_holds_for_unit(uuid,date,date)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.can_access_booking(uuid,uuid)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.can_access_conversation(uuid,uuid)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.can_access_financial_record(uuid,uuid)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.is_authorized_admin(uuid,text)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.is_ticket_participant(uuid,uuid)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.has_prior_qualifying_booking(uuid,uuid)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.is_verified(uuid,text)'::regprocedure, 'EXECUTE')
  THEN
    RAISE EXCEPTION 'FAIL: an internal-only SECURITY DEFINER RPC is still executable by authenticated';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.get_active_config_value(text)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: authenticated runtime config reader grant missing';
  END IF;

  IF has_function_privilege('authenticated',
       'public.log_security_event(public.security_event_category,text,public.security_event_outcome,public.audit_severity,uuid,text,text,uuid,inet,text,uuid,jsonb)'::regprocedure,
       'EXECUTE')
     OR NOT has_function_privilege('service_role',
       'public.log_security_event(public.security_event_category,text,public.security_event_outcome,public.audit_severity,uuid,text,text,uuid,inet,text,uuid,jsonb)'::regprocedure,
       'EXECUTE')
  THEN
    RAISE EXCEPTION 'FAIL: security event ingestion is not service-role-only';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'netlodge_internal._migrations'::regclass
      AND polname = 'internal_migrations_postgres_only'
  ) THEN
    RAISE EXCEPTION 'FAIL: internal migration ledger boundary policy missing';
  END IF;

  -- The 23 advisor-identified FK indexes must remain present.
  SELECT count(*) INTO v_count
  FROM (VALUES
    ('admin_invitations_accepted_by_idx'),
    ('admin_invitations_rejected_by_idx'),
    ('admin_invitations_revoked_by_idx'),
    ('campuses_city_id_idx'),
    ('conversation_read_state_user_id_idx'),
    ('message_attachments_uploaded_by_idx'),
    ('message_reports_reviewed_by_idx'),
    ('property_documents_uploaded_by_idx'),
    ('property_ownership_transfers_initiated_by_idx'),
    ('referral_attribution_snapshots_referral_id_idx'),
    ('referrals_referral_code_id_idx'),
    ('retention_runs_initiated_by_idx'),
    ('review_images_uploaded_by_idx'),
    ('review_reports_reviewed_by_idx'),
    ('review_responses_responder_id_idx'),
    ('risk_flags_raised_by_idx'),
    ('risk_flags_resolved_by_idx'),
    ('risk_notes_author_id_idx'),
    ('risk_status_history_changed_by_idx'),
    ('ticket_assignments_assigned_by_idx'),
    ('ticket_assignments_assigned_to_idx'),
    ('ticket_attachments_uploaded_by_idx'),
    ('user_status_history_changed_by_idx')
  ) expected(index_name)
  WHERE to_regclass('public.' || expected.index_name) IS NOT NULL;
  IF v_count <> 23 THEN
    RAISE EXCEPTION 'FAIL: only % of 23 advisor FK indexes exist', v_count;
  END IF;

  IF to_regclass('public.conversations_student_agent_unique_idx') IS NULL THEN
    RAISE EXCEPTION 'FAIL: unique student-agent conversation index missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations
    WHERE name = '0139_fix_permission_revocation_and_admin_invitation_acceptance'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations
    WHERE name = '0140_fix_admin_invitation_email_validation'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations
    WHERE name = '0141_harden_booking_hold_and_ticket_payout_rpcs'
  ) THEN
    RAISE EXCEPTION 'FAIL: latest authorization hardening migrations missing from migration ledger';
  END IF;

  -- Revoked user-specific permission overrides must be ignored by has_permission.
  v_definition := pg_get_functiondef('public.has_permission(uuid,text)'::regprocedure);
  v_revoked_filter_count :=
    (length(v_definition) - length(replace(v_definition, 'up.revoked_at IS NULL', '')))
    / length('up.revoked_at IS NULL');
  IF v_revoked_filter_count <> 2 THEN
    RAISE EXCEPTION 'FAIL: has_permission must filter revoked direct grants and denials (found % filters)', v_revoked_filter_count;
  END IF;

  -- Invitation acceptance is a separate workflow; it must not call the
  -- administrator assignment RPC that intentionally rejects self-assignment.
  v_definition := pg_get_functiondef('public.accept_admin_invitation(uuid,text,uuid)'::regprocedure);
  IF position('public.assign_role' IN v_definition) > 0
     OR position('INSERT INTO public.user_roles' IN v_definition) = 0
     OR position('public.has_verified_mfa' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: admin invitation acceptance role assignment boundary is incorrect';
  END IF;

  v_definition := pg_get_functiondef('public.issue_admin_invitation(extensions.citext,text,text,text,uuid,integer)'::regprocedure);
  IF position('p_expires_after_days IS NULL' IN v_definition) = 0
     OR position('[.]' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: admin invitation expiry/email validation guards missing';
  END IF;

  -- Booking holds must use the active database configuration, not a caller-supplied duration.
  v_definition := pg_get_functiondef('public.create_booking(uuid,uuid,date,date,public.rental_period,text,text,integer)'::regprocedure);
  IF position('get_active_config_value(''booking.hold_duration_minutes'')' IN v_definition) = 0
     OR position('make_interval(mins => v_hold_minutes)' IN v_definition) = 0
     OR position('p_hold_minutes ||' IN v_definition) > 0
     OR position('p_request_hash !~' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: booking hold or idempotency boundary missing';
  END IF;

  v_definition := pg_get_functiondef('public.reject_payout_request(uuid,text,text,uuid)'::regprocedure);
  IF position('Cannot reject your own payout request' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: payout self-review guard missing';
  END IF;

  v_definition := pg_get_functiondef('public.change_ticket_status(uuid,public.ticket_status,text)'::regprocedure);
  IF position('support.tickets.update' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: staff ticket reopen permission guard missing';
  END IF;

  IF to_regclass('public.conversations_student_landlord_unique_idx') IS NULL THEN
    RAISE EXCEPTION 'FAIL: unique student-landlord conversation index missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'agent' AND p.code = 'agent.assignments.read_own'
  ) THEN
    RAISE EXCEPTION 'FAIL: agent assignment permission mapping missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'verification_officer'
      AND p.code = 'verification.agents.reject'
  ) THEN
    RAISE EXCEPTION 'FAIL: verification officer rejection permission mapping missing';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'verification_officer'
      AND p.code IN (
        'verification.students.read',
        'verification.students.approve',
        'verification.students.reject',
        'verification.landlords.approve',
        'verification.agents.approve',
        'verification.properties.approve'
      )
  ) THEN
    RAISE EXCEPTION 'FAIL: verification officer has an unintended privileged grant';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.verification_cases'::regclass
      AND tgname = 'verification_cases_identity_immutable'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'FAIL: verification case identity immutability trigger missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'student' AND p.code = 'student.messaging.send'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'landlord' AND p.code = 'landlord.messaging.send'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'agent' AND p.code = 'agent.messaging.send'
  ) THEN
    RAISE EXCEPTION 'FAIL: messaging permission mappings incomplete';
  END IF;

  IF position('student.reviews.submit' in pg_get_functiondef('public.submit_review(uuid,uuid,integer,text,text)'::regprocedure)) = 0
     OR position('landlord.reviews.respond' in pg_get_functiondef('public.respond_to_review(uuid,text)'::regprocedure)) = 0
     OR position('student.messaging.send' in pg_get_functiondef('public.send_message(uuid,text)'::regprocedure)) = 0
  THEN
    RAISE EXCEPTION 'FAIL: review or messaging RPC permission enforcement missing';
  END IF;

  -- Exercise the runtime config allowlist using a transaction-local JWT role.
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  IF public.get_active_config_value('booking.hold_duration_minutes') IS NULL THEN
    RAISE EXCEPTION 'FAIL: allowlisted booking config is not readable';
  END IF;

  BEGIN
    PERFORM public.get_active_config_value('internal.secret_key');
    RAISE EXCEPTION 'FAIL: non-allowlisted config key was readable';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  RAISE NOTICE 'PASS: NetLodge database hardening assertions completed';
END;
$$;
