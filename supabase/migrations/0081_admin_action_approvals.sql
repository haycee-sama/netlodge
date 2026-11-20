-- ============================================================================
-- Phase 2 / Migration 0081 — admin_action_approvals
-- ============================================================================
-- Purpose:
--   Establish a centralized, constraint-enforced maker-checker approval
--   workflow for sensitive administrative actions. The directive requires:
--     * Sensitive administrative actions must be traceable.
--     * Enforce separation of duties for restricted operations.
--     * Prevent users from approving their own restricted actions.
--     * Preserve approval and rejection history.
--
-- Existing state (verified by Phase 2 identity audit):
--   * Per-domain approval columns already exist on:
--       - platform_config_versions (approved_by, approved_at, rejected_by, rejected_at)
--       - property_agent_assignments (approved_by, approved_at)
--       - refunds (approved_by, approved_at, rejected_by, rejected_at, rejection_reason)
--       - payout_requests (reviewed_by, reviewed_at, rejection_reason)
--   * Each approve_* SECURITY DEFINER function already enforces
--     `requester <> actor` at the function level. This is correct but
--     application-layer-dependent — there is no DB-level constraint that
--     rejects an approval where approver == requester if a function is
--     ever bypassed (e.g., direct INSERT by service_role).
--
-- This migration is ADDITIVE ONLY:
--   * Creates one new table: admin_action_approvals
--   * Does not modify any existing table
--   * Does not modify any existing function
--   * Does not modify any existing RLS policy
--   * Does not modify any existing grant
--
-- Rollback: see 0081_rollback.sql (DROP TABLE admin_action_approvals)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Enum for approval categories
-- ---------------------------------------------------------------------------
-- These mirror the existing audit_log action prefixes plus the categories
-- called out by the directive (role assignment, ownership, delegation,
-- financial operations, configuration changes, verification decisions).
DO $$ BEGIN
  CREATE TYPE public.admin_action_category AS ENUM (
    'role_assignment',
    'role_revocation',
    'property_ownership_change',
    'agent_delegation',
    'agent_revocation',
    'payout_approval',
    'refund_approval',
    'config_change',
    'verification_decision',
    'risk_action',
    'invitation'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.admin_approval_decision AS ENUM ('pending','approved','rejected','withdrawn');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 2. admin_action_approvals table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_action_approvals (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  -- The action being approved
  category            public.admin_action_category NOT NULL,
  resource_type       text   NOT NULL,
  resource_id         uuid   NOT NULL,
  -- The maker (the person who requested the action)
  requester_user_id   uuid   NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  requested_at        timestamptz NOT NULL DEFAULT now(),
  request_reason      text NOT NULL,
  request_payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- The checker (the person who approved or rejected). NULL until decided.
  approver_user_id    uuid   REFERENCES public.profiles(id) ON DELETE RESTRICT,
  decided_at          timestamptz,
  decision            public.admin_approval_decision NOT NULL DEFAULT 'pending',
  decision_reason     text,
  -- Audit trail correlation (matches audit_logs.correlation_id pattern)
  correlation_id      uuid,
  -- Audit timestamps
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 3. Constraints
-- ---------------------------------------------------------------------------
-- (a) Separation of duties at the DB level: an approver cannot be the requester.
--     This is the constraint backstop that the existing functions enforce in code.
--     Only applies once a decision has been made (approver is set).
ALTER TABLE public.admin_action_approvals
  ADD CONSTRAINT admin_action_approvals_approver_not_requester_check
  CHECK (
    approver_user_id IS NULL
    OR approver_user_id <> requester_user_id
  );

-- (b) Decision consistency: if approved/rejected, approver and decided_at are set.
ALTER TABLE public.admin_action_approvals
  ADD CONSTRAINT admin_action_approvals_decision_consistency_check
  CHECK (
    (decision = 'pending' AND approver_user_id IS NULL AND decided_at IS NULL)
    OR
    (decision IN ('approved','rejected') AND approver_user_id IS NOT NULL AND decided_at IS NOT NULL)
  );

-- (c) Decision reason required for rejections (cannot silently reject).
ALTER TABLE public.admin_action_approvals
  ADD CONSTRAINT admin_action_approvals_rejection_reason_required_check
  CHECK (
    decision <> 'rejected'
    OR (decision_reason IS NOT NULL AND btrim(decision_reason) <> '')
  );

-- (d) Request reason required and reasonable length.
ALTER TABLE public.admin_action_approvals
  ADD CONSTRAINT admin_action_approvals_request_reason_check
  CHECK (
    btrim(request_reason) <> ''
    AND length(request_reason) <= 2000
  );

-- (e) Resource type must be one of the known administrative resource types.
--     Prevents the table from being used as a generic audit log for non-admin
--     operations (which belong in audit_logs).
ALTER TABLE public.admin_action_approvals
  ADD CONSTRAINT admin_action_approvals_resource_type_check
  CHECK (
    resource_type IN (
      'user_role','property_ownership','property_agent_assignment',
      'payout_request','refund','platform_config','verification_case',
      'risk_flag','admin_invitation'
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS admin_action_approvals_requester_idx
  ON public.admin_action_approvals (requester_user_id);

CREATE INDEX IF NOT EXISTS admin_action_approvals_approver_idx
  ON public.admin_action_approvals (approver_user_id)
  WHERE approver_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS admin_action_approvals_resource_idx
  ON public.admin_action_approvals (resource_type, resource_id);

CREATE INDEX IF NOT EXISTS admin_action_approvals_pending_idx
  ON public.admin_action_approvals (category, requested_at)
  WHERE decision = 'pending';

CREATE INDEX IF NOT EXISTS admin_action_approvals_correlation_idx
  ON public.admin_action_approvals (correlation_id)
  WHERE correlation_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. RLS — enabled but policies are added in migration 0085
-- ---------------------------------------------------------------------------
ALTER TABLE public.admin_action_approvals ENABLE ROW LEVEL SECURITY;

-- Trigger: updated_at maintenance (matches existing pattern)
CREATE TRIGGER admin_action_approvals_set_updated_at
  BEFORE UPDATE ON public.admin_action_approvals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Trigger: prevent direct UPDATE/DELETE on already-decided approvals
-- (immutability of approval history — a pending row can be updated to
-- approved/rejected, but a decided row is frozen).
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
$function$;

DROP TRIGGER IF EXISTS admin_action_approvals_no_mutate_decided
  ON public.admin_action_approvals;
CREATE TRIGGER admin_action_approvals_no_mutate_decided
  BEFORE UPDATE OR DELETE ON public.admin_action_approvals
  FOR EACH ROW EXECUTE FUNCTION public.admin_action_approvals_no_mutate_decided();

-- ---------------------------------------------------------------------------
-- 6. Comment
-- ---------------------------------------------------------------------------
COMMENT ON TABLE public.admin_action_approvals IS
  'Centralized maker-checker approval workflow for sensitive administrative actions. Separation of duties is enforced at the DB level (approver_user_id <> requester_user_id). Decided rows are immutable.';
COMMENT ON CONSTRAINT admin_action_approvals_approver_not_requester_check
  ON public.admin_action_approvals IS
  'Separation of duties: the approver cannot be the same person as the requester.';
