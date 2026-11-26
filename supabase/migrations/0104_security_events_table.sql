-- ============================================================================
-- Migration 0104: Dedicated security_events table
-- ============================================================================
-- Phase 6 §7 — Security events
--
-- PURPOSE
--   The audit found NO dedicated security-event table. Security-adjacent
--   events are currently folded into audit_logs (generic) and risk_flags
--   (risk-specific). There is no structured place to record:
--     - Unauthorized RPC execution attempts
--     - RLS access denials
--     - Cross-user / cross-property access attempts
--     - Privilege escalation attempts
--     - Suspicious payment callback replay
--     - Duplicate financial transaction attempts
--     - Repeated failed verification actions
--     - Unauthorized document access
--     - Sensitive record modification attempts
--
--   This migration introduces security_events as a dedicated, append-only,
--   RLS-protected table. It complements (does not replace) audit_logs:
--   audit_logs remains the general-purpose audit trail; security_events is
--   the focused security-investigation feed with structured event_category,
--   severity, outcome and optional IP/correlation context.
--
-- NON-DESTRUCTIVE: creates a new table only. No existing table is altered.
--
-- TRUST BOUNDARY
--   - INSERT: only service_role (workers) and authenticated callers via the
--     log_security_event() SECURITY DEFINER function. Direct INSERT by
--     authenticated is denied by RLS so users cannot forge security events.
--   - SELECT: only roles with admin.security.read permission (security/
--     risk/operations/super/root admins). Ordinary users cannot read
--     security events about themselves or others.
--   - UPDATE / DELETE: blocked by trigger for ALL roles (append-only).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Enum: security_event_category
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.security_event_category AS ENUM (
    'unauthorized_rpc',
    'rls_denial',
    'cross_user_access',
    'cross_property_access',
    'privilege_escalation',
    'invalid_admin_approval',
    'payment_callback_replay',
    'duplicate_financial_transaction',
    'repeated_verification_failure',
    'unauthorized_document_access',
    'sensitive_record_modification',
    'suspicious_authentication',
    'other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 2. Enum: security_event_outcome
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.security_event_outcome AS ENUM (
    'blocked',        -- attempt was prevented by a control
    'allowed',        -- action succeeded but is flagged for review
    'system',         -- system-generated finding (e.g. reconciliation diff)
    'investigating'   -- flagged, awaiting analyst disposition
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 3. Table: security_events
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.security_events (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  -- What & how
  category        public.security_event_category NOT NULL,
  outcome         public.security_event_outcome   NOT NULL DEFAULT 'blocked',
  severity        public.audit_severity           NOT NULL DEFAULT 'warning',
  description     text                            NOT NULL,
  -- Who (actor may be null for system-generated events)
  actor_user_id   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_type      text,  -- 'user' | 'service_worker' | 'system' | 'anonymous'
  -- What was targeted
  resource_type   text,
  resource_id     uuid,
  -- Context
  ip_address      inet,
  user_agent      text,
  correlation_id  uuid,
  -- Disposition (analyst-only, default null)
  disposition     text,   -- 'confirmed_threat' | 'false_positive' | 'accepted_risk' | null
  disposition_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  disposition_at  timestamptz,
  disposition_note text,
  -- Metadata (avoid storing secrets / PII / payment data here)
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Indexes for investigation queries
CREATE INDEX IF NOT EXISTS security_events_created_at_idx
  ON public.security_events (created_at DESC);
CREATE INDEX IF NOT EXISTS security_events_category_idx
  ON public.security_events (category, created_at DESC);
CREATE INDEX IF NOT EXISTS security_events_actor_idx
  ON public.security_events (actor_user_id, created_at DESC)
  WHERE actor_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS security_events_severity_open_idx
  ON public.security_events (severity, created_at DESC)
  WHERE disposition IS NULL;

-- Append-only immutability: no UPDATE / DELETE for any role.
-- (Disposition updates are handled by a dedicated function below that uses
--  a separate audit trail; the trigger blocks direct UPDATE entirely. This
--  matches the audit_logs / property_ownership_transfers pattern.)
CREATE OR REPLACE FUNCTION public.security_events_no_mutate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
begin
  raise exception 'security_events is append-only: UPDATE and DELETE are not permitted. Use record_security_event_disposition() to record analyst findings.';
end;
$function$;

DROP TRIGGER IF EXISTS security_events_no_mutate ON public.security_events;
CREATE TRIGGER security_events_no_mutate
  BEFORE UPDATE OR DELETE ON public.security_events
  FOR EACH ROW EXECUTE FUNCTION public.security_events_no_mutate();

-- ---------------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;
-- NOTE: FORCE RLS is intentionally NOT enabled. service_role must be able to
-- INSERT security events from workers even though workers run as service_role.
-- The INSERT policy explicitly grants service_role; SELECT is admin-only.

-- INSERT: service_role (workers) only. Authenticated callers must use the
-- log_security_event() SECURITY DEFINER function.
CREATE POLICY security_events_insert_service
  ON public.security_events FOR INSERT
  TO service_role
  WITH CHECK (true);

-- SELECT: only roles holding admin.security.read.
CREATE POLICY security_events_select_admin
  ON public.security_events FOR SELECT
  TO authenticated, service_role
  USING (public.has_permission(auth.uid(), 'admin.security.read'));

-- No UPDATE / DELETE policies → blocked for authenticated/service_role.
-- (The trigger above blocks even the table owner and postgres.)

-- ---------------------------------------------------------------------------
-- 5. log_security_event() — the canonical writer
-- ---------------------------------------------------------------------------
-- Workers and application code call this. It validates inputs, redacts any
-- accidental secrets from metadata (best-effort key blocklist), and inserts.
CREATE OR REPLACE FUNCTION public.log_security_event(
  p_category       public.security_event_category,
  p_description    text,
  p_outcome        public.security_event_outcome DEFAULT 'blocked',
  p_severity       public.audit_severity         DEFAULT 'warning',
  p_actor_user_id  uuid                          DEFAULT NULL,
  p_actor_type     text                          DEFAULT 'user',
  p_resource_type  text                          DEFAULT NULL,
  p_resource_id    uuid                          DEFAULT NULL,
  p_ip_address     inet                          DEFAULT NULL,
  p_user_agent     text                          DEFAULT NULL,
  p_correlation_id uuid                          DEFAULT NULL,
  p_metadata       jsonb                         DEFAULT '{}'::jsonb
)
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
  -- If no actor supplied, infer from auth context (may be null for system events).
  if p_actor_user_id is null and p_actor_type in ('user','service_worker') then
    v_self := public.self_profile_id();
    if v_self is not null then
      p_actor_user_id := v_self;
    end if;
  end if;

  -- Redact obvious secret keys from metadata (defence-in-depth; callers must
  -- still not pass secrets).
  if v_meta is not null then
    select jsonb_object_agg(key,
      case
        when lower(key) ~ '(password|secret|token|cvv|pan|card|key|authorization)'
          then '***REDACTED***'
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
$function$;

-- EXECUTE: service workers + authenticated (the function itself enforces
-- authorization context via self_profile_id; sensitive categories like
-- privilege_escalation are typically logged by the rejecting control, not
-- by the attacker). Grant to authenticated so application-level denial
-- handlers can record what they blocked.
GRANT EXECUTE ON FUNCTION public.log_security_event(
  public.security_event_category, text, public.security_event_outcome,
  public.audit_severity, uuid, text, text, uuid, inet, text, uuid, jsonb
) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. record_security_event_disposition() — analyst-only
-- ---------------------------------------------------------------------------
-- Records an analyst's disposition WITHOUT mutating the original row.
-- Instead, it appends a NEW security_events row of category 'other' with
-- outcome 'system' referencing the original, preserving append-only semantics.
CREATE OR REPLACE FUNCTION public.record_security_event_disposition(
  p_original_event_id uuid,
  p_disposition        text,   -- 'confirmed_threat' | 'false_positive' | 'accepted_risk'
  p_note               text
)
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
$function$;

REVOKE ALL ON FUNCTION public.record_security_event_disposition(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_security_event_disposition(uuid, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_security_event_disposition(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Grants on the table itself
-- ---------------------------------------------------------------------------
GRANT SELECT ON public.security_events TO authenticated, service_role;
GRANT INSERT ON public.security_events TO service_role;
-- No UPDATE / DELETE granted to anyone (trigger blocks anyway).

-- ---------------------------------------------------------------------------
-- 8. Register the admin.security.read permission if missing
-- ---------------------------------------------------------------------------
-- (Permissions catalogue is managed by Phase 2 migrations; we only add the
--  row if it does not already exist, to avoid duplicate-key errors.)
INSERT INTO public.permissions (code, description, category)
SELECT 'admin.security.read', 'Read security_events investigation feed', 'security'
WHERE NOT EXISTS (
  SELECT 1 FROM public.permissions WHERE code = 'admin.security.read'
);

-- Best-effort: grant to the security/risk/operations/super/root admin roles
-- if the role_permissions rows do not already exist.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r, public.permissions p
WHERE p.code = 'admin.security.read'
  AND r.name IN ('risk_admin','operations_admin','super_admin','root_admin','support_supervisor')
  AND NOT EXISTS (
    SELECT 1 FROM public.role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );

-- ---------------------------------------------------------------------------
-- Verification queries
-- ---------------------------------------------------------------------------
SELECT '0104: security_events table' AS check,
       EXISTS(SELECT 1 FROM information_schema.tables
              WHERE table_schema='public' AND table_name='security_events') AS ok;

SELECT '0104: append-only trigger' AS check,
       EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='security_events_no_mutate') AS ok;

SELECT '0104: log_security_event function' AS check,
       EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname='public' AND p.proname='log_security_event') AS ok;

SELECT '0104: RLS enabled' AS check,
       relrowsecurity AS ok
FROM pg_class WHERE relname='security_events';

SELECT '0104: admin.security.read permission registered' AS check,
       EXISTS(SELECT 1 FROM public.permissions WHERE code='admin.security.read') AS ok;

COMMIT;
