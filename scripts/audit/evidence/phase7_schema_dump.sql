-- NetLodge TEST schema dump (Phase 7 restore-readiness)
-- Generated via catalog queries (pg_dump unavailable in sandbox)
-- PostgreSQL 17.11

CREATE TYPE public.account_status AS ENUM ('pending_verification', 'active', 'suspended', 'deactivated', 'banned');
CREATE TYPE public.account_type AS ENUM ('asset', 'liability', 'revenue', 'expense', 'equity');
CREATE TYPE public.admin_action_category AS ENUM ('role_assignment', 'role_revocation', 'property_ownership_change', 'agent_delegation', 'agent_revocation', 'payout_approval', 'refund_approval', 'config_change', 'verification_decision', 'risk_action', 'invitation');
CREATE TYPE public.admin_approval_decision AS ENUM ('pending', 'approved', 'rejected', 'withdrawn');
CREATE TYPE public.admin_invitation_status AS ENUM ('pending', 'accepted', 'rejected', 'revoked', 'expired');
CREATE TYPE public.assignment_scope AS ENUM ('listing_agent', 'property_manager', 'full_authorized_manager');
CREATE TYPE public.assignment_status AS ENUM ('pending', 'approved', 'rejected', 'expired', 'revoked');
CREATE TYPE public.audit_event_type AS ENUM ('user.login', 'user.logout', 'user.profile_update', 'user.password_change', 'user.preferences_update', 'user.account_deletion_requested', 'role.assigned', 'role.revoked', 'account.suspended', 'account.reinstated', 'account.banned', 'verification.submitted', 'verification.approved', 'verification.rejected', 'property.created', 'property.updated', 'property.published', 'property.suspended', 'ownership.created', 'ownership.transferred', 'assignment.created', 'assignment.approved', 'assignment.revoked', 'payment.initiated', 'payment.confirmed', 'payment.failed', 'refund.requested', 'refund.approved', 'refund.processed', 'payout.requested', 'payout.approved', 'payout.processed', 'permission.granted', 'permission.revoked', 'booking.created', 'booking.cancelled', 'booking.checked_in', 'booking.checked_out', 'hold.created', 'hold.expired', 'payment.attempt_created', 'payment.initialized', 'payment.success', 'payment.late_success', 'payment.mismatch', 'finance.allocated', 'finance.payout_requested', 'finance.payout_approved', 'finance.payout_rejected', 'finance.payout_cancelled', 'finance.reconciliation_exception', 'message.sent', 'review.submitted', 'review.responded', 'review.reported', 'review.moderated', 'support.ticket.created', 'support.ticket.assigned', 'support.ticket.reassigned', 'support.ticket.responded', 'support.ticket.escalated', 'support.ticket.resolved', 'support.ticket.reopened', 'support.ticket.closed', 'support.ticket.note_added', 'risk.flag.created', 'risk.flag.investigated', 'risk.flag.escalated', 'risk.flag.resolved', 'risk.flag.dismissed', 'config.draft_created', 'config.submitted', 'config.approved', 'config.rejected', 'config.activated', 'config.retired');
CREATE TYPE public.audit_severity AS ENUM ('info', 'warning', 'critical');
CREATE TYPE public.booking_status AS ENUM ('draft', 'pending_payment', 'payment_processing', 'confirmed', 'checked_in', 'occupied', 'checked_out', 'completed', 'cancelled', 'expired');
CREATE TYPE public.booking_status_source AS ENUM ('student_api', 'landlord_api', 'agent_api', 'system', 'rpc');
CREATE TYPE public.cancellation_actor_type AS ENUM ('user', 'system');
CREATE TYPE public.config_category AS ENUM ('financial', 'booking', 'platform', 'notification', 'operational', 'feature_flag');
CREATE TYPE public.config_status AS ENUM ('draft', 'pending_approval', 'approved', 'active', 'retired', 'rejected');
CREATE TYPE public.config_value_type AS ENUM ('number', 'integer', 'string', 'boolean', 'json');
CREATE TYPE public.conversation_type AS ENUM ('student_landlord', 'student_agent');
CREATE TYPE public.ledger_entry_type AS ENUM ('payment_received', 'booking_allocation', 'service_fee_revenue', 'finding_fee_attribution', 'landlord_payable', 'referrer_payable', 'caution_fee_liability', 'legal_fee_allocation', 'payout_request', 'payout_approval', 'payout_rejection', 'payout_execution', 'reversal', 'adjustment', 'refund_liability');
CREATE TYPE public.media_deletion_status AS ENUM ('active', 'pending_deletion');
CREATE TYPE public.media_type AS ENUM ('image', 'video', 'panorama');
CREATE TYPE public.message_status AS ENUM ('sent', 'delivered', 'read');
CREATE TYPE public.outbox_status AS ENUM ('pending', 'processing', 'delivered', 'failed');
CREATE TYPE public.payment_status AS ENUM ('initialized', 'pending', 'processing', 'success', 'failed', 'abandoned', 'reversed');
CREATE TYPE public.payout_party_type AS ENUM ('landlord', 'referrer');
CREATE TYPE public.payout_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled', 'executed');
CREATE TYPE public.property_document_type AS ENUM ('ownership', 'management_authority', 'incorporation', 'tax_clearance', 'inspection_report', 'other');
CREATE TYPE public.property_status AS ENUM ('draft', 'pending_verification', 'verified', 'rejected', 'published', 'unpublished', 'archived', 'suspended');
CREATE TYPE public.property_type AS ENUM ('hostel_block', 'apartment_building', 'terrace_house', 'detached_house', 'self_contain_block', 'shared_house');
CREATE TYPE public.reconciliation_status AS ENUM ('ok', 'amount_mismatch', 'currency_mismatch', 'late_payment', 'unit_unavailable', 'duplicate_success', 'unknown_reference', 'provider_verification_failed');
CREATE TYPE public.referral_attribution_source AS ENUM ('registration_link', 'manual_attribution', 'admin_attribution');
CREATE TYPE public.referral_status AS ENUM ('pending', 'qualified', 'disqualified', 'locked');
CREATE TYPE public.rental_period AS ENUM ('annual', 'quarterly', 'semester', 'monthly');
CREATE TYPE public.retention_action AS ENUM ('archive', 'anonymize', 'delete');
CREATE TYPE public.retention_run_mode AS ENUM ('dry_run', 'execute');
CREATE TYPE public.retention_run_status AS ENUM ('pending', 'running', 'completed', 'failed', 'blocked');
CREATE TYPE public.review_report_status AS ENUM ('pending', 'reviewed', 'dismissed', 'actioned');
CREATE TYPE public.review_status AS ENUM ('draft', 'published', 'hidden', 'removed');
CREATE TYPE public.risk_flag_category AS ENUM ('payment_failure', 'duplicate_payment', 'amount_mismatch', 'booking_anomaly', 'payout_anomaly', 'verification_failure', 'reconciliation_anomaly', 'support_complaint', 'unusual_activity', 'other');
CREATE TYPE public.risk_flag_status AS ENUM ('open', 'investigating', 'escalated', 'resolved', 'dismissed');
CREATE TYPE public.risk_note_visibility AS ENUM ('public', 'internal');
CREATE TYPE public.risk_severity AS ENUM ('low', 'medium', 'high', 'critical');
CREATE TYPE public.role_assignment_status AS ENUM ('pending', 'active', 'revoked');
CREATE TYPE public.security_event_category AS ENUM ('unauthorized_rpc', 'rls_denial', 'cross_user_access', 'cross_property_access', 'privilege_escalation', 'invalid_admin_approval', 'payment_callback_replay', 'duplicate_financial_transaction', 'repeated_verification_failure', 'unauthorized_document_access', 'sensitive_record_modification', 'suspicious_authentication', 'other');
CREATE TYPE public.security_event_outcome AS ENUM ('blocked', 'allowed', 'system', 'investigating');
CREATE TYPE public.ticket_category AS ENUM ('account_access', 'property_listing', 'booking_reservation', 'payment_enquiry', 'refund_enquiry', 'verification', 'safety_urgent', 'technical_issue', 'general_enquiry');
CREATE TYPE public.ticket_message_visibility AS ENUM ('public', 'internal');
CREATE TYPE public.ticket_priority AS ENUM ('low', 'normal', 'high', 'urgent');
CREATE TYPE public.ticket_status AS ENUM ('open', 'assigned', 'in_progress', 'waiting_for_user', 'escalated', 'resolved', 'closed', 'reopened');
CREATE TYPE public.unit_status AS ENUM ('available', 'held', 'occupied', 'maintenance', 'off_market');
CREATE TYPE public.unit_type AS ENUM ('single_room', 'self_contain', 'shared_room', 'bed_space', 'apartment', 'studio');
CREATE TYPE public.university_type AS ENUM ('federal', 'state', 'private');
CREATE TYPE public.verification_decision AS ENUM ('approved', 'rejected', 'resubmission_required', 'additional_documents_required');
CREATE TYPE public.verification_entity_type AS ENUM ('student', 'landlord', 'agent', 'property');
CREATE TYPE public.verification_evidence_type AS ENUM ('identity', 'address', 'ownership', 'management_authority', 'incorporation', 'tax_clearance', 'inspection_report', 'student_id');
CREATE TYPE public.verification_status AS ENUM ('not_submitted', 'pending', 'under_review', 'approved', 'rejected', 'resubmission_required', 'expired');
CREATE TABLE public.admin_action_approvals (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  category public.admin_action_category NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  requester_user_id uuid NOT NULL,
  requested_at timestamp with time zone DEFAULT now() NOT NULL,
  request_reason text NOT NULL,
  request_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
  approver_user_id uuid,
  decided_at timestamp with time zone,
  decision public.admin_approval_decision DEFAULT 'pending'::admin_approval_decision NOT NULL,
  decision_reason text,
  correlation_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK (((btrim(request_reason) <> ''::text) AND (length(request_reason) <= 2000)))
,  CONSTRAINT CHECK ((resource_type = ANY (ARRAY['user_role'::text, 'property_ownership'::text, 'property_agent_assignment'::text, 'payout_request'::text, 'refund'::text, 'platform_config'::text, 'verification_case'::text, 'risk_flag'::text, 'admin_invitation'::text])))
,  CONSTRAINT CHECK ((((decision = 'pending'::admin_approval_decision) AND (approver_user_id IS NULL) AND (decided_at IS NULL)) OR ((decision = ANY (ARRAY['approved'::admin_approval_decision, 'rejected'::admin_approval_decision])) AND (approver_user_id IS NOT NULL) AND (decided_at IS NOT NULL))))
,  CONSTRAINT CHECK (((approver_user_id IS NULL) OR (approver_user_id <> requester_user_id)))
,  CONSTRAINT CHECK (((decision <> 'rejected'::admin_approval_decision) OR ((decision_reason IS NOT NULL) AND (btrim(decision_reason) <> ''::text))))
,  CONSTRAINT FOREIGN KEY (requester_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (approver_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.admin_invitations (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  invited_by uuid NOT NULL,
  invited_at timestamp with time zone DEFAULT now() NOT NULL,
  invited_role_name text NOT NULL,
  invitee_email public.citext NOT NULL,
  invitee_profile_id uuid,
  status public.admin_invitation_status DEFAULT 'pending'::admin_invitation_status NOT NULL,
  expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval) NOT NULL,
  accepted_at timestamp with time zone,
  accepted_by uuid,
  rejected_at timestamp with time zone,
  rejected_by uuid,
  revoked_at timestamp with time zone,
  revoked_by uuid,
  invitation_reason text NOT NULL,
  decision_reason text,
  correlation_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((invitee_email ~ '^[^@]+@[^@]+\.[^@]+$'::citext))
,  CONSTRAINT CHECK ((btrim(invited_role_name) <> ''::text))
,  CONSTRAINT CHECK ((((status = 'pending'::admin_invitation_status) AND (accepted_at IS NULL) AND (accepted_by IS NULL) AND (rejected_at IS NULL) AND (rejected_by IS NULL) AND (revoked_at IS NULL) AND (revoked_by IS NULL)) OR ((status = 'accepted'::admin_invitation_status) AND (accepted_at IS NOT NULL) AND (accepted_by IS NOT NULL) AND (rejected_at IS NULL) AND (rejected_by IS NULL)) OR ((status = 'rejected'::admin_invitation_status) AND (rejected_at IS NOT NULL) AND (rejected_by IS NOT NULL) AND (accepted_at IS NULL) AND (accepted_by IS NULL)) OR ((status = 'revoked'::admin_invitation_status) AND (revoked_at IS NOT NULL) AND (revoked_by IS NOT NULL) AND (accepted_at IS NULL) AND (rejected_at IS NULL)) OR ((status = 'expired'::admin_invitation_status) AND (accepted_at IS NULL) AND (rejected_at IS NULL) AND (revoked_at IS NULL))))
,  CONSTRAINT CHECK (((btrim(invitation_reason) <> ''::text) AND (length(invitation_reason) <= 2000)))
,  CONSTRAINT FOREIGN KEY (accepted_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (revoked_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (rejected_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (invitee_profile_id) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (invited_by) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.agent_profiles (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  professional_title text,
  agency_name text,
  verification_status public.verification_status DEFAULT 'not_submitted'::verification_status NOT NULL,
  verified_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (user_id)
);

CREATE TABLE public.audit_logs (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  actor_user_id uuid,
  action text NOT NULL,
  resource_type text,
  resource_id uuid,
  previous_value jsonb,
  new_value jsonb,
  severity public.audit_severity DEFAULT 'info'::audit_severity NOT NULL,
  ip_address inet,
  user_agent text,
  correlation_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (actor_user_id) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.bank_accounts (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  account_name text NOT NULL,
  account_number text NOT NULL,
  bank_code text NOT NULL,
  bank_name text NOT NULL,
  is_verified boolean DEFAULT false NOT NULL,
  verification_reference text,
  is_default boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((account_number ~ '^[0-9]{10}$'::text))
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (user_id, account_number, bank_code)
);

CREATE TABLE public.booking_cancellations (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  cancelled_by uuid NOT NULL,
  reason text NOT NULL,
  cancelled_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (cancelled_by) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (booking_id)
);

CREATE TABLE public.booking_checkins (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  checked_in_by uuid NOT NULL,
  checked_in_at timestamp with time zone DEFAULT now() NOT NULL,
  notes text
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (checked_in_by) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (booking_id)
);

CREATE TABLE public.booking_checkouts (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  checked_out_by uuid NOT NULL,
  checked_out_at timestamp with time zone DEFAULT now() NOT NULL,
  notes text
,  CONSTRAINT FOREIGN KEY (checked_out_by) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (booking_id)
);

CREATE TABLE public.booking_cost_breakdowns (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  rent_kobo bigint NOT NULL,
  service_fee_kobo bigint NOT NULL,
  finding_fee_kobo bigint NOT NULL,
  legal_fee_kobo bigint NOT NULL,
  caution_fee_kobo bigint NOT NULL,
  total_kobo bigint NOT NULL,
  currency text DEFAULT 'NGN'::text NOT NULL,
  rental_period public.rental_period NOT NULL,
  service_fee_rate_pct numeric NOT NULL,
  finding_fee_rate_pct numeric NOT NULL,
  referrer_user_id uuid,
  fee_rule_version text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK (((rent_kobo >= 0) AND (service_fee_kobo >= 0) AND (finding_fee_kobo >= 0) AND (legal_fee_kobo >= 0) AND (caution_fee_kobo >= 0) AND (total_kobo >= 0)))
,  CONSTRAINT CHECK ((currency = 'NGN'::text))
,  CONSTRAINT CHECK ((total_kobo = ((((rent_kobo + service_fee_kobo) + finding_fee_kobo) + legal_fee_kobo) + caution_fee_kobo)))
,  CONSTRAINT FOREIGN KEY (referrer_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (booking_id)
);

CREATE TABLE public.booking_financial_allocations (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  payment_attempt_id uuid NOT NULL,
  transaction_id uuid NOT NULL,
  rent_kobo bigint NOT NULL,
  service_fee_kobo bigint NOT NULL,
  finding_fee_kobo bigint NOT NULL,
  legal_fee_kobo bigint NOT NULL,
  caution_fee_kobo bigint NOT NULL,
  total_kobo bigint NOT NULL,
  referrer_user_id uuid,
  referrer_attributed boolean DEFAULT false NOT NULL,
  allocation_snapshot jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  currency text DEFAULT 'NGN'::text NOT NULL
,  CONSTRAINT CHECK (((rent_kobo >= 0) AND (service_fee_kobo >= 0) AND (finding_fee_kobo >= 0) AND (legal_fee_kobo >= 0) AND (caution_fee_kobo >= 0) AND (total_kobo >= 0)))
,  CONSTRAINT CHECK ((currency = 'NGN'::text))
,  CONSTRAINT CHECK ((total_kobo = ((((rent_kobo + service_fee_kobo) + finding_fee_kobo) + legal_fee_kobo) + caution_fee_kobo)))
,  CONSTRAINT FOREIGN KEY (payment_attempt_id) REFERENCES payment_attempts(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (referrer_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (booking_id)
);

CREATE TABLE public.booking_idempotency_keys (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  key text NOT NULL,
  user_id uuid NOT NULL,
  operation text NOT NULL,
  booking_id uuid,
  request_hash text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (user_id, key, operation)
);

CREATE TABLE public.booking_items (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  property_id uuid NOT NULL,
  unit_id uuid NOT NULL,
  unit_name_snapshot text NOT NULL,
  unit_type_snapshot text NOT NULL,
  rent_kobo_snapshot bigint NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  check_in_date_snapshot date,
  check_out_date_snapshot date,
  status_snapshot public.booking_status
,  CONSTRAINT FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (booking_id)
,  CONSTRAINT EXCLUDE USING gist (unit_id WITH =, daterange(check_in_date_snapshot, check_out_date_snapshot, '[)'::text) WITH &&) WHERE ((status_snapshot = ANY (ARRAY['draft'::booking_status, 'pending_payment'::booking_status, 'payment_processing'::booking_status, 'confirmed'::booking_status, 'checked_in'::booking_status, 'occupied'::booking_status])))
);

CREATE TABLE public.booking_status_history (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  previous_status public.booking_status,
  new_status public.booking_status NOT NULL,
  changed_by uuid,
  reason text,
  source public.booking_status_source NOT NULL,
  changed_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (changed_by) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.bookings (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  reference text NOT NULL,
  student_id uuid NOT NULL,
  property_id uuid NOT NULL,
  status public.booking_status DEFAULT 'pending_payment'::booking_status NOT NULL,
  check_in_date date NOT NULL,
  check_out_date date NOT NULL,
  rental_period public.rental_period DEFAULT 'annual'::rental_period NOT NULL,
  hold_expires_at timestamp with time zone,
  cancellation_reason text,
  cancelled_at timestamp with time zone,
  cancelled_by uuid,
  notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  cancelled_by_type public.cancellation_actor_type
,  CONSTRAINT CHECK (((hold_expires_at IS NULL) OR ((hold_expires_at IS NOT NULL) AND (created_at IS NOT NULL) AND (hold_expires_at > created_at))))
,  CONSTRAINT CHECK ((check_in_date < check_out_date))
,  CONSTRAINT CHECK ((((hold_expires_at IS NOT NULL) AND (status = ANY (ARRAY['pending_payment'::booking_status, 'payment_processing'::booking_status]))) OR (hold_expires_at IS NULL)))
,  CONSTRAINT CHECK ((((cancelled_at IS NULL) AND (cancelled_by IS NULL) AND (cancellation_reason IS NULL) AND (cancelled_by_type IS NULL) AND (status <> 'cancelled'::booking_status)) OR ((cancelled_at IS NOT NULL) AND (cancelled_by IS NOT NULL) AND (cancelled_by_type = 'user'::cancellation_actor_type) AND (cancellation_reason IS NOT NULL) AND (status = 'cancelled'::booking_status)) OR ((cancelled_at IS NOT NULL) AND (cancelled_by IS NULL) AND (cancelled_by_type = 'system'::cancellation_actor_type) AND (cancellation_reason IS NOT NULL) AND (status = 'cancelled'::booking_status))))
,  CONSTRAINT FOREIGN KEY (cancelled_by) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (student_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (reference)
);

CREATE TABLE public.campuses (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  university_id uuid NOT NULL,
  name text NOT NULL,
  city_id uuid
,  CONSTRAINT FOREIGN KEY (university_id) REFERENCES universities(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (university_id, name)
);

CREATE TABLE public.cities (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  state_id uuid NOT NULL,
  lga_id uuid,
  name text NOT NULL
,  CONSTRAINT FOREIGN KEY (lga_id) REFERENCES lgas(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (state_id) REFERENCES states(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (state_id, name)
);

CREATE TABLE public.conversation_read_state (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  last_read_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE public.conversations (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  type public.conversation_type NOT NULL,
  property_id uuid NOT NULL,
  booking_id uuid,
  student_id uuid NOT NULL,
  landlord_id uuid,
  agent_id uuid,
  subject text DEFAULT 'Property inquiry'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (student_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (agent_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (landlord_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.favourites (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  property_id uuid NOT NULL,
  unit_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (user_id, property_id, unit_id)
);

CREATE TABLE public.financial_accounts (
  code text NOT NULL,
  name text NOT NULL,
  type public.account_type NOT NULL,
  description text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT PRIMARY KEY (code)
);

CREATE TABLE public.financial_ledger_entries (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  transaction_id uuid NOT NULL,
  entry_type public.ledger_entry_type NOT NULL,
  source_type text NOT NULL,
  source_id uuid,
  booking_id uuid,
  payment_attempt_id uuid,
  account_code text NOT NULL,
  debit_kobo bigint DEFAULT 0 NOT NULL,
  credit_kobo bigint DEFAULT 0 NOT NULL,
  currency text DEFAULT 'NGN'::text NOT NULL,
  description text,
  effective_at timestamp with time zone DEFAULT now() NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  actor_user_id uuid,
  idempotency_key text,
  reversal_of_id uuid
,  CONSTRAINT CHECK ((currency = 'NGN'::text))
,  CONSTRAINT CHECK ((credit_kobo >= 0))
,  CONSTRAINT CHECK (((debit_kobo >= 0) AND (credit_kobo >= 0)))
,  CONSTRAINT CHECK ((currency = 'NGN'::text))
,  CONSTRAINT CHECK ((((debit_kobo > 0) AND (credit_kobo = 0)) OR ((debit_kobo = 0) AND (credit_kobo > 0))))
,  CONSTRAINT CHECK ((debit_kobo >= 0))
,  CONSTRAINT FOREIGN KEY (account_code) REFERENCES financial_accounts(code)
,  CONSTRAINT FOREIGN KEY (reversal_of_id) REFERENCES financial_ledger_entries(id)
,  CONSTRAINT FOREIGN KEY (payment_attempt_id) REFERENCES payment_attempts(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (actor_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.landlord_profiles (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  company_name text,
  verification_status public.verification_status DEFAULT 'not_submitted'::verification_status NOT NULL,
  verified_at timestamp with time zone,
  payouts_enabled boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (user_id)
);

CREATE TABLE public.lgas (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  state_id uuid NOT NULL,
  name text NOT NULL
,  CONSTRAINT FOREIGN KEY (state_id) REFERENCES states(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (state_id, name)
);

CREATE TABLE public.message_attachments (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  message_id uuid NOT NULL,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  content_type text NOT NULL,
  file_size bigint NOT NULL,
  uploaded_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (uploaded_by) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.message_reports (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  message_id uuid NOT NULL,
  reporter_id uuid NOT NULL,
  reason text NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK (((length(reason) >= 10) AND (length(reason) <= 1000)))
,  CONSTRAINT CHECK ((status = ANY (ARRAY['pending'::text, 'reviewed'::text, 'dismissed'::text, 'actioned'::text])))
,  CONSTRAINT FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (reporter_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (reviewed_by) REFERENCES profiles(id)
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (message_id, reporter_id)
);

CREATE TABLE public.messages (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  conversation_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  body text NOT NULL,
  status public.message_status DEFAULT 'sent'::message_status NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.neighbourhoods (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  city_id uuid NOT NULL,
  name text NOT NULL
,  CONSTRAINT FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (city_id, name)
);

CREATE TABLE public.notification_outbox (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  event_type text NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  payload jsonb NOT NULL,
  status public.outbox_status DEFAULT 'pending'::outbox_status NOT NULL,
  attempts integer DEFAULT 0 NOT NULL,
  last_attempt_at timestamp with time zone,
  delivered_at timestamp with time zone,
  error_message text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  processing_lease_expires_at timestamp with time zone,
  next_retry_at timestamp with time zone
,  CONSTRAINT FOREIGN KEY (recipient_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.notification_preferences (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  email_enabled boolean DEFAULT true NOT NULL,
  sms_enabled boolean DEFAULT true NOT NULL,
  push_enabled boolean DEFAULT true NOT NULL,
  prefs jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (user_id)
);

CREATE TABLE public.notification_templates (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  code text NOT NULL,
  channel text NOT NULL,
  subject text,
  body_template text NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((channel = ANY (ARRAY['email'::text, 'sms'::text, 'in_app'::text])))
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (code, channel)
);

CREATE TABLE public.notifications (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  type text NOT NULL,
  title text,
  body text,
  data jsonb DEFAULT '{}'::jsonb,
  read_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.payment_attempts (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  student_id uuid NOT NULL,
  reference text NOT NULL,
  amount_kobo bigint NOT NULL,
  currency text DEFAULT 'NGN'::text NOT NULL,
  status public.payment_status DEFAULT 'initialized'::payment_status NOT NULL,
  paystack_authorization_url text,
  paystack_access_code text,
  provider_response jsonb,
  provider_verified_at timestamp with time zone,
  failure_reason text,
  reconciliation_status public.reconciliation_status DEFAULT 'ok'::reconciliation_status NOT NULL,
  reconciliation_notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  provider_tx_ref text
,  CONSTRAINT CHECK ((currency = 'NGN'::text))
,  CONSTRAINT CHECK ((amount_kobo >= 0))
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (student_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (reference)
);

CREATE TABLE public.payment_methods (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  provider text DEFAULT 'paystack'::text NOT NULL,
  provider_token text NOT NULL,
  card_type text,
  last4 text,
  expiry_month integer,
  expiry_year integer,
  is_default boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK (((expiry_month IS NULL) OR ((expiry_month >= 1) AND (expiry_month <= 12))))
,  CONSTRAINT CHECK (((expiry_year IS NULL) OR (expiry_year >= 2024)))
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (user_id, provider_token)
);

CREATE TABLE public.payout_requests (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  request_user_id uuid NOT NULL,
  party_type public.payout_party_type NOT NULL,
  amount_kobo bigint NOT NULL,
  currency text DEFAULT 'NGN'::text NOT NULL,
  status public.payout_status DEFAULT 'pending'::payout_status NOT NULL,
  requested_at timestamp with time zone DEFAULT now() NOT NULL,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  rejection_reason text,
  cancellation_reason text,
  ledger_transaction_id uuid,
  bank_account_ref text,
  notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((((status = 'pending'::payout_status) AND (reviewed_by IS NULL) AND (reviewed_at IS NULL)) OR ((status = ANY (ARRAY['approved'::payout_status, 'rejected'::payout_status])) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL)) OR (status = 'cancelled'::payout_status)))
,  CONSTRAINT CHECK ((currency = 'NGN'::text))
,  CONSTRAINT CHECK ((((status = 'rejected'::payout_status) AND (rejection_reason IS NOT NULL)) OR (status <> 'rejected'::payout_status)))
,  CONSTRAINT CHECK ((currency = 'NGN'::text))
,  CONSTRAINT CHECK ((amount_kobo > 0))
,  CONSTRAINT FOREIGN KEY (reviewed_by) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (request_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.permissions (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  code text NOT NULL,
  description text,
  category text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (code)
);

CREATE TABLE public.platform_config_definitions (
  key text NOT NULL,
  category public.config_category NOT NULL,
  value_type public.config_value_type NOT NULL,
  description text NOT NULL,
  default_value jsonb NOT NULL,
  validation_rules jsonb DEFAULT '{}'::jsonb NOT NULL,
  requires_approval boolean DEFAULT false NOT NULL,
  requires_effective_date boolean DEFAULT false NOT NULL,
  can_edit_in_production boolean DEFAULT true NOT NULL,
  unit text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT PRIMARY KEY (key)
);

CREATE TABLE public.platform_config_versions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  config_key text NOT NULL,
  version_number integer NOT NULL,
  value jsonb NOT NULL,
  status public.config_status DEFAULT 'draft'::config_status NOT NULL,
  effective_from timestamp with time zone DEFAULT now() NOT NULL,
  effective_to timestamp with time zone,
  change_reason text NOT NULL,
  created_by uuid NOT NULL,
  submitted_at timestamp with time zone,
  approved_by uuid,
  approved_at timestamp with time zone,
  rejected_by uuid,
  rejected_at timestamp with time zone,
  rejection_reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (approved_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (rejected_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (created_by) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (config_key) REFERENCES platform_config_definitions(key) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (config_key, version_number)
);

CREATE TABLE public.profiles (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  auth_user_id uuid NOT NULL,
  first_name text,
  last_name text,
  email public.citext NOT NULL,
  phone text,
  avatar_url text,
  account_status public.account_status DEFAULT 'pending_verification'::account_status NOT NULL,
  email_verified_at timestamp with time zone,
  phone_verified_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (auth_user_id)
,  CONSTRAINT UNIQUE (email)
);

CREATE TABLE public.properties (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  name text NOT NULL,
  description text,
  property_type public.property_type NOT NULL,
  status public.property_status DEFAULT 'draft'::property_status NOT NULL,
  university_id uuid,
  neighbourhood_id uuid,
  city_id uuid,
  state_id uuid,
  address text,
  lat numeric,
  lng numeric,
  house_rules text,
  contact_phone text,
  published_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  slug text,
  verification_status text
,  CONSTRAINT FOREIGN KEY (university_id) REFERENCES universities(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (state_id) REFERENCES states(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (neighbourhood_id) REFERENCES neighbourhoods(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.property_agent_assignments (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  property_id uuid NOT NULL,
  landlord_user_id uuid NOT NULL,
  agent_user_id uuid NOT NULL,
  scope public.assignment_scope DEFAULT 'listing_agent'::assignment_scope NOT NULL,
  status public.assignment_status DEFAULT 'pending'::assignment_status NOT NULL,
  approved_by uuid,
  approved_at timestamp with time zone,
  starts_at date DEFAULT CURRENT_DATE NOT NULL,
  expires_at date,
  revoked_at timestamp with time zone,
  revoked_by uuid,
  rejection_reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((agent_user_id <> landlord_user_id))
,  CONSTRAINT FOREIGN KEY (approved_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (landlord_user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (agent_user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (revoked_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.property_documents (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  property_id uuid NOT NULL,
  document_type public.property_document_type NOT NULL,
  storage_path text NOT NULL,
  uploaded_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (uploaded_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.property_facilities (
  property_id uuid NOT NULL,
  facility text NOT NULL
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (property_id, facility)
);

CREATE TABLE public.property_images (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  property_id uuid NOT NULL,
  media_type public.media_type DEFAULT 'image'::media_type NOT NULL,
  storage_path text,
  is_cover boolean DEFAULT false NOT NULL,
  display_order integer DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  cloudinary_public_id text,
  cloudinary_asset_id text,
  format text,
  width integer,
  height integer,
  bytes bigint,
  uploaded_by uuid,
  deletion_status public.media_deletion_status DEFAULT 'active'::media_deletion_status NOT NULL
,  CONSTRAINT CHECK (((storage_path IS NOT NULL) OR (cloudinary_public_id IS NOT NULL)))
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (uploaded_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.property_ownership_transfers (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  property_id uuid NOT NULL,
  from_user_id uuid NOT NULL,
  to_user_id uuid NOT NULL,
  ownership_share numeric NOT NULL,
  was_primary boolean NOT NULL,
  reason text,
  initiated_by uuid NOT NULL,
  transferred_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK (((ownership_share > (0)::numeric) AND (ownership_share <= (100)::numeric)))
,  CONSTRAINT CHECK ((from_user_id <> to_user_id))
,  CONSTRAINT FOREIGN KEY (to_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (from_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (initiated_by) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.property_ownerships (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  property_id uuid NOT NULL,
  landlord_user_id uuid NOT NULL,
  ownership_share numeric DEFAULT 100.00 NOT NULL,
  is_primary_owner boolean DEFAULT true NOT NULL,
  assigned_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK (((ownership_share > (0)::numeric) AND (ownership_share <= (100)::numeric)))
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (landlord_user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (property_id, landlord_user_id)
);

CREATE TABLE public.referral_attribution_snapshots (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  referrer_user_id uuid,
  referral_id uuid,
  attributed boolean DEFAULT false NOT NULL,
  attribution_reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (referrer_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (booking_id)
);

CREATE TABLE public.referral_codes (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  code text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (code)
,  CONSTRAINT UNIQUE (user_id)
);

CREATE TABLE public.referrals (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  referrer_user_id uuid NOT NULL,
  referred_user_id uuid NOT NULL,
  referral_code_id uuid NOT NULL,
  attribution_source public.referral_attribution_source DEFAULT 'registration_link'::referral_attribution_source NOT NULL,
  attributed_at timestamp with time zone DEFAULT now() NOT NULL,
  status public.referral_status DEFAULT 'pending'::referral_status NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((referrer_user_id <> referred_user_id))
,  CONSTRAINT FOREIGN KEY (referrer_user_id) REFERENCES profiles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (referral_code_id) REFERENCES referral_codes(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (referred_user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (referred_user_id)
);

CREATE TABLE public.refunds (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  booking_id uuid NOT NULL,
  amount_kobo bigint NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  reason text NOT NULL,
  requested_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  processed_at timestamp with time zone,
  approved_by uuid,
  approved_at timestamp with time zone,
  decision_reason text,
  rejected_by uuid,
  rejected_at timestamp with time zone,
  rejection_reason text,
  currency text DEFAULT 'NGN'::text NOT NULL
,  CONSTRAINT CHECK ((amount_kobo > 0))
,  CONSTRAINT CHECK ((NOT ((approved_by IS NOT NULL) AND (rejected_by IS NOT NULL))))
,  CONSTRAINT CHECK ((currency = 'NGN'::text))
,  CONSTRAINT CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'processed'::text])))
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (requested_by) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (approved_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (rejected_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.retention_policies (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  data_category text NOT NULL,
  target_table text NOT NULL,
  retention_period_days integer,
  action public.retention_action DEFAULT 'archive'::retention_action NOT NULL,
  eligibility_predicate text,
  approved_by uuid,
  approved_at timestamp with time zone,
  approval_reference text,
  description text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (approved_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (data_category)
);

CREATE TABLE public.retention_runs (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  policy_id uuid NOT NULL,
  mode public.retention_run_mode NOT NULL,
  status public.retention_run_status DEFAULT 'pending'::retention_run_status NOT NULL,
  started_at timestamp with time zone DEFAULT now() NOT NULL,
  completed_at timestamp with time zone,
  initiated_by uuid,
  records_examined integer DEFAULT 0 NOT NULL,
  records_affected integer DEFAULT 0 NOT NULL,
  error_message text,
  detail jsonb DEFAULT '{}'::jsonb NOT NULL
,  CONSTRAINT CHECK ((((status = ANY (ARRAY['completed'::retention_run_status, 'failed'::retention_run_status, 'blocked'::retention_run_status])) AND (completed_at IS NOT NULL)) OR ((status = ANY (ARRAY['pending'::retention_run_status, 'running'::retention_run_status])) AND (completed_at IS NULL))))
,  CONSTRAINT FOREIGN KEY (initiated_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (policy_id) REFERENCES retention_policies(id) ON DELETE RESTRICT
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.review_images (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  review_id uuid NOT NULL,
  storage_path text NOT NULL,
  cloudinary_public_id text,
  display_order integer DEFAULT 0 NOT NULL,
  uploaded_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (uploaded_by) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (review_id) REFERENCES reviews(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.review_reports (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  review_id uuid NOT NULL,
  reporter_id uuid NOT NULL,
  reason text NOT NULL,
  status public.review_report_status DEFAULT 'pending'::review_report_status NOT NULL,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  resolution_note text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (review_id) REFERENCES reviews(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (reporter_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (reviewed_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.review_responses (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  review_id uuid NOT NULL,
  responder_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (responder_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (review_id) REFERENCES reviews(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (review_id)
);

CREATE TABLE public.reviews (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  property_id uuid NOT NULL,
  booking_id uuid NOT NULL,
  student_id uuid NOT NULL,
  rating integer NOT NULL,
  title text,
  body text,
  status public.review_status DEFAULT 'published'::review_status NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK (((rating >= 1) AND (rating <= 5)))
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (student_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (booking_id)
);

CREATE TABLE public.risk_flags (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  reference text NOT NULL,
  category public.risk_flag_category NOT NULL,
  severity public.risk_severity DEFAULT 'medium'::risk_severity NOT NULL,
  status public.risk_flag_status DEFAULT 'open'::risk_flag_status NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  subject_type text NOT NULL,
  subject_id uuid,
  raised_by uuid NOT NULL,
  raised_at timestamp with time zone DEFAULT now() NOT NULL,
  assigned_to uuid,
  resolution_note text,
  resolved_by uuid,
  resolved_at timestamp with time zone,
  evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((subject_type = ANY (ARRAY['booking'::text, 'payment'::text, 'payout'::text, 'user'::text, 'property'::text, 'support_ticket'::text])))
,  CONSTRAINT FOREIGN KEY (assigned_to) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (resolved_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (raised_by) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (reference)
);

CREATE TABLE public.risk_notes (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  flag_id uuid NOT NULL,
  author_id uuid NOT NULL,
  body text NOT NULL,
  visibility public.risk_note_visibility DEFAULT 'public'::risk_note_visibility NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (author_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (flag_id) REFERENCES risk_flags(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.risk_status_history (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  flag_id uuid NOT NULL,
  from_status public.risk_flag_status,
  to_status public.risk_flag_status NOT NULL,
  changed_by uuid NOT NULL,
  reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (changed_by) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (flag_id) REFERENCES risk_flags(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.role_permissions (
  role_id uuid NOT NULL,
  permission_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE public.roles (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  name text NOT NULL,
  display_name text NOT NULL,
  description text,
  is_administrative boolean DEFAULT false NOT NULL,
  is_assignable_via_api boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (name)
);

CREATE TABLE public.security_events (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  category public.security_event_category NOT NULL,
  outcome public.security_event_outcome DEFAULT 'blocked'::security_event_outcome NOT NULL,
  severity public.audit_severity DEFAULT 'warning'::audit_severity NOT NULL,
  description text NOT NULL,
  actor_user_id uuid,
  actor_type text,
  resource_type text,
  resource_id uuid,
  ip_address inet,
  user_agent text,
  correlation_id uuid,
  disposition text,
  disposition_by uuid,
  disposition_at timestamp with time zone,
  disposition_note text,
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (disposition_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (actor_user_id) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.states (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  name text NOT NULL,
  code text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (code)
,  CONSTRAINT UNIQUE (name)
);

CREATE TABLE public.student_profiles (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  university_id uuid,
  matric_number text,
  department text,
  faculty text,
  level text,
  verification_status public.verification_status DEFAULT 'not_submitted'::verification_status NOT NULL,
  verified_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  date_of_birth date
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (university_id) REFERENCES universities(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (user_id)
);

CREATE TABLE public.support_tickets (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  reference text NOT NULL,
  subject text NOT NULL,
  description text NOT NULL,
  category public.ticket_category NOT NULL,
  priority public.ticket_priority DEFAULT 'normal'::ticket_priority NOT NULL,
  status public.ticket_status DEFAULT 'open'::ticket_status NOT NULL,
  requester_id uuid NOT NULL,
  requester_role text NOT NULL,
  assigned_to uuid,
  escalated_by uuid,
  booking_id uuid,
  payment_attempt_id uuid,
  property_id uuid,
  review_id uuid,
  verification_case_id uuid,
  first_response_at timestamp with time zone,
  resolved_at timestamp with time zone,
  closed_at timestamp with time zone,
  sla_due_at timestamp with time zone,
  resolution_note text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((requester_role = ANY (ARRAY['student'::text, 'landlord'::text, 'agent'::text])))
,  CONSTRAINT FOREIGN KEY (payment_attempt_id) REFERENCES payment_attempts(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (verification_case_id) REFERENCES verification_cases(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (review_id) REFERENCES reviews(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (requester_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (assigned_to) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (escalated_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (reference)
);

CREATE TABLE public.ticket_assignments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  ticket_id uuid NOT NULL,
  assigned_by uuid NOT NULL,
  assigned_to uuid,
  reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (assigned_to) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (assigned_by) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.ticket_attachments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  ticket_id uuid NOT NULL,
  uploaded_by uuid NOT NULL,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK (((size_bytes > 0) AND (size_bytes <= 10485760)))
,  CONSTRAINT FOREIGN KEY (uploaded_by) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.ticket_messages (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  ticket_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  body text NOT NULL,
  visibility public.ticket_message_visibility DEFAULT 'public'::ticket_message_visibility NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.ticket_status_history (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  ticket_id uuid NOT NULL,
  from_status public.ticket_status,
  to_status public.ticket_status NOT NULL,
  changed_by uuid NOT NULL,
  reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (changed_by) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.unit_facilities (
  unit_id uuid NOT NULL,
  facility text NOT NULL
,  CONSTRAINT FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (unit_id, facility)
);

CREATE TABLE public.unit_images (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  unit_id uuid NOT NULL,
  media_type public.media_type DEFAULT 'image'::media_type NOT NULL,
  storage_path text,
  is_cover boolean DEFAULT false NOT NULL,
  display_order integer DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  cloudinary_public_id text,
  cloudinary_asset_id text,
  format text,
  width integer,
  height integer,
  bytes bigint,
  uploaded_by uuid,
  deletion_status public.media_deletion_status DEFAULT 'active'::media_deletion_status NOT NULL
,  CONSTRAINT CHECK (((storage_path IS NOT NULL) OR (cloudinary_public_id IS NOT NULL)))
,  CONSTRAINT FOREIGN KEY (uploaded_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.units (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  property_id uuid NOT NULL,
  name text NOT NULL,
  unit_type public.unit_type NOT NULL,
  status public.unit_status DEFAULT 'available'::unit_status NOT NULL,
  capacity integer DEFAULT 1 NOT NULL,
  rent_kobo bigint NOT NULL,
  caution_fee_kobo bigint DEFAULT 0 NOT NULL,
  legal_fee_kobo bigint DEFAULT 0 NOT NULL,
  available_from date,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  deleted_at timestamp with time zone
,  CONSTRAINT CHECK (((deleted_at IS NULL) OR ((deleted_at IS NOT NULL) AND (status = 'maintenance'::unit_status))))
,  CONSTRAINT CHECK ((rent_kobo >= 0))
,  CONSTRAINT CHECK ((capacity >= 1))
,  CONSTRAINT CHECK ((legal_fee_kobo >= 0))
,  CONSTRAINT CHECK ((caution_fee_kobo >= 0))
,  CONSTRAINT FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.universities (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  name text NOT NULL,
  short_name text,
  type public.university_type DEFAULT 'state'::university_type NOT NULL,
  state_id uuid NOT NULL,
  city_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  slug text
,  CONSTRAINT FOREIGN KEY (state_id) REFERENCES states(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (name)
);

CREATE TABLE public.user_permissions (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  permission_id uuid NOT NULL,
  granted boolean DEFAULT true NOT NULL,
  granted_by uuid,
  granted_at timestamp with time zone DEFAULT now() NOT NULL,
  reason text,
  revoked_at timestamp with time zone,
  revoked_by uuid,
  revocation_reason text
,  CONSTRAINT CHECK ((((revoked_at IS NULL) AND (revoked_by IS NULL)) OR ((revoked_at IS NOT NULL) AND (revoked_by IS NOT NULL) AND (revocation_reason IS NOT NULL) AND (btrim(revocation_reason) <> ''::text))))
,  CONSTRAINT FOREIGN KEY (granted_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (revoked_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (user_id, permission_id)
);

CREATE TABLE public.user_roles (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  role_id uuid NOT NULL,
  status public.role_assignment_status DEFAULT 'pending'::role_assignment_status NOT NULL,
  assigned_by uuid,
  assigned_at timestamp with time zone DEFAULT now() NOT NULL,
  expires_at timestamp with time zone,
  revoked_at timestamp with time zone,
  revoked_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((((status = 'revoked'::role_assignment_status) AND (revoked_at IS NOT NULL) AND (revoked_by IS NOT NULL)) OR (status <> 'revoked'::role_assignment_status))) NOT VALID
,  CONSTRAINT FOREIGN KEY (revoked_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (assigned_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.user_status_history (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  user_id uuid NOT NULL,
  previous_status public.account_status,
  new_status public.account_status NOT NULL,
  changed_by uuid,
  reason text,
  changed_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (changed_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.v_duplicate_provider_refs (
  provider_tx_ref text,
  success_count bigint,
  payment_attempt_ids ARRAY
);

CREATE TABLE public.v_financial_reconciliation_summary (
  payment_attempt_id uuid,
  internal_reference text,
  provider_tx_ref text,
  booking_id uuid,
  booking_reference text,
  booking_status public.booking_status,
  attempt_amount bigint,
  attempt_currency text,
  payment_status public.payment_status,
  reconciliation_status public.reconciliation_status,
  provider_verified_at timestamp with time zone,
  booking_total bigint,
  amount_difference bigint,
  allocation_transaction_id uuid,
  ledger_has_payment_received boolean
);

CREATE TABLE public.v_refunds_exceeding_captured (
  booking_id uuid,
  booking_reference text,
  total_captured numeric,
  total_refunded numeric,
  overrefund_amount numeric
);

CREATE TABLE public.v_unbalanced_journals (
  transaction_id uuid,
  currency text,
  total_debits numeric,
  total_credits numeric,
  imbalance numeric
);

CREATE TABLE public.verification_cases (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  entity_type public.verification_entity_type NOT NULL,
  entity_user_id uuid,
  entity_property_id uuid,
  status public.verification_status DEFAULT 'pending'::verification_status NOT NULL,
  submitted_at timestamp with time zone DEFAULT now() NOT NULL,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  decision_notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT CHECK ((((entity_user_id IS NOT NULL) AND (entity_property_id IS NULL)) OR ((entity_user_id IS NULL) AND (entity_property_id IS NOT NULL))))
,  CONSTRAINT FOREIGN KEY (reviewed_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (entity_user_id) REFERENCES profiles(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (entity_property_id) REFERENCES properties(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.verification_decisions (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  verification_case_id uuid NOT NULL,
  decision public.verification_decision NOT NULL,
  decided_by uuid NOT NULL,
  reason text,
  decided_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (decided_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT FOREIGN KEY (verification_case_id) REFERENCES verification_cases(id) ON DELETE CASCADE
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.verification_documents (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  verification_case_id uuid NOT NULL,
  evidence_type public.verification_evidence_type NOT NULL,
  storage_path text NOT NULL,
  uploaded_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (verification_case_id) REFERENCES verification_cases(id) ON DELETE CASCADE
,  CONSTRAINT FOREIGN KEY (uploaded_by) REFERENCES profiles(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
);

CREATE TABLE public.webhook_events (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  provider_event_id text,
  event_type text NOT NULL,
  reference text,
  raw_payload jsonb NOT NULL,
  signature_valid boolean DEFAULT false NOT NULL,
  processed_at timestamp with time zone,
  processing_result text,
  payment_attempt_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
,  CONSTRAINT FOREIGN KEY (payment_attempt_id) REFERENCES payment_attempts(id) ON DELETE SET NULL
,  CONSTRAINT PRIMARY KEY (id)
,  CONSTRAINT UNIQUE (event_type, reference)
);

CREATE OR REPLACE FUNCTION public.accept_admin_invitation(p_invitation_id uuid, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_inv         public.admin_invitations;
  v_profile_id  uuid;
  v_role        public.roles;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  select * into v_inv from public.admin_invitations
    where id = p_invitation_id for update;
  if not found then
    raise exception 'Invitation not found';
  end if;

  -- Email must match the caller's profile
  select id into v_profile_id from public.profiles
    where id = v_actor and email = v_inv.invitee_email;
  if v_profile_id is null then
    raise exception 'Invitation does not belong to your email address';
  end if;

  -- State checks
  if v_inv.status <> 'pending' then
    raise exception 'Invitation is not pending (status: %)', v_inv.status;
  end if;
  if v_inv.expires_at < now() then
    update public.admin_invitations
      set status = 'expired', updated_at = now()
      where id = p_invitation_id;
    raise exception 'Invitation has expired';
  end if;

  -- Resolve role for the assign_role call
  select * into v_role from public.roles where name = v_inv.invited_role_name;
  if not found then
    raise exception 'Invited role no longer exists: %', v_inv.invited_role_name;
  end if;

  -- Assign the role through the existing function (this enforces
  -- self-assignment prevention, MFA requirements for root_admin, etc.)
  -- NOTE: assign_role prevents self-assignment, but here the inviter
  -- (v_inv.invited_by) is NOT the actor (v_actor is the invitee accepting).
  -- So this is a legitimate path. We pass 'Accepted admin invitation' as reason.
  perform public.assign_role(
    p_target_user := v_actor,
    p_role_name   := v_inv.invited_role_name,
    p_reason      := 'Accepted admin invitation ' || p_invitation_id::text,
    p_user_agent  := p_user_agent,
    p_correlation_id := p_correlation_id
  );

  -- Mark the invitation accepted
  update public.admin_invitations
    set status = 'accepted',
        accepted_at = now(),
        accepted_by = v_actor,
        invitee_profile_id = v_actor,
        updated_at = now()
    where id = p_invitation_id;

  -- Audit log
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  values (
    'admin.invitation_accepted', v_actor, 'admin_invitation', p_invitation_id, 'warning',
    jsonb_build_object(
      'invited_role', v_inv.invited_role_name,
      'invited_by', v_inv.invited_by
    ),
    p_user_agent, p_correlation_id
  );

  return p_invitation_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.activate_scheduled_config(p_version_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_version public.platform_config_versions;
  v_prev_active_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  select * into v_version from public.platform_config_versions where id = p_version_id for update;
  if not found then raise exception 'Config version not found'; end if;
  if v_version.status <> 'approved' then raise exception 'Can only activate approved versions'; end if;
  if v_version.effective_from > now() then raise exception 'Effective date has not arrived yet'; end if;

  -- Retire the previous active version
  select id into v_prev_active_id
  from public.platform_config_versions
  where config_key = v_version.config_key
    and status = 'active'
    and id <> p_version_id
  limit 1;

  if v_prev_active_id is not null then
    update public.platform_config_versions
    set status = 'retired', effective_to = now(), updated_at = now()
    where id = v_prev_active_id;
  end if;

  update public.platform_config_versions
  set status = 'active', updated_at = now()
  where id = p_version_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'config.activated', v_actor, 'platform_config', p_version_id, 'info',
    jsonb_build_object('config_key', v_version.config_key, 'version', v_version.version_number, 'value', v_version.value)
  );
end;
$function$


CREATE OR REPLACE FUNCTION public.add_risk_note(p_flag_id uuid, p_body text, p_visibility risk_note_visibility DEFAULT 'public'::risk_note_visibility)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_flag    public.risk_flags;
  v_note_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Note body required'; end if;
  if length(p_body) > 5000 then raise exception 'Note too long (max 5000 chars)'; end if;

  select * into v_flag from public.risk_flags where id = p_flag_id for update;
  if not found then raise exception 'Risk flag not found'; end if;

  -- Authorization: assigned investigator OR risk.flags.read permission holder
  if v_flag.assigned_to <> v_actor
     and not public.has_permission(v_actor, 'risk.flags.read')
  then
    raise exception 'Not authorized to add notes to this flag';
  end if;

  -- Internal notes require manage_all permission
  if p_visibility = 'internal' then
    if not public.has_permission(v_actor, 'risk.flags.manage_all') then
      raise exception 'Not authorized to add internal notes';
    end if;
  end if;

  insert into public.risk_notes (flag_id, author_id, body, visibility)
  values (p_flag_id, v_actor, p_body, p_visibility)
  returning id into v_note_id;

  update public.risk_flags set updated_at = now() where id = p_flag_id;

  -- Audit (always — internal notes are audited but NOT notified)
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'risk.flag.investigated', v_actor, 'risk_flag', p_flag_id, 'info',
    jsonb_build_object('note_id', v_note_id, 'visibility', p_visibility::text, 'action', 'note_added')
  );

  return v_note_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.add_ticket_message(p_ticket_id uuid, p_body text, p_visibility ticket_message_visibility DEFAULT 'public'::ticket_message_visibility)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor      uuid;
  v_ticket     public.support_tickets;
  v_msg_id     uuid;
  v_is_staff   boolean;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Message body required'; end if;
  if length(p_body) > 5000 then raise exception 'Message too long (max 5000 chars)'; end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Ticket not found'; end if;

  -- Determine if actor is staff (has support.tickets.read permission)
  v_is_staff := public.has_permission(v_actor, 'support.tickets.read');

  -- Authorization: requester OR assigned staff OR support staff can send.
  if v_ticket.requester_id <> v_actor
     and v_ticket.assigned_to <> v_actor
     and not v_is_staff
  then
    raise exception 'Not authorized to message this ticket';
  end if;

  -- Requesters can ONLY send public messages. Only staff with
  -- internal_notes permission can send internal notes.
  if p_visibility = 'internal' then
    if not public.has_permission(v_actor, 'support.tickets.internal_notes') then
      raise exception 'Not authorized to add internal notes';
    end if;
  else
    -- Requester sending public: allowed. Staff sending public: allowed.
    null;
  end if;

  -- Closed tickets cannot receive messages unless reopened first.
  if v_ticket.status in ('closed') then
    raise exception 'Ticket is closed; reopen it first';
  end if;

  insert into public.ticket_messages (ticket_id, sender_id, body, visibility)
  values (p_ticket_id, v_actor, p_body, p_visibility)
  returning id into v_msg_id;

  -- Update ticket.updated_at
  update public.support_tickets set updated_at = now() where id = p_ticket_id;

  -- If this is the first staff response, record first_response_at
  if v_is_staff and v_ticket.first_response_at is null then
    update public.support_tickets set first_response_at = now() where id = p_ticket_id;
  end if;

  -- Audit (always — internal notes are audited but NOT notified)
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'support.ticket.responded', v_actor, 'support_ticket', p_ticket_id, 'info',
    jsonb_build_object('message_id', v_msg_id, 'visibility', p_visibility::text)
  );

  -- Outbox: ONLY for public messages. Internal notes NEVER produce notifications.
  if p_visibility = 'public' then
    -- If sender is requester, notify assigned staff (or all support staff if unassigned)
    if v_ticket.requester_id = v_actor then
      if v_ticket.assigned_to is not null then
        insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
        values ('support.ticket.responded', 'support_ticket', p_ticket_id, v_ticket.assigned_to,
                jsonb_build_object('title', 'Ticket update', 'message', 'The requester replied to ticket ' || v_ticket.reference, 'ticket_id', p_ticket_id));
      else
        insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
        select 'support.ticket.responded', 'support_ticket', p_ticket_id, u.id,
               jsonb_build_object('title', 'Ticket update', 'message', 'A requester replied to ticket ' || v_ticket.reference, 'ticket_id', p_ticket_id)
        from public.profiles u
        where public.has_permission(u.id, 'support.tickets.read') and u.account_status = 'active';
      end if;
    else
      -- Sender is staff → notify requester
      insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
      values ('support.ticket.responded', 'support_ticket', p_ticket_id, v_ticket.requester_id,
              jsonb_build_object('title', 'Support update', 'message', 'Support replied to your ticket ' || v_ticket.reference, 'ticket_id', p_ticket_id));
    end if;
  end if;

  return v_msg_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.admin_action_approvals_no_mutate_decided()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'auth'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'admin_action_approvals rows are immutable — use a new reversal row instead';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.decision IN ('approved','rejected','withdrawn') THEN
      RAISE EXCEPTION 'admin_action_approvals row % is already decided (%) — immutable',
        OLD.id, OLD.decision;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$


CREATE OR REPLACE FUNCTION public.allocate_booking_finances(p_booking_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor           uuid;
  v_booking         public.bookings;
  v_cost            public.booking_cost_breakdowns;
  v_payment         public.payment_attempts;
  v_transaction_id  uuid := gen_random_uuid();
  v_referrer        uuid;
  v_referral_id     uuid;
  v_attributed      boolean := false;
  v_attribution_reason text;
  v_existing_alloc  uuid;
  v_overlap_count   bigint;
  v_prev_same_property_count integer := 0;
  v_prev_any_property_count integer := 0;
  v_finding_fee_kobo bigint;
  v_finding_fee_account text;
  v_finding_fee_entry_type public.ledger_entry_type;
  v_finding_fee_description text;
  v_is_same_property_repeat boolean := false;
  v_is_different_property boolean := false;
  v_is_initial_booking boolean := false;
begin
  v_actor := public.self_profile_id();
  if v_actor is not null then
    if not public.has_permission(v_actor, 'finance.ledger.read') then
      raise exception 'Missing permission: finance.ledger.read';
    end if;
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  select transaction_id into v_existing_alloc
  from public.booking_financial_allocations where booking_id = p_booking_id;
  if v_existing_alloc is not null then return v_existing_alloc; end if;

  if v_booking.status not in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed') then
    raise exception 'Booking is not confirmed (status: %)', v_booking.status;
  end if;

  select * into v_cost from public.booking_cost_breakdowns where booking_id = p_booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  select * into v_payment
  from public.payment_attempts
  where booking_id = p_booking_id and status = 'success'
  order by provider_verified_at desc limit 1;
  if not found then raise exception 'No successful payment found'; end if;

  if v_payment.amount_kobo <> v_cost.total_kobo then
    raise exception 'Payment amount (%) does not match cost snapshot (%)', v_payment.amount_kobo, v_cost.total_kobo;
  end if;

  if v_payment.reconciliation_status not in ('ok', 'late_payment') then
    raise exception 'Payment has reconciliation exception: %', v_payment.reconciliation_status;
  end if;

  -- The cost snapshot already has the correct finding_fee_kobo (0 for repeats,
  -- set at booking creation time by create_booking). We just need to determine
  -- WHERE the finding fee goes (if non-zero).
  v_finding_fee_kobo := v_cost.finding_fee_kobo;

  if v_finding_fee_kobo = 0 then
    -- Same-property repeat: fee already waived at source. No finding-fee
    -- ledger entry. No account 9000 adjustment. The ledger naturally
    -- balances because total_kobo excludes the finding fee.
    v_is_same_property_repeat := true;
    v_attribution_reason := 'same_property_repeat_finding_fee_waived';
    v_referrer := null; v_attributed := false;
  else
    -- Finding fee is non-zero. Determine if this is initial or different-property.
    select count(*) into v_prev_any_property_count
    from public.bookings b
    join public.booking_financial_allocations a on a.booking_id = b.id
    where b.student_id = v_booking.student_id
      and b.id <> p_booking_id
      and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed');

    if v_prev_any_property_count > 0 then
      -- Different-property: fee to NetLodge, NOT referrer.
      v_is_different_property := true;
      v_finding_fee_account := '2100';
      v_finding_fee_entry_type := 'finding_fee_attribution';
      v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (different property)';
      v_attribution_reason := 'different_property_finding_fee_to_netlodge';
      v_referrer := null; v_attributed := false;
    else
      -- Initial booking: referrer or NetLodge.
      v_is_initial_booking := true;
      if v_cost.referrer_user_id is not null then
        select id into v_referral_id from public.referrals
        where referred_user_id = v_booking.student_id
          and referrer_user_id = v_cost.referrer_user_id and status = 'qualified'
        order by attributed_at desc limit 1;
        if v_referral_id is not null and v_cost.referrer_user_id <> v_booking.student_id then
          v_referrer := v_cost.referrer_user_id; v_attributed := true;
          v_finding_fee_account := '4000'; v_finding_fee_entry_type := 'referrer_payable';
          v_finding_fee_description := 'Finding fee (10%) attributed to referrer';
          v_attribution_reason := 'initial_booking_referrer_reward';
        else
          v_referrer := null; v_attributed := false;
          v_finding_fee_account := '2100'; v_finding_fee_entry_type := 'finding_fee_attribution';
          if v_cost.referrer_user_id = v_booking.student_id then
            v_finding_fee_description := 'Finding fee (10%) NetLodge (self-referral blocked)';
            v_attribution_reason := 'self_referral_blocked';
          else
            v_finding_fee_description := 'Finding fee (10%) NetLodge (referral no longer qualified)';
            v_attribution_reason := 'referral_no_longer_qualified';
          end if;
        end if;
      else
        v_referrer := null; v_attributed := false;
        v_finding_fee_account := '2100'; v_finding_fee_entry_type := 'finding_fee_attribution';
        v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (no referrer)';
        v_attribution_reason := 'initial_booking_no_referrer_netlodge';
      end if;
    end if;
  end if;

  -- Ledger entries
  insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, debit_kobo, description, actor_user_id, idempotency_key)
  values (v_transaction_id, 'payment_received', 'booking', p_booking_id, p_booking_id, v_payment.id, '1000', v_cost.total_kobo, 'Payment received for booking', v_actor, 'alloc-' || p_booking_id::text);

  insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
  values (v_transaction_id, 'landlord_payable', 'booking', p_booking_id, p_booking_id, v_payment.id, '3000', v_cost.rent_kobo, 'Rent payable to landlord', v_actor);

  if v_cost.service_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, 'service_fee_revenue', 'booking', p_booking_id, p_booking_id, v_payment.id, '2000', v_cost.service_fee_kobo, 'Service fee (5.5%) revenue', v_actor);
  end if;

  -- Finding fee: ONLY if non-zero (same-property repeats have 0 at source).
  -- NO account 9000 adjustment. The ledger balances naturally.
  if v_finding_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, v_finding_fee_entry_type, 'booking', p_booking_id, p_booking_id, v_payment.id, v_finding_fee_account, v_finding_fee_kobo, v_finding_fee_description, v_actor);
  end if;

  if v_cost.legal_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, 'legal_fee_allocation', 'booking', p_booking_id, p_booking_id, v_payment.id, '3100', v_cost.legal_fee_kobo, 'Legal fee payable to landlord', v_actor);
  end if;

  if v_cost.caution_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, 'caution_fee_liability', 'booking', p_booking_id, p_booking_id, v_payment.id, '3200', v_cost.caution_fee_kobo, 'Caution fee liability', v_actor);
  end if;

  -- Verify balance
  select count(*) into v_overlap_count from (select sum(debit_kobo) d, sum(credit_kobo) c from public.financial_ledger_entries where transaction_id = v_transaction_id) s where s.d <> s.c;
  if v_overlap_count > 0 then raise exception 'Ledger imbalance'; end if;

  -- Allocation summary
  insert into public.booking_financial_allocations (booking_id, payment_attempt_id, transaction_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, referrer_user_id, referrer_attributed, allocation_snapshot)
  values (p_booking_id, v_payment.id, v_transaction_id, v_cost.rent_kobo, v_cost.service_fee_kobo, v_cost.finding_fee_kobo, v_cost.legal_fee_kobo, v_cost.caution_fee_kobo, v_cost.total_kobo, v_referrer, v_attributed,
    jsonb_build_object('cost_snapshot', row_to_json(v_cost), 'attribution_reason', v_attribution_reason, 'is_same_property_repeat', v_is_same_property_repeat, 'is_different_property', v_is_different_property, 'is_initial_booking', v_is_initial_booking, 'finding_fee_waived', v_is_same_property_repeat, 'fee_rule_version', v_cost.fee_rule_version));

  insert into public.referral_attribution_snapshots (booking_id, referrer_user_id, referral_id, attributed, attribution_reason)
  values (p_booking_id, v_referrer, v_referral_id, v_attributed, v_attribution_reason);

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('finance.allocated', v_actor, 'booking', p_booking_id, 'info', jsonb_build_object('transaction_id', v_transaction_id, 'total_kobo', v_cost.total_kobo, 'attribution_reason', v_attribution_reason, 'is_same_property_repeat', v_is_same_property_repeat, 'finding_fee_waived', v_is_same_property_repeat));

  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  values ('finance.allocated', 'booking', p_booking_id, v_booking.student_id, jsonb_build_object('title', 'Payment confirmed and funds allocated', 'message', 'Your booking has been confirmed.', 'booking_id', p_booking_id, 'transaction_id', v_transaction_id, 'total_kobo', v_cost.total_kobo, 'finding_fee_waived', v_is_same_property_repeat));

  return v_transaction_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.approve_config_version(p_version_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_version public.platform_config_versions;
  v_def     public.platform_config_definitions;
  v_prev_active_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  select * into v_version from public.platform_config_versions where id = p_version_id for update;
  if not found then raise exception 'Config version not found'; end if;
  if v_version.status <> 'pending_approval' then raise exception 'Can only approve pending versions'; end if;

  select * into v_def from public.platform_config_definitions where key = v_version.config_key;

  -- Maker-checker: maker cannot approve their own change (if approval required)
  if v_def.requires_approval and v_version.created_by = v_actor then
    raise exception 'Cannot approve your own change — maker-checker required';
  end if;

  -- If no approval required, the creator can self-approve (activation only)
  -- But if approval IS required, a different admin must approve.

  update public.platform_config_versions
  set status = case when effective_from <= now() then 'active'::public.config_status else 'approved'::public.config_status end,
      approved_by = v_actor,
      approved_at = now(),
      updated_at = now()
  where id = p_version_id;

  -- If activating, retire the previous active version
  if v_version.effective_from <= now() then
    -- Find and retire the previous active version
    select id into v_prev_active_id
    from public.platform_config_versions
    where config_key = v_version.config_key
      and status = 'active'
      and id <> p_version_id
    limit 1;

    if v_prev_active_id is not null then
      update public.platform_config_versions
      set status = 'retired', effective_to = now(), updated_at = now()
      where id = v_prev_active_id;
    end if;
  end if;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    case when v_version.effective_from <= now() then 'config.activated' else 'config.approved' end,
    v_actor, 'platform_config', p_version_id, 'info',
    jsonb_build_object('config_key', v_version.config_key, 'version', v_version.version_number, 'value', v_version.value, 'effective_from', v_version.effective_from)
  );
end;
$function$


CREATE OR REPLACE FUNCTION public.approve_payout_request(p_payout_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;

  if v_payout.request_user_id = v_actor then
    raise exception 'Cannot approve your own payout request';
  end if;

  if v_payout.status <> 'pending' then
    raise exception 'Payout request is not pending (status: %)', v_payout.status;
  end if;

  update public.payout_requests
  set status = 'approved', reviewed_by = v_actor, reviewed_at = now(), updated_at = now()
  where id = p_payout_id;

  -- Phase 6: include previous_value (full row before update) in audit.
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value
  )
  values (
    'finance.payout_approved', v_actor, 'payout_request', p_payout_id, 'info',
    jsonb_build_object(
      'status', v_payout.status,
      'reviewed_by', v_payout.reviewed_by,
      'reviewed_at', v_payout.reviewed_at
    ),
    jsonb_build_object(
      'status', 'approved',
      'reviewed_by', v_actor
    )
  );

  return p_payout_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.approve_payout_request(p_payout_id uuid, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.request_user_id = v_actor then raise exception 'Cannot approve your own payout request'; end if;
  if v_payout.status <> 'pending' then raise exception 'Payout request is not pending (status: %)', v_payout.status; end if;

  update public.payout_requests
  set status = 'approved', reviewed_by = v_actor, reviewed_at = now(), updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'finance.payout_approved', v_actor, 'payout_request', p_payout_id, 'info',
    jsonb_build_object('status', v_payout.status, 'reviewed_by', v_payout.reviewed_by, 'reviewed_at', v_payout.reviewed_at),
    jsonb_build_object('status', 'approved', 'reviewed_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return p_payout_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.approve_refund_request(p_refund_id uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_refund  public.refunds;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.refunds.approve') then
    raise exception 'Missing permission: finance.refunds.approve';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;

  if v_refund.requested_by = v_actor then
    raise exception 'Cannot approve your own refund request';
  end if;

  if v_refund.status <> 'pending' then
    raise exception 'Refund is not pending (status: %)', v_refund.status;
  end if;

  update public.refunds
  set status = 'approved',
      approved_by = v_actor,
      approved_at = now(),
      decision_reason = p_reason
  where id = p_refund_id;

  -- Phase 6: include previous_value in audit.
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value
  )
  values (
    'refund.approved',
    v_actor,
    'refund',
    p_refund_id,
    'warning',
    jsonb_build_object(
      'status', v_refund.status,
      'approved_by', v_refund.approved_by,
      'approved_at', v_refund.approved_at
    ),
    jsonb_build_object(
      'status', 'approved',
      'reason', p_reason,
      'approved_by', v_actor
    )
  );

  return p_refund_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.approve_refund_request(p_refund_id uuid, p_reason text, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_refund  public.refunds;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.refunds.approve') then
    raise exception 'Missing permission: finance.refunds.approve';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 1000 then raise exception 'Reason exceeds 1000 characters'; end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;
  if v_refund.requested_by = v_actor then raise exception 'Cannot approve your own refund request'; end if;
  if v_refund.status <> 'pending' then raise exception 'Refund is not pending (status: %)', v_refund.status; end if;

  update public.refunds
  set status = 'approved', approved_by = v_actor, approved_at = now(), decision_reason = p_reason
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'refund.approved', v_actor, 'refund', p_refund_id, 'warning',
    jsonb_build_object('status', v_refund.status, 'approved_by', v_refund.approved_by, 'approved_at', v_refund.approved_at),
    jsonb_build_object('status', 'approved', 'reason', p_reason, 'approved_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return p_refund_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.approve_verification_case_atomic(p_case_id uuid, p_decision_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
  v_case  public.verification_cases;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  select * into v_case from public.verification_cases where id = p_case_id for update;
  if not found then raise exception 'Verification case not found'; end if;
  if v_case.status <> 'under_review' then
    raise exception 'Case must be under review to approve';
  end if;

  -- 1. Update the case.
  update public.verification_cases
  set status = 'approved', decision_notes = p_decision_notes,
      reviewed_at = now(), reviewed_by = v_actor, updated_at = now()
  where id = p_case_id;

  -- 2. Sync per-role profile verification_status.
  if v_case.entity_type = 'student' and v_case.entity_user_id is not null then
    update public.student_profiles
    set verification_status = 'approved', verified_at = now()
    where user_id = v_case.entity_user_id;
  elsif v_case.entity_type = 'landlord' and v_case.entity_user_id is not null then
    update public.landlord_profiles
    set verification_status = 'approved', verified_at = now()
    where user_id = v_case.entity_user_id;
  end if;

  -- 3. Append the immutable decision-history row.
  insert into public.verification_decisions
    (verification_case_id, decision, decided_by, reason, decided_at)
  values (p_case_id, 'approved', v_actor, p_decision_notes, now());

  -- 4. Audit log.
  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity)
  values ('verification.approved', v_actor, 'verification_case', p_case_id, 'info');
end;
$function$


CREATE OR REPLACE FUNCTION public.assign_default_role_on_user_created()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_role_name text;
  v_role_id   uuid;
  v_profile_id uuid;
  v_requested_role text;
begin
  -- Read the role the user chose at signup. Default to 'student'.
  v_requested_role := coalesce(new.raw_user_meta_data->>'role', 'student');

  -- HARD ALLOWLIST: only marketplace roles may be auto-assigned.
  -- Privileged roles (root_admin, super_admin, finance_admin,
  -- verification_officer, support_staff, support_supervisor, risk_admin,
  -- operations_admin) are NEVER assigned from public metadata. Any
  -- attempt to claim them via raw_user_meta_data is silently ignored.
  if v_requested_role not in ('student', 'landlord', 'agent', 'property_manager') then
    v_requested_role := 'student';
  end if;

  -- Resolve role_id from the roles catalogue.
  select id into v_role_id from public.roles where name = v_requested_role;
  if v_role_id is null then
    -- Unknown role name — fall back to student if it exists.
    select id into v_role_id from public.roles where name = 'student';
    if v_role_id is null then
      -- roles catalogue not seeded — cannot provision. Fail safe (no row).
      return new;
    end if;
  end if;

  -- Resolve the profile id for this auth user. handle_auth_user_change
  -- (which runs BEFORE this trigger in the same INSERT) created it.
  select id into v_profile_id from public.profiles where auth_user_id = new.id;
  if v_profile_id is null then
    -- Profile not yet created — provisioning incomplete. Fail safe.
    return new;
  end if;

  -- Idempotent: only insert if no ACTIVE row exists for this
  -- (user_id, role_id). Safe across Supabase Auth retries / re-inserts.
  if not exists (
    select 1 from public.user_roles
    where user_id = v_profile_id
      and role_id = v_role_id
      and status = 'active'
  ) then
    insert into public.user_roles (user_id, role_id, status, assigned_by, assigned_at)
    values (v_profile_id, v_role_id, 'active', v_profile_id, now());
  end if;

  return new;
end;
$function$


CREATE OR REPLACE FUNCTION public.assign_role(p_target_user uuid, p_role_name text, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor        uuid;
  v_role         public.roles;
  v_existing     uuid;
  v_assignment   uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;
  if not exists (select 1 from public.profiles where id = p_target_user) then
    raise exception 'Target user not found';
  end if;
  if not public.is_account_active(p_target_user) then
    raise exception 'Target account not active';
  end if;
  if p_target_user = v_actor then
    raise exception 'Cannot assign a role to yourself';
  end if;

  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  -- Authorization (correct order):
  --   root_admin role → admin.roles.assign_root
  --   other roles     → admin.roles.assign AND role.is_assignable_via_api = true
  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.assign_root') then
      raise exception 'Missing permission: admin.roles.assign_root';
    end if;
  else
    if not public.has_permission(v_actor, 'admin.roles.assign') then
      raise exception 'Missing permission: admin.roles.assign';
    end if;
    if v_role.is_assignable_via_api = false then
      raise exception 'Role % is not assignable via the API', p_role_name;
    end if;
  end if;

  -- Duplicate active assignment pre-check (the unique partial index is the
  -- atomic backstop; this produces a friendlier error for non-concurrent cases).
  select id into v_existing
  from public.user_roles
  where user_id = p_target_user
    and role_id = v_role.id
    and status = 'active';
  if v_existing is not null then
    raise exception 'Duplicate active assignment';
  end if;

  insert into public.user_roles (user_id, role_id, status, assigned_by, assigned_at)
  values (p_target_user, v_role.id, 'active', v_actor, now())
  returning id into v_assignment;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'role.assigned',
    v_actor,
    'user_roles',
    v_assignment,
    'info',
    jsonb_build_object(
      'target_user_id', p_target_user,
      'role_name',      v_role.name,
      'reason',         p_reason
    )
  );

  return v_assignment;
end;
$function$


CREATE OR REPLACE FUNCTION public.assign_role(p_target_user uuid, p_role_name text, p_reason text, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor        uuid;
  v_role         public.roles;
  v_existing     uuid;
  v_assignment   uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 1000 then raise exception 'Reason exceeds 1000 characters'; end if;
  if not exists (select 1 from public.profiles where id = p_target_user) then raise exception 'Target user not found'; end if;
  if not public.is_account_active(p_target_user) then raise exception 'Target account not active'; end if;
  if p_target_user = v_actor then raise exception 'Cannot assign a role to yourself'; end if;

  select * into v_role from public.roles where name = p_role_name;
  if not found then raise exception 'Role not found: %', p_role_name; end if;

  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.assign_root') then
      raise exception 'Missing permission: admin.roles.assign_root';
    end if;
    if not public.has_verified_mfa(p_target_user) then
      raise exception 'Target user must have verified MFA before root_admin can be assigned';
    end if;
  else
    if not public.has_permission(v_actor, 'admin.roles.assign') then
      raise exception 'Missing permission: admin.roles.assign';
    end if;
    if v_role.is_assignable_via_api = false then
      raise exception 'Role % is not assignable via the API', p_role_name;
    end if;
  end if;

  select id into v_existing from public.user_roles
  where user_id = p_target_user and role_id = v_role.id and status = 'active';
  if v_existing is not null then raise exception 'Duplicate active assignment'; end if;

  insert into public.user_roles (user_id, role_id, status, assigned_by, assigned_at)
  values (p_target_user, v_role.id, 'active', v_actor, now())
  returning id into v_assignment;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  values (
    'role.assigned', v_actor, 'user_roles', v_assignment, 'info',
    jsonb_build_object('target_user_id', p_target_user, 'role_name', v_role.name, 'reason', p_reason),
    p_user_agent, p_correlation_id
  );

  return v_assignment;
end;
$function$


CREATE OR REPLACE FUNCTION public.assign_ticket(p_ticket_id uuid, p_assigned_to uuid, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_ticket      public.support_tickets;
  v_prev_assignee uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'support.tickets.assign') then
    raise exception 'Not authorized to assign tickets';
  end if;
  if p_reason is not null and length(p_reason) > 1000 then
    raise exception 'Reason too long (max 1000 chars)';
  end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Ticket not found'; end if;

  v_prev_assignee := v_ticket.assigned_to;
  if v_prev_assignee = p_assigned_to then
    raise exception 'Ticket already assigned to this user';
  end if;

  -- Record assignment history
  insert into public.ticket_assignments (ticket_id, assigned_by, assigned_to, reason)
  values (p_ticket_id, v_actor, p_assigned_to, p_reason);

  -- Update ticket
  update public.support_tickets
  set assigned_to = p_assigned_to,
      escalated_by = case when status = 'escalated' then escalated_by else null end,
      status = case
        when status in ('open', 'reopened') then 'assigned'::public.ticket_status
        when status = 'escalated' then 'assigned'::public.ticket_status
        else status
      end,
      updated_at = now()
  where id = p_ticket_id;

  -- Status history (if status changed)
  if v_ticket.status in ('open', 'reopened', 'escalated') then
    insert into public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
    values (p_ticket_id, v_ticket.status, 'assigned'::public.ticket_status, v_actor, p_reason);
  end if;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    case when v_prev_assignee is null then 'support.ticket.assigned' else 'support.ticket.reassigned' end,
    v_actor, 'support_ticket', p_ticket_id, 'info',
    jsonb_build_object('previous_assignee', v_prev_assignee, 'new_assignee', p_assigned_to, 'reason', p_reason)
  );

  -- Notify new assignee
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  select case when v_prev_assignee is null then 'support.ticket.assigned' else 'support.ticket.reassigned' end,
         'support_ticket', p_ticket_id, p_assigned_to,
         jsonb_build_object(
           'title', 'Ticket assigned to you',
           'message', 'Ticket ' || v_ticket.reference || ' was assigned to you',
           'ticket_id', p_ticket_id
         )
  where p_assigned_to <> v_actor;  -- don't notify self-assignment
end;
$function$


CREATE OR REPLACE FUNCTION public.calculate_booking_cost(p_unit_id uuid, p_check_in date DEFAULT NULL::date, p_check_out date DEFAULT NULL::date, p_rental_period rental_period DEFAULT 'annual'::rental_period, p_student_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(rent_kobo bigint, service_fee_kobo bigint, finding_fee_kobo bigint, legal_fee_kobo bigint, caution_fee_kobo bigint, total_kobo bigint, currency text, rental_period rental_period, service_fee_rate_pct numeric, finding_fee_rate_pct numeric, referrer_user_id uuid, fee_rule_version text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_unit             public.units;
  v_rent             bigint;
  v_service_rate     numeric := 0.0550;  -- fallback default
  v_finding_rate     numeric := 0.1000;  -- fallback default
  v_service_fee      bigint;
  v_finding_fee      bigint := 0;
  v_legal_fee        bigint := 0;
  v_caution_fee      bigint := 0;
  v_total            bigint;
  v_referrer         uuid;
  v_property_id      uuid;
  v_first_booking    boolean;
  v_config_service   jsonb;
  v_config_finding   jsonb;
  v_fee_rule_version text;
begin
  select * into v_unit from public.units where id = p_unit_id;
  if not found then raise exception 'Unit not found'; end if;

  v_property_id := v_unit.property_id;
  v_rent := v_unit.rent_kobo;
  if v_rent is null or v_rent <= 0 then raise exception 'Invalid rent'; end if;

  -- TD-19: Read fee rates from the central config registry.
  -- Falls back to hard-coded defaults if config is unavailable.
  v_config_service := public.get_active_config_value('finance.service_fee_rate');
  if v_config_service is not null then
    v_service_rate := (v_config_service::text)::numeric;
  end if;

  v_config_finding := public.get_active_config_value('finance.finding_fee_rate');
  if v_config_finding is not null then
    v_finding_rate := (v_config_finding::text)::numeric;
  end if;

  v_fee_rule_version := 'config-' || to_char(now(), 'YYYYMMDDHH24MI');

  v_service_fee := round(v_rent * v_service_rate)::bigint;

  -- Legal and caution fees come from the property (landlord-set)
  select coalesce(legal_fee_kobo, 0), coalesce(caution_fee_kobo, 0)
  into v_legal_fee, v_caution_fee
  from public.properties where id = v_property_id;

  -- Finding fee logic: first qualifying booking at this property by this student
  if p_student_id is not null then
    select not exists(
      select 1 from public.bookings b
      where b.student_id = p_student_id
        and b.property_id = v_property_id
        and b.status not in ('cancelled','expired','draft')
    ) into v_first_booking;

    if v_first_booking then
      -- Check for eligible referrer
      select referrer_user_id into v_referrer
      from public.referrals
      where referred_user_id = p_student_id
        and status = 'qualified'
      order by created_at desc limit 1;

      v_finding_fee := round(v_rent * v_finding_rate)::bigint;
    else
      -- Same-property repeat: finding fee waived
      v_finding_fee := 0;
      v_finding_rate := 0;
    end if;
  end if;

  v_total := v_rent + v_service_fee + v_finding_fee + v_legal_fee + v_caution_fee;

  return query select
    v_rent, v_service_fee, v_finding_fee, v_legal_fee, v_caution_fee,
    v_total, 'NGN', p_rental_period, v_service_rate, v_finding_rate,
    v_referrer, v_fee_rule_version;
end;
$function$


CREATE OR REPLACE FUNCTION public.can_access_booking(p_user_id uuid DEFAULT auth.uid(), p_booking_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_booking record;
begin
  if p_user_id is null or p_booking_id is null then return false; end if;

  select b.student_id, b.property_id
    into v_booking
    from public.bookings b
    where b.id = p_booking_id;
  if not found then return false; end if;

  -- Booking student always has access.
  if v_booking.student_id = p_user_id then return true; end if;

  -- Landlord who owns the property has access.
  if public.owns_property(p_user_id, v_booking.property_id) then return true; end if;

  -- Agent with an active assignment to the property has access.
  if public.has_active_assignment(p_user_id, v_booking.property_id) then return true; end if;

  -- Admins with read-all bookings permission.
  return public.has_permission(p_user_id, 'admin.bookings.read_all');
end;
$function$


CREATE OR REPLACE FUNCTION public.can_access_conversation(p_user_id uuid DEFAULT auth.uid(), p_conversation_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_conv record;
begin
  if p_user_id is null or p_conversation_id is null then return false; end if;

  select c.student_id, c.landlord_id, c.agent_id, c.property_id
    into v_conv
    from public.conversations c
    where c.id = p_conversation_id;
  if not found then return false; end if;

  -- Direct participant.
  if v_conv.student_id = p_user_id then return true; end if;
  if v_conv.landlord_id = p_user_id then return true; end if;
  if v_conv.agent_id = p_user_id then return true; end if;

  -- Landlord who owns the property (in case landlord_id was not set).
  if v_conv.property_id is not null and public.owns_property(p_user_id, v_conv.property_id) then
    return true;
  end if;

  -- Agent with an active assignment to the property.
  if v_conv.property_id is not null and public.has_active_assignment(p_user_id, v_conv.property_id) then
    return true;
  end if;

  return false;
end;
$function$


CREATE OR REPLACE FUNCTION public.can_access_financial_record(p_user_id uuid DEFAULT auth.uid(), p_record_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_entry record;
begin
  if p_user_id is null or p_record_id is null then return false; end if;

  select e.actor_user_id, e.booking_id
    into v_entry
    from public.financial_ledger_entries e
    where e.id = p_record_id;
  if not found then return false; end if;

  -- The actor who triggered the entry (e.g. the referrer credited).
  if v_entry.actor_user_id = p_user_id then return true; end if;

  -- Owner/manager of the linked booking.
  if v_entry.booking_id is not null and public.can_access_booking(p_user_id, v_entry.booking_id) then
    return true;
  end if;

  -- Finance / super-admin with read-all.
  return public.has_permission(p_user_id, 'finance.transactions.read_all')
      or public.has_permission(p_user_id, 'admin.finance.read_all');
end;
$function$


CREATE OR REPLACE FUNCTION public.can_manage_property(p_user uuid, p_property_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select public.owns_property(p_user, p_property_id)
      or public.has_active_assignment(p_user, p_property_id)
$function$


CREATE OR REPLACE FUNCTION public.cancel_booking(p_booking_id uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor    uuid;
  v_booking  public.bookings;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;
  if not public.has_permission(v_actor, 'student.bookings.cancel_own') then
    raise exception 'Missing permission: student.bookings.cancel_own';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;
  if v_booking.student_id <> v_actor then
    raise exception 'Not your booking';
  end if;
  -- Phase 6: only unpaid bookings can be cancelled.
  if v_booking.status not in ('pending_payment', 'payment_processing') then
    raise exception 'Booking cannot be cancelled in status %', v_booking.status;
  end if;

  update public.bookings
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = v_actor,
      cancelled_by_type = 'user',  -- Phase 4.1 (0097): accurate human attribution
      cancellation_reason = p_reason,
      hold_expires_at = null,
      updated_at = now()
  where id = p_booking_id;

  insert into public.booking_cancellations (booking_id, cancelled_by, reason)
  values (p_booking_id, v_actor, p_reason)
  on conflict do nothing;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'cancelled', v_actor, p_reason, 'student_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, previous_value, new_value)
  values (
    'booking.cancelled', v_actor, 'booking', p_booking_id, 'warning',
    jsonb_build_object('status', v_booking.status),
    jsonb_build_object('status', 'cancelled', 'reason', p_reason, 'cancelled_by_type', 'user')
  );

  return p_booking_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.cancel_booking_system(p_booking_id uuid, p_reason text, p_source text DEFAULT 'system_worker'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor    uuid;
  v_booking  public.bookings;
begin
  -- Phase 4.1 (0097): system-initiated cancellation path.
  -- The actor is the calling service_role OR an admin with
  -- admin.properties.manage_all. authenticated users CANNOT call this.
  -- We detect the actor for audit purposes but cancelled_by is NULL
  -- because the action is system-initiated, not human.
  v_actor := public.self_profile_id();  -- NULL when called as service_role directly

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;
  if p_source is null or btrim(p_source) = '' then
    p_source := 'system_worker';
  end if;

  -- Authorization: only service_role (workers) or admins can call this.
  -- We check current_user (the PostgreSQL role executing the function).
  -- service_role bypasses RLS; admin requires the manage permission.
  if current_user <> 'postgres' and current_user <> 'service_role'
     and (v_actor is null or not public.has_permission(v_actor, 'admin.bookings.manage_all')) then
    raise exception 'Not authorized: system cancellation requires service_role or admin.bookings.manage_all';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;
  if v_booking.status = 'cancelled' then
    -- Idempotent: already cancelled. Return without change.
    return p_booking_id;
  end if;
  -- System can cancel pending_payment, payment_processing, OR confirmed
  -- bookings (e.g. F-014 overlap remediation, fraud hold). It cannot
  -- cancel checked_in / occupied / completed bookings.
  if v_booking.status not in ('pending_payment', 'payment_processing', 'confirmed') then
    raise exception 'System cannot cancel booking in status %', v_booking.status;
  end if;

  update public.bookings
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = NULL,  -- system action, not a human
      cancelled_by_type = 'system',
      cancellation_reason = p_reason,
      hold_expires_at = null,
      updated_at = now()
  where id = p_booking_id;

  insert into public.booking_cancellations (booking_id, cancelled_by, reason)
  values (p_booking_id, NULL, p_reason)
  on conflict do nothing;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'cancelled', NULL, p_reason, p_source);

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, previous_value, new_value)
  values (
    'booking.cancelled_system', v_actor, 'booking', p_booking_id, 'warning',
    jsonb_build_object('status', v_booking.status),
    jsonb_build_object('status', 'cancelled', 'reason', p_reason,
                      'cancelled_by_type', 'system', 'source', p_source)
  );

  return p_booking_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.cancel_payout_request(p_payout_id uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.request_user_id <> v_actor then raise exception 'Not your payout request'; end if;
  if v_payout.status <> 'pending' then
    raise exception 'Can only cancel pending requests (status: %)', v_payout.status;
  end if;

  update public.payout_requests
  set status = 'cancelled', cancellation_reason = p_reason, updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('finance.payout_cancelled', v_actor, 'payout_request', p_payout_id, 'info',
          jsonb_build_object('reason', p_reason));

  return p_payout_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.cash_dist(money, money)
 RETURNS money
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$cash_dist$function$


CREATE OR REPLACE FUNCTION public.change_risk_flag_status(p_flag_id uuid, p_new_status risk_flag_status, p_reason text DEFAULT NULL::text, p_assigned_to uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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
    where public.has_permission(u.id, 'risk.flags.manage_all') and u.account_status = 'active';
  end if;
end;
$function$


CREATE OR REPLACE FUNCTION public.change_ticket_status(p_ticket_id uuid, p_new_status ticket_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_ticket      public.support_tickets;
  v_is_staff    boolean;
  v_audit_action text;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Ticket not found'; end if;

  v_is_staff := public.has_permission(v_actor, 'support.tickets.read');

  -- Authorization
  if v_ticket.requester_id <> v_actor
     and v_ticket.assigned_to <> v_actor
     and not v_is_staff
  then
    raise exception 'Not authorized to change this ticket';
  end if;

  -- Transition rules
  -- Requester can only: reopen (from resolved/closed)
  if v_ticket.requester_id = v_actor and not v_is_staff then
    if p_new_status <> 'reopened' then
      raise exception 'Requesters can only reopen tickets';
    end if;
    if v_ticket.status not in ('resolved', 'closed') then
      raise exception 'Can only reopen resolved or closed tickets';
    end if;
  else
    -- Staff transitions
    case p_new_status::text
      when 'escalated' then
        if not public.has_permission(v_actor, 'support.tickets.escalate') then
          raise exception 'Not authorized to escalate tickets';
        end if;
      when 'resolved' then
        if not public.has_permission(v_actor, 'support.tickets.resolve') then
          raise exception 'Not authorized to resolve tickets';
        end if;
        if p_reason is null or btrim(p_reason) = '' then
          raise exception 'Resolution reason required';
        end if;
      when 'closed' then
        if not public.has_permission(v_actor, 'support.tickets.close') then
          raise exception 'Not authorized to close tickets';
        end if;
      when 'reopened' then
        -- Staff can also reopen
        if v_ticket.status not in ('resolved', 'closed') then
          raise exception 'Can only reopen resolved or closed tickets';
        end if;
      else
        -- assigned, in_progress, waiting_for_user: staff with assign permission
        if not public.has_permission(v_actor, 'support.tickets.assign') then
          raise exception 'Not authorized to change ticket status';
        end if;
    end case;
  end if;

  -- No-op check
  if v_ticket.status = p_new_status then
    raise exception 'Ticket already in requested status';
  end if;

  -- Reason length check
  if p_reason is not null and length(p_reason) > 2000 then
    raise exception 'Reason too long (max 2000 chars)';
  end if;

  -- Update ticket
  update public.support_tickets
  set status = p_new_status,
      resolved_at = case when p_new_status = 'resolved' then now() else resolved_at end,
      closed_at = case when p_new_status = 'closed' then now() else closed_at end,
      resolution_note = case when p_new_status in ('resolved','closed') then coalesce(p_reason, resolution_note) else resolution_note end,
      escalated_by = case when p_new_status = 'escalated' then v_actor else escalated_by end,
      updated_at = now()
  where id = p_ticket_id;

  -- Status history
  insert into public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
  values (p_ticket_id, v_ticket.status, p_new_status, v_actor, p_reason);

  -- Determine audit action
  v_audit_action := case p_new_status::text
    when 'escalated' then 'support.ticket.escalated'
    when 'resolved' then 'support.ticket.resolved'
    when 'reopened' then 'support.ticket.reopened'
    when 'closed' then 'support.ticket.closed'
    else 'support.ticket.responded'
  end;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    v_audit_action, v_actor, 'support_ticket', p_ticket_id,
    case p_new_status::text when 'escalated' then 'warning' else 'info' end,
    jsonb_build_object('from_status', v_ticket.status::text, 'to_status', p_new_status::text, 'reason', p_reason)
  );

  -- Outbox notifications
  -- Escalated → notify supervisors (manage_all permission holders)
  if p_new_status = 'escalated' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'support.ticket.escalated', 'support_ticket', p_ticket_id, u.id,
           jsonb_build_object('title', 'Ticket escalated', 'message', 'Ticket ' || v_ticket.reference || ' was escalated', 'ticket_id', p_ticket_id)
    from public.profiles u
    where public.has_permission(u.id, 'support.tickets.manage_all') and u.account_status = 'active';
  end if;

  -- Resolved → notify requester
  if p_new_status = 'resolved' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('support.ticket.resolved', 'support_ticket', p_ticket_id, v_ticket.requester_id,
            jsonb_build_object('title', 'Ticket resolved', 'message', 'Your ticket ' || v_ticket.reference || ' was resolved', 'ticket_id', p_ticket_id));
  end if;

  -- Closed → notify requester
  if p_new_status = 'closed' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('support.ticket.closed', 'support_ticket', p_ticket_id, v_ticket.requester_id,
            jsonb_build_object('title', 'Ticket closed', 'message', 'Your ticket ' || v_ticket.reference || ' was closed', 'ticket_id', p_ticket_id));
  end if;

  -- Reopened → notify assigned staff (or all support if unassigned)
  if p_new_status = 'reopened' then
    if v_ticket.assigned_to is not null then
      insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
      values ('support.ticket.reopened', 'support_ticket', p_ticket_id, v_ticket.assigned_to,
              jsonb_build_object('title', 'Ticket reopened', 'message', 'Ticket ' || v_ticket.reference || ' was reopened', 'ticket_id', p_ticket_id));
    else
      insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
      select 'support.ticket.reopened', 'support_ticket', p_ticket_id, u.id,
             jsonb_build_object('title', 'Ticket reopened', 'message', 'Ticket ' || v_ticket.reference || ' was reopened', 'ticket_id', p_ticket_id)
      from public.profiles u
      where public.has_permission(u.id, 'support.tickets.read') and u.account_status = 'active';
    end if;
  end if;
end;
$function$


CREATE OR REPLACE FUNCTION public.check_landlord_verified_for_ownership()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if not public.is_verified(new.landlord_user_id, 'landlord') then
    raise exception 'Landlord verification required before creating properties. Please complete your KYC verification.';
  end if;
  return new;
end;
$function$


CREATE OR REPLACE FUNCTION public.check_student_verified_for_booking()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if not public.is_verified(new.student_id, 'student') then
    raise exception 'Student verification required before booking. Please complete your KYC verification.';
  end if;
  return new;
end;
$function$


CREATE OR REPLACE FUNCTION public.citext(character)
 RETURNS citext
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$rtrim1$function$


CREATE OR REPLACE FUNCTION public.citext(boolean)
 RETURNS citext
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$booltext$function$


CREATE OR REPLACE FUNCTION public.citext(inet)
 RETURNS citext
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$network_show$function$


CREATE OR REPLACE FUNCTION public.citext_cmp(citext, citext)
 RETURNS integer
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_cmp$function$


CREATE OR REPLACE FUNCTION public.citext_eq(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_eq$function$


CREATE OR REPLACE FUNCTION public.citext_ge(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_ge$function$


CREATE OR REPLACE FUNCTION public.citext_gt(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_gt$function$


CREATE OR REPLACE FUNCTION public.citext_hash(citext)
 RETURNS integer
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_hash$function$


CREATE OR REPLACE FUNCTION public.citext_hash_extended(citext, bigint)
 RETURNS bigint
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_hash_extended$function$


CREATE OR REPLACE FUNCTION public.citext_larger(citext, citext)
 RETURNS citext
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_larger$function$


CREATE OR REPLACE FUNCTION public.citext_le(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_le$function$


CREATE OR REPLACE FUNCTION public.citext_lt(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_lt$function$


CREATE OR REPLACE FUNCTION public.citext_ne(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_ne$function$


CREATE OR REPLACE FUNCTION public.citext_pattern_cmp(citext, citext)
 RETURNS integer
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_pattern_cmp$function$


CREATE OR REPLACE FUNCTION public.citext_pattern_ge(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_pattern_ge$function$


CREATE OR REPLACE FUNCTION public.citext_pattern_gt(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_pattern_gt$function$


CREATE OR REPLACE FUNCTION public.citext_pattern_le(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_pattern_le$function$


CREATE OR REPLACE FUNCTION public.citext_pattern_lt(citext, citext)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_pattern_lt$function$


CREATE OR REPLACE FUNCTION public.citext_smaller(citext, citext)
 RETURNS citext
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/citext', $function$citext_smaller$function$


CREATE OR REPLACE FUNCTION public.citextin(cstring)
 RETURNS citext
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$textin$function$


CREATE OR REPLACE FUNCTION public.citextout(citext)
 RETURNS cstring
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$textout$function$


CREATE OR REPLACE FUNCTION public.citextrecv(internal)
 RETURNS citext
 LANGUAGE internal
 STABLE PARALLEL SAFE STRICT
AS $function$textrecv$function$


CREATE OR REPLACE FUNCTION public.citextsend(citext)
 RETURNS bytea
 LANGUAGE internal
 STABLE PARALLEL SAFE STRICT
AS $function$textsend$function$


CREATE OR REPLACE FUNCTION public.claim_outbox_events(p_limit integer DEFAULT 10, p_lease_seconds integer DEFAULT 60)
 RETURNS TABLE(id uuid, event_type text, resource_type text, resource_id uuid, recipient_id uuid, payload jsonb, attempt_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_lease_expires timestamptz := now() + (p_lease_seconds || ' seconds')::interval;
  v_ids uuid[];
  v_rec record;
begin
  select array_agg(src.id) into v_ids
  from (
    select notification_outbox.id
    from public.notification_outbox
    where notification_outbox.status = 'pending'
       or (notification_outbox.status = 'failed'
           and notification_outbox.next_retry_at is not null
           and notification_outbox.next_retry_at <= now())
    order by notification_outbox.created_at
    limit p_limit
    for update skip locked
  ) src;

  if v_ids is null or array_length(v_ids, 1) is null then
    return;
  end if;

  update public.notification_outbox
  set status = 'processing',
      attempts = notification_outbox.attempts + 1,
      last_attempt_at = now(),
      processing_lease_expires_at = v_lease_expires,
      updated_at = now()
  where notification_outbox.id = any(v_ids);

  for v_rec in
    select notification_outbox.id as rec_id,
           notification_outbox.event_type as rec_event_type,
           notification_outbox.resource_type as rec_resource_type,
           notification_outbox.resource_id as rec_resource_id,
           notification_outbox.recipient_id as rec_recipient_id,
           notification_outbox.payload as rec_payload,
           notification_outbox.attempts as rec_attempts
    from public.notification_outbox
    where notification_outbox.id = any(v_ids)
  loop
    id := v_rec.rec_id;
    event_type := v_rec.rec_event_type;
    resource_type := v_rec.rec_resource_type;
    resource_id := v_rec.rec_resource_id;
    recipient_id := v_rec.rec_recipient_id;
    payload := v_rec.rec_payload;
    attempt_count := v_rec.rec_attempts;
    return next;
  end loop;
end;
$function$


CREATE OR REPLACE FUNCTION public.complete_outbox_event(p_event_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  update public.notification_outbox
  set status = 'delivered',
      delivered_at = now(),
      processing_lease_expires_at = null,
      updated_at = now()
  where id = p_event_id and status = 'processing';
end;
$function$


CREATE OR REPLACE FUNCTION public.create_agent_conversation(p_property_id uuid, p_student_id uuid, p_subject text DEFAULT 'Property inquiry'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_agent      uuid;
  v_existing   uuid;
begin
  v_agent := public.self_profile_id();
  if v_agent is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_agent) then raise exception 'Account not active'; end if;
  if not public.has_active_assignment(v_agent, p_property_id) then
    raise exception 'No active assignment for this property';
  end if;

  -- Check for existing conversation
  select id into v_existing
  from public.conversations
  where student_id = p_student_id
    and property_id = p_property_id
    and agent_id = v_agent
  limit 1;
  if v_existing is not null then return v_existing; end if;

  insert into public.conversations (type, property_id, student_id, agent_id, subject)
  values ('student_agent', p_property_id, p_student_id, v_agent, p_subject)
  returning id into v_existing;

  return v_existing;
end;
$function$


CREATE OR REPLACE FUNCTION public.create_booking(p_unit_id uuid, p_property_id uuid, p_check_in date, p_check_out date, p_rental_period rental_period DEFAULT 'annual'::rental_period, p_idempotency_key text DEFAULT NULL::text, p_request_hash text DEFAULT NULL::text, p_hold_minutes integer DEFAULT 30)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor           uuid;
  v_unit            public.units;
  v_property        public.properties;
  v_booking_id      uuid;
  v_reference       text;
  v_existing_id     uuid;
  v_existing_hash   text;
  v_overlap_count   bigint;
  v_expired_released integer;
  v_rent            bigint;
  v_service         bigint;
  v_finding         bigint;
  v_legal           bigint;
  v_caution         bigint;
  v_total           bigint;
  v_referrer        uuid;
  v_service_rate    numeric := 0.0550;
  v_finding_rate    numeric := 0.1000;
  v_rule_version    text := '2026.01';
  v_hold_expires_at timestamptz;
  v_next_ref_seq    bigint;
  v_is_repeat       boolean := false;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'student.bookings.create') then
    raise exception 'Missing permission: student.bookings.create';
  end if;

  if p_idempotency_key is not null then
    select booking_id, request_hash into v_existing_id, v_existing_hash
    from public.booking_idempotency_keys
    where user_id = v_actor and key = p_idempotency_key and operation = 'create_booking'
    for share;
    if v_existing_id is not null then
      if v_existing_hash = p_request_hash then return v_existing_id; end if;
      raise exception 'Idempotency key conflict';
    end if;
  end if;

  if p_check_in >= p_check_out then raise exception 'check_in_date must be before check_out_date'; end if;
  if p_check_in < current_date then raise exception 'check_in_date cannot be in the past'; end if;

  select * into v_property from public.properties where id = p_property_id;
  if not found then raise exception 'Property not found'; end if;
  if v_property.status <> 'published' then raise exception 'Property is not published'; end if;

  select * into v_unit from public.units where id = p_unit_id for update;
  if not found then raise exception 'Unit not found'; end if;
  if v_unit.property_id <> p_property_id then raise exception 'Unit does not belong to the specified property'; end if;
  if v_unit.status not in ('available', 'held') then raise exception 'Unit is not bookable (status: %)', v_unit.status; end if;

  -- Phase 4.1 (migration 0096): release any expired-but-unprocessed holds
  -- on this unit that overlap the requested dates.
  v_expired_released := public.expire_overlapping_holds_for_unit(p_unit_id, p_check_in, p_check_out);

  -- Phase 4: the GiST exclusion constraint (migration 0092) is the
  -- authoritative backstop. This SELECT count remains as a friendlier
  -- error message — it catches overlaps with GENUINELY active bookings
  -- (not expired holds, which we just released above) BEFORE the INSERT
  -- would fail with exclusion_violation.
  select count(*) into v_overlap_count
  from public.bookings b
  join public.booking_items bi on bi.booking_id = b.id
  where bi.unit_id = p_unit_id
    and b.status in ('pending_payment', 'payment_processing', 'confirmed', 'checked_in', 'occupied')
    and not (b.status = 'pending_payment' and b.hold_expires_at is not null and b.hold_expires_at <= now())
    and b.check_in_date < p_check_out
    and b.check_out_date > p_check_in;
  if v_overlap_count > 0 then raise exception 'Unit is not available for the requested dates'; end if;

  -- Cost calculation
  v_rent    := v_unit.rent_kobo;
  v_service := round(v_rent::numeric * v_service_rate)::bigint;
  v_legal   := v_unit.legal_fee_kobo;
  v_caution := v_unit.caution_fee_kobo;

  v_is_repeat := public.has_prior_qualifying_booking(v_actor, p_property_id);
  if v_is_repeat then
    v_finding := 0;
  else
    v_finding := round(v_rent::numeric * v_finding_rate)::bigint;
  end if;

  v_total := v_rent + v_service + v_finding + v_legal + v_caution;

  if not v_is_repeat then
    select referrer_user_id into v_referrer
    from public.referrals
    where referred_user_id = v_actor and status = 'qualified'
    order by attributed_at desc limit 1;
  end if;

  v_next_ref_seq := nextval('public.booking_reference_seq');
  v_reference := 'NL-' || to_char(now(), 'YYYY') || '-' || lpad(v_next_ref_seq::text, 6, '0');
  v_hold_expires_at := now() + (p_hold_minutes || ' minutes')::interval;

  insert into public.bookings (
    reference, student_id, property_id, status,
    check_in_date, check_out_date, rental_period, hold_expires_at
  ) values (
    v_reference, v_actor, p_property_id, 'pending_payment',
    p_check_in, p_check_out, p_rental_period, v_hold_expires_at
  ) returning id into v_booking_id;

  insert into public.booking_items (
    booking_id, property_id, unit_id,
    unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot,
    check_in_date_snapshot, check_out_date_snapshot, status_snapshot
  ) values (
    v_booking_id, p_property_id, p_unit_id,
    v_unit.name, v_unit.unit_type::text, v_unit.rent_kobo,
    p_check_in, p_check_out, 'pending_payment'::booking_status
  );

  -- Phase 4.1 (migration 0098): FIXED column names to match actual schema:
  --   service_fee_rate_pct (not service_rate)
  --   finding_fee_rate_pct (not finding_rate)
  --   fee_rule_version (not rule_version)
  --   referrer_user_id (new — populated from referrals lookup)
  --   currency (new — 'NGN' default for kobo amounts)
  --   rental_period (new — copied from booking)
  --   is_repeat_booking REMOVED (column does not exist)
  insert into public.booking_cost_breakdowns (
    booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo,
    legal_fee_kobo, caution_fee_kobo, total_kobo,
    currency, rental_period,
    service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version
  ) values (
    v_booking_id, v_rent, v_service, v_finding, v_legal, v_caution, v_total,
    'NGN', p_rental_period,
    v_service_rate, v_finding_rate, v_referrer, v_rule_version
  );

  if p_idempotency_key is not null then
    insert into public.booking_idempotency_keys (user_id, key, operation, booking_id, request_hash)
    values (v_actor, p_idempotency_key, 'create_booking', v_booking_id, p_request_hash);
  end if;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (v_booking_id, null, 'pending_payment', v_actor, 'Booking created', 'student_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'booking.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object('unit_id', p_unit_id, 'check_in', p_check_in, 'check_out', p_check_out,
                       'rental_period', p_rental_period, 'hold_expires_at', v_hold_expires_at,
                       'expired_holds_released_inline', v_expired_released)
  );

  return v_booking_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.create_config_draft(p_config_key text, p_value jsonb, p_change_reason text, p_effective_from timestamp with time zone DEFAULT now())
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_def         public.platform_config_definitions;
  v_version_num integer;
  v_draft_id    uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  -- Look up the definition
  select * into v_def from public.platform_config_definitions where key = p_config_key;
  if not found then raise exception 'Unknown configuration key'; end if;

  if not v_def.can_edit_in_production then
    raise exception 'This setting cannot be edited in production';
  end if;

  -- Validate change reason
  if p_change_reason is null or btrim(p_change_reason) = '' then
    raise exception 'Change reason required';
  end if;
  if length(p_change_reason) > 2000 then
    raise exception 'Change reason too long (max 2000 chars)';
  end if;

  -- Basic value validation (full type-specific validation happens in the API
  -- layer via Zod; this is a defense-in-depth check)
  if p_value is null then raise exception 'Value required'; end if;

  -- Validate effective_from is not in the past (no retroactive changes)
  if p_effective_from < now() - interval '1 minute' then
    raise exception 'Effective date cannot be in the past';
  end if;

  -- Compute next version number
  select coalesce(max(version_number), 0) + 1 into v_version_num
  from public.platform_config_versions
  where config_key = p_config_key;

  -- Check for existing pending/draft versions (no overlapping drafts)
  if exists (
    select 1 from public.platform_config_versions
    where config_key = p_config_key
      and status in ('draft', 'pending_approval', 'approved')
  ) then
    raise exception 'A draft or pending version already exists for this key';
  end if;

  insert into public.platform_config_versions (
    config_key, version_number, value, status, effective_from,
    change_reason, created_by
  )
  values (
    p_config_key, v_version_num, p_value, 'draft', p_effective_from,
    p_change_reason, v_actor
  )
  returning id into v_draft_id;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'config.draft_created', v_actor, 'platform_config', v_draft_id, 'info',
    jsonb_build_object('config_key', p_config_key, 'version', v_version_num, 'value', p_value, 'reason', p_change_reason)
  );

  return v_draft_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.create_conversation(p_property_id uuid, p_subject text DEFAULT 'Property inquiry'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor     uuid;
  v_property  public.properties;
  v_landlord  uuid;
  v_existing  uuid;
  v_agent     uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_property from public.properties where id = p_property_id;
  if not found then raise exception 'Property not found'; end if;

  -- Find primary owner
  select landlord_user_id into v_landlord
  from public.property_ownerships
  where property_id = p_property_id and is_primary_owner = true
  limit 1;
  if v_landlord is null then raise exception 'No primary owner for property'; end if;

  -- Check for existing conversation between this student and landlord for this property
  select id into v_existing
  from public.conversations
  where student_id = v_actor
    and property_id = p_property_id
    and landlord_id = v_landlord
    and agent_id is null
  limit 1;
  if v_existing is not null then return v_existing; end if;

  insert into public.conversations (type, property_id, student_id, landlord_id, subject)
  values ('student_landlord', p_property_id, v_actor, v_landlord, p_subject)
  returning id into v_existing;

  return v_existing;
end;
$function$


CREATE OR REPLACE FUNCTION public.create_payment_attempt(p_booking_id uuid)
 RETURNS TABLE(attempt_id uuid, reference text, amount_kobo bigint, currency text, student_email text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_booking     public.bookings;
  v_cost        public.booking_cost_breakdowns;
  v_attempt_id  uuid;
  v_reference   text;
  v_email       text;
  v_next_seq    bigint;
  v_existing_pending uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'student.bookings.create') then
    raise exception 'Missing permission: student.bookings.create';
  end if;

  -- Lock the booking row.
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_booking.student_id <> v_actor then raise exception 'Not your booking'; end if;

  -- Booking must be in an eligible payment state.
  if v_booking.status not in ('pending_payment', 'payment_processing') then
    raise exception 'Booking is not in a payable state (status: %)', v_booking.status;
  end if;

  -- Hold must not have expired.
  if v_booking.hold_expires_at is not null and v_booking.hold_expires_at <= now() then
    raise exception 'Booking hold has expired';
  end if;

  -- Check for an existing pending/init/pending_payment attempt that hasn't
  -- been resolved. If one exists, return it (idempotent replay).
  select id into v_existing_pending
  from public.payment_attempts
  where booking_id = p_booking_id
    and status in ('initialized', 'pending', 'processing')
  order by created_at desc
  limit 1;
  if v_existing_pending is not null then
    -- Return the existing pending attempt (idempotent).
    -- Cast p.email (citext) to text to match the function's declared return
    -- type — without this Postgres raises 42804 on the idempotent replay path.
    return query select
      pa.id, pa.reference, pa.amount_kobo, pa.currency, p.email::text
    from public.payment_attempts pa
    join public.profiles p on p.id = pa.student_id
    where pa.id = v_existing_pending;
    return;
  end if;

  -- Read the immutable cost snapshot.
  select * into v_cost from public.booking_cost_breakdowns where booking_id = p_booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  -- Check for an already-successful payment on this booking.
  if exists (
    select 1 from public.payment_attempts
    where booking_id = p_booking_id and status = 'success'
  ) then
    raise exception 'Booking has already been paid';
  end if;

  -- Generate a unique reference.
  v_next_seq := nextval('public.payment_reference_seq');
  v_reference := 'NL-PAY-' || to_char(now(), 'YYYY') || '-' || lpad(v_next_seq::text, 8, '0');

  -- Get the student's email.
  select email into v_email from public.profiles where id = v_actor;

  -- Insert the attempt.
  insert into public.payment_attempts (
    booking_id, student_id, reference, amount_kobo, currency, status
  ) values (
    p_booking_id, v_actor, v_reference, v_cost.total_kobo, 'NGN', 'initialized'
  ) returning id into v_attempt_id;

  -- Audit.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'payment.attempt_created', v_actor, 'payment_attempt', v_attempt_id, 'info',
    jsonb_build_object('booking_id', p_booking_id, 'reference', v_reference, 'amount_kobo', v_cost.total_kobo)
  );

  return query select v_attempt_id, v_reference, v_cost.total_kobo, 'NGN'::text, v_email;
end;
$function$


CREATE OR REPLACE FUNCTION public.create_property_with_ownership(p_name text, p_property_type property_type, p_description text DEFAULT NULL::text, p_university_id uuid DEFAULT NULL::uuid, p_state_id uuid DEFAULT NULL::uuid, p_city_id uuid DEFAULT NULL::uuid, p_neighbourhood_id uuid DEFAULT NULL::uuid, p_address text DEFAULT NULL::text, p_house_rules text DEFAULT NULL::text, p_contact_phone text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_profile_id uuid;
  v_property_id uuid;
begin
  -- Resolve the authenticated landlord's profile id
  v_profile_id := public.self_profile_id();
  if v_profile_id is null then
    raise exception 'Not authenticated';
  end if;

  -- Verify account is active and has the create permission
  if not public.is_account_active(v_profile_id) then
    raise exception 'Account not active';
  end if;
  if not public.has_permission(v_profile_id, 'landlord.properties.create') then
    raise exception 'Missing permission: landlord.properties.create';
  end if;

  -- Create the property (forced to draft status)
  insert into public.properties (name, description, property_type, status,
    university_id, state_id, city_id, neighbourhood_id, address, house_rules, contact_phone)
  values (p_name, p_description, p_property_type, 'draft',
    p_university_id, p_state_id, p_city_id, p_neighbourhood_id, p_address, p_house_rules, p_contact_phone)
  returning id into v_property_id;

  -- Create the ownership (landlord = self, 100% share, primary owner)
  insert into public.property_ownerships (property_id, landlord_user_id, ownership_share, is_primary_owner)
  values (v_property_id, v_profile_id, 100, true);

  -- Audit the creation (service_role context — auth.uid() is null in SECURITY DEFINER)
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('property.created', v_profile_id, 'property', v_property_id, 'info');

  return v_property_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.create_risk_flag(p_category risk_flag_category, p_severity risk_severity, p_title text, p_description text, p_subject_type text, p_subject_id uuid DEFAULT NULL::uuid, p_evidence jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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
    where public.has_permission(u.id, 'risk.flags.manage_all') and u.account_status = 'active';
  end if;

  return v_flag_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.create_ticket(p_subject text, p_description text, p_category ticket_category, p_priority ticket_priority DEFAULT 'normal'::ticket_priority, p_requester_role text DEFAULT NULL::text, p_booking_id uuid DEFAULT NULL::uuid, p_payment_attempt_id uuid DEFAULT NULL::uuid, p_property_id uuid DEFAULT NULL::uuid, p_review_id uuid DEFAULT NULL::uuid, p_verification_case_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor        uuid;
  v_ticket_id    uuid;
  v_reference    text;
  v_seq          integer;
  v_resolved_priority public.ticket_priority;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'support.tickets.create') then
    raise exception 'Not authorized to create tickets';
  end if;
  if p_subject is null or btrim(p_subject) = '' then raise exception 'Subject required'; end if;
  if length(p_subject) > 200 then raise exception 'Subject too long (max 200 chars)'; end if;
  if p_description is null or btrim(p_description) = '' then raise exception 'Description required'; end if;
  if length(p_description) > 5000 then raise exception 'Description too long (max 5000 chars)'; end if;

  -- Requester can only set 'low' or 'normal' priority. 'high' and 'urgent'
  -- require staff permission (prevent self-escalation).
  v_resolved_priority := p_priority;
  if p_priority in ('high', 'urgent') then
    if not public.has_permission(v_actor, 'support.tickets.assign') then
      v_resolved_priority := 'normal';
    end if;
  end if;

  -- Determine requester_role if not provided: use the user's primary role.
  -- We accept the caller's assertion but validate it's one of the allowed values.
  if p_requester_role is null or p_requester_role not in ('student','landlord','agent') then
    raise exception 'Invalid requester_role';
  end if;

  -- Generate sequential reference: NL-SUP-XXXXXX
  select coalesce(max(seq), 0) + 1 into v_seq
  from (
    select substring(reference from 9)::integer as seq
    from public.support_tickets
    where reference ~ '^NL-SUP-[0-9]+$'
  ) sub;
  v_reference := 'NL-SUP-' || lpad(v_seq::text, 6, '0');

  insert into public.support_tickets (
    reference, subject, description, category, priority, status,
    requester_id, requester_role,
    booking_id, payment_attempt_id, property_id, review_id, verification_case_id,
    sla_due_at
  )
  values (
    v_reference, p_subject, p_description, p_category, v_resolved_priority, 'open',
    v_actor, p_requester_role,
    p_booking_id, p_payment_attempt_id, p_property_id, p_review_id, p_verification_case_id,
    -- SLA: 48 hours for normal priority, 24 for high, 4 for urgent, 72 for low
    case v_resolved_priority::text
      when 'urgent' then now() + interval '4 hours'
      when 'high' then now() + interval '24 hours'
      when 'normal' then now() + interval '48 hours'
      when 'low' then now() + interval '72 hours'
    end
  )
  returning id into v_ticket_id;

  -- Status history: initial 'open'
  insert into public.ticket_status_history (ticket_id, from_status, to_status, changed_by, reason)
  values (v_ticket_id, null, 'open'::public.ticket_status, v_actor, 'Ticket created');

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'support.ticket.created', v_actor, 'support_ticket', v_ticket_id, 'info',
    jsonb_build_object('reference', v_reference, 'category', p_category::text, 'priority', v_resolved_priority::text)
  );

  -- Notify support staff (all active users with support.tickets.read)
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  select 'support.ticket.created', 'support_ticket', v_ticket_id, u.id,
         jsonb_build_object(
           'title', 'New support ticket',
           'message', 'A new ticket was created: ' || v_reference,
           'ticket_id', v_ticket_id,
           'reference', v_reference,
           'category', p_category::text,
           'priority', v_resolved_priority::text
         )
  from public.profiles u
  where public.has_permission(u.id, 'support.tickets.read')
    and u.account_status = 'active';

  return v_ticket_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.date_dist(date, date)
 RETURNS integer
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$date_dist$function$


CREATE OR REPLACE FUNCTION public.edit_review(p_review_id uuid, p_rating integer DEFAULT NULL::integer, p_title text DEFAULT NULL::text, p_body text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor  uuid;
  v_review public.reviews;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;

  select * into v_review from public.reviews where id = p_review_id for update;
  if not found then raise exception 'Review not found'; end if;
  if v_review.student_id <> v_actor then raise exception 'Not your review'; end if;

  -- Editing window: 7 days from creation
  if now() - v_review.created_at > interval '7 days' then
    raise exception 'Editing window has expired (7 days)';
  end if;

  -- No editing after moderation
  if v_review.status in ('hidden', 'removed') then
    raise exception 'Cannot edit a moderated review';
  end if;

  -- Validate rating if provided
  if p_rating is not null and (p_rating < 1 or p_rating > 5) then
    raise exception 'Rating must be 1-5';
  end if;

  -- Apply changes (only non-null fields are updated)
  update public.reviews
  set rating = coalesce(p_rating, rating),
      title = coalesce(p_title, title),
      body = coalesce(p_body, body),
      updated_at = now()
  where id = p_review_id;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'review.submitted', v_actor, 'review', p_review_id, 'info',
    jsonb_build_object('action', 'edit', 'rating', p_rating, 'title_changed', p_title is not null, 'body_changed', p_body is not null)
  );
end;
$function$


CREATE OR REPLACE FUNCTION public.expire_hold(p_booking_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_booking public.bookings;
begin
  -- Worker entry point. Authentication is NOT required (the worker runs as
  -- service_role or postgres). The function is idempotent: re-running on an
  -- already-expired booking is a no-op.
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;
  -- Only pending_payment holds with a past expiry timestamp can be expired.
  if v_booking.status <> 'pending_payment' then
    -- Not a hold — no-op (idempotent).
    return p_booking_id;
  end if;
  if v_booking.hold_expires_at is null or v_booking.hold_expires_at > now() then
    raise exception 'Hold has not expired yet';
  end if;

  update public.bookings
  set status = 'expired',
      hold_expires_at = null,
      updated_at = now()
  where id = p_booking_id;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'expired', null, 'Hold expired', 'system');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('hold.expired', null, 'booking', p_booking_id, 'info');

  return p_booking_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.expire_holds_batch(p_limit integer DEFAULT 100)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_expired_count integer := 0;
  v_booking_id   uuid;
  v_cursor       refcursor;
begin
  -- Phase 4 (migration 0094): batch expiry function for the application's
  -- worker. Idempotent: re-running on already-expired bookings is a no-op
  -- (expire_hold itself checks status and returns gracefully).
  --
  -- We process in batches of p_limit (default 100) to avoid long-running
  -- transactions. Each expiry is its own implicit transaction; if one
  -- fails, the others still succeed (we catch and continue).
  --
  -- The SELECT uses FOR UPDATE SKIP LOCKED so multiple worker instances
  -- can run concurrently without picking up the same holds.
  OPEN v_cursor FOR
    select id from public.bookings
    where status = 'pending_payment'
      and hold_expires_at is not null
      and hold_expires_at <= now()
    order by hold_expires_at
    limit p_limit
    for update skip locked;

  LOOP
    FETCH v_cursor INTO v_booking_id;
    EXIT WHEN v_booking_id IS NULL;
    BEGIN
      PERFORM public.expire_hold(v_booking_id);
      v_expired_count := v_expired_count + 1;
    EXCEPTION WHEN others THEN
      -- Log and continue; do not abort the whole batch on one failure.
      INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
      VALUES ('hold.expire_batch_error', null, 'booking', v_booking_id, 'error',
              jsonb_build_object('error', SQLERRM, 'sqlstate', SQLSTATE));
    END;
  END LOOP;

  CLOSE v_cursor;

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES ('hold.expire_batch_completed', null, 'system', null, 'info',
          jsonb_build_object('expired_count', v_expired_count, 'limit', p_limit));

  RETURN v_expired_count;
end;
$function$


CREATE OR REPLACE FUNCTION public.expire_overlapping_holds_for_unit(p_unit_id uuid, p_check_in date, p_check_out date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_expired_count integer := 0;
  v_booking_id    uuid;
  v_cursor        refcursor;
begin
  -- Phase 4.1 (migration 0096): release expired-but-unprocessed holds on
  -- the given unit that would block a new booking for [p_check_in, p_check_out).
  --
  -- We use FOR UPDATE SKIP LOCKED so that if two concurrent create_booking
  -- calls target the same unit, they don't fight over the same expired
  -- hold — each picks a disjoint set. (If both target the same hold, the
  -- first to acquire the lock expires it; the second's SKIP LOCKED skips
  -- it and the next create_booking step sees status_snapshot='expired'.)
  OPEN v_cursor FOR
    select b.id
    from public.bookings b
    join public.booking_items bi on bi.booking_id = b.id
    where bi.unit_id = p_unit_id
      and b.status = 'pending_payment'
      and b.hold_expires_at is not null
      and b.hold_expires_at <= now()
      and b.check_in_date < p_check_out
      and b.check_out_date > p_check_in
    for update of b skip locked;

  LOOP
    FETCH v_cursor INTO v_booking_id;
    EXIT WHEN v_booking_id IS NULL;
    BEGIN
      -- expire_hold is idempotent, uses SELECT FOR UPDATE internally,
      -- and records status_history + audit_logs. If it raises (e.g.
      -- because another worker already expired the hold between our
      -- SELECT and the call), we catch and continue.
      PERFORM public.expire_hold(v_booking_id);
      v_expired_count := v_expired_count + 1;
    EXCEPTION WHEN others THEN
      -- Log and continue; do not abort the whole create_booking attempt.
      INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
      VALUES ('hold.inline_expire_error', null, 'booking', v_booking_id, 'warning',
              jsonb_build_object('error', SQLERRM, 'sqlstate', SQLSTATE,
                                 'context', 'expire_overlapping_holds_for_unit'));
    END;
  END LOOP;

  CLOSE v_cursor;
  RETURN v_expired_count;
end;
$function$


CREATE OR REPLACE FUNCTION public.fail_outbox_event(p_event_id uuid, p_error_message text, p_max_attempts integer DEFAULT 5)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_attempts integer;
  v_next_retry timestamptz;
begin
  select attempts into v_attempts from public.notification_outbox where id = p_event_id;
  if v_attempts >= p_max_attempts then
    -- Permanently failed — no more retries.
    update public.notification_outbox
    set status = 'failed',
        error_message = p_error_message,
        processing_lease_expires_at = null,
        next_retry_at = null,
        updated_at = now()
    where id = p_event_id;
  else
    -- Exponential backoff: 2^attempts seconds (2, 4, 8, 16, 32...)
    v_next_retry := now() + (power(2, v_attempts) || ' seconds')::interval;
    update public.notification_outbox
    set status = 'failed',
        error_message = p_error_message,
        processing_lease_expires_at = null,
        next_retry_at = v_next_retry,
        updated_at = now()
    where id = p_event_id;
  end if;
end;
$function$


CREATE OR REPLACE FUNCTION public.float4_dist(real, real)
 RETURNS real
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$float4_dist$function$


CREATE OR REPLACE FUNCTION public.float8_dist(double precision, double precision)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$float8_dist$function$


CREATE OR REPLACE FUNCTION public.gbt_bit_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bit_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_bit_consistent(internal, bit, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bit_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_bit_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bit_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_bit_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bit_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_bit_same(gbtreekey_var, gbtreekey_var, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bit_same$function$


CREATE OR REPLACE FUNCTION public.gbt_bit_union(internal, internal)
 RETURNS gbtreekey_var
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bit_union$function$


CREATE OR REPLACE FUNCTION public.gbt_bool_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE STRICT
AS '$libdir/btree_gist', $function$gbt_bool_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_bool_consistent(internal, boolean, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE STRICT
AS '$libdir/btree_gist', $function$gbt_bool_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_bool_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE STRICT
AS '$libdir/btree_gist', $function$gbt_bool_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_bool_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE STRICT
AS '$libdir/btree_gist', $function$gbt_bool_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_bool_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE STRICT
AS '$libdir/btree_gist', $function$gbt_bool_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_bool_same(gbtreekey2, gbtreekey2, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE STRICT
AS '$libdir/btree_gist', $function$gbt_bool_same$function$


CREATE OR REPLACE FUNCTION public.gbt_bool_union(internal, internal)
 RETURNS gbtreekey2
 LANGUAGE c
 IMMUTABLE STRICT
AS '$libdir/btree_gist', $function$gbt_bool_union$function$


CREATE OR REPLACE FUNCTION public.gbt_bpchar_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bpchar_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_bpchar_consistent(internal, character, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bpchar_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_bytea_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bytea_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_bytea_consistent(internal, bytea, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bytea_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_bytea_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bytea_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_bytea_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bytea_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_bytea_same(gbtreekey_var, gbtreekey_var, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bytea_same$function$


CREATE OR REPLACE FUNCTION public.gbt_bytea_union(internal, internal)
 RETURNS gbtreekey_var
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_bytea_union$function$


CREATE OR REPLACE FUNCTION public.gbt_cash_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_cash_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_cash_consistent(internal, money, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_cash_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_cash_distance(internal, money, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_cash_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_cash_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_cash_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_cash_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_cash_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_cash_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_cash_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_cash_same(gbtreekey16, gbtreekey16, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_cash_same$function$


CREATE OR REPLACE FUNCTION public.gbt_cash_union(internal, internal)
 RETURNS gbtreekey16
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_cash_union$function$


CREATE OR REPLACE FUNCTION public.gbt_date_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_date_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_date_consistent(internal, date, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_date_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_date_distance(internal, date, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_date_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_date_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_date_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_date_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_date_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_date_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_date_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_date_same(gbtreekey8, gbtreekey8, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_date_same$function$


CREATE OR REPLACE FUNCTION public.gbt_date_union(internal, internal)
 RETURNS gbtreekey8
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_date_union$function$


CREATE OR REPLACE FUNCTION public.gbt_decompress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_decompress$function$


CREATE OR REPLACE FUNCTION public.gbt_enum_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_enum_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_enum_consistent(internal, anyenum, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_enum_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_enum_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_enum_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_enum_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_enum_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_enum_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_enum_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_enum_same(gbtreekey8, gbtreekey8, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_enum_same$function$


CREATE OR REPLACE FUNCTION public.gbt_enum_union(internal, internal)
 RETURNS gbtreekey8
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_enum_union$function$


CREATE OR REPLACE FUNCTION public.gbt_float4_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float4_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_float4_consistent(internal, real, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float4_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_float4_distance(internal, real, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float4_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_float4_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float4_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_float4_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float4_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_float4_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float4_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_float4_same(gbtreekey8, gbtreekey8, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float4_same$function$


CREATE OR REPLACE FUNCTION public.gbt_float4_union(internal, internal)
 RETURNS gbtreekey8
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float4_union$function$


CREATE OR REPLACE FUNCTION public.gbt_float8_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float8_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_float8_consistent(internal, double precision, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float8_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_float8_distance(internal, double precision, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float8_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_float8_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float8_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_float8_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float8_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_float8_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float8_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_float8_same(gbtreekey16, gbtreekey16, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float8_same$function$


CREATE OR REPLACE FUNCTION public.gbt_float8_union(internal, internal)
 RETURNS gbtreekey16
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_float8_union$function$


CREATE OR REPLACE FUNCTION public.gbt_inet_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_inet_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_inet_consistent(internal, inet, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_inet_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_inet_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_inet_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_inet_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_inet_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_inet_same(gbtreekey16, gbtreekey16, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_inet_same$function$


CREATE OR REPLACE FUNCTION public.gbt_inet_union(internal, internal)
 RETURNS gbtreekey16
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_inet_union$function$


CREATE OR REPLACE FUNCTION public.gbt_int2_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int2_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_int2_consistent(internal, smallint, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int2_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_int2_distance(internal, smallint, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int2_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_int2_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int2_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_int2_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int2_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_int2_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int2_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_int2_same(gbtreekey4, gbtreekey4, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int2_same$function$


CREATE OR REPLACE FUNCTION public.gbt_int2_union(internal, internal)
 RETURNS gbtreekey4
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int2_union$function$


CREATE OR REPLACE FUNCTION public.gbt_int4_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int4_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_int4_consistent(internal, integer, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int4_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_int4_distance(internal, integer, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int4_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_int4_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int4_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_int4_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int4_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_int4_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int4_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_int4_same(gbtreekey8, gbtreekey8, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int4_same$function$


CREATE OR REPLACE FUNCTION public.gbt_int4_union(internal, internal)
 RETURNS gbtreekey8
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int4_union$function$


CREATE OR REPLACE FUNCTION public.gbt_int8_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int8_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_int8_consistent(internal, bigint, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int8_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_int8_distance(internal, bigint, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int8_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_int8_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int8_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_int8_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int8_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_int8_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int8_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_int8_same(gbtreekey16, gbtreekey16, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int8_same$function$


CREATE OR REPLACE FUNCTION public.gbt_int8_union(internal, internal)
 RETURNS gbtreekey16
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_int8_union$function$


CREATE OR REPLACE FUNCTION public.gbt_intv_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_intv_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_intv_consistent(internal, interval, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_intv_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_intv_decompress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_intv_decompress$function$


CREATE OR REPLACE FUNCTION public.gbt_intv_distance(internal, interval, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_intv_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_intv_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_intv_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_intv_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_intv_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_intv_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_intv_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_intv_same(gbtreekey32, gbtreekey32, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_intv_same$function$


CREATE OR REPLACE FUNCTION public.gbt_intv_union(internal, internal)
 RETURNS gbtreekey32
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_intv_union$function$


CREATE OR REPLACE FUNCTION public.gbt_macad8_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad8_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_macad8_consistent(internal, macaddr8, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad8_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_macad8_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad8_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_macad8_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad8_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_macad8_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad8_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_macad8_same(gbtreekey16, gbtreekey16, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad8_same$function$


CREATE OR REPLACE FUNCTION public.gbt_macad8_union(internal, internal)
 RETURNS gbtreekey16
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad8_union$function$


CREATE OR REPLACE FUNCTION public.gbt_macad_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_macad_consistent(internal, macaddr, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_macad_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_macad_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_macad_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_macad_same(gbtreekey16, gbtreekey16, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad_same$function$


CREATE OR REPLACE FUNCTION public.gbt_macad_union(internal, internal)
 RETURNS gbtreekey16
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_macad_union$function$


CREATE OR REPLACE FUNCTION public.gbt_numeric_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_numeric_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_numeric_consistent(internal, numeric, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_numeric_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_numeric_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_numeric_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_numeric_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_numeric_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_numeric_same(gbtreekey_var, gbtreekey_var, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_numeric_same$function$


CREATE OR REPLACE FUNCTION public.gbt_numeric_union(internal, internal)
 RETURNS gbtreekey_var
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_numeric_union$function$


CREATE OR REPLACE FUNCTION public.gbt_oid_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_oid_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_oid_consistent(internal, oid, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_oid_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_oid_distance(internal, oid, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_oid_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_oid_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_oid_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_oid_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_oid_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_oid_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_oid_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_oid_same(gbtreekey8, gbtreekey8, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_oid_same$function$


CREATE OR REPLACE FUNCTION public.gbt_oid_union(internal, internal)
 RETURNS gbtreekey8
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_oid_union$function$


CREATE OR REPLACE FUNCTION public.gbt_text_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_text_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_text_consistent(internal, text, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_text_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_text_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_text_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_text_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_text_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_text_same(gbtreekey_var, gbtreekey_var, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_text_same$function$


CREATE OR REPLACE FUNCTION public.gbt_text_union(internal, internal)
 RETURNS gbtreekey_var
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_text_union$function$


CREATE OR REPLACE FUNCTION public.gbt_time_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_time_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_time_consistent(internal, time without time zone, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_time_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_time_distance(internal, time without time zone, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_time_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_time_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_time_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_time_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_time_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_time_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_time_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_time_same(gbtreekey16, gbtreekey16, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_time_same$function$


CREATE OR REPLACE FUNCTION public.gbt_time_union(internal, internal)
 RETURNS gbtreekey16
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_time_union$function$


CREATE OR REPLACE FUNCTION public.gbt_timetz_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_timetz_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_timetz_consistent(internal, time with time zone, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_timetz_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_ts_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_ts_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_ts_consistent(internal, timestamp without time zone, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_ts_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_ts_distance(internal, timestamp without time zone, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_ts_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_ts_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_ts_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_ts_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_ts_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_ts_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_ts_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_ts_same(gbtreekey16, gbtreekey16, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_ts_same$function$


CREATE OR REPLACE FUNCTION public.gbt_ts_union(internal, internal)
 RETURNS gbtreekey16
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_ts_union$function$


CREATE OR REPLACE FUNCTION public.gbt_tstz_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_tstz_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_tstz_consistent(internal, timestamp with time zone, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_tstz_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_tstz_distance(internal, timestamp with time zone, smallint, oid, internal)
 RETURNS double precision
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_tstz_distance$function$


CREATE OR REPLACE FUNCTION public.gbt_uuid_compress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_uuid_compress$function$


CREATE OR REPLACE FUNCTION public.gbt_uuid_consistent(internal, uuid, smallint, oid, internal)
 RETURNS boolean
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_uuid_consistent$function$


CREATE OR REPLACE FUNCTION public.gbt_uuid_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_uuid_fetch$function$


CREATE OR REPLACE FUNCTION public.gbt_uuid_penalty(internal, internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_uuid_penalty$function$


CREATE OR REPLACE FUNCTION public.gbt_uuid_picksplit(internal, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_uuid_picksplit$function$


CREATE OR REPLACE FUNCTION public.gbt_uuid_same(gbtreekey32, gbtreekey32, internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_uuid_same$function$


CREATE OR REPLACE FUNCTION public.gbt_uuid_union(internal, internal)
 RETURNS gbtreekey32
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_uuid_union$function$


CREATE OR REPLACE FUNCTION public.gbt_var_decompress(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_var_decompress$function$


CREATE OR REPLACE FUNCTION public.gbt_var_fetch(internal)
 RETURNS internal
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbt_var_fetch$function$


CREATE OR REPLACE FUNCTION public.gbtreekey16_in(cstring)
 RETURNS gbtreekey16
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_in$function$


CREATE OR REPLACE FUNCTION public.gbtreekey16_out(gbtreekey16)
 RETURNS cstring
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_out$function$


CREATE OR REPLACE FUNCTION public.gbtreekey2_in(cstring)
 RETURNS gbtreekey2
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_in$function$


CREATE OR REPLACE FUNCTION public.gbtreekey2_out(gbtreekey2)
 RETURNS cstring
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_out$function$


CREATE OR REPLACE FUNCTION public.gbtreekey32_in(cstring)
 RETURNS gbtreekey32
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_in$function$


CREATE OR REPLACE FUNCTION public.gbtreekey32_out(gbtreekey32)
 RETURNS cstring
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_out$function$


CREATE OR REPLACE FUNCTION public.gbtreekey4_in(cstring)
 RETURNS gbtreekey4
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_in$function$


CREATE OR REPLACE FUNCTION public.gbtreekey4_out(gbtreekey4)
 RETURNS cstring
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_out$function$


CREATE OR REPLACE FUNCTION public.gbtreekey8_in(cstring)
 RETURNS gbtreekey8
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_in$function$


CREATE OR REPLACE FUNCTION public.gbtreekey8_out(gbtreekey8)
 RETURNS cstring
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_out$function$


CREATE OR REPLACE FUNCTION public.gbtreekey_var_in(cstring)
 RETURNS gbtreekey_var
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_in$function$


CREATE OR REPLACE FUNCTION public.gbtreekey_var_out(gbtreekey_var)
 RETURNS cstring
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$gbtreekey_out$function$


CREATE OR REPLACE FUNCTION public.get_active_config_value(p_config_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_value jsonb;
begin
  select value into v_value
  from public.platform_config_versions
  where config_key = p_config_key
    and status = 'active'
    and effective_from <= now()
    and (effective_to is null or effective_to > now())
  order by effective_from desc
  limit 1;

  if v_value is null then
    -- Fall back to the definition's default value
    select default_value into v_value
    from public.platform_config_definitions
    where key = p_config_key;
  end if;

  return v_value;
end;
$function$


CREATE OR REPLACE FUNCTION public.get_booking_pricing(p_unit_id uuid, p_check_in date DEFAULT NULL::date, p_check_out date DEFAULT NULL::date, p_rental_period rental_period DEFAULT 'annual'::rental_period, p_student_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(rent_kobo bigint, service_fee_kobo bigint, finding_fee_kobo bigint, legal_fee_kobo bigint, caution_fee_kobo bigint, total_kobo bigint, currency text, rental_period rental_period, service_fee_rate_pct numeric, finding_fee_rate_pct numeric, referrer_user_id uuid, fee_rule_version text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_rent        bigint;
  v_service     bigint;
  v_finding     bigint;
  v_legal       bigint;
  v_caution     bigint;
  v_total       bigint;
  v_service_rate numeric := 0.0550;
  v_finding_rate numeric := 0.1000;
  v_rule_version text := '2026.01';
  v_referrer    uuid;
  v_is_repeat   boolean := false;
begin
  -- Resolve the unit + rent
  -- FIX: alias the table as 'u' and qualify ALL column references because
  -- the function's return type (TABLE(rent_kobo, caution_fee_kobo, ...))
  -- creates PL/pgSQL variables with the same names as the units table columns.
  select u.rent_kobo, u.caution_fee_kobo, u.legal_fee_kobo into v_rent, v_caution, v_legal
  from public.units u where u.id = p_unit_id;
  if not found then raise exception 'Unit not found'; end if;

  -- Default dates
  if p_check_in is null then p_check_in := current_date; end if;
  if p_check_out is null then
    p_check_out := case p_rental_period
      when 'annual' then p_check_in + interval '365 days'
      when 'quarterly' then p_check_in + interval '91 days'
      when 'semester' then p_check_in + interval '152 days'
      when 'monthly' then p_check_in + interval '30 days'
    end;
  end if;

  -- Check for prior qualifying booking at this property (same-property waiver)
  if p_student_id is not null then
    select exists (
      select 1 from public.bookings b
      join public.booking_items bi on bi.booking_id = b.id
      where bi.unit_id = p_unit_id
        and b.student_id = p_student_id
        and b.status in ('confirmed','checked_in','occupied','checked_out','completed')
    ) into v_is_repeat;
  end if;

  -- Compute fees
  v_service := round(v_rent * v_service_rate)::bigint;
  if v_is_repeat then
    v_finding := 0;
  else
    v_finding := round(v_rent * v_finding_rate)::bigint;
  end if;

  v_total := v_rent + v_service + v_finding + v_legal + v_caution;

  -- Referral eligibility (only for initial bookings).
  -- FIX: alias the table as 'r' and qualify the column as 'r.referrer_user_id'
  -- to avoid ambiguity with the PL/pgSQL variable created by the return type.
  if not v_is_repeat and p_student_id is not null then
    select r.referrer_user_id into v_referrer
    from public.referrals r
    where r.referred_user_id = p_student_id
      and r.status = 'qualified'
    order by r.attributed_at desc
    limit 1;
  end if;

  return query select
    v_rent, v_service, v_finding, v_legal, v_caution, v_total,
    'NGN', p_rental_period, v_service_rate, v_finding_rate,
    v_referrer, v_rule_version;
end;
$function$


CREATE OR REPLACE FUNCTION public.get_property_review_aggregate(p_property_id uuid)
 RETURNS TABLE(avg_rating numeric, review_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  return query select
    round(avg(rating)::numeric, 1),
    count(*)
  from public.reviews
  where property_id = p_property_id
    and status = 'published';
end;
$function$


CREATE OR REPLACE FUNCTION public.get_user_balance(p_user_id uuid, p_party_type payout_party_type)
 RETURNS TABLE(gross_allocated_kobo bigint, pending_payout_kobo bigint, approved_payout_kobo bigint, paid_kobo bigint, available_kobo bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor      uuid;
  v_gross      bigint := 0;
  v_pending    bigint := 0;
  v_approved   bigint := 0;
  v_paid       bigint := 0;
begin
  -- Phase 3 hardening (migration 0090): caller-identity check.
  -- The caller must either be querying their own balance or hold
  -- admin.finance.read_all permission to view another user's balance.
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if p_user_id <> v_actor
     and not public.has_permission(v_actor, 'admin.finance.read_all')
  then
    raise exception 'Not authorized to view this user''s balance';
  end if;

  -- Gross allocated = sum of credits to the user's payable account.
  if p_party_type = 'landlord' then
    -- Landlord: rent + legal fee credits for bookings on their properties.
    select coalesce(sum(e.credit_kobo), 0) into v_gross
    from public.financial_ledger_entries e
    join public.bookings b on b.id = e.booking_id
    where e.account_code in ('3000', '3100')
      and public.owns_property(p_user_id, b.property_id)
      and e.reversal_of_id is null;
  else -- referrer
    select coalesce(sum(e.credit_kobo), 0) into v_gross
    from public.financial_ledger_entries e
    join public.booking_financial_allocations a on a.booking_id = e.booking_id
    where e.account_code = '4000'
      and a.referrer_user_id = p_user_id
      and e.reversal_of_id is null;
  end if;

  -- Pending/approved/paid payouts
  select
    coalesce(sum(case when status = 'pending' then amount_kobo else 0 end), 0),
    coalesce(sum(case when status = 'approved' then amount_kobo else 0 end), 0),
    coalesce(sum(case when status = 'executed' then amount_kobo else 0 end), 0)
  into v_pending, v_approved, v_paid
  from public.payout_requests
  where request_user_id = p_user_id and party_type = p_party_type;

  -- Available = gross - pending - approved - paid
  return query select v_gross, v_pending, v_approved, v_paid, v_gross - v_pending - v_approved - v_paid;
end;
$function$


CREATE OR REPLACE FUNCTION public.handle_auth_user_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_profile_id uuid;
  v_has_active_role boolean := false;
  v_current_status public.account_status;
begin
  if TG_OP = 'INSERT' then
    insert into public.profiles (auth_user_id, email, first_name, last_name,
                                 account_status, email_verified_at, phone_verified_at)
    values (
      new.id,
      new.email,
      nullif(coalesce(new.raw_user_meta_data->>'first_name',
                      new.raw_user_meta_data->>'firstName'), ''),
      nullif(coalesce(new.raw_user_meta_data->>'last_name',
                      new.raw_user_meta_data->>'lastName'), ''),
      case when new.email_confirmed_at is not null
           then 'active'::public.account_status
           else 'pending_verification'::public.account_status end,
      new.email_confirmed_at,
      new.phone_confirmed_at
    )
    on conflict (auth_user_id) do update
      set email = excluded.email,
          email_verified_at = excluded.email_verified_at,
          phone_verified_at = excluded.phone_verified_at,
          updated_at = now()
    returning id into v_profile_id;
    return new;

  elsif TG_OP = 'UPDATE' then
    -- Resolve the profile id for this auth user.
    select id into v_profile_id from public.profiles where auth_user_id = new.id;
    if v_profile_id is null then
      return new;
    end if;

    -- Check whether the user has at least one ACTIVE role assignment.
    select exists (
      select 1 from public.user_roles
      where user_id = v_profile_id
        and status = 'active'
    ) into v_has_active_role;

    -- Read the current account_status so we only transition pending -> active.
    select account_status into v_current_status
    from public.profiles where id = v_profile_id;

    -- Sync auth-derived fields AND conditionally activate.
    -- FIX: auth.users has `phone_confirmed_at`, NOT `phone_verified_at`.
    -- The INSERT branch above already used the correct name; the UPDATE
    -- branch previously had a typo (new.phone_verified_at) that caused
    -- every UPDATE on auth.users to fail.
    update public.profiles
      set email = new.email,
          email_verified_at = new.email_confirmed_at,
          phone_verified_at = new.phone_confirmed_at,
          account_status = case
            when new.email_confirmed_at is not null
                 and v_has_active_role
                 and v_current_status = 'pending_verification'::public.account_status
              then 'active'::public.account_status
            else public.profiles.account_status
          end,
          updated_at = now()
      where auth_user_id = new.id;

    return new;
  end if;
  return null;
end;
$function$


CREATE OR REPLACE FUNCTION public.has_active_assignment(p_user uuid, p_property_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1 from public.property_agent_assignments paa
    join public.profiles p on p.id = paa.agent_user_id
    where (p.id = p_user or p.auth_user_id = p_user)
      and paa.property_id = p_property_id
      and paa.status = 'approved'
      and paa.starts_at <= current_date
      and (paa.expires_at is null or paa.expires_at >= current_date)
  )
$function$


CREATE OR REPLACE FUNCTION public.has_permission(p_user uuid DEFAULT auth.uid(), p_permission text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_profile_id uuid;
  v_has boolean := false;
  v_denied boolean := false;
begin
  -- Resolve p_user to a profiles.id (handles both profiles.id and auth.users.id)
  select id into v_profile_id from public.profiles
  where id = p_user or auth_user_id = p_user limit 1;
  if v_profile_id is null then
    return false;
  end if;

  if not public.is_account_active(v_profile_id) then
    return false;
  end if;

  -- explicit deny wins
  select exists (
    select 1 from public.user_permissions up
    join public.permissions p on p.id = up.permission_id
    where up.user_id = v_profile_id and p.code = p_permission and up.granted = false
  ) into v_denied;
  if v_denied then return false; end if;

  -- explicit grant
  select exists (
    select 1 from public.user_permissions up
    join public.permissions p on p.id = up.permission_id
    where up.user_id = v_profile_id and p.code = p_permission and up.granted = true
  ) into v_has;
  if v_has then return true; end if;

  -- role-granted
  select exists (
    select 1
    from public.user_roles ur
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id
    where ur.user_id = v_profile_id
      and ur.status = 'active'
      and (ur.expires_at is null or ur.expires_at > now())
      and p.code = p_permission
  ) into v_has;
  return v_has;
end;
$function$


CREATE OR REPLACE FUNCTION public.has_prior_qualifying_booking(p_student_id uuid, p_property_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1
    from public.bookings b
    where b.student_id = p_student_id
      and b.property_id = p_property_id
      and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed')
  ) or exists (
    select 1
    from public.bookings b
    join public.booking_financial_allocations a on a.booking_id = b.id
    where b.student_id = p_student_id
      and b.property_id = p_property_id
      and b.status in ('pending_payment', 'payment_processing')
  );
$function$


CREATE OR REPLACE FUNCTION public.has_role(p_user uuid DEFAULT auth.uid(), p_role text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where (p.id = p_user or p.auth_user_id = p_user)
      and r.name = p_role
      and ur.status = 'active'
      and (ur.expires_at is null or ur.expires_at > now())
  )
$function$


CREATE OR REPLACE FUNCTION public.int2_dist(smallint, smallint)
 RETURNS smallint
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$int2_dist$function$


CREATE OR REPLACE FUNCTION public.int4_dist(integer, integer)
 RETURNS integer
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$int4_dist$function$


CREATE OR REPLACE FUNCTION public.int8_dist(bigint, bigint)
 RETURNS bigint
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$int8_dist$function$


CREATE OR REPLACE FUNCTION public.interval_dist(interval, interval)
 RETURNS interval
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$interval_dist$function$


CREATE OR REPLACE FUNCTION public.is_account_active(p_user uuid DEFAULT auth.uid())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1 from public.profiles
    where (id = p_user or auth_user_id = p_user) and account_status = 'active'
  )
$function$


CREATE OR REPLACE FUNCTION public.is_authorized_admin(p_user_id uuid DEFAULT auth.uid(), p_permission text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if p_user_id is null or p_permission is null then return false; end if;

  -- Account must be active.
  if not public.is_account_active(p_user_id) then return false; end if;

  -- Must hold at least one admin role.
  if not exists (
    select 1 from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user_id
      and ur.status = 'active'
      and r.name in ('support_admin','operations_admin','verification_officer',
                     'finance_admin','risk_admin','super_admin','root_admin')
  ) then return false; end if;

  -- Must hold the specific permission.
  return public.has_permission(p_user_id, p_permission);
end;
$function$


CREATE OR REPLACE FUNCTION public.is_same_property_repeat(p_student_id uuid, p_property_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1
    from public.bookings b
    join public.booking_financial_allocations a on a.booking_id = b.id
    where b.student_id = p_student_id
      and b.property_id = p_property_id
      and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed')
  );
$function$


CREATE OR REPLACE FUNCTION public.is_ticket_participant(p_user uuid, p_ticket_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1 from public.support_tickets t
    where t.id = p_ticket_id
    and (
      t.requester_id = p_user
      or t.assigned_to = p_user
      or public.has_permission(p_user, 'support.tickets.read')
    )
  );
$function$


CREATE OR REPLACE FUNCTION public.is_verified(p_user uuid, p_type text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select case p_type
    when 'student'  then exists (
      select 1 from public.student_profiles sp
      join public.profiles p on p.id = sp.user_id
      where (p.id = p_user or p.auth_user_id = p_user) and sp.verification_status = 'approved')
    when 'landlord' then exists (
      select 1 from public.landlord_profiles lp
      join public.profiles p on p.id = lp.user_id
      where (p.id = p_user or p.auth_user_id = p_user) and lp.verification_status = 'approved')
    when 'agent'    then exists (
      select 1 from public.agent_profiles ap
      join public.profiles p on p.id = ap.user_id
      where (p.id = p_user or p.auth_user_id = p_user) and ap.verification_status = 'approved')
    else false end
$function$


CREATE OR REPLACE FUNCTION public.issue_admin_invitation(p_invitee_email citext, p_role_name text, p_reason text, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid, p_expires_after_days integer DEFAULT 7)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor           uuid;
  v_role            public.roles;
  v_existing_id     uuid;
  v_invitation_id   uuid;
  v_invitee_profile uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  -- Reason required (matches assign_role pattern)
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 2000 then
    raise exception 'Reason exceeds 2000 characters';
  end if;

  -- Email format
  if p_invitee_email is null or p_invitee_email !~ '^[^@]+@[^@]+\.[^@]+$' then
    raise exception 'Invalid invitee email format';
  end if;

  -- Self-invitation forbidden (defense-in-depth — the unique index would
  -- also catch this, but we want a friendly error).
  select id into v_invitee_profile from public.profiles
    where email = p_invitee_email limit 1;
  if v_invitee_profile = v_actor then
    raise exception 'Cannot invite yourself';
  end if;

  -- Resolve role
  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  -- Authorization
  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.assign_root') then
      raise exception 'Missing permission: admin.roles.assign_root';
    end if;
  else
    if not public.has_permission(v_actor, 'admin.roles.assign') then
      raise exception 'Missing permission: admin.roles.assign';
    end if;
    if v_role.is_assignable_via_api = false then
      raise exception 'Role % is not assignable via the API', p_role_name;
    end if;
  end if;

  -- Expiry bounds
  if p_expires_after_days < 1 or p_expires_after_days > 30 then
    raise exception 'Invitation expiry must be between 1 and 30 days';
  end if;

  -- If the invitee already has a profile and already actively holds this role,
  -- refuse the invitation (no-op invitation).
  if v_invitee_profile is not null then
    if public.has_role(v_invitee_profile, p_role_name) then
      raise exception 'Invitee already holds role % actively', p_role_name;
    end if;
  end if;

  -- Insert the invitation (the unique partial index backstops concurrent inserts)
  insert into public.admin_invitations (
    invited_by, invited_role_name, invitee_email, invitee_profile_id,
    invitation_reason, expires_at, correlation_id
  )
  values (
    v_actor, p_role_name, p_invitee_email, v_invitee_profile,
    p_reason, now() + make_interval(days => p_expires_after_days),
    p_correlation_id
  )
  returning id into v_invitation_id;

  -- Audit log
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  values (
    'admin.invitation_issued', v_actor, 'admin_invitation', v_invitation_id, 'warning',
    jsonb_build_object(
      'invitee_email', p_invitee_email,
      'invited_role', p_role_name,
      'expires_at', now() + make_interval(days => p_expires_after_days)
    ),
    p_user_agent, p_correlation_id
  );

  return v_invitation_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.landlord_check_in(p_booking_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_booking public.bookings;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'landlord.bookings.checkin') then
    raise exception 'Missing permission: landlord.bookings.checkin';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if not public.owns_property(v_actor, v_booking.property_id) then
    raise exception 'Not your property';
  end if;
  if v_booking.status <> 'confirmed' then
    raise exception 'Booking cannot be checked in from status %', v_booking.status;
  end if;

  update public.bookings set status = 'checked_in', updated_at = now() where id = p_booking_id;

  insert into public.booking_checkins (booking_id, checked_in_by) values (p_booking_id, v_actor);

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'checked_in', v_actor, 'Landlord check-in', 'landlord_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('booking.checked_in', v_actor, 'booking', p_booking_id, 'info');

  return p_booking_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.landlord_check_out(p_booking_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_booking public.bookings;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'landlord.bookings.checkout') then
    raise exception 'Missing permission: landlord.bookings.checkout';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if not public.owns_property(v_actor, v_booking.property_id) then
    raise exception 'Not your property';
  end if;
  if v_booking.status not in ('checked_in', 'occupied') then
    raise exception 'Booking cannot be checked out from status %', v_booking.status;
  end if;

  update public.bookings set status = 'checked_out', updated_at = now() where id = p_booking_id;

  insert into public.booking_checkouts (booking_id, checked_out_by) values (p_booking_id, v_actor);

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (p_booking_id, v_booking.status, 'checked_out', v_actor, 'Landlord check-out', 'landlord_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('booking.checked_out', v_actor, 'booking', p_booking_id, 'info');

  return p_booking_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.log_audit_event(p_action text, p_resource_type text DEFAULT NULL::text, p_resource_id uuid DEFAULT NULL::uuid, p_severity audit_severity DEFAULT 'info'::audit_severity, p_metadata jsonb DEFAULT '{}'::jsonb, p_actor_user_id uuid DEFAULT NULL::uuid, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_event public.audit_event_type;
  v_actor uuid;
  v_uid uuid := auth.uid();
  v_user_events text[] := array[
    'user.login','user.logout','user.profile_update','user.password_change',
    'user.preferences_update','user.account_deletion_requested'
  ];
  v_id uuid;
begin
  v_event := p_action::public.audit_event_type;

  if v_uid is not null then
    select id into v_actor from public.profiles where auth_user_id = v_uid;
    if v_actor is null then
      raise exception 'authenticated caller has no profile';
    end if;
    if not array[v_event::text] <@ v_user_events then
      raise exception 'authenticated callers may only log user-level audit events; % requires service_role', p_action;
    end if;
  else
    v_actor := p_actor_user_id;
    if v_actor is null then
      raise exception 'service_role audit call requires p_actor_user_id';
    end if;
  end if;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id,
    severity, new_value, ip_address, user_agent, correlation_id
  )
  values (
    p_action, v_actor, p_resource_type, p_resource_id, p_severity, p_metadata,
    nullif(inet_client_addr(), '::0.0.0.0'::inet),
    p_user_agent,
    p_correlation_id
  )
  returning id into v_id;

  return v_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.log_audit_event(p_action text, p_resource_type text DEFAULT NULL::text, p_resource_id uuid DEFAULT NULL::uuid, p_severity audit_severity DEFAULT 'info'::audit_severity, p_metadata jsonb DEFAULT '{}'::jsonb, p_actor_user_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_event public.audit_event_type;
  v_actor uuid;
  v_uid uuid := auth.uid();
  v_user_events text[] := array[
    'user.login','user.logout','user.profile_update','user.password_change',
    'user.preferences_update','user.account_deletion_requested'
  ];
  v_id uuid;
begin
  -- validate action is a known event type
  v_event := p_action::public.audit_event_type;

  if v_uid is not null then
    -- authenticated caller: actor = self, only user-level events allowed
    select id into v_actor from public.profiles where auth_user_id = v_uid;
    if v_actor is null then
      raise exception 'authenticated caller has no profile';
    end if;
    if not array[v_event::text] <@ v_user_events then
      raise exception 'authenticated callers may only log user-level audit events; % requires service_role', p_action;
    end if;
  else
    -- service_role caller (trusted server-side): actor must be supplied
    v_actor := p_actor_user_id;
    if v_actor is null then
      raise exception 'service_role audit call requires p_actor_user_id';
    end if;
  end if;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id,
    severity, new_value, ip_address)
  values (p_action, v_actor, p_resource_type, p_resource_id, p_severity, p_metadata,
    nullif(inet_client_addr(), '::0.0.0.0'::inet))
  returning id into v_id;

  return v_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.log_security_event(p_category security_event_category, p_description text, p_outcome security_event_outcome DEFAULT 'blocked'::security_event_outcome, p_severity audit_severity DEFAULT 'warning'::audit_severity, p_actor_user_id uuid DEFAULT NULL::uuid, p_actor_type text DEFAULT 'user'::text, p_resource_type text DEFAULT NULL::text, p_resource_id uuid DEFAULT NULL::uuid, p_ip_address inet DEFAULT NULL::inet, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_id      uuid;
  v_meta    jsonb := p_metadata;
  v_self    uuid;
begin
  if p_actor_user_id is null and p_actor_type in ('user','service_worker') then
    v_self := public.self_profile_id();
    if v_self is not null then
      p_actor_user_id := v_self;
    end if;
  end if;

  -- Redact obvious secret keys from metadata (defence-in-depth).
  -- to_jsonb() wraps the redaction string as a JSON string value so the
  -- `***` is not parsed as JSON syntax.
  if v_meta is not null then
    select jsonb_object_agg(key,
      case
        when lower(key) ~ '(password|secret|token|cvv|pan|card|key|authorization)'
          then to_jsonb('***REDACTED***'::text)
        else value
      end) into v_meta
    from jsonb_each(v_meta);
  end if;

  insert into public.security_events
    (category, outcome, severity, description,
     actor_user_id, actor_type, resource_type, resource_id,
     ip_address, user_agent, correlation_id, metadata)
  values
    (p_category, p_outcome, p_severity, p_description,
     p_actor_user_id, p_actor_type, p_resource_type, p_resource_id,
     p_ip_address, p_user_agent, p_correlation_id, coalesce(v_meta,'{}'::jsonb))
  returning id into v_id;

  return v_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.mark_conversation_read(p_conversation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;

  insert into public.conversation_read_state (conversation_id, user_id, last_read_at)
  values (p_conversation_id, v_actor, now())
  on conflict (conversation_id, user_id)
  do update set last_read_at = now();
end;
$function$


CREATE OR REPLACE FUNCTION public.mark_message_delivered(p_message_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  update public.messages
  set status = 'delivered'
  where id = p_message_id
    and status = 'sent'
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id
      and (c.student_id = v_actor or c.landlord_id = v_actor
           or c.agent_id = v_actor or public.owns_property(v_actor, c.property_id))
    );
end;
$function$


CREATE OR REPLACE FUNCTION public.mark_message_read(p_message_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  update public.messages
  set status = 'read'
  where id = p_message_id
    and status in ('sent', 'delivered')
    and sender_id <> v_actor
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id
      and (c.student_id = v_actor or c.landlord_id = v_actor
           or c.agent_id = v_actor or public.owns_property(v_actor, c.property_id))
    );
end;
$function$


CREATE OR REPLACE FUNCTION public.moderate_review(p_review_id uuid, p_new_status review_status, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor        uuid;
  v_review       public.reviews;
  v_prev_status  public.review_status;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'admin.reviews.moderate') then
    raise exception 'Not authorized to moderate reviews';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Moderation reason required';
  end if;
  if length(p_reason) > 2000 then
    raise exception 'Reason too long (max 2000 chars)';
  end if;
  if p_new_status not in ('published','hidden','removed') then
    raise exception 'Invalid target status for moderation';
  end if;

  select * into v_review from public.reviews where id = p_review_id for update;
  if not found then raise exception 'Review not found'; end if;

  v_prev_status := v_review.status;
  if v_prev_status = p_new_status then
    raise exception 'Review already in requested status';
  end if;
  if v_prev_status = 'draft' or p_new_status = 'draft' then
    raise exception 'Cannot moderate into or out of draft status';
  end if;
  if v_review.student_id = v_actor then
    raise exception 'Cannot moderate your own review';
  end if;

  update public.reviews
  set status = p_new_status,
      updated_at = now()
  where id = p_review_id;

  -- Audit: record moderator, prior + new status, reason. Use new_value
  -- (jsonb) for the structured payload. Severity MUST be one of
  -- info|warning|critical — 'info' is correct for a moderation decision.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'review.moderated', v_actor, 'review', p_review_id, 'info',
    jsonb_build_object(
      'previous_status', v_prev_status::text,
      'new_status', p_new_status::text,
      'reason', p_reason
    )
  );

  -- Notify the review's student of the moderation decision (without leaking
  -- moderator identity into the in-app payload).
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  values ('review.moderated', 'review', p_review_id, v_review.student_id,
          jsonb_build_object(
            'title', 'Review update',
            'message', case p_new_status::text
              when 'hidden'  then 'Your review was hidden by moderation.'
              when 'removed' then 'Your review was removed by moderation.'
              when 'published' then 'Your review was reinstated.'
            end,
            'review_id', p_review_id,
            'new_status', p_new_status::text
          ));
end;
$function$


CREATE OR REPLACE FUNCTION public.oid_dist(oid, oid)
 RETURNS oid
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$oid_dist$function$


CREATE OR REPLACE FUNCTION public.owns_property(p_user uuid, p_property_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1 from public.property_ownerships po
    join public.profiles p on p.id = po.landlord_user_id
    where (p.id = p_user or p.auth_user_id = p_user) and po.property_id = p_property_id
  )
$function$


CREATE OR REPLACE FUNCTION public.populate_booking_items_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_booking public.bookings;
begin
  -- If snapshot columns are NULL, populate them from the parent booking.
  IF NEW.check_in_date_snapshot IS NULL
     OR NEW.check_out_date_snapshot IS NULL
     OR NEW.status_snapshot IS NULL THEN
    SELECT * INTO v_booking FROM public.bookings WHERE id = NEW.booking_id;
    IF NOT found THEN
      raise exception 'Cannot insert booking_items: parent booking % not found', NEW.booking_id;
    END IF;
    NEW.check_in_date_snapshot := v_booking.check_in_date;
    NEW.check_out_date_snapshot := v_booking.check_out_date;
    NEW.status_snapshot := v_booking.status;
  END IF;
  RETURN NEW;
end;
$function$


CREATE OR REPLACE FUNCTION public.prevent_booking_status_history_modification()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  raise exception 'booking_status_history is append-only; UPDATE and DELETE are not permitted';
end;
$function$


CREATE OR REPLACE FUNCTION public.prevent_delete()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  raise exception 'audit table % is append-only: DELETE not permitted', TG_TABLE_NAME;
end;
$function$


CREATE OR REPLACE FUNCTION public.prevent_ledger_modification()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  raise exception 'financial_ledger_entries is immutable; UPDATE and DELETE are not permitted';
end;
$function$


CREATE OR REPLACE FUNCTION public.prevent_property_ownership_transfer_modification()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  raise exception 'property_ownership_transfers is append-only; UPDATE and DELETE are not permitted';
end;
$function$


CREATE OR REPLACE FUNCTION public.prevent_update()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  raise exception 'audit table % is append-only: UPDATE not permitted', TG_TABLE_NAME;
end;
$function$


CREATE OR REPLACE FUNCTION public.process_verified_payment(p_attempt_id uuid, p_provider_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_attempt        public.payment_attempts;
  v_booking        public.bookings;
  v_cost           public.booking_cost_breakdowns;
  v_provider_amt   bigint;
  v_provider_cur   text;
  v_provider_ref   text;
  v_provider_status text;
  v_unit_available boolean;
  v_overlap_count  bigint;
  v_item           public.booking_items;
  v_recon          public.reconciliation_status := 'ok';
  v_recon_notes    text;
  v_late           boolean := false;
begin
  -- Lock the attempt row.
  select * into v_attempt from public.payment_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;

  -- Idempotency: if already success, no-op.
  if v_attempt.status = 'success' then
    return v_attempt.booking_id;
  end if;

  -- Extract provider data.
  v_provider_amt    := (p_provider_data->>'amount')::bigint;
  v_provider_cur    := upper(p_provider_data->>'currency');
  v_provider_ref    := p_provider_data->>'reference';
  v_provider_status := lower(p_provider_data->>'status');

  -- Lock the booking row.
  select * into v_booking from public.bookings where id = v_attempt.booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  -- Read the cost snapshot.
  select * into v_cost from public.booking_cost_breakdowns where booking_id = v_attempt.booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  -- Verify amount.
  if v_provider_amt <> v_cost.total_kobo then
    v_recon := 'amount_mismatch';
    v_recon_notes := 'Expected ' || v_cost.total_kobo || ' kobo, got ' || v_provider_amt || ' kobo';
  end if;

  -- Verify currency.
  if v_provider_cur <> 'NGN' then
    v_recon := 'currency_mismatch';
    v_recon_notes := coalesce(v_recon_notes, '') || '; Expected NGN, got ' || v_provider_cur;
  end if;

  -- If there's a mismatch, record the payment as 'success' (the provider did
  -- process it) but flag for manual resolution. Do NOT confirm the booking.
  if v_recon <> 'ok' then
    update public.payment_attempts
    set status = 'success',
        provider_response = p_provider_data,
        provider_verified_at = now(),
        reconciliation_status = v_recon,
        reconciliation_notes = v_recon_notes,
        updated_at = now()
    where id = p_attempt_id;

    insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
    values ('payment.mismatch', null, 'payment_attempt', p_attempt_id, 'critical',
            jsonb_build_object('reconciliation_status', v_recon, 'notes', v_recon_notes));
    return v_attempt.booking_id;
  end if;

  -- Amount + currency match. Now check if the booking can be confirmed.

  -- Bug #7 fix: if the booking has already reached a terminal status
  -- (cancelled / expired / checked_out / completed), the payment can no
  -- longer confirm it. Record the payment as success with reconciliation
  -- flag and do NOT attempt the booking UPDATE (which would violate the
  -- bookings_cancellation_consistent_check constraint and raise an error).
  if v_booking.status in ('cancelled', 'expired', 'checked_out', 'completed') then
    v_late := true;
    v_recon := 'late_payment';
    v_recon_notes := 'Booking already in terminal status: ' || v_booking.status;
  else
    -- Check if the hold has expired (but booking still pending_payment).
    if v_booking.hold_expires_at is not null and v_booking.hold_expires_at <= now() then
      v_late := true;
      v_recon := 'late_payment';
      v_recon_notes := 'Payment received after hold expired';
    end if;
  end if;

  -- Check if the unit is still available (no overlapping confirmed booking).
  select * into v_item from public.booking_items where booking_id = v_attempt.booking_id;
  if v_item.id is null then raise exception 'Booking item not found'; end if;

  select count(*) into v_overlap_count
  from public.bookings b
  join public.booking_items bi on bi.booking_id = b.id
  where bi.unit_id = v_item.unit_id
    and b.id <> v_attempt.booking_id
    and b.status in ('confirmed', 'checked_in', 'occupied')
    and b.check_in_date < v_booking.check_out_date
    and b.check_out_date > v_booking.check_in_date;

  if v_overlap_count > 0 then
    v_late := true;
    v_recon := 'unit_unavailable';
    v_recon_notes := coalesce(v_recon_notes, '') || '; Unit already booked by another confirmed booking';
  end if;

  -- Record the payment as success.
  update public.payment_attempts
  set status = 'success',
      provider_response = p_provider_data,
      provider_verified_at = now(),
      reconciliation_status = v_recon,
      reconciliation_notes = v_recon_notes,
      updated_at = now()
  where id = p_attempt_id;

  if v_late then
    -- Late payment: do NOT confirm the booking. Flag for manual resolution.
    insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
    values ('payment.late_success', null, 'payment_attempt', p_attempt_id, 'warning',
            jsonb_build_object('reconciliation_status', v_recon, 'notes', v_recon_notes));
    return v_attempt.booking_id;
  end if;

  -- Confirm the booking.
  update public.bookings
  set status = 'confirmed',
      hold_expires_at = null,
      updated_at = now()
  where id = v_attempt.booking_id;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (v_attempt.booking_id, v_booking.status, 'confirmed', null, 'Payment verified by provider', 'system');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('payment.success', null, 'booking', v_attempt.booking_id, 'info',
          jsonb_build_object('payment_attempt_id', p_attempt_id, 'reference', v_provider_ref, 'amount_kobo', v_provider_amt));

  return v_attempt.booking_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.reconcile_pending_image_deletions()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_count integer := 0;
  v_record record;
begin
  -- Process property_images pending deletion
  for v_record in
    select id, cloudinary_public_id from public.property_images
    where deletion_status = 'pending_deletion'
  loop
    -- Cloudinary deletion is handled by the application layer calling this
    -- function. Here we just mark as ready for application-side retry.
    -- The actual Cloudinary API call happens in the application.
    v_count := v_count + 1;
  end loop;
  -- Same for unit_images
  for v_record in
    select id, cloudinary_public_id from public.unit_images
    where deletion_status = 'pending_deletion'
  loop
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$


CREATE OR REPLACE FUNCTION public.record_payment_failure(p_attempt_id uuid, p_failure_reason text, p_provider_data jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_attempt public.payment_attempts;
begin
  select * into v_attempt from public.payment_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;
  if v_attempt.status = 'success' then
    -- Already succeeded — don't overwrite.
    return v_attempt.booking_id;
  end if;

  update public.payment_attempts
  set status = 'failed',
      failure_reason = p_failure_reason,
      provider_response = coalesce(p_provider_data, provider_response),
      updated_at = now()
  where id = p_attempt_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('payment.failed', null, 'payment_attempt', p_attempt_id, 'warning',
          jsonb_build_object('reason', p_failure_reason));

  return v_attempt.booking_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.record_security_event_disposition(p_original_event_id uuid, p_disposition text, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
  v_id    uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission(v_actor, 'admin.security.read') then
    raise exception 'Unauthorized: admin.security.read required to record disposition';
  end if;
  if p_disposition not in ('confirmed_threat','false_positive','accepted_risk') then
    raise exception 'Invalid disposition: %', p_disposition;
  end if;

  insert into public.security_events
    (category, outcome, severity, description,
     actor_user_id, actor_type, resource_type, resource_id,
     metadata)
  values
    ('other', 'system', 'info',
     'Disposition recorded for security_event ' || p_original_event_id::text ||
     ': ' || p_disposition || ' — ' || coalesce(p_note,''),
     v_actor, 'user', 'security_event', p_original_event_id,
     jsonb_build_object('disposition', p_disposition,
                        'disposition_note', p_note,
                        'original_event_id', p_original_event_id))
  returning id into v_id;

  return v_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.recover_stalled_outbox_events()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_count integer;
begin
  -- Events in 'processing' whose lease has expired → back to 'pending' for retry.
  update public.notification_outbox
  set status = 'pending',
      processing_lease_expires_at = null,
      updated_at = now()
  where status = 'processing'
    and processing_lease_expires_at is not null
    and processing_lease_expires_at < now();

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$


CREATE OR REPLACE FUNCTION public.regexp_match(citext, citext)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.regexp_match( $1::pg_catalog.text, $2::pg_catalog.text, 'i' );
$function$


CREATE OR REPLACE FUNCTION public.regexp_match(citext, citext, text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.regexp_match( $1::pg_catalog.text, $2::pg_catalog.text, CASE WHEN pg_catalog.strpos($3, 'c') = 0 THEN  $3 || 'i' ELSE $3 END );
$function$


CREATE OR REPLACE FUNCTION public.regexp_matches(citext, citext)
 RETURNS SETOF text[]
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT ROWS 1
AS $function$
    SELECT pg_catalog.regexp_matches( $1::pg_catalog.text, $2::pg_catalog.text, 'i' );
$function$


CREATE OR REPLACE FUNCTION public.regexp_matches(citext, citext, text)
 RETURNS SETOF text[]
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT ROWS 10
AS $function$
    SELECT pg_catalog.regexp_matches( $1::pg_catalog.text, $2::pg_catalog.text, CASE WHEN pg_catalog.strpos($3, 'c') = 0 THEN  $3 || 'i' ELSE $3 END );
$function$


CREATE OR REPLACE FUNCTION public.regexp_replace(citext, citext, text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.regexp_replace( $1::pg_catalog.text, $2::pg_catalog.text, $3, 'i');
$function$


CREATE OR REPLACE FUNCTION public.regexp_replace(citext, citext, text, text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.regexp_replace( $1::pg_catalog.text, $2::pg_catalog.text, $3, CASE WHEN pg_catalog.strpos($4, 'c') = 0 THEN  $4 || 'i' ELSE $4 END);
$function$


CREATE OR REPLACE FUNCTION public.regexp_split_to_array(citext, citext, text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.regexp_split_to_array( $1::pg_catalog.text, $2::pg_catalog.text, CASE WHEN pg_catalog.strpos($3, 'c') = 0 THEN  $3 || 'i' ELSE $3 END );
$function$


CREATE OR REPLACE FUNCTION public.regexp_split_to_array(citext, citext)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.regexp_split_to_array( $1::pg_catalog.text, $2::pg_catalog.text, 'i' );
$function$


CREATE OR REPLACE FUNCTION public.regexp_split_to_table(citext, citext)
 RETURNS SETOF text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.regexp_split_to_table( $1::pg_catalog.text, $2::pg_catalog.text, 'i' );
$function$


CREATE OR REPLACE FUNCTION public.regexp_split_to_table(citext, citext, text)
 RETURNS SETOF text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.regexp_split_to_table( $1::pg_catalog.text, $2::pg_catalog.text, CASE WHEN pg_catalog.strpos($3, 'c') = 0 THEN  $3 || 'i' ELSE $3 END );
$function$


CREATE OR REPLACE FUNCTION public.register_ticket_attachment(p_ticket_id uuid, p_storage_path text, p_file_name text, p_content_type text, p_size_bytes integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor      uuid;
  v_ticket     public.support_tickets;
  v_attach_id  uuid;
  v_is_staff   boolean;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Ticket not found'; end if;

  v_is_staff := public.has_permission(v_actor, 'support.tickets.read');

  -- Authorization: requester OR assigned staff OR support staff
  if v_ticket.requester_id <> v_actor
     and v_ticket.assigned_to <> v_actor
     and not v_is_staff
  then
    raise exception 'Not authorized to attach to this ticket';
  end if;

  -- Validate
  if p_storage_path is null or btrim(p_storage_path) = '' then raise exception 'Storage path required'; end if;
  if length(p_storage_path) > 500 then raise exception 'Storage path too long'; end if;
  if p_file_name is null or btrim(p_file_name) = '' then raise exception 'File name required'; end if;
  if length(p_file_name) > 255 then raise exception 'File name too long'; end if;
  if p_content_type is null or btrim(p_content_type) = '' then raise exception 'Content type required'; end if;
  if length(p_content_type) > 100 then raise exception 'Content type too long'; end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 10485760 then
    raise exception 'Invalid file size (max 10MB)';
  end if;

  -- Block executable/script content types
  if p_content_type in ('application/x-executable', 'application/x-msdownload', 'text/html', 'text/javascript', 'application/javascript')
     or p_content_type like 'application/x-%'
  then
    raise exception 'File type not allowed';
  end if;

  insert into public.ticket_attachments (ticket_id, uploaded_by, storage_path, file_name, content_type, size_bytes)
  values (p_ticket_id, v_actor, p_storage_path, p_file_name, p_content_type, p_size_bytes)
  returning id into v_attach_id;

  update public.support_tickets set updated_at = now() where id = p_ticket_id;

  -- Audit (no outbox for attachments — they're visible via the ticket)
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'support.ticket.responded', v_actor, 'support_ticket', p_ticket_id, 'info',
    jsonb_build_object('attachment_id', v_attach_id, 'file_name', p_file_name, 'action', 'attachment_added')
  );

  return v_attach_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.reject_config_version(p_version_id uuid, p_rejection_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_version public.platform_config_versions;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  if p_rejection_reason is null or btrim(p_rejection_reason) = '' then
    raise exception 'Rejection reason required';
  end if;
  if length(p_rejection_reason) > 2000 then
    raise exception 'Rejection reason too long (max 2000 chars)';
  end if;

  select * into v_version from public.platform_config_versions where id = p_version_id for update;
  if not found then raise exception 'Config version not found'; end if;
  if v_version.status <> 'pending_approval' then raise exception 'Can only reject pending versions'; end if;

  -- Maker-checker: maker cannot reject their own change either (different
  -- person should review). Actually, rejection by the maker is harmless —
  -- they're withdrawing their own submission. Allow it.
  -- But if a DIFFERENT admin is rejecting, that's the checker flow.

  update public.platform_config_versions
  set status = 'rejected', rejected_by = v_actor, rejected_at = now(),
      rejection_reason = p_rejection_reason, updated_at = now()
  where id = p_version_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'config.rejected', v_actor, 'platform_config', p_version_id, 'warning',
    jsonb_build_object('config_key', v_version.config_key, 'version', v_version.version_number, 'reason', p_rejection_reason)
  );
end;
$function$


CREATE OR REPLACE FUNCTION public.reject_payout_request(p_payout_id uuid, p_reason text, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.status <> 'pending' then raise exception 'Payout request is not pending (status: %)', v_payout.status; end if;

  update public.payout_requests
  set status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), rejection_reason = p_reason, updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'finance.payout_rejected', v_actor, 'payout_request', p_payout_id, 'warning',
    jsonb_build_object('status', v_payout.status, 'reviewed_by', v_payout.reviewed_by, 'reviewed_at', v_payout.reviewed_at),
    jsonb_build_object('status', 'rejected', 'reason', p_reason, 'reviewed_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return p_payout_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.reject_payout_request(p_payout_id uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.status <> 'pending' then
    raise exception 'Payout request is not pending (status: %)', v_payout.status;
  end if;

  update public.payout_requests
  set status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), rejection_reason = p_reason, updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value
  )
  values (
    'finance.payout_rejected', v_actor, 'payout_request', p_payout_id, 'warning',
    jsonb_build_object(
      'status', v_payout.status,
      'reviewed_by', v_payout.reviewed_by,
      'reviewed_at', v_payout.reviewed_at
    ),
    jsonb_build_object(
      'status', 'rejected',
      'reason', p_reason,
      'reviewed_by', v_actor
    )
  );

  return p_payout_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.reject_refund_request(p_refund_id uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_refund  public.refunds;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.refunds.approve') then
    raise exception 'Missing permission: finance.refunds.approve';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;

  if v_refund.requested_by = v_actor then
    raise exception 'Cannot reject your own refund request';
  end if;

  if v_refund.status <> 'pending' then
    raise exception 'Refund is not pending (status: %)', v_refund.status;
  end if;

  update public.refunds
  set status = 'rejected',
      rejected_by = v_actor,
      rejected_at = now(),
      rejection_reason = p_reason
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value
  )
  values (
    'refund.rejected',
    v_actor,
    'refund',
    p_refund_id,
    'warning',
    jsonb_build_object(
      'status', v_refund.status,
      'rejected_by', v_refund.rejected_by,
      'rejected_at', v_refund.rejected_at
    ),
    jsonb_build_object(
      'status', 'rejected',
      'reason', p_reason,
      'rejected_by', v_actor
    )
  );

  return p_refund_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.reject_refund_request(p_refund_id uuid, p_reason text, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_refund  public.refunds;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.refunds.approve') then
    raise exception 'Missing permission: finance.refunds.approve';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 1000 then raise exception 'Reason exceeds 1000 characters'; end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;
  if v_refund.requested_by = v_actor then raise exception 'Cannot reject your own refund request'; end if;
  if v_refund.status <> 'pending' then raise exception 'Refund is not pending (status: %)', v_refund.status; end if;

  update public.refunds
  set status = 'rejected', rejected_by = v_actor, rejected_at = now(), rejection_reason = p_reason
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'refund.rejected', v_actor, 'refund', p_refund_id, 'warning',
    jsonb_build_object('status', v_refund.status, 'rejected_by', v_refund.rejected_by, 'rejected_at', v_refund.rejected_at),
    jsonb_build_object('status', 'rejected', 'reason', p_reason, 'rejected_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return p_refund_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.reject_verification_case(p_case_id uuid, p_decision verification_decision, p_decision_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
  v_case  public.verification_cases;
  v_new_status verification_status;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  select * into v_case from public.verification_cases where id = p_case_id for update;
  if not found then raise exception 'Verification case not found'; end if;

  if v_case.status <> 'under_review' then
    raise exception 'Case must be under review to decide (current: %)', v_case.status;
  end if;

  if p_decision not in ('rejected','resubmission_required','additional_documents_required') then
    raise exception 'reject_verification_case accepts rejected / resubmission_required / additional_documents_required only';
  end if;

  -- Map decision enum -> status enum (PostgreSQL cannot cast enum-to-enum directly)
  v_new_status := case p_decision
    when 'rejected' then 'rejected'::verification_status
    when 'resubmission_required' then 'resubmission_required'::verification_status
    when 'additional_documents_required' then 'resubmission_required'::verification_status
  end;

  update public.verification_cases
  set status = v_new_status,
      decision_notes = p_decision_notes,
      reviewed_at = now(),
      reviewed_by = v_actor,
      updated_at = now()
  where id = p_case_id;

  if v_case.entity_type = 'student' and v_case.entity_user_id is not null then
    update public.student_profiles
    set verification_status = 'rejected', verified_at = null
    where user_id = v_case.entity_user_id;
  elsif v_case.entity_type = 'landlord' and v_case.entity_user_id is not null then
    update public.landlord_profiles
    set verification_status = 'rejected', verified_at = null
    where user_id = v_case.entity_user_id;
  end if;

  insert into public.verification_decisions
    (verification_case_id, decision, decided_by, reason, decided_at)
  values (p_case_id, p_decision, v_actor, p_decision_notes, now());

  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    case p_decision
      when 'rejected' then 'verification.rejected'
      else 'verification.resubmission_required'
    end,
    v_actor, 'verification_case', p_case_id, 'warning',
    jsonb_build_object('decision', p_decision::text, 'notes', p_decision_notes)
  );
end;
$function$


CREATE OR REPLACE FUNCTION public.replace(citext, citext, citext)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.regexp_replace( $1::pg_catalog.text, pg_catalog.regexp_replace($2::pg_catalog.text, '([^a-zA-Z_0-9])', E'\\\\\\1', 'g'), $3::pg_catalog.text, 'gi' );
$function$


CREATE OR REPLACE FUNCTION public.report_review(p_review_id uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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
  where public.has_permission(u.id, 'admin.reviews.moderate')
    and u.account_status = 'active';

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('review.reported', v_actor, 'review_report', v_report_id, 'info');

  return v_report_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.request_payout(p_amount_kobo bigint, p_party_type payout_party_type, p_bank_account_ref text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_available   bigint;
  v_gross       bigint;
  v_pending     bigint;
  v_approved    bigint;
  v_paid        bigint;
  v_payout_id   uuid;
  v_perm        text;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  v_perm := case when p_party_type = 'landlord' then 'landlord.finance.payout.request'
                 else 'referrer.finance.payout.request' end;
  if not public.has_permission(v_actor, v_perm) then
    raise exception 'Missing permission: %', v_perm;
  end if;

  -- Phase 6: Verification gate.
  -- Landlord payouts require landlord verification.
  -- Referrer payouts require any verification (student/landlord/agent).
  if p_party_type = 'landlord' then
    if not public.is_verified(v_actor, 'landlord') then
      raise exception 'Landlord verification required to request payouts. Please complete your KYC verification.';
    end if;
  else
    if not (public.is_verified(v_actor, 'student')
            or public.is_verified(v_actor, 'landlord')
            or public.is_verified(v_actor, 'agent')) then
      raise exception 'Account verification required to request payouts. Please complete your KYC verification.';
    end if;
  end if;

  if p_amount_kobo <= 0 then raise exception 'Amount must be positive'; end if;

  perform pg_advisory_xact_lock(hashtext(v_actor::text || p_party_type::text));

  select * into v_gross, v_pending, v_approved, v_paid, v_available
  from public.get_user_balance(v_actor, p_party_type);

  if p_amount_kobo > v_available then
    raise exception 'Payout amount exceeds available balance (available: % kobo)', v_available;
  end if;

  insert into public.payout_requests (
    request_user_id, party_type, amount_kobo, status, bank_account_ref, notes
  ) values (
    v_actor, p_party_type, p_amount_kobo, 'pending', p_bank_account_ref, p_notes
  ) returning id into v_payout_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'finance.payout_requested', v_actor, 'payout_request', v_payout_id, 'info',
    jsonb_build_object('amount_kobo', p_amount_kobo, 'party_type', p_party_type, 'available_before', v_available)
  );

  return v_payout_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.resolve_review_report(p_report_id uuid, p_status review_report_status, p_resolution_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor   uuid;
  v_report  public.review_reports;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'admin.reviews.moderate') then
    raise exception 'Not authorized to resolve reports';
  end if;
  if p_status not in ('reviewed','dismissed','actioned') then
    raise exception 'Invalid report resolution status';
  end if;
  if p_resolution_note is not null and length(p_resolution_note) > 2000 then
    raise exception 'Resolution note too long (max 2000 chars)';
  end if;

  select * into v_report from public.review_reports where id = p_report_id for update;
  if not found then raise exception 'Report not found'; end if;
  if v_report.status <> 'pending' then
    raise exception 'Report already resolved';
  end if;

  update public.review_reports
  set status = p_status,
      reviewed_by = v_actor,
      reviewed_at = now(),
      resolution_note = p_resolution_note
  where id = p_report_id;

  -- Audit: use new_value (jsonb) for structured payload. Severity 'info'.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'review.moderated', v_actor, 'review_report', p_report_id, 'info',
    jsonb_build_object(
      'action', 'report_resolved',
      'new_status', p_status::text,
      'resolution_note', p_resolution_note
    )
  );
end;
$function$


CREATE OR REPLACE FUNCTION public.respond_to_review(p_review_id uuid, p_body text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor      uuid;
  v_review     public.reviews;
  v_response_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Response body required'; end if;
  if length(p_body) > 5000 then raise exception 'Response too long'; end if;

  select * into v_review from public.reviews where id = p_review_id;
  if not found then raise exception 'Review not found'; end if;
  if not public.owns_property(v_actor, v_review.property_id) then
    raise exception 'Not authorized to respond to this review';
  end if;
  if exists (select 1 from public.review_responses where review_id = p_review_id) then
    raise exception 'Response already exists';
  end if;

  insert into public.review_responses (review_id, responder_id, body)
  values (p_review_id, v_actor, p_body)
  returning id into v_response_id;

  -- Notify student
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  values ('review.responded', 'review', p_review_id, v_review.student_id,
          jsonb_build_object('title', 'Review response', 'message', 'The landlord responded to your review.', 'review_id', p_review_id));

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('review.responded', v_actor, 'review', p_review_id, 'info');

  return v_response_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.resubmit_verification_case(p_case_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor        uuid;
  v_case         public.verification_cases;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  -- Fetch the case. RLS already restricts SELECT to the applicant, but we
  -- re-check ownership explicitly inside the transactional boundary.
  select * into v_case from public.verification_cases where id = p_case_id;
  if not found then
    raise exception 'Case not found';
  end if;
  if v_case.entity_user_id is distinct from v_actor then
    raise exception 'Not your case';
  end if;

  -- Only rejected / resubmission_required cases can be resubmitted.
  if v_case.status not in ('rejected', 'resubmission_required') then
    raise exception 'Case status % is not resubmittable', v_case.status;
  end if;

  -- Update only the non-reviewer fields. reviewed_by is left intact.
  update public.verification_cases
  set status = 'pending',
      submitted_at = now(),
      reviewed_at = null,
      decision_notes = null,
      updated_at = now()
  where id = p_case_id;

  -- Trusted audit event.
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity
  )
  values (
    'verification.submitted',
    v_actor,
    'verification_case',
    p_case_id,
    'info'
  );

  return p_case_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.retention_runs_no_mutate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  raise exception 'retention_runs is append-only: UPDATE and DELETE are not permitted.';
end;
$function$


CREATE OR REPLACE FUNCTION public.revoke_admin_invitation(p_invitation_id uuid, p_reason text, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
  v_inv   public.admin_invitations;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 2000 then raise exception 'Reason exceeds 2000 characters'; end if;

  -- Caller must hold admin.roles.assign (any admin who can issue can revoke)
  if not public.has_permission(v_actor, 'admin.roles.assign') then
    raise exception 'Missing permission: admin.roles.assign';
  end if;

  select * into v_inv from public.admin_invitations where id = p_invitation_id for update;
  if not found then raise exception 'Invitation not found'; end if;

  if v_inv.status <> 'pending' then
    raise exception 'Invitation is not pending (status: %)', v_inv.status;
  end if;

  update public.admin_invitations
    set status = 'revoked',
        revoked_at = now(),
        revoked_by = v_actor,
        decision_reason = p_reason,
        updated_at = now()
    where id = p_invitation_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  values (
    'admin.invitation_revoked', v_actor, 'admin_invitation', p_invitation_id, 'warning',
    jsonb_build_object('reason', p_reason, 'invited_by', v_inv.invited_by),
    p_user_agent, p_correlation_id
  );

  return p_invitation_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.revoke_role(p_target_user uuid, p_role_name text, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_role        public.roles;
  v_assignment  uuid;
  v_active_root_count bigint;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;
  if not exists (select 1 from public.profiles where id = p_target_user) then
    raise exception 'Target user not found';
  end if;
  if p_target_user = v_actor then
    raise exception 'Cannot revoke your own role';
  end if;

  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.revoke_root') then
      raise exception 'Missing permission: admin.roles.revoke_root';
    end if;
  else
    if not public.has_permission(v_actor, 'admin.roles.revoke') then
      raise exception 'Missing permission: admin.roles.revoke';
    end if;
  end if;

  select id into v_assignment
  from public.user_roles
  where user_id = p_target_user
    and role_id = v_role.id
    and status = 'active';
  if v_assignment is null then
    raise exception 'No active assignment to revoke';
  end if;

  if v_role.name = 'root_admin' then
    -- Carry-forward concurrency fix (Phase 5.6 §14.B):
    -- Lock ALL active root_admin rows for the duration of this transaction.
    -- Concurrent revoke_role() calls targeting root_admin will block on the
    -- row lock until this transaction commits, then see the updated state
    -- (one fewer active root_admin). This makes the count check atomic with
    -- respect to other concurrent root_admin revocations.
    --
    -- Plain SELECT readers (e.g. admin catalogues) are NOT blocked — only
    -- other SELECT ... FOR UPDATE, UPDATE, or DELETE on the same rows.
    -- READ COMMITTED isolation (Supabase default) guarantees the second
    -- transaction's count reflects the first's committed UPDATE.
    perform 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where r.name = 'root_admin' and ur.status = 'active'
    for update;

    select count(*) into v_active_root_count
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where r.name = 'root_admin' and ur.status = 'active';
    if v_active_root_count <= 1 then
      raise exception 'Cannot remove the last active root_admin (break-glass protection)';
    end if;
  end if;

  update public.user_roles
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = v_actor,
      updated_at = now()
  where id = v_assignment;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'role.revoked',
    v_actor,
    'user_roles',
    v_assignment,
    'warning',
    jsonb_build_object(
      'target_user_id', p_target_user,
      'role_name',      v_role.name,
      'reason',         p_reason
    )
  );

  return v_assignment;
end;
$function$


CREATE OR REPLACE FUNCTION public.revoke_user_permission(p_target_user_id uuid, p_permission_code text, p_reason text, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_permission  public.permissions;
  v_up          public.user_permissions;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 1000 then raise exception 'Reason exceeds 1000 characters'; end if;

  -- Self-revocation forbidden (defense-in-depth; matches assign_role pattern)
  if p_target_user_id = v_actor then
    raise exception 'Cannot revoke your own permission';
  end if;

  if not public.has_permission(v_actor, 'admin.permissions.manage') then
    raise exception 'Missing permission: admin.permissions.manage';
  end if;

  select * into v_permission from public.permissions where code = p_permission_code;
  if not found then raise exception 'Permission not found: %', p_permission_code; end if;

  select * into v_up from public.user_permissions
    where user_id = p_target_user_id
      and permission_id = v_permission.id
    for update;
  if not found then raise exception 'No permission row to revoke'; end if;

  if v_up.revoked_at is not null then
    raise exception 'Permission already revoked at %', v_up.revoked_at;
  end if;

  update public.user_permissions
    set revoked_at = now(),
        revoked_by = v_actor,
        revocation_reason = p_reason
    where id = v_up.id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'permission.revoked', v_actor, 'user_permission', v_up.id, 'warning',
    jsonb_build_object('granted', v_up.granted, 'granted_by', v_up.granted_by),
    jsonb_build_object('reason', p_reason, 'revoked_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return v_up.id;
end;
$function$


CREATE OR REPLACE FUNCTION public.run_financial_reconciliation()
 RETURNS TABLE(issue_type text, issue_count bigint, sample_detail jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  -- Payment attempts with non-ok reconciliation_status
  return query
    select 'payment_reconciliation_non_ok'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('payment_attempt_id', pa.id, 'status', pa.reconciliation_status) order by pa.created_at)
                     from (select id, reconciliation_status, created_at from public.payment_attempts where reconciliation_status <> 'ok' limit 5) pa), '[]'::jsonb);

  -- Unbalanced journals
  return query
    select 'unbalanced_journals'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('transaction_id', v.transaction_id, 'imbalance', v.imbalance))
                     from (select transaction_id, imbalance from public.v_unbalanced_journals limit 5) v), '[]'::jsonb)
    from public.v_unbalanced_journals v;

  -- Duplicate provider refs
  return query
    select 'duplicate_provider_refs'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('provider_tx_ref', v.provider_tx_ref, 'count', v.success_count))
                     from (select provider_tx_ref, success_count from public.v_duplicate_provider_refs limit 5) v), '[]'::jsonb)
    from public.v_duplicate_provider_refs v;

  -- Refunds exceeding captured
  return query
    select 'refunds_exceeding_captured'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('booking_id', v.booking_id, 'overrefund', v.overrefund_amount))
                     from (select booking_id, overrefund_amount from public.v_refunds_exceeding_captured limit 5) v), '[]'::jsonb)
    from public.v_refunds_exceeding_captured v;

  -- Successful payments without ledger payment_received entry
  return query
    select 'successful_payments_without_ledger_entry'::text,
           count(*)::bigint,
           coalesce((
             select jsonb_agg(jsonb_build_object('payment_attempt_id', x.id, 'booking_id', x.booking_id))
             from (
               select id, booking_id from public.payment_attempts pa2
               where pa2.status = 'success'
                 and not exists (
                   select 1 from public.financial_ledger_entries fle
                   where fle.payment_attempt_id = pa2.id
                     and fle.entry_type = 'payment_received'
                 )
               limit 5
             ) x
           ), '[]'::jsonb)
    from public.payment_attempts pa
    where pa.status = 'success'
      and not exists (
        select 1 from public.financial_ledger_entries fle
        where fle.payment_attempt_id = pa.id
          and fle.entry_type = 'payment_received'
      );

  return;
end;
$function$


CREATE OR REPLACE FUNCTION public.run_retention_dry_run(p_initiated_by uuid DEFAULT NULL::uuid)
 RETURNS TABLE(p_policy_id uuid, p_data_category text, p_records_examined bigint, p_records_affected bigint, p_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  r         record;
  v_count   bigint;
  v_self    uuid;
  v_run_id  uuid;
  v_msg     text;
  v_aff     bigint := 0;
begin
  v_self := coalesce(p_initiated_by, public.self_profile_id());

  for r in
    select id, data_category, target_table, eligibility_predicate
    from public.retention_policies
    where approved_at is not null
      and retention_period_days is not null
  loop
    if r.target_table !~ '^[a-z_]+\.[a-z_]+$' then
      v_msg := 'Invalid target_table format: ' || r.target_table;
      insert into public.retention_runs (policy_id, mode, status, started_at, completed_at, initiated_by, error_message)
      values (r.id, 'dry_run', 'failed', now(), now(), v_self, v_msg);
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := 0; p_records_affected := 0;
      p_status := 'failed:'||v_msg;
      return next;
      continue;
    end if;

    begin
      execute format('select count(*) from %s', r.target_table) into v_count;

      v_aff := 0;
      if r.eligibility_predicate is not null and r.eligibility_predicate <> '' then
        if r.eligibility_predicate ~ '[;]|(--)' then
          raise exception 'Eligibility predicate contains forbidden characters';
        end if;
        execute format('select count(*) from %s where %s', r.target_table, r.eligibility_predicate)
          into v_aff;
      end if;

      insert into public.retention_runs
        (policy_id, mode, status, started_at, completed_at, initiated_by,
         records_examined, records_affected)
      values (r.id, 'dry_run', 'completed', now(), now(), v_self,
              v_count::integer, v_aff::integer)
      returning id into v_run_id;

      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := v_count; p_records_affected := v_aff;
      p_status := 'completed';
      return next;
    exception when others then
      v_msg := sqlerrm;
      insert into public.retention_runs
        (policy_id, mode, status, started_at, completed_at, initiated_by,
         records_examined, records_affected, error_message)
      values (r.id, 'dry_run', 'failed', now(), now(), v_self, 0, 0, v_msg);
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := 0; p_records_affected := 0;
      p_status := 'failed:'||v_msg;
      return next;
    end;
  end loop;
end;
$function$


CREATE OR REPLACE FUNCTION public.scan_risk_indicators()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_count integer := 0;
  v_flag_id uuid;
begin
  -- 1. Repeated payment failures (5+ failed attempts for one booking)
  for v_flag_id in
    insert into public.risk_flags (reference, category, severity, status, title, description, subject_type, subject_id, raised_by, evidence)
    select
      'NL-RISK-AUTO-' || md5(b.booking_id::text),
      'payment_failure', 'medium', 'open',
      'Repeated payment failures',
      'Booking ' || b.reference || ' has ' || b.fail_count || ' failed payment attempts.',
      'booking', b.booking_id,
      (select id from public.profiles limit 1),
      jsonb_build_object('booking_id', b.booking_id, 'failed_attempts', b.fail_count, 'auto_detected', true)
    from (
      select booking_id, count(*) as fail_count,
             (select reference from public.bookings where id = pa.booking_id) as reference
      from public.payment_attempts pa
      where pa.status = 'failed'
        and pa.created_at > now() - interval '24 hours'
      group by booking_id
      having count(*) >= 5
    ) b
    where not exists (
      select 1 from public.risk_flags rf
      where rf.subject_type = 'booking' and rf.subject_id = b.booking_id
        and rf.status in ('open', 'investigating')
    )
    on conflict do nothing
    returning id
  loop
    v_count := v_count + 1;
  end loop;

  -- 2. Amount mismatches (reconciliation_status = amount_mismatch)
  for v_flag_id in
    insert into public.risk_flags (reference, category, severity, status, title, description, subject_type, subject_id, raised_by, evidence)
    select
      'NL-RISK-AUTO-MM-' || md5(pa.id::text),
      'amount_mismatch', 'high', 'open',
      'Payment amount mismatch',
      'Payment ' || pa.reference || ' has reconciliation status: ' || pa.reconciliation_status,
      'payment', pa.id,
      (select id from public.profiles limit 1),
      jsonb_build_object('payment_id', pa.id, 'reconciliation_status', pa.reconciliation_status, 'auto_detected', true)
    from public.payment_attempts pa
    where pa.reconciliation_status = 'amount_mismatch'
      and pa.status = 'success'
      and not exists (
        select 1 from public.risk_flags rf
        where rf.subject_type = 'payment' and rf.subject_id = pa.id
          and rf.status in ('open', 'investigating')
      )
    on conflict do nothing
    returning id
  loop
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$


CREATE OR REPLACE FUNCTION public.security_events_no_mutate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  raise exception 'security_events is append-only: UPDATE and DELETE are not permitted. Use record_security_event_disposition() to record analyst findings.';
end;
$function$


CREATE OR REPLACE FUNCTION public.self_profile_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$ select id from public.profiles where auth_user_id = auth.uid() $function$


CREATE OR REPLACE FUNCTION public.send_message(p_conversation_id uuid, p_body text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor         uuid;
  v_conversation  public.conversations;
  v_message_id    uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Message body required'; end if;
  if length(p_body) > 5000 then raise exception 'Message too long (max 5000 chars)'; end if;

  select * into v_conversation from public.conversations where id = p_conversation_id for update;
  if not found then raise exception 'Conversation not found'; end if;

  -- Verify sender is a participant (same authorization as before).
  if v_conversation.student_id <> v_actor
     and v_conversation.landlord_id <> v_actor
     and not (v_conversation.agent_id = v_actor
              and public.has_active_assignment(v_actor, v_conversation.property_id))
     and not public.owns_property(v_actor, v_conversation.property_id)
  then
    raise exception 'Not authorized to send messages in this conversation';
  end if;

  insert into public.messages (conversation_id, sender_id, body)
  values (p_conversation_id, v_actor, p_body)
  returning id into v_message_id;

  update public.conversations set updated_at = now() where id = p_conversation_id;

  -- Outbox: notify every OTHER participant who is permitted to see this
  -- conversation. The student and the landlord are always notified if they
  -- are not the sender; the agent is notified only if they have an active
  -- assignment on the property at send time (so expired/revoked assignments
  -- receive nothing).
  if v_conversation.student_id is not null and v_conversation.student_id <> v_actor then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('message.sent', 'conversation', p_conversation_id, v_conversation.student_id,
            jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  end if;

  if v_conversation.landlord_id is not null and v_conversation.landlord_id <> v_actor then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('message.sent', 'conversation', p_conversation_id, v_conversation.landlord_id,
            jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  end if;

  if v_conversation.agent_id is not null
     and v_conversation.agent_id <> v_actor
     and public.has_active_assignment(v_conversation.agent_id, v_conversation.property_id)
  then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    values ('message.sent', 'conversation', p_conversation_id, v_conversation.agent_id,
            jsonb_build_object('title', 'New message', 'message', 'You have a new message.', 'conversation_id', p_conversation_id));
  end if;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('message.sent', v_actor, 'message', v_message_id, 'info');

  return v_message_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$


CREATE OR REPLACE FUNCTION public.split_part(citext, citext, integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT (pg_catalog.regexp_split_to_array( $1::pg_catalog.text, pg_catalog.regexp_replace($2::pg_catalog.text, '([^a-zA-Z_0-9])', E'\\\\\\1', 'g'), 'i'))[$3];
$function$


CREATE OR REPLACE FUNCTION public.strpos(citext, citext)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.strpos( pg_catalog.lower( $1::pg_catalog.text ), pg_catalog.lower( $2::pg_catalog.text ) );
$function$


CREATE OR REPLACE FUNCTION public.submit_config_for_approval(p_version_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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
    where public.has_permission(u.id, 'admin.platform.settings.manage')
      and u.id <> v_actor
      and u.account_status = 'active';
  end if;
end;
$function$


CREATE OR REPLACE FUNCTION public.submit_review(p_property_id uuid, p_booking_id uuid, p_rating integer, p_title text DEFAULT NULL::text, p_body text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor      uuid;
  v_booking    public.bookings;
  v_review_id  uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_rating < 1 or p_rating > 5 then raise exception 'Rating must be 1-5'; end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_booking.student_id <> v_actor then raise exception 'Not your booking'; end if;
  if v_booking.property_id <> p_property_id then raise exception 'Booking does not match property'; end if;
  -- Must be completed or checked_out to review
  if v_booking.status not in ('completed', 'checked_out') then
    raise exception 'Booking must be completed or checked out to review';
  end if;
  -- No duplicate
  if exists (select 1 from public.reviews where booking_id = p_booking_id) then
    raise exception 'Review already exists for this booking';
  end if;

  insert into public.reviews (property_id, booking_id, student_id, rating, title, body, status)
  values (p_property_id, p_booking_id, v_actor, p_rating, p_title, p_body, 'published')
  returning id into v_review_id;

  -- Notify landlord
  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  select 'review.submitted', 'review', v_review_id, po.landlord_user_id,
         jsonb_build_object('title', 'New review', 'message', 'Your property received a new review.', 'review_id', v_review_id)
  from public.property_ownerships po
  where po.property_id = p_property_id and po.is_primary_owner = true;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('review.submitted', v_actor, 'review', v_review_id, 'info');

  return v_review_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.submit_verification_case(p_case_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_case  verification_cases%rowtype;
  v_actor uuid := public.self_profile_id();
begin
  if v_actor is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_case from verification_cases where id = p_case_id;
  if not found then
    raise exception 'Case not found' using errcode = 'P0002';
  end if;

  -- Ownership check — only the case's own entity may submit it.
  if v_case.entity_user_id is distinct from v_actor then
    raise exception 'Not your case' using errcode = '42501';
  end if;

  -- Only drafts (not_submitted) can be submitted. Already-submitted or
  -- terminal cases cannot be re-submitted through this path.
  if v_case.status <> 'not_submitted' then
    raise exception 'Case is not in a submittable state (current: %)', v_case.status
      using errcode = '55006';
  end if;

  -- Refuse to submit if no documents have been uploaded yet. This is the
  -- guardrail that makes the "Submit for review" button meaningful — it
  -- cannot be clicked until at least one document exists.
  if not exists (
    select 1 from verification_documents vd
    where vd.verification_case_id = p_case_id
  ) then
    raise exception 'Cannot submit a case with no uploaded documents'
      using errcode = '23502';
  end if;

  update verification_cases
  set status        = 'pending',
      submitted_at  = now(),
      updated_at    = now()
  where id = p_case_id;

  -- Trusted audit event — direct INSERT into audit_logs (matches the
  -- pattern used by resubmit_verification_case). We bypass log_audit_event
  -- because that RPC's auth.uid() check would reject non-user events when
  -- called from an authenticated session. The actor has already been
  -- verified inside this function via self_profile_id().
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity
  )
  values (
    'verification.submitted',
    v_actor,
    'verification_case',
    p_case_id,
    'info'
  );

  return p_case_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.sync_booking_items_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'auth'
AS $function$
begin
  -- When a booking's status or dates change, propagate to booking_items
  -- snapshot columns so the GiST exclusion constraint stays accurate.
  IF TG_OP = 'UPDATE' THEN
    IF NEW.check_in_date IS DISTINCT FROM OLD.check_in_date
       OR NEW.check_out_date IS DISTINCT FROM OLD.check_out_date
       OR NEW.status IS DISTINCT FROM OLD.status THEN
      UPDATE public.booking_items
        SET check_in_date_snapshot = NEW.check_in_date,
            check_out_date_snapshot = NEW.check_out_date,
            status_snapshot = NEW.status
        WHERE booking_id = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
end;
$function$


CREATE OR REPLACE FUNCTION public.texticlike(citext, text)
 RETURNS boolean
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$texticlike$function$


CREATE OR REPLACE FUNCTION public.texticlike(citext, citext)
 RETURNS boolean
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$texticlike$function$


CREATE OR REPLACE FUNCTION public.texticnlike(citext, citext)
 RETURNS boolean
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$texticnlike$function$


CREATE OR REPLACE FUNCTION public.texticnlike(citext, text)
 RETURNS boolean
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$texticnlike$function$


CREATE OR REPLACE FUNCTION public.texticregexeq(citext, citext)
 RETURNS boolean
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$texticregexeq$function$


CREATE OR REPLACE FUNCTION public.texticregexeq(citext, text)
 RETURNS boolean
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$texticregexeq$function$


CREATE OR REPLACE FUNCTION public.texticregexne(citext, text)
 RETURNS boolean
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$texticregexne$function$


CREATE OR REPLACE FUNCTION public.texticregexne(citext, citext)
 RETURNS boolean
 LANGUAGE internal
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$texticregexne$function$


CREATE OR REPLACE FUNCTION public.time_dist(time without time zone, time without time zone)
 RETURNS interval
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$time_dist$function$


CREATE OR REPLACE FUNCTION public.transfer_property_ownership(p_property_id uuid, p_current_owner_id uuid, p_new_owner_id uuid, p_share numeric DEFAULT 100, p_reason text DEFAULT NULL::text, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor            uuid;
  v_ownership        public.property_ownerships;
  v_property         public.properties;
  v_current_profile  public.profiles;
  v_new_profile      public.profiles;
  v_transfer_id      uuid;
begin
  -- Step 1: Authenticate the actor (must be admin with manage_all or the
  -- current owner themselves).
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN
    raise exception 'Not authenticated';
  END IF;
  IF NOT public.is_account_active(v_actor) THEN
    raise exception 'Account not active';
  END IF;
  IF v_actor <> p_current_owner_id
     AND NOT public.has_permission(v_actor, 'admin.properties.manage_all') THEN
    raise exception 'Not authorized: only the current owner or an admin with admin.properties.manage_all can transfer ownership';
  END IF;

  -- Step 2: Validate inputs
  IF p_share <= 0 OR p_share > 100 THEN
    raise exception 'ownership_share must be in (0, 100]';
  END IF;
  IF p_current_owner_id = p_new_owner_id THEN
    raise exception 'Cannot transfer ownership to the same user';
  END IF;

  -- Step 3: Validate the property exists
  SELECT * INTO v_property FROM public.properties WHERE id = p_property_id FOR UPDATE;
  IF NOT found THEN
    raise exception 'Property not found';
  END IF;

  -- Step 4: Validate the current owner actually owns the property
  SELECT * INTO v_ownership
    FROM public.property_ownerships
    WHERE property_id = p_property_id AND landlord_user_id = p_current_owner_id
    FOR UPDATE;
  IF NOT found THEN
    raise exception 'Current owner does not own this property';
  END IF;
  IF v_ownership.ownership_share < p_share THEN
    raise exception 'Cannot transfer more share than owned (% > %)', p_share, v_ownership.ownership_share;
  END IF;

  -- Step 5: Validate the new owner is an active landlord
  SELECT * INTO v_new_profile FROM public.profiles WHERE id = p_new_owner_id FOR UPDATE;
  IF NOT found THEN
    raise exception 'New owner profile not found';
  END IF;
  IF NOT public.is_account_active(p_new_owner_id) THEN
    raise exception 'New owner account is not active';
  END IF;
  IF NOT public.has_role(p_new_owner_id, 'landlord') THEN
    raise exception 'New owner does not hold the landlord role';
  END IF;

  -- Step 6: Check for existing ownership row for the new owner (merge shares
  -- if one already exists; the partial UNIQUE index on (property_id,
  -- landlord_user_id) prevents duplicates)
  SELECT * INTO v_current_profile FROM public.profiles WHERE id = p_current_owner_id FOR UPDATE;

  -- Step 7: Record the transfer in the audit table (BEFORE the UPDATE so
  -- the audit row captures the pre-transfer state).
  v_transfer_id := uuid_generate_v4();
  INSERT INTO public.property_ownership_transfers (
    id, property_id, from_user_id, to_user_id, ownership_share,
    was_primary, reason, initiated_by, transferred_at
  ) VALUES (
    v_transfer_id, p_property_id, p_current_owner_id, p_new_owner_id, p_share,
    v_ownership.is_primary_owner, p_reason, v_actor, now()
  );

  -- Step 8: Update the ownership row in place. If transferring full share,
  -- change landlord_user_id (the row's identity is preserved). If partial
  -- transfer, reduce the current owner's share and INSERT a new row for
  -- the new owner.
  IF p_share = v_ownership.ownership_share THEN
    -- Full transfer: change landlord_user_id in place
    UPDATE public.property_ownerships
      SET landlord_user_id = p_new_owner_id,
          assigned_at = now()
      WHERE id = v_ownership.id;
  ELSE
    -- Partial transfer: reduce current owner's share, INSERT new row for new owner
    UPDATE public.property_ownerships
      SET ownership_share = ownership_share - p_share
      WHERE id = v_ownership.id;

    INSERT INTO public.property_ownerships (
      property_id, landlord_user_id, ownership_share, is_primary_owner
    ) VALUES (
      p_property_id, p_new_owner_id, p_share, false
    );
  END IF;

  -- Step 9: If the transferred ownership was primary, reassign primary to
  -- the new owner (the partial UNIQUE index property_ownerships_one_primary_
  -- per_property_idx enforces exactly one primary per property; we must
  -- flip the flag atomically).
  IF v_ownership.is_primary_owner AND p_share = v_ownership.ownership_share THEN
    UPDATE public.property_ownerships
      SET is_primary_owner = true
      WHERE property_id = p_property_id AND landlord_user_id = p_new_owner_id;
    -- The old row's is_primary_owner is already true; UPDATE it to false
    -- (the partial unique index would otherwise fire on the in-place UPDATE
    -- if we kept it true while the new owner's row becomes true).
    UPDATE public.property_ownerships
      SET is_primary_owner = false
      WHERE id = v_ownership.id;
  END IF;

  -- Step 10: Audit log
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
end;
$function$


CREATE OR REPLACE FUNCTION public.translate(citext, citext, text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
    SELECT pg_catalog.translate( pg_catalog.translate( $1::pg_catalog.text, pg_catalog.lower($2::pg_catalog.text), $3), pg_catalog.upper($2::pg_catalog.text), $3);
$function$


CREATE OR REPLACE FUNCTION public.ts_dist(timestamp without time zone, timestamp without time zone)
 RETURNS interval
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$ts_dist$function$


CREATE OR REPLACE FUNCTION public.tstz_dist(timestamp with time zone, timestamp with time zone)
 RETURNS interval
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/btree_gist', $function$tstz_dist$function$


CREATE OR REPLACE FUNCTION public.validate_booking_item_unit_property()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_unit_property_id uuid;
begin
  select property_id into v_unit_property_id from public.units where id = new.unit_id;
  if v_unit_property_id is null then
    raise exception 'unit_id % does not exist', new.unit_id;
  end if;
  if v_unit_property_id <> new.property_id then
    raise exception 'unit_id % does not belong to property_id %', new.unit_id, new.property_id;
  end if;
  return new;
end;
$function$


CREATE OR REPLACE FUNCTION public.verification_cases_guard_status_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  -- Only enforce when status is actually changing.
  if NEW.status = OLD.status then
    return NEW;
  end if;

  if (OLD.status, NEW.status) in (
    ('not_submitted', 'pending'),
    ('pending', 'under_review'),
    ('under_review', 'approved'),
    ('under_review', 'rejected'),
    ('under_review', 'resubmission_required'),
    ('rejected', 'pending'),
    ('resubmission_required', 'pending'),
    ('pending', 'expired'),
    ('under_review', 'expired')
  ) then
    return NEW;
  end if;

  raise exception 'Invalid verification_cases status transition: % -> %',
    OLD.status, NEW.status;
end;
$function$


CREATE OR REPLACE FUNCTION public.verification_decisions_no_mutate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  raise exception 'verification_decisions is append-only: UPDATE and DELETE are not permitted. Use a new decision row to record a revised decision.';
end;
$function$


CREATE TRIGGER admin_action_approvals_set_updated_at BEFORE UPDATE ON public.admin_action_approvals FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER admin_action_approvals_no_mutate_decided BEFORE DELETE OR UPDATE ON public.admin_action_approvals FOR EACH ROW EXECUTE FUNCTION admin_action_approvals_no_mutate_decided();
CREATE TRIGGER admin_invitations_set_updated_at BEFORE UPDATE ON public.admin_invitations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER agent_profiles_set_updated_at BEFORE UPDATE ON public.agent_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_update();
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER booking_items_validate_unit_property BEFORE INSERT ON public.booking_items FOR EACH ROW EXECUTE FUNCTION validate_booking_item_unit_property();
CREATE TRIGGER booking_items_populate_snapshot BEFORE INSERT ON public.booking_items FOR EACH ROW EXECUTE FUNCTION populate_booking_items_snapshot();
CREATE TRIGGER booking_status_history_no_update BEFORE UPDATE ON public.booking_status_history FOR EACH ROW EXECUTE FUNCTION prevent_booking_status_history_modification();
CREATE TRIGGER bookings_sync_items_snapshot AFTER UPDATE OF check_in_date, check_out_date, status ON public.bookings FOR EACH ROW EXECUTE FUNCTION sync_booking_items_snapshot();
CREATE TRIGGER bookings_verify_student_before_insert BEFORE INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION check_student_verified_for_booking();
CREATE TRIGGER ledger_no_update BEFORE UPDATE ON public.financial_ledger_entries FOR EACH ROW EXECUTE FUNCTION prevent_ledger_modification();
CREATE TRIGGER landlord_profiles_set_updated_at BEFORE UPDATE ON public.landlord_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER notification_preferences_set_updated_at BEFORE UPDATE ON public.notification_preferences FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER profiles_set_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER properties_set_updated_at BEFORE UPDATE ON public.properties FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER property_agent_assignments_set_updated_at BEFORE UPDATE ON public.property_agent_assignments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER property_ownership_transfers_no_update BEFORE DELETE OR UPDATE ON public.property_ownership_transfers FOR EACH ROW EXECUTE FUNCTION prevent_property_ownership_transfer_modification();
CREATE TRIGGER ownerships_verify_landlord_before_insert BEFORE INSERT ON public.property_ownerships FOR EACH ROW EXECUTE FUNCTION check_landlord_verified_for_ownership();
CREATE TRIGGER retention_runs_no_mutate BEFORE DELETE OR UPDATE ON public.retention_runs FOR EACH ROW EXECUTE FUNCTION retention_runs_no_mutate();
CREATE TRIGGER security_events_no_mutate BEFORE DELETE OR UPDATE ON public.security_events FOR EACH ROW EXECUTE FUNCTION security_events_no_mutate();
CREATE TRIGGER student_profiles_set_updated_at BEFORE UPDATE ON public.student_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER units_set_updated_at BEFORE UPDATE ON public.units FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER user_roles_set_updated_at BEFORE UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER verification_cases_set_updated_at BEFORE UPDATE ON public.verification_cases FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER verification_cases_guard_status_transition BEFORE UPDATE OF status ON public.verification_cases FOR EACH ROW EXECUTE FUNCTION verification_cases_guard_status_transition();
CREATE TRIGGER verification_decisions_no_mutate BEFORE DELETE OR UPDATE ON public.verification_decisions FOR EACH ROW EXECUTE FUNCTION verification_decisions_no_mutate();

CREATE POLICY admin_action_approvals_insert_service ON public.admin_action_approvals FOR INSERT  USING (true) WITH CHECK (true);
CREATE POLICY admin_action_approvals_select_self_or_admin ON public.admin_action_approvals FOR SELECT  USING (((requester_user_id = self_profile_id()) OR (approver_user_id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.audit.read'::text))) ;
CREATE POLICY admin_action_approvals_update_service ON public.admin_action_approvals FOR UPDATE  USING (true) WITH CHECK (true);
CREATE POLICY admin_invitations_insert_service ON public.admin_invitations FOR INSERT  USING (true) WITH CHECK (true);
CREATE POLICY admin_invitations_select_inviter_or_invitee_or_admin ON public.admin_invitations FOR SELECT  USING (((invited_by = self_profile_id()) OR (invitee_profile_id = self_profile_id()) OR (invitee_email = ( SELECT profiles.email
   FROM profiles
  WHERE (profiles.id = self_profile_id()))) OR has_permission(self_profile_id(), 'admin.audit.read'::text))) ;
CREATE POLICY admin_invitations_update_service ON public.admin_invitations FOR UPDATE  USING (true) WITH CHECK (true);
CREATE POLICY agent_profiles_insert_own ON public.agent_profiles FOR INSERT  USING (true) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY agent_profiles_select ON public.agent_profiles FOR SELECT  USING (((user_id = self_profile_id()) OR has_permission(self_profile_id(), 'verification.agents.approve'::text) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY agent_profiles_update_own ON public.agent_profiles FOR UPDATE  USING ((user_id = self_profile_id())) WITH CHECK (((user_id = self_profile_id()) AND (verification_status = ( SELECT agent_profiles_1.verification_status
   FROM agent_profiles agent_profiles_1
  WHERE (agent_profiles_1.user_id = self_profile_id())))));
CREATE POLICY audit_logs_select_admin ON public.audit_logs FOR SELECT  USING ((has_permission(self_profile_id(), 'admin.audit.read'::text) OR (actor_user_id = self_profile_id()))) ;
CREATE POLICY bank_accounts_all_service_role ON public.bank_accounts FOR ALL  USING (true) WITH CHECK (true);
CREATE POLICY bank_accounts_delete_own ON public.bank_accounts FOR DELETE  USING ((user_id = self_profile_id())) ;
CREATE POLICY bank_accounts_insert_own ON public.bank_accounts FOR INSERT  USING (true) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY bank_accounts_select_own ON public.bank_accounts FOR SELECT  USING ((user_id = self_profile_id())) ;
CREATE POLICY bank_accounts_update_own ON public.bank_accounts FOR UPDATE  USING ((user_id = self_profile_id())) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY booking_cancellations_select_inherit ON public.booking_cancellations FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = booking_cancellations.booking_id) AND ((b.student_id = self_profile_id()) OR owns_property(self_profile_id(), b.property_id) OR has_active_assignment(self_profile_id(), b.property_id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text)))))) ;
CREATE POLICY booking_checkins_select_inherit ON public.booking_checkins FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = booking_checkins.booking_id) AND ((b.student_id = self_profile_id()) OR owns_property(self_profile_id(), b.property_id) OR has_active_assignment(self_profile_id(), b.property_id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text)))))) ;
CREATE POLICY booking_checkouts_select_inherit ON public.booking_checkouts FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = booking_checkouts.booking_id) AND ((b.student_id = self_profile_id()) OR owns_property(self_profile_id(), b.property_id) OR has_active_assignment(self_profile_id(), b.property_id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text)))))) ;
CREATE POLICY booking_cost_select_inherit ON public.booking_cost_breakdowns FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = booking_cost_breakdowns.booking_id) AND ((b.student_id = self_profile_id()) OR owns_property(self_profile_id(), b.property_id) OR has_active_assignment(self_profile_id(), b.property_id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text)))))) ;
CREATE POLICY allocations_select_inherit ON public.booking_financial_allocations FOR SELECT  USING ((has_permission(self_profile_id(), 'finance.ledger.read'::text) OR has_permission(self_profile_id(), 'admin.finance.read_all'::text) OR (EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = booking_financial_allocations.booking_id) AND ((b.student_id = self_profile_id()) OR owns_property(self_profile_id(), b.property_id))))) OR (referrer_user_id = self_profile_id()))) ;
CREATE POLICY booking_idempotency_select_own ON public.booking_idempotency_keys FOR SELECT  USING ((user_id = self_profile_id())) ;
CREATE POLICY booking_items_select_inherit ON public.booking_items FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = booking_items.booking_id) AND ((b.student_id = self_profile_id()) OR owns_property(self_profile_id(), b.property_id) OR has_active_assignment(self_profile_id(), b.property_id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text)))))) ;
CREATE POLICY booking_history_select_inherit ON public.booking_status_history FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = booking_status_history.booking_id) AND ((b.student_id = self_profile_id()) OR owns_property(self_profile_id(), b.property_id) OR has_active_assignment(self_profile_id(), b.property_id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text)))))) ;
CREATE POLICY bookings_select_own_or_manager ON public.bookings FOR SELECT  USING (((student_id = self_profile_id()) OR owns_property(self_profile_id(), property_id) OR has_active_assignment(self_profile_id(), property_id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text))) ;
CREATE POLICY campuses_admin_write ON public.campuses FOR ALL  USING (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text)) WITH CHECK (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text));
CREATE POLICY campuses_select_anon ON public.campuses FOR SELECT  USING (true) ;
CREATE POLICY campuses_select_auth ON public.campuses FOR SELECT  USING (true) ;
CREATE POLICY cities_admin_write ON public.cities FOR ALL  USING (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text)) WITH CHECK (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text));
CREATE POLICY cities_select_anon ON public.cities FOR SELECT  USING (true) ;
CREATE POLICY cities_select_auth ON public.cities FOR SELECT  USING (true) ;
CREATE POLICY read_state_select_own ON public.conversation_read_state FOR SELECT  USING ((user_id = self_profile_id())) ;
CREATE POLICY conversations_select_participant ON public.conversations FOR SELECT  USING (((student_id = self_profile_id()) OR (landlord_id = self_profile_id()) OR ((agent_id = self_profile_id()) AND has_active_assignment(self_profile_id(), property_id)) OR owns_property(self_profile_id(), property_id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text))) ;
CREATE POLICY favourites_self ON public.favourites FOR ALL  USING ((user_id = self_profile_id())) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY financial_accounts_select_auth ON public.financial_accounts FOR SELECT  USING (true) ;
CREATE POLICY ledger_select_finance_admin ON public.financial_ledger_entries FOR SELECT  USING ((has_permission(self_profile_id(), 'finance.ledger.read'::text) OR has_permission(self_profile_id(), 'admin.finance.read_all'::text) OR ((booking_id IS NOT NULL) AND ((EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = financial_ledger_entries.booking_id) AND (b.student_id = self_profile_id())))) OR (EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = financial_ledger_entries.booking_id) AND owns_property(self_profile_id(), b.property_id)))) OR (actor_user_id = self_profile_id()))))) ;
CREATE POLICY landlord_profiles_insert_own ON public.landlord_profiles FOR INSERT  USING (true) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY landlord_profiles_select ON public.landlord_profiles FOR SELECT  USING (((user_id = self_profile_id()) OR has_permission(self_profile_id(), 'verification.landlords.approve'::text) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY landlord_profiles_update_own ON public.landlord_profiles FOR UPDATE  USING ((user_id = self_profile_id())) WITH CHECK (((user_id = self_profile_id()) AND (verification_status = ( SELECT landlord_profiles_1.verification_status
   FROM landlord_profiles landlord_profiles_1
  WHERE (landlord_profiles_1.user_id = self_profile_id()))) AND (payouts_enabled = ( SELECT landlord_profiles_1.payouts_enabled
   FROM landlord_profiles landlord_profiles_1
  WHERE (landlord_profiles_1.user_id = self_profile_id())))));
CREATE POLICY lgas_admin_write ON public.lgas FOR ALL  USING (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text)) WITH CHECK (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text));
CREATE POLICY lgas_select_anon ON public.lgas FOR SELECT  USING (true) ;
CREATE POLICY lgas_select_auth ON public.lgas FOR SELECT  USING (true) ;
CREATE POLICY message_attachments_delete_sender ON public.message_attachments FOR DELETE  USING ((uploaded_by = self_profile_id())) ;
CREATE POLICY message_attachments_insert_sender ON public.message_attachments FOR INSERT  USING (true) WITH CHECK ((EXISTS ( SELECT 1
   FROM messages m
  WHERE ((m.id = message_attachments.message_id) AND (m.sender_id = self_profile_id())))));
CREATE POLICY message_attachments_select_participant ON public.message_attachments FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM (messages m
     JOIN conversations c ON ((c.id = m.conversation_id)))
  WHERE ((m.id = message_attachments.message_id) AND ((c.student_id = self_profile_id()) OR (c.landlord_id = self_profile_id()) OR (c.agent_id = self_profile_id())))))) ;
CREATE POLICY message_reports_insert_reporter ON public.message_reports FOR INSERT  USING (true) WITH CHECK ((reporter_id = self_profile_id()));
CREATE POLICY message_reports_select_reporter ON public.message_reports FOR SELECT  USING ((reporter_id = self_profile_id())) ;
CREATE POLICY messages_select_participant ON public.messages FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM conversations c
  WHERE ((c.id = messages.conversation_id) AND ((c.student_id = self_profile_id()) OR (c.landlord_id = self_profile_id()) OR ((c.agent_id = self_profile_id()) AND has_active_assignment(self_profile_id(), c.property_id)) OR owns_property(self_profile_id(), c.property_id)))))) ;
CREATE POLICY neighbourhoods_admin_write ON public.neighbourhoods FOR ALL  USING (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text)) WITH CHECK (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text));
CREATE POLICY neighbourhoods_select_anon ON public.neighbourhoods FOR SELECT  USING (true) ;
CREATE POLICY neighbourhoods_select_auth ON public.neighbourhoods FOR SELECT  USING (true) ;
CREATE POLICY outbox_select_own ON public.notification_outbox FOR SELECT  USING (((recipient_id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.finance.read_all'::text))) ;
CREATE POLICY notification_preferences_self ON public.notification_preferences FOR ALL  USING ((user_id = self_profile_id())) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY notification_templates_all_service_role ON public.notification_templates FOR ALL  USING (true) WITH CHECK (true);
CREATE POLICY notification_templates_insert_admin ON public.notification_templates FOR INSERT  USING (true) WITH CHECK (has_permission(auth.uid(), 'admin.platform.settings.manage'::text));
CREATE POLICY notification_templates_select_active ON public.notification_templates FOR SELECT  USING ((is_active = true)) ;
CREATE POLICY notification_templates_update_admin ON public.notification_templates FOR UPDATE  USING (has_permission(auth.uid(), 'admin.platform.settings.manage'::text)) WITH CHECK (has_permission(auth.uid(), 'admin.platform.settings.manage'::text));
CREATE POLICY notifications_insert_self_or_admin ON public.notifications FOR INSERT  USING (true) WITH CHECK (((user_id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.users.manage'::text)));
CREATE POLICY notifications_select_self ON public.notifications FOR SELECT  USING ((user_id = self_profile_id())) ;
CREATE POLICY notifications_update_self ON public.notifications FOR UPDATE  USING ((user_id = self_profile_id())) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY payment_attempts_select_own ON public.payment_attempts FOR SELECT  USING (((student_id = self_profile_id()) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text))) ;
CREATE POLICY payment_methods_all_service_role ON public.payment_methods FOR ALL  USING (true) WITH CHECK (true);
CREATE POLICY payment_methods_delete_own ON public.payment_methods FOR DELETE  USING ((user_id = self_profile_id())) ;
CREATE POLICY payment_methods_insert_own ON public.payment_methods FOR INSERT  USING (true) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY payment_methods_select_own ON public.payment_methods FOR SELECT  USING ((user_id = self_profile_id())) ;
CREATE POLICY payment_methods_update_own ON public.payment_methods FOR UPDATE  USING ((user_id = self_profile_id())) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY payout_requests_select_own ON public.payout_requests FOR SELECT  USING (((request_user_id = self_profile_id()) OR has_permission(self_profile_id(), 'finance.payout.review'::text) OR has_permission(self_profile_id(), 'admin.finance.read_all'::text))) ;
CREATE POLICY permissions_select_anon ON public.permissions FOR SELECT  USING (true) ;
CREATE POLICY permissions_select_auth ON public.permissions FOR SELECT  USING (true) ;
CREATE POLICY config_definitions_select ON public.platform_config_definitions FOR SELECT  USING (true) ;
CREATE POLICY config_versions_select ON public.platform_config_versions FOR SELECT  USING (((status = 'active'::config_status) OR has_permission(self_profile_id(), 'admin.platform.settings.manage'::text))) ;
CREATE POLICY profiles_select_self_or_admin ON public.profiles FOR SELECT  USING (((id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY profiles_update_admin ON public.profiles FOR UPDATE  USING (has_permission(self_profile_id(), 'admin.users.manage'::text)) WITH CHECK (has_permission(self_profile_id(), 'admin.users.manage'::text));
CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE  USING ((id = self_profile_id())) WITH CHECK (((id = self_profile_id()) AND (account_status = ( SELECT profiles_1.account_status
   FROM profiles profiles_1
  WHERE (profiles_1.id = self_profile_id())))));
CREATE POLICY properties_delete_admin ON public.properties FOR DELETE  USING (has_permission(self_profile_id(), 'admin.properties.manage_all'::text)) ;
CREATE POLICY properties_insert_landlord ON public.properties FOR INSERT  USING (true) WITH CHECK ((has_permission(self_profile_id(), 'landlord.properties.create'::text) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text)));
CREATE POLICY properties_select_auth ON public.properties FOR SELECT  USING (((status = 'published'::property_status) OR owns_property(self_profile_id(), id) OR has_active_assignment(self_profile_id(), id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text))) ;
CREATE POLICY properties_select_published_anon ON public.properties FOR SELECT  USING ((status = 'published'::property_status)) ;
CREATE POLICY properties_update_owner_or_agent ON public.properties FOR UPDATE  USING ((can_manage_property(self_profile_id(), id) OR has_permission(self_profile_id(), 'operations.properties.moderate'::text))) WITH CHECK ((can_manage_property(self_profile_id(), id) OR has_permission(self_profile_id(), 'operations.properties.moderate'::text)));
CREATE POLICY assignments_delete_admin ON public.property_agent_assignments FOR DELETE  USING (has_permission(self_profile_id(), 'admin.properties.manage_all'::text)) ;
CREATE POLICY assignments_insert_landlord ON public.property_agent_assignments FOR INSERT  USING (true) WITH CHECK (((landlord_user_id = self_profile_id()) AND owns_property(self_profile_id(), property_id) AND has_permission(self_profile_id(), 'landlord.agents.invite'::text)));
CREATE POLICY assignments_select_landlord_or_agent ON public.property_agent_assignments FOR SELECT  USING (((landlord_user_id = self_profile_id()) OR (agent_user_id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY assignments_update_landlord ON public.property_agent_assignments FOR UPDATE  USING (((landlord_user_id = self_profile_id()) AND owns_property(self_profile_id(), property_id))) WITH CHECK (((landlord_user_id = self_profile_id()) AND owns_property(self_profile_id(), property_id)));
CREATE POLICY property_documents_manage ON public.property_documents FOR ALL  USING (can_manage_property(self_profile_id(), property_id)) WITH CHECK (can_manage_property(self_profile_id(), property_id));
CREATE POLICY property_documents_select_private ON public.property_documents FOR SELECT  USING ((can_manage_property(self_profile_id(), property_id) OR has_permission(self_profile_id(), 'verification.documents.read'::text) OR has_permission(self_profile_id(), 'admin.properties.manage_all'::text))) ;
CREATE POLICY property_facilities_manage ON public.property_facilities FOR ALL  USING (can_manage_property(self_profile_id(), property_id)) WITH CHECK (can_manage_property(self_profile_id(), property_id));
CREATE POLICY property_facilities_select_anon ON public.property_facilities FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM properties p
  WHERE ((p.id = property_facilities.property_id) AND (p.status = 'published'::property_status))))) ;
CREATE POLICY property_facilities_select_auth ON public.property_facilities FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM properties p
  WHERE ((p.id = property_facilities.property_id) AND ((p.status = 'published'::property_status) OR can_manage_property(self_profile_id(), p.id)))))) ;
CREATE POLICY property_images_manage ON public.property_images FOR ALL  USING (can_manage_property(self_profile_id(), property_id)) WITH CHECK (can_manage_property(self_profile_id(), property_id));
CREATE POLICY property_images_select_anon ON public.property_images FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM properties p
  WHERE ((p.id = property_images.property_id) AND (p.status = 'published'::property_status))))) ;
CREATE POLICY property_images_select_auth ON public.property_images FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM properties p
  WHERE ((p.id = property_images.property_id) AND ((p.status = 'published'::property_status) OR can_manage_property(self_profile_id(), p.id)))))) ;
CREATE POLICY property_ownership_transfers_all_service_role ON public.property_ownership_transfers FOR ALL  USING (true) WITH CHECK (true);
CREATE POLICY property_ownership_transfers_select_participant_or_admin ON public.property_ownership_transfers FOR SELECT  USING (((from_user_id = self_profile_id()) OR (to_user_id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.properties.manage_all'::text) OR has_permission(self_profile_id(), 'admin.audit.read'::text))) ;
CREATE POLICY ownerships_delete_admin ON public.property_ownerships FOR DELETE  USING (has_permission(self_profile_id(), 'admin.properties.manage_all'::text)) ;
CREATE POLICY ownerships_select_owner_or_admin ON public.property_ownerships FOR SELECT  USING (((landlord_user_id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY ownerships_update_admin ON public.property_ownerships FOR UPDATE  USING (has_permission(self_profile_id(), 'admin.properties.manage_all'::text)) WITH CHECK (has_permission(self_profile_id(), 'admin.properties.manage_all'::text));
CREATE POLICY referral_attribution_select_inherit ON public.referral_attribution_snapshots FOR SELECT  USING ((has_permission(self_profile_id(), 'finance.ledger.read'::text) OR has_permission(self_profile_id(), 'admin.finance.read_all'::text) OR (EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = referral_attribution_snapshots.booking_id) AND (b.student_id = self_profile_id())))) OR (referrer_user_id = self_profile_id()))) ;
CREATE POLICY referral_codes_insert_self ON public.referral_codes FOR INSERT  USING (true) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY referral_codes_select_self ON public.referral_codes FOR SELECT  USING ((user_id = self_profile_id())) ;
CREATE POLICY referral_codes_update_admin ON public.referral_codes FOR UPDATE  USING (has_permission(self_profile_id(), 'admin.users.manage'::text)) WITH CHECK (has_permission(self_profile_id(), 'admin.users.manage'::text));
CREATE POLICY referrals_insert_admin ON public.referrals FOR INSERT  USING (true) WITH CHECK (has_permission(self_profile_id(), 'admin.users.manage'::text));
CREATE POLICY referrals_select_self ON public.referrals FOR SELECT  USING (((referrer_user_id = self_profile_id()) OR (referred_user_id = self_profile_id()))) ;
CREATE POLICY refunds_insert_service_role ON public.refunds FOR INSERT  USING (true) WITH CHECK (true);
CREATE POLICY refunds_select_own_or_admin ON public.refunds FOR SELECT  USING (((EXISTS ( SELECT 1
   FROM bookings b
  WHERE ((b.id = refunds.booking_id) AND (b.student_id = self_profile_id())))) OR has_permission(auth.uid(), 'finance.refunds.approve'::text) OR has_permission(auth.uid(), 'admin.finance.read_all'::text))) ;
CREATE POLICY retention_policies_insert_service ON public.retention_policies FOR INSERT  USING (true) WITH CHECK (true);
CREATE POLICY retention_policies_select_admin ON public.retention_policies FOR SELECT  USING (has_permission(auth.uid(), 'admin.compliance.read'::text)) ;
CREATE POLICY retention_policies_update_service ON public.retention_policies FOR UPDATE  USING (true) WITH CHECK (true);
CREATE POLICY retention_runs_insert_service ON public.retention_runs FOR INSERT  USING (true) WITH CHECK (true);
CREATE POLICY retention_runs_select_admin ON public.retention_runs FOR SELECT  USING (has_permission(auth.uid(), 'admin.compliance.read'::text)) ;
CREATE POLICY review_images_delete_author ON public.review_images FOR DELETE  USING ((EXISTS ( SELECT 1
   FROM reviews r
  WHERE ((r.id = review_images.review_id) AND (r.student_id = self_profile_id()))))) ;
CREATE POLICY review_images_insert_author ON public.review_images FOR INSERT  USING (true) WITH CHECK ((EXISTS ( SELECT 1
   FROM reviews r
  WHERE ((r.id = review_images.review_id) AND (r.student_id = self_profile_id())))));
CREATE POLICY review_images_select_public ON public.review_images FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM reviews r
  WHERE ((r.id = review_images.review_id) AND (r.status = 'published'::review_status))))) ;
CREATE POLICY review_reports_select_admin ON public.review_reports FOR SELECT  USING (has_permission(self_profile_id(), 'admin.reviews.moderate'::text)) ;
CREATE POLICY review_responses_select_inherit ON public.review_responses FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM reviews r
  WHERE ((r.id = review_responses.review_id) AND ((r.status = 'published'::review_status) OR (r.student_id = self_profile_id()) OR owns_property(self_profile_id(), r.property_id) OR has_permission(self_profile_id(), 'admin.reviews.moderate'::text)))))) ;
CREATE POLICY review_responses_select_published_anon ON public.review_responses FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM reviews r
  WHERE ((r.id = review_responses.review_id) AND (r.status = 'published'::review_status))))) ;
CREATE POLICY reviews_select_published_anon ON public.reviews FOR SELECT  USING ((status = 'published'::review_status)) ;
CREATE POLICY reviews_select_published_or_own ON public.reviews FOR SELECT  USING (((status = 'published'::review_status) OR (student_id = self_profile_id()) OR owns_property(self_profile_id(), property_id) OR has_permission(self_profile_id(), 'admin.reviews.moderate'::text))) ;
CREATE POLICY risk_flags_select ON public.risk_flags FOR SELECT  USING (((assigned_to = self_profile_id()) OR has_permission(self_profile_id(), 'risk.flags.read'::text))) ;
CREATE POLICY risk_notes_select ON public.risk_notes FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM risk_flags f
  WHERE ((f.id = risk_notes.flag_id) AND (((risk_notes.visibility = 'public'::risk_note_visibility) AND ((f.assigned_to = self_profile_id()) OR has_permission(self_profile_id(), 'risk.flags.read'::text))) OR ((risk_notes.visibility = 'internal'::risk_note_visibility) AND has_permission(self_profile_id(), 'risk.flags.manage_all'::text))))))) ;
CREATE POLICY risk_status_history_select ON public.risk_status_history FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM risk_flags f
  WHERE ((f.id = risk_status_history.flag_id) AND ((f.assigned_to = self_profile_id()) OR has_permission(self_profile_id(), 'risk.flags.read'::text)))))) ;
CREATE POLICY role_permissions_select_anon ON public.role_permissions FOR SELECT  USING (true) ;
CREATE POLICY role_permissions_select_auth ON public.role_permissions FOR SELECT  USING (true) ;
CREATE POLICY roles_select_anon ON public.roles FOR SELECT  USING (is_assignable_via_api) ;
CREATE POLICY roles_select_auth ON public.roles FOR SELECT  USING ((is_assignable_via_api OR has_permission(auth.uid(), 'admin.users.read_all'::text))) ;
CREATE POLICY security_events_insert_service ON public.security_events FOR INSERT  USING (true) WITH CHECK (true);
CREATE POLICY security_events_select_admin ON public.security_events FOR SELECT  USING (has_permission(auth.uid(), 'admin.security.read'::text)) ;
CREATE POLICY states_admin_write ON public.states FOR ALL  USING (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text)) WITH CHECK (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text));
CREATE POLICY states_select_anon ON public.states FOR SELECT  USING (true) ;
CREATE POLICY states_select_auth ON public.states FOR SELECT  USING (true) ;
CREATE POLICY student_profiles_insert_own ON public.student_profiles FOR INSERT  USING (true) WITH CHECK ((user_id = self_profile_id()));
CREATE POLICY student_profiles_select ON public.student_profiles FOR SELECT  USING (((user_id = self_profile_id()) OR has_permission(self_profile_id(), 'verification.students.read'::text) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY student_profiles_update_own ON public.student_profiles FOR UPDATE  USING ((user_id = self_profile_id())) WITH CHECK (((user_id = self_profile_id()) AND (verification_status = ( SELECT student_profiles_1.verification_status
   FROM student_profiles student_profiles_1
  WHERE (student_profiles_1.user_id = self_profile_id())))));
CREATE POLICY support_tickets_select ON public.support_tickets FOR SELECT  USING (((requester_id = self_profile_id()) OR (assigned_to = self_profile_id()) OR has_permission(self_profile_id(), 'support.tickets.read'::text))) ;
CREATE POLICY ticket_assignments_select ON public.ticket_assignments FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = ticket_assignments.ticket_id) AND ((t.requester_id = self_profile_id()) OR (t.assigned_to = self_profile_id()) OR has_permission(self_profile_id(), 'support.tickets.read'::text)))))) ;
CREATE POLICY ticket_attachments_select ON public.ticket_attachments FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = ticket_attachments.ticket_id) AND ((t.requester_id = self_profile_id()) OR (t.assigned_to = self_profile_id()) OR has_permission(self_profile_id(), 'support.tickets.read'::text)))))) ;
CREATE POLICY ticket_messages_select ON public.ticket_messages FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = ticket_messages.ticket_id) AND (((t.requester_id = self_profile_id()) AND (ticket_messages.visibility = 'public'::ticket_message_visibility)) OR (t.assigned_to = self_profile_id()) OR has_permission(self_profile_id(), 'support.tickets.read'::text)))))) ;
CREATE POLICY ticket_status_history_select ON public.ticket_status_history FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = ticket_status_history.ticket_id) AND ((t.requester_id = self_profile_id()) OR (t.assigned_to = self_profile_id()) OR has_permission(self_profile_id(), 'support.tickets.read'::text)))))) ;
CREATE POLICY unit_facilities_manage ON public.unit_facilities FOR ALL  USING ((EXISTS ( SELECT 1
   FROM units u
  WHERE ((u.id = unit_facilities.unit_id) AND can_manage_property(self_profile_id(), u.property_id))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM units u
  WHERE ((u.id = unit_facilities.unit_id) AND can_manage_property(self_profile_id(), u.property_id)))));
CREATE POLICY unit_facilities_select_anon ON public.unit_facilities FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM (units u
     JOIN properties p ON ((p.id = u.property_id)))
  WHERE ((u.id = unit_facilities.unit_id) AND (p.status = 'published'::property_status))))) ;
CREATE POLICY unit_facilities_select_auth ON public.unit_facilities FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM (units u
     JOIN properties p ON ((p.id = u.property_id)))
  WHERE ((u.id = unit_facilities.unit_id) AND ((p.status = 'published'::property_status) OR can_manage_property(self_profile_id(), p.id)))))) ;
CREATE POLICY unit_images_manage ON public.unit_images FOR ALL  USING ((EXISTS ( SELECT 1
   FROM units u
  WHERE ((u.id = unit_images.unit_id) AND can_manage_property(self_profile_id(), u.property_id))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM units u
  WHERE ((u.id = unit_images.unit_id) AND can_manage_property(self_profile_id(), u.property_id)))));
CREATE POLICY unit_images_select_anon ON public.unit_images FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM (units u
     JOIN properties p ON ((p.id = u.property_id)))
  WHERE ((u.id = unit_images.unit_id) AND (p.status = 'published'::property_status))))) ;
CREATE POLICY unit_images_select_auth ON public.unit_images FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM (units u
     JOIN properties p ON ((p.id = u.property_id)))
  WHERE ((u.id = unit_images.unit_id) AND ((p.status = 'published'::property_status) OR can_manage_property(self_profile_id(), p.id)))))) ;
CREATE POLICY units_delete_admin ON public.units FOR DELETE  USING (has_permission(self_profile_id(), 'admin.properties.manage_all'::text)) ;
CREATE POLICY units_insert_owner_or_agent ON public.units FOR INSERT  USING (true) WITH CHECK ((can_manage_property(self_profile_id(), property_id) AND has_permission(self_profile_id(), 'landlord.units.create_own'::text)));
CREATE POLICY units_select_auth ON public.units FOR SELECT  USING (((EXISTS ( SELECT 1
   FROM properties p
  WHERE ((p.id = units.property_id) AND (p.status = 'published'::property_status)))) OR can_manage_property(self_profile_id(), property_id) OR has_permission(self_profile_id(), 'operations.properties.read_all'::text))) ;
CREATE POLICY units_select_published_anon ON public.units FOR SELECT  USING ((EXISTS ( SELECT 1
   FROM properties p
  WHERE ((p.id = units.property_id) AND (p.status = 'published'::property_status))))) ;
CREATE POLICY units_update_owner_or_agent ON public.units FOR UPDATE  USING (can_manage_property(self_profile_id(), property_id)) WITH CHECK (can_manage_property(self_profile_id(), property_id));
CREATE POLICY universities_admin_write ON public.universities FOR ALL  USING (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text)) WITH CHECK (has_permission(self_profile_id(), 'admin.platform.settings.manage'::text));
CREATE POLICY universities_select_anon ON public.universities FOR SELECT  USING (true) ;
CREATE POLICY universities_select_auth ON public.universities FOR SELECT  USING (true) ;
CREATE POLICY user_permissions_select_own_or_admin ON public.user_permissions FOR SELECT  USING (((user_id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY user_roles_select_own_or_admin ON public.user_roles FOR SELECT  USING (((user_id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY user_status_history_admin_insert ON public.user_status_history FOR INSERT  USING (true) WITH CHECK (has_permission(self_profile_id(), 'admin.users.manage'::text));
CREATE POLICY user_status_history_insert_service ON public.user_status_history FOR INSERT  USING (true) WITH CHECK (true);
CREATE POLICY user_status_history_select_own_or_admin ON public.user_status_history FOR SELECT  USING (((user_id = self_profile_id()) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY user_status_history_select_service ON public.user_status_history FOR SELECT  USING (true) ;
CREATE POLICY verification_cases_insert_self ON public.verification_cases FOR INSERT  USING (true) WITH CHECK ((entity_user_id = self_profile_id()));
CREATE POLICY verification_cases_select_self_or_officer ON public.verification_cases FOR SELECT  USING (((entity_user_id = self_profile_id()) OR has_permission(self_profile_id(), 'verification.students.read'::text) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY verification_cases_update_officer ON public.verification_cases FOR UPDATE  USING ((has_permission(self_profile_id(), 'verification.students.review'::text) OR has_permission(self_profile_id(), 'verification.landlords.approve'::text) OR has_permission(self_profile_id(), 'verification.properties.approve'::text))) WITH CHECK ((has_permission(self_profile_id(), 'verification.students.review'::text) OR has_permission(self_profile_id(), 'verification.landlords.approve'::text) OR has_permission(self_profile_id(), 'verification.properties.approve'::text)));
CREATE POLICY verification_decisions_insert_officer ON public.verification_decisions FOR INSERT  USING (true) WITH CHECK ((has_permission(self_profile_id(), 'verification.students.approve'::text) OR has_permission(self_profile_id(), 'verification.landlords.approve'::text) OR has_permission(self_profile_id(), 'verification.properties.approve'::text)));
CREATE POLICY verification_decisions_select_officer ON public.verification_decisions FOR SELECT  USING ((has_permission(self_profile_id(), 'verification.students.read'::text) OR has_permission(self_profile_id(), 'admin.users.read_all'::text) OR (EXISTS ( SELECT 1
   FROM verification_cases vc
  WHERE ((vc.id = verification_decisions.verification_case_id) AND (vc.entity_user_id = self_profile_id())))))) ;
CREATE POLICY verification_documents_delete_admin ON public.verification_documents FOR DELETE  USING (has_permission(self_profile_id(), 'admin.users.read_all'::text)) ;
CREATE POLICY verification_documents_insert_self ON public.verification_documents FOR INSERT  USING (true) WITH CHECK ((uploaded_by = self_profile_id()));
CREATE POLICY verification_documents_select_private ON public.verification_documents FOR SELECT  USING (((uploaded_by = self_profile_id()) OR (EXISTS ( SELECT 1
   FROM verification_cases vc
  WHERE ((vc.id = verification_documents.verification_case_id) AND (vc.entity_user_id = self_profile_id())))) OR has_permission(self_profile_id(), 'verification.documents.read'::text) OR has_permission(self_profile_id(), 'admin.users.read_all'::text))) ;
CREATE POLICY webhook_events_select_admin ON public.webhook_events FOR SELECT  USING (has_permission(self_profile_id(), 'operations.properties.read_all'::text)) ;