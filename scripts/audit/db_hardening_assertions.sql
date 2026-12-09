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

  -- Read-only helpers and wrappers that do not need elevated table access
  -- must execute as invoker rather than adding avoidable advisor warnings.
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.get_active_config_value(text)'::regprocedure)
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.is_account_active(uuid)'::regprocedure)
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.can_manage_property(uuid,uuid)'::regprocedure)
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.has_active_assignment(uuid,uuid)'::regprocedure)
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.has_assignment_with_scope(uuid,uuid,public.assignment_scope)'::regprocedure)
  THEN
    RAISE EXCEPTION 'FAIL: a read-only authorization/config helper still runs SECURITY DEFINER';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.is_account_active(uuid)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.can_manage_property(uuid,uuid)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.has_active_assignment(uuid,uuid)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.has_assignment_with_scope(uuid,uuid,public.assignment_scope)'::regprocedure, 'EXECUTE')
  THEN
    RAISE EXCEPTION 'FAIL: invoker helper grants required by RLS are missing';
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
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '0142_secure_ticket_attachment_registration_and_rls'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '0143_harden_security_disposition_and_requester_context'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '0144_validate_payout_rpc_inputs'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '0145_harden_invitation_revocation_and_verification_resubmission'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '0146_make_active_config_reader_security_invoker'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '0147_make_account_status_reader_security_invoker'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '0148_make_property_management_wrapper_security_invoker'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '0149_make_assignment_helpers_security_invoker'
  ) OR NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20261209065407'
      AND name = 'separate_requester_and_staff_ticket_read_permissions'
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

  -- Ticket storage policy must rely on participant-scoped metadata RLS, not
  -- a helper whose authenticated EXECUTE grant is intentionally revoked.
  SELECT qual INTO v_definition FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'ticket_attachments_read_participant';
  IF v_definition IS NULL
     OR position('is_ticket_participant' IN v_definition) > 0
     OR position('ticket_attachments' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: ticket attachment storage policy is not using participant RLS';
  END IF;

  v_definition := pg_get_functiondef('public.register_ticket_attachment(uuid,text,text,text,integer)'::regprocedure);
  IF position('storage.objects' IN v_definition) = 0
     OR position('so.owner = auth.uid()' IN v_definition) = 0
     OR position('so.bucket_id = ''ticket-attachments''' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: ticket attachment registration lacks object ownership validation';
  END IF;

  IF has_function_privilege('authenticated', 'public.is_ticket_participant(uuid,uuid)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: internal ticket participant helper unexpectedly exposed';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'support_admin' AND p.code = 'support.tickets.read'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'support_supervisor' AND p.code = 'support.tickets.update'
  ) THEN
    RAISE EXCEPTION 'FAIL: support staff permission mappings incomplete';
  END IF;

  -- Requester ticket reads must never grant staff-wide visibility. The
  -- requester identity branches in ticket RLS policies provide own-ticket
  -- access; support.tickets.read remains a staff-only capability.
  IF NOT EXISTS (
    SELECT 1 FROM public.permissions WHERE code = 'support.tickets.read_own'
  ) OR EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name IN ('student', 'landlord', 'agent')
      AND p.code = 'support.tickets.read'
  ) OR (
    SELECT count(*)
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name IN ('student', 'landlord', 'agent')
      AND p.code = 'support.tickets.read_own'
  ) <> 3 OR (
    SELECT count(*)
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name IN ('support_admin', 'support_supervisor', 'super_admin', 'root_admin')
      AND p.code = 'support.tickets.read'
  ) <> 4 THEN
    RAISE EXCEPTION 'FAIL: requester and staff support ticket read permissions are not separated';
  END IF;

  SELECT qual INTO v_definition
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'support_tickets'
    AND policyname = 'support_tickets_select';
  IF v_definition IS NULL
     OR position('requester_id = self_profile_id()' IN v_definition) = 0
     OR position('support.tickets.read' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: support ticket RLS no longer separates requester ownership from staff-wide read';
  END IF;

  SELECT qual INTO v_definition
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'ticket_messages'
    AND policyname = 'ticket_messages_select';
  IF v_definition IS NULL
     OR position('ticket_messages.visibility = ''internal''' IN v_definition) = 0
     OR position('support.tickets.internal_notes' IN v_definition) = 0
     OR position('t.requester_id = self_profile_id()' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: ticket message RLS does not preserve requester/public vs staff/internal visibility';
  END IF;

  -- Security disposition is a write capability, distinct from feed read access.
  IF NOT EXISTS (
    SELECT 1 FROM public.permissions WHERE code = 'admin.security.disposition'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'risk_admin' AND p.code = 'admin.security.disposition'
  ) OR EXISTS (
    SELECT 1 FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name IN ('operations_admin', 'support_supervisor')
      AND p.code = 'admin.security.disposition'
  ) THEN
    RAISE EXCEPTION 'FAIL: security disposition permission boundary incorrect';
  END IF;

  v_definition := pg_get_functiondef('public.record_security_event_disposition(uuid,text,text)'::regprocedure);
  IF position('admin.security.disposition' IN v_definition) = 0
     OR position('Original security event not found' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: security disposition RPC lacks write permission or source-event validation';
  END IF;

  v_definition := pg_get_functiondef('public.submit_verification_case(uuid)'::regprocedure);
  IF position('public.is_account_active' IN v_definition) = 0
     OR position('FOR UPDATE' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: verification submission active-account/concurrency guards missing';
  END IF;

  v_definition := pg_get_functiondef('public.create_ticket(text,text,public.ticket_category,public.ticket_priority,text,uuid,uuid,uuid,uuid,uuid)'::regprocedure);
  IF position('public.has_role(v_actor, p_requester_role)' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: support ticket requester role is not validated';
  END IF;

  v_definition := pg_get_functiondef('public.request_payout(bigint,public.payout_party_type,text,text)'::regprocedure);
  IF position('length(p_bank_account_ref) > 200' IN v_definition) = 0
     OR position('length(p_notes) > 500' IN v_definition) = 0
     OR position('p_amount_kobo IS NULL' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: payout RPC input bounds missing';
  END IF;

  v_definition := pg_get_functiondef('public.revoke_admin_invitation(uuid,text,text,uuid)'::regprocedure);
  IF position('admin.roles.assign_root' IN v_definition) = 0
     OR position('v_inv.invited_role_name = ''root_admin''' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: root_admin invitation revocation is not separately authorized';
  END IF;

  v_definition := pg_get_functiondef('public.resubmit_verification_case(uuid)'::regprocedure);
  IF position('FOR UPDATE' IN v_definition) = 0
     OR position('public.verification_documents' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: verification resubmission lacks row lock/document requirement';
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

  -- Applicant verification uploads must be scoped to the exact case-id folder.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'verification_evidence_insert_applicant_or_officer'
      AND with_check LIKE '%verification_cases%'
      AND with_check LIKE '%foldername%'
      AND with_check LIKE '%verification.documents.request%'
  ) THEN
    RAISE EXCEPTION 'FAIL: verification evidence upload policy is not scoped to the owned case folder';
  END IF;

  -- Public review aggregate is intentionally narrow and runs with caller privileges.
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.get_public_review_aggregate(uuid)'::regprocedure)
     OR NOT has_function_privilege('anon', 'public.get_public_review_aggregate(uuid)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.get_public_review_aggregate(uuid)'::regprocedure, 'EXECUTE')
     OR NOT EXISTS (
       SELECT 1 FROM supabase_migrations.schema_migrations
       WHERE version = '20261209074214' AND name = 'public_review_aggregate_rpc'
     ) THEN
    RAISE EXCEPTION 'FAIL: public review aggregate is not invoker-only or migration is missing';
  END IF;

  RAISE NOTICE 'PASS: NetLodge database hardening assertions completed';
END;
$$;


-- Verify that the invoker readers operate under authenticated privileges and
-- RLS rather than relying on SECURITY DEFINER elevation.
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.role = 'authenticated';
DO $$
BEGIN
  IF public.get_active_config_value('booking.hold_duration_minutes') IS NULL THEN
    RAISE EXCEPTION 'FAIL: authenticated role cannot read active booking config';
  END IF;
  IF public.is_account_active(gen_random_uuid()) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL: unknown profile unexpectedly considered active';
  END IF;
  IF public.can_manage_property(NULL, NULL) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL: null property identity unexpectedly authorized';
  END IF;
END;
$$;
ROLLBACK;

-- Verification submission concurrency: one active case per person/entity or property.
DO $$
BEGIN
  IF to_regclass('public.verification_cases_one_active_per_person_idx') IS NULL THEN
    RAISE EXCEPTION 'Missing active verification case uniqueness index for people';
  END IF;
  IF to_regclass('public.verification_cases_one_active_per_property_idx') IS NULL THEN
    RAISE EXCEPTION 'Missing active verification case uniqueness index for properties';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.verification_cases
    WHERE status IN ('pending', 'under_review', 'resubmission_required')
    GROUP BY entity_type, entity_user_id, entity_property_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate active verification cases detected';
  END IF;
END $$;
