-- ============================================================================
-- Migration 0106: Data retention framework (policy + dry-run, NO auto-delete)
-- ============================================================================
-- Phase 6 §8 — Retention and archival policies
--
-- PURPOSE
--   The audit found NO retention infrastructure: only `units.deleted_at` and
--   operational `expires_at` TTL columns. There is no:
--     - retention policy catalogue
--     - retention execution history
--     - dry-run / approval workflow
--
--   This migration establishes the FRAMEWORK only:
--     1. retention_policies — catalogue of retention rules (one row per
--        data category). Periods are NULL until a business/legal owner
--        approves them; the directive explicitly forbids inventing periods.
--     2. retention_runs — append-only execution history (dry-run or real).
--     3. run_retention_dry_run() — computes the count of records that WOULD
--        be affected by each policy, WITHOUT deleting anything.
--
--   No automatic deletion is wired. No cron. No trigger that purges. Real
--   deletion requires a future migration that explicitly enables it after
--   business approval — deliberately deferred per §8 implementation
--   restrictions.
--
-- NON-DESTRUCTIVE: creates new tables + a read-only function. Nothing is
-- deleted, now or automatically later.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Enum: retention_action (what a policy would do to an eligible record)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.retention_action AS ENUM (
    'archive',   -- move to cold storage / mark archived (future impl)
    'anonymize', -- strip PII, keep statistical row (future impl)
    'delete'     -- hard delete (future impl, requires explicit approval)
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 2. Enum: retention_run_mode
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.retention_run_mode AS ENUM (
    'dry_run',   -- count only, no mutation
    'execute'    -- perform the action (future; gated by approval column)
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 3. Enum: retention_run_status
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.retention_run_status AS ENUM (
    'pending', 'running', 'completed', 'failed', 'blocked'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 4. Table: retention_policies
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.retention_policies (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  -- What
  data_category       text NOT NULL,         -- e.g. 'kyc_records','audit_logs','payment_attempts'
  target_table        text NOT NULL,         -- e.g. 'public.audit_logs'
  -- When (NULL until business/legal approval — see §8)
  retention_period_days integer,             -- NULL = not yet approved
  action              public.retention_action NOT NULL DEFAULT 'archive',
  -- Eligibility predicate (raw SQL fragment, evaluated in dry-run only)
  eligibility_predicate text,                -- e.g. "created_at < now() - interval '365 days'"
  -- Governance
  approved_by         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at         timestamptz,
  approval_reference  text,                  -- links to admin_action_approvals.resource_id
  -- Metadata
  description         text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  -- A category maps to one active policy
  CONSTRAINT retention_policies_category_unique UNIQUE (data_category)
);

CREATE INDEX IF NOT EXISTS retention_policies_active_idx
  ON public.retention_policies (data_category)
  WHERE approved_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. Table: retention_runs (append-only execution history)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.retention_runs (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  policy_id           uuid NOT NULL REFERENCES public.retention_policies(id) ON DELETE RESTRICT,
  mode                public.retention_run_mode   NOT NULL,
  status              public.retention_run_status NOT NULL DEFAULT 'pending',
  started_at          timestamptz NOT NULL DEFAULT now(),
  completed_at        timestamptz,
  initiated_by        uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  -- Results
  records_examined    integer NOT NULL DEFAULT 0,
  records_affected    integer NOT NULL DEFAULT 0,  -- would-be count (dry_run) or actual (execute)
  -- Diagnostics
  error_message       text,
  detail              jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT retention_runs_completed_consistent_check
    CHECK ((status IN ('completed','failed','blocked') AND completed_at IS NOT NULL)
           OR (status IN ('pending','running') AND completed_at IS NULL))
);

CREATE INDEX IF NOT EXISTS retention_runs_policy_started_idx
  ON public.retention_runs (policy_id, started_at DESC);

-- Append-only: no UPDATE / DELETE for any role.
CREATE OR REPLACE FUNCTION public.retention_runs_no_mutate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
begin
  raise exception 'retention_runs is append-only: UPDATE and DELETE are not permitted.';
end;
$function$;

DROP TRIGGER IF EXISTS retention_runs_no_mutate ON public.retention_runs;
CREATE TRIGGER retention_runs_no_mutate
  BEFORE UPDATE OR DELETE ON public.retention_runs
  FOR EACH ROW EXECUTE FUNCTION public.retention_runs_no_mutate();

-- ---------------------------------------------------------------------------
-- 6. RLS on retention_policies + retention_runs
-- ---------------------------------------------------------------------------
ALTER TABLE public.retention_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retention_runs ENABLE ROW LEVEL SECURITY;

-- Policies: admin.compliance.read for SELECT; service_role for INSERT/UPDATE
-- (workflow functions). Ordinary users cannot see retention rules.
CREATE POLICY retention_policies_select_admin
  ON public.retention_policies FOR SELECT
  TO authenticated, service_role
  USING (public.has_permission(auth.uid(), 'admin.compliance.read'));

CREATE POLICY retention_policies_insert_service
  ON public.retention_policies FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY retention_policies_update_service
  ON public.retention_policies FOR UPDATE TO service_role USING (true) WITH CHECK (true);

-- Runs: same access model.
CREATE POLICY retention_runs_select_admin
  ON public.retention_runs FOR SELECT
  TO authenticated, service_role
  USING (public.has_permission(auth.uid(), 'admin.compliance.read'));

CREATE POLICY retention_runs_insert_service
  ON public.retention_runs FOR INSERT TO service_role WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 7. run_retention_dry_run() — count-only, no mutation
-- ---------------------------------------------------------------------------
-- For every approved policy, counts how many rows WOULD be affected by the
-- eligibility predicate. Returns a result set + appends a retention_runs row
-- with mode='dry_run', status='completed'. NEVER deletes anything.
--
-- The eligibility_predicate is interpolated as raw SQL; this is acceptable
-- because policies are written only by service_role (trusted) under
-- admin.compliance.manage approval. We still sanitise the target_table to
-- the form schema.table and refuse anything containing ';' or '--'.
CREATE OR REPLACE FUNCTION public.run_retention_dry_run(p_initiated_by uuid DEFAULT NULL)
RETURNS TABLE(policy_id uuid, data_category text, records_examined bigint, records_affected bigint, status text)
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
begin
  v_self := coalesce(p_initiated_by, public.self_profile_id());

  for r in
    select id, data_category, target_table, eligibility_predicate
    from public.retention_policies
    where approved_at is not null
      and retention_period_days is not null
  loop
    -- Sanitise target_table: must match ^[a-z_]+\.[a-z_]+$
    if r.target_table !~ '^[a-z_]+\.[a-z_]+$' then
      v_msg := 'Invalid target_table format: ' || r.target_table;
      insert into public.retention_runs (policy_id, mode, status, completed_at, initiated_by, error_message)
      values (r.id, 'dry_run', 'failed', now(), v_self, v_msg);
      v_count := 0;
      policy_id := r.id; data_category := r.data_category;
      records_examined := 0; records_affected := 0;
      status := 'failed:'||v_msg;
      return next;
      continue;
    end if;

    begin
      -- Count total rows in target (records_examined)
      execute format('select count(*) from %s', r.target_table) into v_count;

      -- Count eligible rows (records_affected) using the predicate if present
      if r.eligibility_predicate is not null and r.eligibility_predicate <> '' then
        if r.eligibility_predicate ~ '[;]|(--)' then
          raise exception 'Eligibility predicate contains forbidden characters';
        end if;
        execute format('select count(*) from %s where %s', r.target_table, r.eligibility_predicate)
          into records_affected;
      else
        records_affected := 0;
      end if;

      -- Append the run row (append-only table; INSERT allowed for service_role
      -- — we are SECURITY DEFINER as postgres so we can insert regardless).
      insert into public.retention_runs
        (policy_id, mode, status, started_at, completed_at, initiated_by,
         records_examined, records_affected)
      values (r.id, 'dry_run', 'completed', now(), now(), v_self,
              v_count::integer, records_affected::integer)
      returning id into v_run_id;

      policy_id := r.id; data_category := r.data_category;
      records_examined := v_count; records_affected := records_affected;
      status := 'completed';
      return next;
    exception when others then
      v_msg := sqlerrm;
      insert into public.retention_runs
        (policy_id, mode, status, started_at, completed_at, initiated_by,
         records_examined, records_affected, error_message)
      values (r.id, 'dry_run', 'failed', now(), now(), v_self, 0, 0, v_msg);
      policy_id := r.id; data_category := r.data_category;
      records_examined := 0; records_affected := 0;
      status := 'failed:'||v_msg;
      return next;
    end;
  end loop;
end;
$function$;

REVOKE ALL ON FUNCTION public.run_retention_dry_run(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.run_retention_dry_run(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Register admin.compliance.read + admin.compliance.manage permissions
-- ---------------------------------------------------------------------------
INSERT INTO public.permissions (code, description, category)
SELECT 'admin.compliance.read', 'Read retention policies and run history', 'compliance'
WHERE NOT EXISTS (SELECT 1 FROM public.permissions WHERE code='admin.compliance.read');

INSERT INTO public.permissions (code, description, category)
SELECT 'admin.compliance.manage', 'Create/approve retention policies and trigger dry-runs', 'compliance'
WHERE NOT EXISTS (SELECT 1 FROM public.permissions WHERE code='admin.compliance.manage');

-- Grant read to risk_admin, operations_admin, super_admin, root_admin, support_supervisor
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r, public.permissions p
WHERE p.code = 'admin.compliance.read'
  AND r.name IN ('risk_admin','operations_admin','super_admin','root_admin','support_supervisor')
  AND NOT EXISTS (SELECT 1 FROM public.role_permissions rp
                  WHERE rp.role_id=r.id AND rp.permission_id=p.id);

-- Grant manage to operations_admin, super_admin, root_admin only
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r, public.permissions p
WHERE p.code = 'admin.compliance.manage'
  AND r.name IN ('operations_admin','super_admin','root_admin')
  AND NOT EXISTS (SELECT 1 FROM public.role_permissions rp
                  WHERE rp.role_id=r.id AND rp.permission_id=p.id);

-- ---------------------------------------------------------------------------
-- 9. Seed catalogue rows for the data categories the directive lists (§8).
--    retention_period_days is NULL — awaiting business/legal approval.
-- ---------------------------------------------------------------------------
INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'kyc_records', 'public.verification_cases', 'archive',
       'KYC verification cases — retention period pending legal approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='kyc_records');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'kyc_documents', 'public.verification_documents', 'archive',
       'KYC evidence documents — retention period pending legal approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='kyc_documents');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'audit_logs', 'public.audit_logs', 'archive',
       'Administrative audit trail — retention period pending legal approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='audit_logs');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'security_events', 'public.security_events', 'archive',
       'Security event investigation feed — retention period pending legal approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='security_events');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'payment_attempts', 'public.payment_attempts', 'archive',
       'Payment attempt history — retention period pending finance approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='payment_attempts');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'financial_ledger', 'public.financial_ledger_entries', 'archive',
       'Financial ledger entries — retention period pending finance approval (long-term)'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='financial_ledger');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'booking_history', 'public.bookings', 'archive',
       'Booking history — retention period pending operations approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='booking_history');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'property_ownership_transfers', 'public.property_ownership_transfers', 'archive',
       'Ownership transfer history — permanent retention recommended (no deletion)'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='property_ownership_transfers');

-- ---------------------------------------------------------------------------
-- Verification queries
-- ---------------------------------------------------------------------------
SELECT '0106: retention_policies table' AS check,
       EXISTS(SELECT 1 FROM information_schema.tables
              WHERE table_schema='public' AND table_name='retention_policies') AS ok;

SELECT '0106: retention_runs append-only trigger' AS check,
       EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='retention_runs_no_mutate') AS ok;

SELECT '0106: run_retention_dry_run function' AS check,
       EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname='public' AND p.proname='run_retention_dry_run') AS ok;

SELECT '0106: seeded policy count' AS check,
       count(*)::text AS ok
FROM public.retention_policies;

SELECT '0106: no policy has approved_at set (no auto-delete)' AS check,
       (count(*) = 0)::boolean AS ok
FROM public.retention_policies WHERE approved_at IS NOT NULL;

SELECT '0106: compliance permissions registered' AS check,
       (EXISTS(SELECT 1 FROM public.permissions WHERE code='admin.compliance.read')
        AND EXISTS(SELECT 1 FROM public.permissions WHERE code='admin.compliance.manage')) AS ok;

COMMIT;
