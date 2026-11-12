-- ===========================================================================
-- NetLodge — Migration 0013a: Identity & Catalogue RLS
-- ===========================================================================
-- Enables RLS and creates least-privilege policies for identity and
-- authorization-catalogue tables. No USING(true)/WITH CHECK(true) on
-- protected data.
--
-- Access model:
--   anon:         role/permission catalogue SELECT only (no user data).
--   authenticated: self-service on own rows + role/permission-gated access.
--                  Account must be active (is_account_active) for any
--                  permission to resolve true.
--   service_role: bypasses RLS (server-side only).
-- ===========================================================================

-- 1. profiles ----------------------------------------------------------------
alter table public.profiles enable row level security;
create policy profiles_select_self_or_admin on public.profiles
  for select to authenticated
  using (id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = public.self_profile_id())
  with check (id = public.self_profile_id()
              and account_status = (select account_status from public.profiles where id = public.self_profile_id()));
create policy profiles_update_admin on public.profiles
  for update to authenticated
  using (public.has_permission(auth.uid(), 'admin.users.manage'))
  with check (public.has_permission(auth.uid(), 'admin.users.manage'));

-- 2. roles / permissions / role_permissions (catalogue: public read, admin write)
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
create policy roles_select_anon on public.roles for select to anon using (true);
create policy roles_select_auth on public.roles for select to authenticated using (true);
create policy permissions_select_anon on public.permissions for select to anon using (true);
create policy permissions_select_auth on public.permissions for select to authenticated using (true);
create policy role_permissions_select_anon on public.role_permissions for select to anon using (true);
create policy role_permissions_select_auth on public.role_permissions for select to authenticated using (true);
create policy roles_admin_write on public.roles for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.roles.assign'))
  with check (public.has_permission(auth.uid(), 'admin.roles.assign'));
create policy permissions_admin_write on public.permissions for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.roles.assign'))
  with check (public.has_permission(auth.uid(), 'admin.roles.assign'));
create policy role_permissions_admin_write on public.role_permissions for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.roles.assign'))
  with check (public.has_permission(auth.uid(), 'admin.roles.assign'));

-- 3. user_roles / user_permissions / user_status_history (admin-gated writes)
alter table public.user_roles enable row level security;
alter table public.user_permissions enable row level security;
alter table public.user_status_history enable row level security;
create policy user_roles_select_own_or_admin on public.user_roles
  for select to authenticated
  using (user_id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy user_roles_admin_insert on public.user_roles
  for insert to authenticated
  with check (public.has_permission(auth.uid(), 'admin.roles.assign'));
create policy user_roles_admin_update on public.user_roles
  for update to authenticated
  using (public.has_permission(auth.uid(), 'admin.roles.assign'))
  with check (public.has_permission(auth.uid(), 'admin.roles.assign'));
create policy user_roles_admin_delete on public.user_roles
  for delete to authenticated
  using (public.has_permission(auth.uid(), 'admin.roles.assign'));
create policy user_permissions_select_own_or_admin on public.user_permissions
  for select to authenticated
  using (user_id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy user_permissions_admin_write on public.user_permissions
  for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.roles.assign'))
  with check (public.has_permission(auth.uid(), 'admin.roles.assign'));
create policy user_status_history_select_own_or_admin on public.user_status_history
  for select to authenticated
  using (user_id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy user_status_history_admin_insert on public.user_status_history
  for insert to authenticated
  with check (public.has_permission(auth.uid(), 'admin.users.manage'));

-- 4. role-specific profiles (self + verification officer + admin read; self update/insert)
alter table public.student_profiles enable row level security;
alter table public.landlord_profiles enable row level security;
alter table public.agent_profiles enable row level security;
create policy student_profiles_select on public.student_profiles
  for select to authenticated
  using (user_id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'verification.students.read')
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy student_profiles_update_own on public.student_profiles
  for update to authenticated
  using (user_id = public.self_profile_id())
  with check (user_id = public.self_profile_id()
              and verification_status = (select verification_status from public.student_profiles where user_id = public.self_profile_id()));
create policy student_profiles_insert_own on public.student_profiles
  for insert to authenticated
  with check (user_id = public.self_profile_id());
create policy landlord_profiles_select on public.landlord_profiles
  for select to authenticated
  using (user_id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'verification.landlords.approve')
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy landlord_profiles_update_own on public.landlord_profiles
  for update to authenticated
  using (user_id = public.self_profile_id())
  with check (user_id = public.self_profile_id()
              and verification_status = (select verification_status from public.landlord_profiles where user_id = public.self_profile_id())
              and payouts_enabled = (select payouts_enabled from public.landlord_profiles where user_id = public.self_profile_id()));
create policy landlord_profiles_insert_own on public.landlord_profiles
  for insert to authenticated
  with check (user_id = public.self_profile_id());
create policy agent_profiles_select on public.agent_profiles
  for select to authenticated
  using (user_id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'verification.agents.approve')
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy agent_profiles_update_own on public.agent_profiles
  for update to authenticated
  using (user_id = public.self_profile_id())
  with check (user_id = public.self_profile_id()
              and verification_status = (select verification_status from public.agent_profiles where user_id = public.self_profile_id()));
create policy agent_profiles_insert_own on public.agent_profiles
  for insert to authenticated
  with check (user_id = public.self_profile_id());
