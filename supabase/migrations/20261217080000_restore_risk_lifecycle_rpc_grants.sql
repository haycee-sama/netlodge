-- Restore the authenticated RPC grants for the Risk lifecycle.
-- These SECURITY DEFINER functions perform their own active-account and
-- permission checks. The API routes additionally enforce role capabilities.
-- Keep execution unavailable to anon and PUBLIC.
revoke execute on function public.change_risk_flag_status(
  uuid, public.risk_flag_status, text, uuid
) from public, anon;
grant execute on function public.change_risk_flag_status(
  uuid, public.risk_flag_status, text, uuid
) to authenticated, service_role;

revoke execute on function public.add_risk_note(
  uuid, text, public.risk_note_visibility
) from public, anon;
grant execute on function public.add_risk_note(
  uuid, text, public.risk_note_visibility
) to authenticated, service_role;
