-- ===========================================================================
-- NetLodge — Migration 0066: Revoke EXECUTE from authenticated on admin RPCs
-- ===========================================================================
-- Defense-in-depth: revoke EXECUTE from `authenticated` on admin-only RPCs.
-- All have internal has_permission checks, but this prevents non-admins from
-- even invoking the functions. Service_role retains execute.
-- ===========================================================================

-- Role management
revoke execute on function public.assign_role(uuid, text, text) from authenticated;
revoke execute on function public.revoke_role(uuid, text, text) from authenticated;

-- Payout management
revoke execute on function public.approve_payout_request(uuid) from authenticated;
revoke execute on function public.reject_payout_request(uuid, text) from authenticated;
revoke execute on function public.cancel_payout_request(uuid, text) from authenticated;

-- Config management
revoke execute on function public.create_config_draft(text, jsonb, text, timestamp with time zone) from authenticated;
revoke execute on function public.submit_config_for_approval(uuid) from authenticated;
revoke execute on function public.approve_config_version(uuid) from authenticated;
revoke execute on function public.reject_config_version(uuid, text) from authenticated;
revoke execute on function public.activate_scheduled_config(uuid) from authenticated;

-- Risk management
revoke execute on function public.create_risk_flag(risk_flag_category, risk_severity, text, text, text, uuid, jsonb) from authenticated;
revoke execute on function public.change_risk_flag_status(uuid, risk_flag_status, text, uuid) from authenticated;
revoke execute on function public.add_risk_note(uuid, text, risk_note_visibility) from authenticated;

-- Review moderation
revoke execute on function public.moderate_review(uuid, review_status, text) from authenticated;
revoke execute on function public.resolve_review_report(uuid, review_report_status, text) from authenticated;

-- Ticket assignment
revoke execute on function public.assign_ticket(uuid, uuid, text) from authenticated;
