-- ===========================================================================
-- NetLodge — Migration 0017: Least-privilege DELETE grants (fixes M2)
-- ===========================================================================
-- Phase 4.1 audit finding M2: `authenticated` held DELETE (and in some cases
-- unnecessary UPDATE) on many sensitive tables where no RLS DELETE policy
-- exists for ordinary users. RLS blocked actual rows (0 affected), but the
-- grants were not least-privilege. If a future RLS policy accidentally
-- permitted DELETE, the grant would allow it.
--
-- This migration revokes DELETE from `authenticated` on tables where direct
-- client-side DELETE is NOT a legitimate workflow. DELETE is reserved for
-- service_role (trusted server-side). RLS policies (which already block these
-- for ordinary users) remain unchanged — this is a grant tightening, not a
-- policy change.
--
-- Tables reviewed (see docs/rebuild/13-phase-4-security-remediation.md for the
-- full per-table decision matrix):
--
-- DELETE revoked from authenticated (sensitive — service_role only):
--   profiles, student_profiles, landlord_profiles, agent_profiles,
--   user_roles, user_permissions, user_status_history,
--   audit_logs, verification_cases, verification_decisions,
--   verification_documents, property_ownerships, property_agent_assignments,
--   referral_codes, referrals, notifications,
--   properties, units, property_facilities, unit_facilities,
--   property_images, unit_images, property_documents,
--   states, lgas, cities, neighbourhoods, universities, campuses,
--   roles, permissions, role_permissions.
--
-- DELETE retained for authenticated (legitimate self-service):
--   favourites (self-delete own favourites — RLS self policy)
--   notification_preferences (self-only "for all" policy)
-- ===========================================================================

revoke delete on
  public.profiles,
  public.student_profiles, public.landlord_profiles, public.agent_profiles,
  public.user_roles, public.user_permissions, public.user_status_history,
  public.audit_logs,
  public.verification_cases, public.verification_decisions, public.verification_documents,
  public.property_ownerships, public.property_agent_assignments,
  public.referral_codes, public.referrals,
  public.notifications,
  public.properties, public.units,
  public.property_facilities, public.unit_facilities,
  public.property_images, public.unit_images, public.property_documents,
  public.states, public.lgas, public.cities, public.neighbourhoods,
  public.universities, public.campuses,
  public.roles, public.permissions, public.role_permissions
  from authenticated;

-- favourites + notification_preferences: keep DELETE (legitimate self-service)
-- (no revoke here)

-- service_role already has ALL on all tables (migration 0014) — unaffected.
