-- ============================================================================
-- Migration 0114: Drop the stale 6-arg log_audit_event overload
-- ============================================================================
-- GAP-F3 FINAL §3 — fix the silent audit-loss defect.
--
-- ROOT CAUSE
--   Two overloads of public.log_audit_event are deployed:
--     - 6-arg (migration 0019): (p_action, p_resource_type, p_resource_id,
--       p_severity, p_metadata, p_actor_user_id)
--     - 8-arg (migration 0077): the 6-arg signature + p_user_agent +
--       p_correlation_id, both DEFAULT NULL.
--   When an application route calls log_audit_event via PostgREST with a subset
--   of the named parameters (the common case — e.g. the verification approve
--   route passes p_action, p_resource_type, p_resource_id, p_severity,
--   p_actor_user_id), PostgREST cannot choose between the two overloads
--   because the 8-arg form's last two parameters have defaults and therefore
--   also match. PostgREST raises:
--     PGRST203: Could not choose the best candidate function between
--       public.log_audit_event(...6-arg...) and public.log_audit_event(...8-arg...)
--   The calling routes do `await svc.rpc("log_audit_event", {...})` without
--   checking the error, so the PGRST203 is swallowed, the route returns HTTP
--   200, and the required audit row is NEVER written. This silently loses
--   verification.approved / verification.rejected / property.* / user.* audit
--   events across ~18 routes.
--
--   This was reproduced deterministically: a real approve request returned
--   HTTP 200 but wrote zero verification.approved rows; calling the exact
--   route RPC pattern via supabase-js returned PGRST203 verbatim.
--
-- FIX
--   Drop the stale 6-arg overload. The 8-arg overload (0077) is a strict
--   superset: identical first six parameters, identical SECURITY DEFINER body,
--   identical auth.uid() / service_role actor-resolution semantics, plus two
--   defaulted trailing parameters. With only the 8-arg overload remaining,
--   every named-argument PostgREST call (5, 6, 7, or 8 params) resolves to a
--   single, unambiguous candidate. This is the remediation PostgREST's own
--   hint recommends ("rename parameters or the function so overloading can be
--   resolved").
--
-- SAFETY
--   - No behavior change: the 8-arg body is identical to the 6-arg body for
--     the shared parameters. Callers that already pass p_user_agent /
--     p_correlation_id (finance payouts/refunds, user-role management) keep
--     working unchanged.
--   - Grants: dropping the 6-arg overload drops ITS grants (granted by 0019 to
--     authenticated, service_role; revoked from anon, public). The 8-arg
--     overload's grants (from 0077, identical principals) remain in force, so
--     authenticated + service_role retain EXECUTE and anon/public remain
--     revoked. We re-assert the 8-arg grants below as belt-and-braces.
--   - Direct-INSERT audit paths (submit_verification_case,
--     resubmit_verification_case, approve_verification_case_atomic,
--     reject_verification_case) bypass log_audit_event entirely and are
--     unaffected.
--   - No historical migration is rewritten. This is an additive corrective
--     migration applied only to verified TEST.
--   - audit_logs remains append-only (prevent_delete / no UPDATE/DELETE
--     policies); this migration does not touch audit_logs data or schema.
-- ============================================================================

-- 1. Drop the stale 6-arg overload. CASCADE is unnecessary: no objects depend
--    on this specific signature (the 8-arg overload is independent). Using
--    the explicit signature to drop ONLY the 6-arg form.
drop function if exists public.log_audit_event(
  p_action text,
  p_resource_type text,
  p_resource_id uuid,
  p_severity public.audit_severity,
  p_metadata jsonb,
  p_actor_user_id uuid
);

-- 2. Re-assert the 8-arg overload's grants (defensive — they were granted by
--    0077 and survive the drop above, but we make the intended access control
--    explicit and self-contained in this migration).
grant execute on function public.log_audit_event(
  text, text, uuid, public.audit_severity, jsonb, uuid, text, uuid
) to authenticated, service_role;
revoke execute on function public.log_audit_event(
  text, text, uuid, public.audit_severity, jsonb, uuid, text, uuid
) from anon, public;

-- 3. Verification queries (run as part of migration application).
select '0114: exactly one log_audit_event overload remains' as check,
       (select count(*) from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = 'log_audit_event') = 1 as ok;

select '0114: remaining overload is the 8-arg form' as check,
       (select count(*) = 1 from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = 'log_audit_event'
            and pg_get_function_identity_arguments(p.oid)
              = 'p_action text, p_resource_type text, p_resource_id uuid, p_severity audit_severity, p_metadata jsonb, p_actor_user_id uuid, p_user_agent text, p_correlation_id uuid') as ok;

select '0114: authenticated granted execute on 8-arg' as check,
       has_function_privilege('authenticated', 'public.log_audit_event(text,text,uuid,public.audit_severity,jsonb,uuid,text,uuid)', 'execute') as ok;

select '0114: service_role granted execute on 8-arg' as check,
       has_function_privilege('service_role', 'public.log_audit_event(text,text,uuid,public.audit_severity,jsonb,uuid,text,uuid)', 'execute') as ok;
