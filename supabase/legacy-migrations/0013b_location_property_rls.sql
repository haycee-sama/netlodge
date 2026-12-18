-- ===========================================================================
-- NetLodge — Migration 0013b: Location & Property RLS
-- ===========================================================================
-- RLS for the location/university directory (public read, admin write) and the
-- property/unit/media ownership model (published read for all; owner/agent
-- manage; private documents protected).
-- ===========================================================================

-- 5. location & university directory (public read; admin write)
alter table public.states enable row level security;
alter table public.lgas enable row level security;
alter table public.cities enable row level security;
alter table public.neighbourhoods enable row level security;
alter table public.universities enable row level security;
alter table public.campuses enable row level security;
create policy states_select_anon on public.states for select to anon using (true);
create policy states_select_auth on public.states for select to authenticated using (true);
create policy lgas_select_anon on public.lgas for select to anon using (true);
create policy lgas_select_auth on public.lgas for select to authenticated using (true);
create policy cities_select_anon on public.cities for select to anon using (true);
create policy cities_select_auth on public.cities for select to authenticated using (true);
create policy neighbourhoods_select_anon on public.neighbourhoods for select to anon using (true);
create policy neighbourhoods_select_auth on public.neighbourhoods for select to authenticated using (true);
create policy universities_select_anon on public.universities for select to anon using (true);
create policy universities_select_auth on public.universities for select to authenticated using (true);
create policy campuses_select_anon on public.campuses for select to anon using (true);
create policy campuses_select_auth on public.campuses for select to authenticated using (true);
create policy states_admin_write on public.states for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.platform.settings.manage'))
  with check (public.has_permission(auth.uid(), 'admin.platform.settings.manage'));
create policy lgas_admin_write on public.lgas for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.platform.settings.manage'))
  with check (public.has_permission(auth.uid(), 'admin.platform.settings.manage'));
create policy cities_admin_write on public.cities for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.platform.settings.manage'))
  with check (public.has_permission(auth.uid(), 'admin.platform.settings.manage'));
create policy neighbourhoods_admin_write on public.neighbourhoods for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.platform.settings.manage'))
  with check (public.has_permission(auth.uid(), 'admin.platform.settings.manage'));
create policy universities_admin_write on public.universities for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.platform.settings.manage'))
  with check (public.has_permission(auth.uid(), 'admin.platform.settings.manage'));
create policy campuses_admin_write on public.campuses for all to authenticated
  using (public.has_permission(auth.uid(), 'admin.platform.settings.manage'))
  with check (public.has_permission(auth.uid(), 'admin.platform.settings.manage'));

-- 6. properties (published read for all; owner/agent/admin manage)
alter table public.properties enable row level security;
create policy properties_select_published_anon on public.properties
  for select to anon using (status = 'published');
create policy properties_select_auth on public.properties
  for select to authenticated
  using (status = 'published'
         or public.owns_property(public.self_profile_id(), id)
         or public.has_active_assignment(public.self_profile_id(), id)
         or public.has_permission(auth.uid(), 'operations.properties.read_all'));
create policy properties_insert_landlord on public.properties
  for insert to authenticated
  with check (public.has_permission(auth.uid(), 'landlord.properties.create')
              or public.has_permission(auth.uid(), 'operations.properties.read_all'));
create policy properties_update_owner_or_agent on public.properties
  for update to authenticated
  using (public.can_manage_property(public.self_profile_id(), id)
         or public.has_permission(auth.uid(), 'operations.properties.moderate'))
  with check (public.can_manage_property(public.self_profile_id(), id)
              or public.has_permission(auth.uid(), 'operations.properties.moderate'));
create policy properties_delete_admin on public.properties
  for delete to authenticated
  using (public.has_permission(auth.uid(), 'admin.properties.manage_all'));

-- 7. property_ownerships (owner self-read; landlord self-insert; admin manages)
alter table public.property_ownerships enable row level security;
create policy ownerships_select_owner_or_admin on public.property_ownerships
  for select to authenticated
  using (landlord_user_id = public.self_profile_id()
         or public.has_permission(auth.uid(), 'admin.users.read_all'));
create policy ownerships_insert_self on public.property_ownerships
  for insert to authenticated
  with check (landlord_user_id = public.self_profile_id()
              and public.has_permission(auth.uid(), 'landlord.properties.create'));
create policy ownerships_update_admin on public.property_ownerships
  for update to authenticated
  using (public.has_permission(auth.uid(), 'admin.properties.manage_all'))
  with check (public.has_permission(auth.uid(), 'admin.properties.manage_all'));
create policy ownerships_delete_admin on public.property_ownerships
  for delete to authenticated
  using (public.has_permission(auth.uid(), 'admin.properties.manage_all'));

-- 8. units (follow parent property visibility)
alter table public.units enable row level security;
create policy units_select_published_anon on public.units
  for select to anon
  using (exists (select 1 from public.properties p where p.id = units.property_id and p.status = 'published'));
create policy units_select_auth on public.units
  for select to authenticated
  using (exists (select 1 from public.properties p where p.id = units.property_id and p.status = 'published')
         or public.can_manage_property(public.self_profile_id(), property_id)
         or public.has_permission(auth.uid(), 'operations.properties.read_all'));
create policy units_insert_owner_or_agent on public.units
  for insert to authenticated
  with check (public.can_manage_property(public.self_profile_id(), property_id)
              and public.has_permission(auth.uid(), 'landlord.units.create_own'));
create policy units_update_owner_or_agent on public.units
  for update to authenticated
  using (public.can_manage_property(public.self_profile_id(), property_id))
  with check (public.can_manage_property(public.self_profile_id(), property_id));
create policy units_delete_admin on public.units
  for delete to authenticated
  using (public.has_permission(auth.uid(), 'admin.properties.manage_all'));

-- 9. facilities (follow parent property/unit; public read via published)
alter table public.property_facilities enable row level security;
alter table public.unit_facilities enable row level security;
create policy property_facilities_select_anon on public.property_facilities
  for select to anon
  using (exists (select 1 from public.properties p where p.id = property_facilities.property_id and p.status = 'published'));
create policy property_facilities_select_auth on public.property_facilities
  for select to authenticated
  using (exists (select 1 from public.properties p where p.id = property_facilities.property_id and (p.status='published' or public.can_manage_property(public.self_profile_id(), p.id))));
create policy property_facilities_manage on public.property_facilities
  for all to authenticated
  using (public.can_manage_property(public.self_profile_id(), property_id))
  with check (public.can_manage_property(public.self_profile_id(), property_id));
create policy unit_facilities_select_anon on public.unit_facilities
  for select to anon
  using (exists (select 1 from public.units u join public.properties p on p.id=u.property_id where u.id = unit_facilities.unit_id and p.status='published'));
create policy unit_facilities_select_auth on public.unit_facilities
  for select to authenticated
  using (exists (select 1 from public.units u join public.properties p on p.id=u.property_id where u.id=unit_facilities.unit_id and (p.status='published' or public.can_manage_property(public.self_profile_id(), p.id))));
create policy unit_facilities_manage on public.unit_facilities
  for all to authenticated
  using (exists (select 1 from public.units u where u.id = unit_facilities.unit_id and public.can_manage_property(public.self_profile_id(), u.property_id)))
  with check (exists (select 1 from public.units u where u.id = unit_facilities.unit_id and public.can_manage_property(public.self_profile_id(), u.property_id)));

-- 10. images (public read via published property; owner/agent manage)
alter table public.property_images enable row level security;
alter table public.unit_images enable row level security;
create policy property_images_select_anon on public.property_images
  for select to anon
  using (exists (select 1 from public.properties p where p.id = property_images.property_id and p.status='published'));
create policy property_images_select_auth on public.property_images
  for select to authenticated
  using (exists (select 1 from public.properties p where p.id = property_images.property_id and (p.status='published' or public.can_manage_property(public.self_profile_id(), p.id))));
create policy property_images_manage on public.property_images
  for all to authenticated
  using (public.can_manage_property(public.self_profile_id(), property_id))
  with check (public.can_manage_property(public.self_profile_id(), property_id));
create policy unit_images_select_anon on public.unit_images
  for select to anon
  using (exists (select 1 from public.units u join public.properties p on p.id=u.property_id where u.id=unit_images.unit_id and p.status='published'));
create policy unit_images_select_auth on public.unit_images
  for select to authenticated
  using (exists (select 1 from public.units u join public.properties p on p.id=u.property_id where u.id=unit_images.unit_id and (p.status='published' or public.can_manage_property(public.self_profile_id(), p.id))));
create policy unit_images_manage on public.unit_images
  for all to authenticated
  using (exists (select 1 from public.units u where u.id = unit_images.unit_id and public.can_manage_property(public.self_profile_id(), u.property_id)))
  with check (exists (select 1 from public.units u where u.id = unit_images.unit_id and public.can_manage_property(public.self_profile_id(), u.property_id)));

-- 11. property_documents (PRIVATE — never anon)
alter table public.property_documents enable row level security;
create policy property_documents_select_private on public.property_documents
  for select to authenticated
  using (public.can_manage_property(public.self_profile_id(), property_id)
         or public.has_permission(auth.uid(), 'verification.documents.read')
         or public.has_permission(auth.uid(), 'admin.properties.manage_all'));
create policy property_documents_manage on public.property_documents
  for all to authenticated
  using (public.can_manage_property(public.self_profile_id(), property_id))
  with check (public.can_manage_property(public.self_profile_id(), property_id));
