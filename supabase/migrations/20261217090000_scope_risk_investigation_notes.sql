-- Separate investigation-note authoring from general risk read/investigate.
-- Finance may monitor and investigate risk items, but note authoring belongs
-- to the Risk team and platform supervisors.
insert into public.permissions (code, description, category)
values ('risk.flags.notes.create', 'Add investigation notes to risk flags', 'risk')
on conflict (code) do update
set description = excluded.description,
    category = excluded.category;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name in ('risk_admin', 'super_admin', 'root_admin')
  and p.code = 'risk.flags.notes.create'
on conflict do nothing;

create or replace function public.add_risk_note(
  p_flag_id uuid,
  p_body text,
  p_visibility public.risk_note_visibility default 'public'
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $function$
declare
  v_actor uuid;
  v_flag public.risk_flags;
  v_note_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active' using errcode = '42501'; end if;
  if not public.has_permission(v_actor, 'risk.flags.notes.create') then
    raise exception 'Not authorized to add investigation notes' using errcode = '42501';
  end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Note body required' using errcode = '22023'; end if;
  if length(p_body) > 5000 then raise exception 'Note too long (max 5000 chars)' using errcode = '22023'; end if;

  select * into v_flag from public.risk_flags where id = p_flag_id for update;
  if not found then raise exception 'Risk flag not found'; end if;

  if p_visibility = 'internal'
     and not public.has_permission(v_actor, 'risk.flags.manage_all') then
    raise exception 'Not authorized to add internal notes' using errcode = '42501';
  end if;

  insert into public.risk_notes (flag_id, author_id, body, visibility)
  values (p_flag_id, v_actor, p_body, p_visibility)
  returning id into v_note_id;

  update public.risk_flags set updated_at = now() where id = p_flag_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'risk.flag.investigated', v_actor, 'risk_flag', p_flag_id, 'info',
    jsonb_build_object('note_id', v_note_id, 'visibility', p_visibility::text, 'action', 'note_added')
  );

  return v_note_id;
end;
$function$;

revoke execute on function public.add_risk_note(uuid, text, public.risk_note_visibility) from public, anon;
grant execute on function public.add_risk_note(uuid, text, public.risk_note_visibility) to authenticated, service_role;
