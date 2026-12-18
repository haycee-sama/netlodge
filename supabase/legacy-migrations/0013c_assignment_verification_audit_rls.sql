-- ===========================================================================
-- NetLodge — Migration 0013c: Assignment, Verification, Referrals, Audit, Notifications RLS
-- ===========================================================================
-- Completes RLS coverage for the remaining application tables.
-- ===========================================================================

-- 12. property_agent_assignments (landlord owns property; agent self-read; agent CANNOT write)
alter table public.property_agent_assignments enable row level security;
create policy assignments_select_landlord_or_agent on public.property_agent_assignments
  for select to authenticated
  using (landlord_user_id = public.self_profile_id()
         or agent_user_id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy assignments_insert_landlord on public.property_agent_assignments
  for insert to authenticated
  with check (landlord_user_id = public.self_profile_id()
              and public.owns_property(public.self_profile_id(), property_id)
              and public.has_permission(auth.uid(), 'landlord.agents.invite'));
create policy assignments_update_landlord on public.property_agent_assignments
  for update to authenticated
  using (landlord_user_id = public.self_profile_id()
         and public.owns_property(public.self_profile_id(), property_id))
  with check (landlord_user_id = public.self_profile_id()
              and public.owns_property(public.self_profile_id(), property_id));
create policy assignments_delete_admin on public.property_agent_assignments
  for delete to authenticated
  using (public.has_permission(auth.uid(), 'admin.properties.manage_all'));

-- 13. verification (self submit; officer review; private evidence)
alter table public.verification_cases enable row level security;
alter table public.verification_documents enable row level security;
alter table public.verification_decisions enable row level security;
create policy verification_cases_select_self_or_officer on public.verification_cases
  for select to authenticated
  using (entity_user_id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'verification.students.read')
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy verification_cases_insert_self on public.verification_cases
  for insert to authenticated
  with check (entity_user_id = public.self_profile_id());
create policy verification_cases_update_officer on public.verification_cases
  for update to authenticated
  using (public.has_permission(auth.uid(), 'verification.students.review')
         or public.has_permission(auth.uid(), 'verification.landlords.approve')
         or public.has_permission(auth.uid(), 'verification.properties.approve'))
  with check (public.has_permission(auth.uid(), 'verification.students.review')
              or public.has_permission(auth.uid(), 'verification.landlords.approve')
              or public.has_permission(auth.uid(), 'verification.properties.approve'));
create policy verification_documents_select_private on public.verification_documents
  for select to authenticated
  using (uploaded_by = public.self_profile_id()
         or exists (select 1 from public.verification_cases vc
                    where vc.id = verification_documents.verification_case_id
                    and vc.entity_user_id = public.self_profile_id())
         or public.has_permission(auth.uid(), 'verification.documents.read')
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy verification_documents_insert_self on public.verification_documents
  for insert to authenticated
  with check (uploaded_by = public.self_profile_id());
create policy verification_documents_delete_admin on public.verification_documents
  for delete to authenticated
  using (public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy verification_decisions_select_officer on public.verification_decisions
  for select to authenticated
  using (public.has_permission(auth.uid(), 'verification.students.read')
         or public.has_permission(auth.uid(), 'admin.users.read_all')
         or exists (select 1 from public.verification_cases vc
                    where vc.id = verification_decisions.verification_case_id
                    and vc.entity_user_id = public.self_profile_id()));
create policy verification_decisions_insert_officer on public.verification_decisions
  for insert to authenticated
  with check (public.has_permission(auth.uid(), 'verification.students.approve')
              or public.has_permission(auth.uid(), 'verification.landlords.approve')
              or public.has_permission(auth.uid(), 'verification.properties.approve'));

-- 14. favourites (self only)
alter table public.favourites enable row level security;
create policy favourites_self on public.favourites
  for all to authenticated
  using (user_id = public.self_profile_id())
  with check (user_id = public.self_profile_id());

-- 15. referrals (self read; admin attribution)
alter table public.referral_codes enable row level security;
create policy referral_codes_select_self on public.referral_codes
  for select to authenticated
  using (user_id = public.self_profile_id());
create policy referral_codes_insert_self on public.referral_codes
  for insert to authenticated
  with check (user_id = public.self_profile_id());
create policy referral_codes_update_admin on public.referral_codes
  for update to authenticated
  using (public.has_permission(auth.uid(), 'admin.users.manage'))
  with check (public.has_permission(auth.uid(), 'admin.users.manage'));
alter table public.referrals enable row level security;
create policy referrals_select_self on public.referrals
  for select to authenticated
  using (referrer_user_id = public.self_profile_id()
         or referred_user_id = public.self_profile_id());
create policy referrals_insert_admin on public.referrals
  for insert to authenticated
  with check (public.has_permission(auth.uid(), 'admin.users.manage'));

-- 16. audit logs (admin read; authenticated insert; no update/delete — triggers block)
alter table public.audit_logs enable row level security;
create policy audit_logs_select_admin on public.audit_logs
  for select to authenticated
  using (public.has_permission(auth.uid(), 'admin.audit.read')
         or actor_user_id = public.self_profile_id());
create policy audit_logs_insert_any on public.audit_logs
  for insert to authenticated
  with check (true);

-- 17. notifications & preferences (self only)
alter table public.notifications enable row level security;
create policy notifications_select_self on public.notifications
  for select to authenticated using (user_id = public.self_profile_id());
create policy notifications_update_self on public.notifications
  for update to authenticated
  using (user_id = public.self_profile_id())
  with check (user_id = public.self_profile_id());
create policy notifications_insert_self_or_admin on public.notifications
  for insert to authenticated
  with check (user_id = public.self_profile_id()
              or public.has_permission(auth.uid(), 'admin.users.manage'));
alter table public.notification_preferences enable row level security;
create policy notification_preferences_self on public.notification_preferences
  for all to authenticated
  using (user_id = public.self_profile_id())
  with check (user_id = public.self_profile_id());
