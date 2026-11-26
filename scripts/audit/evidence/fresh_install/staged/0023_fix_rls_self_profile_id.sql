-- Auto-generated: replace has_permission(auth.uid() with has_permission(public.self_profile_id()
-- in all affected RLS policies.

-- agent_profiles.agent_profiles_select (SELECT)
drop policy if exists "agent_profiles_select" on public.agent_profiles;
create policy "agent_profiles_select" on public.agent_profiles for select to authenticated
  using (((user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'verification.agents.approve'::text) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- audit_logs.audit_logs_select_admin (SELECT)
drop policy if exists "audit_logs_select_admin" on public.audit_logs;
create policy "audit_logs_select_admin" on public.audit_logs for select to authenticated
  using ((has_permission(public.self_profile_id(), 'admin.audit.read'::text) OR (actor_user_id = self_profile_id())));

-- campuses.campuses_admin_write (ALL)
drop policy if exists "campuses_admin_write" on public.campuses;
create policy "campuses_admin_write" on public.campuses for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text))
  with check (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text));

-- cities.cities_admin_write (ALL)
drop policy if exists "cities_admin_write" on public.cities;
create policy "cities_admin_write" on public.cities for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text))
  with check (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text));

-- landlord_profiles.landlord_profiles_select (SELECT)
drop policy if exists "landlord_profiles_select" on public.landlord_profiles;
create policy "landlord_profiles_select" on public.landlord_profiles for select to authenticated
  using (((user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'verification.landlords.approve'::text) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- lgas.lgas_admin_write (ALL)
drop policy if exists "lgas_admin_write" on public.lgas;
create policy "lgas_admin_write" on public.lgas for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text))
  with check (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text));

-- neighbourhoods.neighbourhoods_admin_write (ALL)
drop policy if exists "neighbourhoods_admin_write" on public.neighbourhoods;
create policy "neighbourhoods_admin_write" on public.neighbourhoods for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text))
  with check (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text));

-- notifications.notifications_insert_self_or_admin (INSERT)
drop policy if exists "notifications_insert_self_or_admin" on public.notifications;
create policy "notifications_insert_self_or_admin" on public.notifications for insert to authenticated
  with check (((user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'admin.users.manage'::text)));

-- permissions.permissions_admin_write (ALL)
drop policy if exists "permissions_admin_write" on public.permissions;
create policy "permissions_admin_write" on public.permissions for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.roles.assign'::text))
  with check (has_permission(public.self_profile_id(), 'admin.roles.assign'::text));

-- profiles.profiles_select_self_or_admin (SELECT)
drop policy if exists "profiles_select_self_or_admin" on public.profiles;
create policy "profiles_select_self_or_admin" on public.profiles for select to authenticated
  using (((id = self_profile_id()) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- profiles.profiles_update_admin (UPDATE)
drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_admin" on public.profiles for update to authenticated
  using (has_permission(public.self_profile_id(), 'admin.users.manage'::text))
  with check (has_permission(public.self_profile_id(), 'admin.users.manage'::text));

-- properties.properties_delete_admin (DELETE)
drop policy if exists "properties_delete_admin" on public.properties;
create policy "properties_delete_admin" on public.properties for delete to authenticated
  using (has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text));

-- properties.properties_insert_landlord (INSERT)
drop policy if exists "properties_insert_landlord" on public.properties;
create policy "properties_insert_landlord" on public.properties for insert to authenticated
  with check ((has_permission(public.self_profile_id(), 'landlord.properties.create'::text) OR has_permission(public.self_profile_id(), 'operations.properties.read_all'::text)));

-- properties.properties_select_auth (SELECT)
drop policy if exists "properties_select_auth" on public.properties;
create policy "properties_select_auth" on public.properties for select to authenticated
  using (((status = 'published'::property_status) OR owns_property(self_profile_id(), id) OR has_active_assignment(self_profile_id(), id) OR has_permission(public.self_profile_id(), 'operations.properties.read_all'::text)));

-- properties.properties_update_owner_or_agent (UPDATE)
drop policy if exists "properties_update_owner_or_agent" on public.properties;
create policy "properties_update_owner_or_agent" on public.properties for update to authenticated
  using ((can_manage_property(self_profile_id(), id) OR has_permission(public.self_profile_id(), 'operations.properties.moderate'::text)))
  with check ((can_manage_property(self_profile_id(), id) OR has_permission(public.self_profile_id(), 'operations.properties.moderate'::text)));

-- property_agent_assignments.assignments_delete_admin (DELETE)
drop policy if exists "assignments_delete_admin" on public.property_agent_assignments;
create policy "assignments_delete_admin" on public.property_agent_assignments for delete to authenticated
  using (has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text));

-- property_agent_assignments.assignments_insert_landlord (INSERT)
drop policy if exists "assignments_insert_landlord" on public.property_agent_assignments;
create policy "assignments_insert_landlord" on public.property_agent_assignments for insert to authenticated
  with check (((landlord_user_id = self_profile_id()) AND owns_property(self_profile_id(), property_id) AND has_permission(public.self_profile_id(), 'landlord.agents.invite'::text)));

-- property_agent_assignments.assignments_select_landlord_or_agent (SELECT)
drop policy if exists "assignments_select_landlord_or_agent" on public.property_agent_assignments;
create policy "assignments_select_landlord_or_agent" on public.property_agent_assignments for select to authenticated
  using (((landlord_user_id = self_profile_id()) OR (agent_user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- property_documents.property_documents_select_private (SELECT)
drop policy if exists "property_documents_select_private" on public.property_documents;
create policy "property_documents_select_private" on public.property_documents for select to authenticated
  using ((can_manage_property(self_profile_id(), property_id) OR has_permission(public.self_profile_id(), 'verification.documents.read'::text) OR has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text)));

-- property_ownerships.ownerships_delete_admin (DELETE)
drop policy if exists "ownerships_delete_admin" on public.property_ownerships;
create policy "ownerships_delete_admin" on public.property_ownerships for delete to authenticated
  using (has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text));

-- property_ownerships.ownerships_select_owner_or_admin (SELECT)
drop policy if exists "ownerships_select_owner_or_admin" on public.property_ownerships;
create policy "ownerships_select_owner_or_admin" on public.property_ownerships for select to authenticated
  using (((landlord_user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- property_ownerships.ownerships_update_admin (UPDATE)
drop policy if exists "ownerships_update_admin" on public.property_ownerships;
create policy "ownerships_update_admin" on public.property_ownerships for update to authenticated
  using (has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text))
  with check (has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text));

-- referral_codes.referral_codes_update_admin (UPDATE)
drop policy if exists "referral_codes_update_admin" on public.referral_codes;
create policy "referral_codes_update_admin" on public.referral_codes for update to authenticated
  using (has_permission(public.self_profile_id(), 'admin.users.manage'::text))
  with check (has_permission(public.self_profile_id(), 'admin.users.manage'::text));

-- referrals.referrals_insert_admin (INSERT)
drop policy if exists "referrals_insert_admin" on public.referrals;
create policy "referrals_insert_admin" on public.referrals for insert to authenticated
  with check (has_permission(public.self_profile_id(), 'admin.users.manage'::text));

-- role_permissions.role_permissions_admin_write (ALL)
drop policy if exists "role_permissions_admin_write" on public.role_permissions;
create policy "role_permissions_admin_write" on public.role_permissions for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.roles.assign'::text))
  with check (has_permission(public.self_profile_id(), 'admin.roles.assign'::text));

-- roles.roles_admin_write (ALL)
drop policy if exists "roles_admin_write" on public.roles;
create policy "roles_admin_write" on public.roles for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.roles.assign'::text))
  with check (has_permission(public.self_profile_id(), 'admin.roles.assign'::text));

-- states.states_admin_write (ALL)
drop policy if exists "states_admin_write" on public.states;
create policy "states_admin_write" on public.states for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text))
  with check (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text));

-- student_profiles.student_profiles_select (SELECT)
drop policy if exists "student_profiles_select" on public.student_profiles;
create policy "student_profiles_select" on public.student_profiles for select to authenticated
  using (((user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'verification.students.read'::text) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- units.units_delete_admin (DELETE)
drop policy if exists "units_delete_admin" on public.units;
create policy "units_delete_admin" on public.units for delete to authenticated
  using (has_permission(public.self_profile_id(), 'admin.properties.manage_all'::text));

-- units.units_insert_owner_or_agent (INSERT)
drop policy if exists "units_insert_owner_or_agent" on public.units;
create policy "units_insert_owner_or_agent" on public.units for insert to authenticated
  with check ((can_manage_property(self_profile_id(), property_id) AND has_permission(public.self_profile_id(), 'landlord.units.create_own'::text)));

-- units.units_select_auth (SELECT)
drop policy if exists "units_select_auth" on public.units;
create policy "units_select_auth" on public.units for select to authenticated
  using (((EXISTS ( SELECT 1
   FROM properties p
  WHERE ((p.id = units.property_id) AND (p.status = 'published'::property_status)))) OR can_manage_property(self_profile_id(), property_id) OR has_permission(public.self_profile_id(), 'operations.properties.read_all'::text)));

-- universities.universities_admin_write (ALL)
drop policy if exists "universities_admin_write" on public.universities;
create policy "universities_admin_write" on public.universities for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text))
  with check (has_permission(public.self_profile_id(), 'admin.platform.settings.manage'::text));

-- user_permissions.user_permissions_admin_write (ALL)
drop policy if exists "user_permissions_admin_write" on public.user_permissions;
create policy "user_permissions_admin_write" on public.user_permissions for all to authenticated
  using (has_permission(public.self_profile_id(), 'admin.roles.assign'::text))
  with check (has_permission(public.self_profile_id(), 'admin.roles.assign'::text));

-- user_permissions.user_permissions_select_own_or_admin (SELECT)
drop policy if exists "user_permissions_select_own_or_admin" on public.user_permissions;
create policy "user_permissions_select_own_or_admin" on public.user_permissions for select to authenticated
  using (((user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- user_roles.user_roles_admin_delete (DELETE)
drop policy if exists "user_roles_admin_delete" on public.user_roles;
create policy "user_roles_admin_delete" on public.user_roles for delete to authenticated
  using (has_permission(public.self_profile_id(), 'admin.roles.assign'::text));

-- user_roles.user_roles_admin_insert (INSERT)
drop policy if exists "user_roles_admin_insert" on public.user_roles;
create policy "user_roles_admin_insert" on public.user_roles for insert to authenticated
  with check (has_permission(public.self_profile_id(), 'admin.roles.assign'::text));

-- user_roles.user_roles_admin_update (UPDATE)
drop policy if exists "user_roles_admin_update" on public.user_roles;
create policy "user_roles_admin_update" on public.user_roles for update to authenticated
  using (has_permission(public.self_profile_id(), 'admin.roles.assign'::text))
  with check (has_permission(public.self_profile_id(), 'admin.roles.assign'::text));

-- user_roles.user_roles_select_own_or_admin (SELECT)
drop policy if exists "user_roles_select_own_or_admin" on public.user_roles;
create policy "user_roles_select_own_or_admin" on public.user_roles for select to authenticated
  using (((user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- user_status_history.user_status_history_admin_insert (INSERT)
drop policy if exists "user_status_history_admin_insert" on public.user_status_history;
create policy "user_status_history_admin_insert" on public.user_status_history for insert to authenticated
  with check (has_permission(public.self_profile_id(), 'admin.users.manage'::text));

-- user_status_history.user_status_history_select_own_or_admin (SELECT)
drop policy if exists "user_status_history_select_own_or_admin" on public.user_status_history;
create policy "user_status_history_select_own_or_admin" on public.user_status_history for select to authenticated
  using (((user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- verification_cases.verification_cases_select_self_or_officer (SELECT)
drop policy if exists "verification_cases_select_self_or_officer" on public.verification_cases;
create policy "verification_cases_select_self_or_officer" on public.verification_cases for select to authenticated
  using (((entity_user_id = self_profile_id()) OR has_permission(public.self_profile_id(), 'verification.students.read'::text) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));

-- verification_cases.verification_cases_update_officer (UPDATE)
drop policy if exists "verification_cases_update_officer" on public.verification_cases;
create policy "verification_cases_update_officer" on public.verification_cases for update to authenticated
  using ((has_permission(public.self_profile_id(), 'verification.students.review'::text) OR has_permission(public.self_profile_id(), 'verification.landlords.approve'::text) OR has_permission(public.self_profile_id(), 'verification.properties.approve'::text)))
  with check ((has_permission(public.self_profile_id(), 'verification.students.review'::text) OR has_permission(public.self_profile_id(), 'verification.landlords.approve'::text) OR has_permission(public.self_profile_id(), 'verification.properties.approve'::text)));

-- verification_decisions.verification_decisions_insert_officer (INSERT)
drop policy if exists "verification_decisions_insert_officer" on public.verification_decisions;
create policy "verification_decisions_insert_officer" on public.verification_decisions for insert to authenticated
  with check ((has_permission(public.self_profile_id(), 'verification.students.approve'::text) OR has_permission(public.self_profile_id(), 'verification.landlords.approve'::text) OR has_permission(public.self_profile_id(), 'verification.properties.approve'::text)));

-- verification_decisions.verification_decisions_select_officer (SELECT)
drop policy if exists "verification_decisions_select_officer" on public.verification_decisions;
create policy "verification_decisions_select_officer" on public.verification_decisions for select to authenticated
  using ((has_permission(public.self_profile_id(), 'verification.students.read'::text) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text) OR (EXISTS ( SELECT 1
   FROM verification_cases vc
  WHERE ((vc.id = verification_decisions.verification_case_id) AND (vc.entity_user_id = self_profile_id()))))));

-- verification_documents.verification_documents_delete_admin (DELETE)
drop policy if exists "verification_documents_delete_admin" on public.verification_documents;
create policy "verification_documents_delete_admin" on public.verification_documents for delete to authenticated
  using (has_permission(public.self_profile_id(), 'admin.users.read_all'::text));

-- verification_documents.verification_documents_select_private (SELECT)
drop policy if exists "verification_documents_select_private" on public.verification_documents;
create policy "verification_documents_select_private" on public.verification_documents for select to authenticated
  using (((uploaded_by = self_profile_id()) OR (EXISTS ( SELECT 1
   FROM verification_cases vc
  WHERE ((vc.id = verification_documents.verification_case_id) AND (vc.entity_user_id = self_profile_id())))) OR has_permission(public.self_profile_id(), 'verification.documents.read'::text) OR has_permission(public.self_profile_id(), 'admin.users.read_all'::text)));