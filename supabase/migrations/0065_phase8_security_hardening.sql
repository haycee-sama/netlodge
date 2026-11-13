-- ===========================================================================
-- NetLodge — Migration 0065: Phase 8 Security Hardening
-- ===========================================================================
-- Fixes two SECURITY DEFINER functions that lack internal permission checks
-- and are executable by `authenticated` (any logged-in user):
--
--   1. expire_hold(uuid) — HIGH severity
--      Any authenticated user can call this to expire ANY booking hold,
--      potentially releasing another student's reserved unit prematurely.
--      Fix: revoke EXECUTE from authenticated. The function is only called
--      by the retention cron (service_role) and the booking API (which
--      doesn't call expire_hold directly — it uses create_booking's
--      internal overlap check that treats expired holds as unavailable).
--
--   2. scan_risk_indicators() — MEDIUM severity
--      Any authenticated user can trigger a full risk scan, potentially
--      causing performance issues or creating spurious risk flags.
--      Fix: revoke EXECUTE from authenticated. Only the risk-scan cron
--      (service_role) should call this.
--
-- Both functions retain EXECUTE for service_role (cron worker) and postgres.
-- ===========================================================================

-- 1. expire_hold: revoke from authenticated (cron/service_role only)
revoke execute on function public.expire_hold(uuid) from authenticated;

-- 2. scan_risk_indicators: revoke from authenticated (cron/service_role only)
revoke execute on function public.scan_risk_indicators() from authenticated;

-- Re-grant to service_role for documentation (already has it, but explicit)
grant execute on function public.expire_hold(uuid) to service_role;
grant execute on function public.scan_risk_indicators() to service_role;

-- Done.
