-- Complete the delegated-agent operational notification surface.
-- All events are emitted transactionally with their source-row changes.
begin;

create or replace function public.notify_property_inspection_lifecycle()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_title text := 'Inspection updated';
  v_message text := 'There is an update to a property inspection.';
  v_recipient uuid;
begin
  if TG_OP = 'UPDATE'
     and NEW.status is not distinct from OLD.status
     and NEW.assigned_agent_profile_id is not distinct from OLD.assigned_agent_profile_id then
    return NEW;
  end if;
  if TG_OP = 'INSERT' then
    v_title := 'Inspection scheduled';
    v_message := 'A property inspection has been scheduled.';
  elsif NEW.status::text = 'completed' then
    v_title := 'Inspection completed';
    v_message := 'A property inspection has been completed.';
  elsif NEW.status::text = 'cancelled' then
    v_title := 'Inspection cancelled';
    v_message := 'A property inspection has been cancelled.';
  end if;

  for v_recipient in
    select distinct recipient_id from (
      select po.landlord_user_id as recipient_id
        from public.property_ownerships po where po.property_id = NEW.property_id
      union all
      select NEW.assigned_agent_profile_id
      union all
      select NEW.created_by_profile_id where TG_OP = 'UPDATE'
    ) recipients where recipient_id is not null
  loop
    perform public.enqueue_business_notification(
      'inspection_update', 'property_inspection', NEW.id, v_recipient,
      v_title, v_message, 'action_required', case when v_recipient = NEW.assigned_agent_profile_id then '/agent/inspections' else '/landlord/inspections' end
    );
  end loop;
  return NEW;
end;
$$;
drop trigger if exists property_inspections_notification_lifecycle on public.property_inspections;
create trigger property_inspections_notification_lifecycle
after insert or update of status, assigned_agent_profile_id on public.property_inspections
for each row execute function public.notify_property_inspection_lifecycle();

create or replace function public.notify_maintenance_request_lifecycle()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_title text := 'Maintenance request updated';
  v_message text := 'There is an update to a maintenance request.';
  v_category text := 'action_required';
  v_recipient uuid;
begin
  if TG_OP = 'UPDATE' and NEW.status is not distinct from OLD.status then return NEW; end if;
  if TG_OP = 'INSERT' then
    v_title := 'New maintenance request';
    v_message := 'A new maintenance request has been submitted for your property.';
  elsif NEW.status::text in ('completed', 'closed', 'cancelled') then
    v_title := 'Maintenance request completed';
    v_message := 'A maintenance request has reached a final status.';
    v_category := 'informational';
  elsif NEW.priority::text in ('high', 'urgent') then
    v_category := 'critical';
  end if;

  for v_recipient in
    select distinct recipient_id from (
      select NEW.requester_profile_id as recipient_id where TG_OP = 'UPDATE'
      union all
      select po.landlord_user_id from public.property_ownerships po where po.property_id = NEW.property_id
      union all
      select ma.assigned_agent_profile_id
        from public.maintenance_assignments ma
       where ma.request_id = NEW.id and ma.unassigned_at is null
    ) recipients where recipient_id is not null
  loop
    perform public.enqueue_business_notification(
      'maintenance_update', 'maintenance_request', NEW.id, v_recipient,
      v_title, v_message, v_category, case when v_recipient = NEW.requester_profile_id then '/student/maintenance' when exists (select 1 from public.maintenance_assignments ma where ma.request_id = NEW.id and ma.assigned_agent_profile_id = v_recipient and ma.unassigned_at is null) then '/agent/maintenance' else '/landlord/maintenance' end
    );
  end loop;
  return NEW;
end;
$$;
drop trigger if exists maintenance_requests_notification_lifecycle on public.maintenance_requests;
create trigger maintenance_requests_notification_lifecycle
after insert or update of status on public.maintenance_requests
for each row execute function public.notify_maintenance_request_lifecycle();

create or replace function public.notify_maintenance_assignment_lifecycle()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_request public.maintenance_requests;
  v_event text;
  v_title text;
  v_message text;
  v_recipient uuid;
begin
  select * into v_request from public.maintenance_requests
   where id = coalesce(NEW.request_id, OLD.request_id);
  if not found then
    if TG_OP = 'DELETE' then return OLD; else return NEW; end if;
  end if;

  if TG_OP = 'INSERT' then
    v_event := 'assignment.created';
    v_title := 'Maintenance work assigned';
    v_message := 'A maintenance request has been assigned to you.';
    perform public.enqueue_business_notification(v_event, 'maintenance_request', v_request.id,
      NEW.assigned_agent_profile_id, v_title, v_message, 'action_required', '/agent/maintenance');
  elsif NEW.unassigned_at is distinct from OLD.unassigned_at
     or NEW.assigned_agent_profile_id is distinct from OLD.assigned_agent_profile_id then
    v_event := 'assignment.revoked';
    v_title := 'Maintenance assignment changed';
    v_message := 'A maintenance request assignment has changed.';
    perform public.enqueue_business_notification(v_event, 'maintenance_request', v_request.id,
      OLD.assigned_agent_profile_id, v_title, v_message, 'informational', '/agent/maintenance');
    if NEW.assigned_agent_profile_id is distinct from OLD.assigned_agent_profile_id then
      perform public.enqueue_business_notification('assignment.created', 'maintenance_request', v_request.id,
        NEW.assigned_agent_profile_id, 'Maintenance work assigned', 'A maintenance request has been assigned to you.',
        'action_required', '/agent/maintenance');
    end if;
  end if;

  for v_recipient in
    select po.landlord_user_id from public.property_ownerships po where po.property_id = v_request.property_id
  loop
    perform public.enqueue_business_notification(
      'maintenance_update', 'maintenance_request', v_request.id, v_recipient,
      'Maintenance assignment updated', 'The assigned agent for a maintenance request has changed.',
      'informational', '/landlord/maintenance'
    );
  end loop;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;
drop trigger if exists maintenance_assignments_notification_lifecycle on public.maintenance_assignments;
create trigger maintenance_assignments_notification_lifecycle
after insert or update of unassigned_at, assigned_agent_profile_id or delete on public.maintenance_assignments
for each row execute function public.notify_maintenance_assignment_lifecycle();

create or replace function public.notify_tenant_complaint_lifecycle()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_title text := 'Complaint status updated';
  v_message text := 'There is an update to a tenant complaint.';
  v_category text := 'action_required';
  v_recipient uuid;
begin
  if TG_OP = 'UPDATE' and NEW.status is not distinct from OLD.status then return NEW; end if;
  if TG_OP = 'INSERT' then
    v_title := 'New tenant complaint';
    v_message := 'A tenant has submitted a complaint about your property.';
  elsif NEW.status::text in ('resolved', 'closed', 'rejected') then
    v_title := 'Complaint resolved';
    v_message := 'A tenant complaint has reached a final status.';
  end if;
  if NEW.priority::text in ('high', 'urgent') then v_category := 'critical'; end if;

  for v_recipient in
    select distinct recipient_id from (
      select NEW.requester_profile_id as recipient_id where TG_OP = 'UPDATE'
      union all
      select po.landlord_user_id from public.property_ownerships po where po.property_id = NEW.property_id
      union all
      select paa.agent_user_id from public.property_agent_assignments paa
       where paa.property_id = NEW.property_id and paa.status = 'approved'
         and paa.revoked_at is null and paa.starts_at <= now()
         and (paa.expires_at is null or paa.expires_at > now())
         and paa.scope in ('property_manager', 'full_authorized_manager')
    ) recipients where recipient_id is not null
  loop
    perform public.enqueue_business_notification(
      'complaint_update', 'tenant_complaint', NEW.id, v_recipient,
      v_title, v_message, v_category, case when v_recipient = NEW.requester_profile_id then '/student/complaints' when exists (select 1 from public.property_agent_assignments paa where paa.property_id = NEW.property_id and paa.agent_user_id = v_recipient and paa.status = 'approved' and paa.revoked_at is null) then '/agent/complaints' else '/landlord/complaints' end
    );
  end loop;
  return NEW;
end;
$$;
drop trigger if exists tenant_complaints_notification_lifecycle on public.tenant_complaints;
create trigger tenant_complaints_notification_lifecycle
after insert or update of status on public.tenant_complaints
for each row execute function public.notify_tenant_complaint_lifecycle();

create or replace function public.notify_tenant_complaint_update()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_complaint public.tenant_complaints;
  v_recipient uuid;
begin
  if NEW.visibility::text <> 'tenant_visible' or NEW.update_type::text <> 'note' then return NEW; end if;
  select * into v_complaint from public.tenant_complaints where id = NEW.complaint_id;
  if not found then return NEW; end if;

  for v_recipient in
    select distinct recipient_id from (
      select v_complaint.requester_profile_id as recipient_id
      union all
      select po.landlord_user_id from public.property_ownerships po where po.property_id = v_complaint.property_id
    ) recipients where recipient_id is not null and recipient_id <> NEW.actor_profile_id
  loop
    perform public.enqueue_business_notification(
      'complaint_update', 'tenant_complaint', v_complaint.id, v_recipient,
      'New complaint update', 'There is a new update on a tenant complaint.',
      'action_required', '/landlord/complaints'
    );
  end loop;
  return NEW;
end;
$$;
drop trigger if exists tenant_complaint_updates_notification on public.tenant_complaint_updates;
create trigger tenant_complaint_updates_notification
after insert on public.tenant_complaint_updates
for each row execute function public.notify_tenant_complaint_update();

create or replace function public.notify_property_team_task_lifecycle()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_title text := 'Property task updated';
  v_message text := 'There is an update to a property team task.';
  v_recipient uuid;
begin
  if TG_OP = 'UPDATE'
     and NEW.status is not distinct from OLD.status
     and NEW.assigned_agent_profile_id is not distinct from OLD.assigned_agent_profile_id then
    return NEW;
  end if;
  if TG_OP = 'INSERT' then
    v_title := 'New property task assigned';
    v_message := 'A property team task has been created for your property.';
  elsif NEW.status::text = 'completed' then
    v_title := 'Property task completed';
    v_message := 'A property team task has been completed.';
  end if;

  for v_recipient in
    select distinct recipient_id from (
      select NEW.assigned_agent_profile_id as recipient_id
      union all
      select NEW.created_by_profile_id where TG_OP = 'UPDATE'
      union all
      select po.landlord_user_id from public.property_ownerships po where po.property_id = NEW.property_id
    ) recipients where recipient_id is not null
  loop
    perform public.enqueue_business_notification(
      'team_task_update', 'property_team_task', NEW.id, v_recipient,
      v_title, v_message, 'action_required', case when v_recipient = NEW.assigned_agent_profile_id then '/agent/team-tasks' else '/landlord/team' end
    );
  end loop;
  return NEW;
end;
$$;
drop trigger if exists property_team_tasks_notification_lifecycle on public.property_team_tasks;
create trigger property_team_tasks_notification_lifecycle
after insert or update of status, assigned_agent_profile_id on public.property_team_tasks
for each row execute function public.notify_property_team_task_lifecycle();

create or replace function public.notify_property_team_task_update()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_task public.property_team_tasks;
  v_recipient uuid;
begin
  if NEW.from_status is distinct from NEW.to_status then return NEW; end if;
  select * into v_task from public.property_team_tasks where id = NEW.task_id;
  if not found then return NEW; end if;
  for v_recipient in
    select distinct recipient_id from (
      select v_task.assigned_agent_profile_id as recipient_id
      union all
      select v_task.created_by_profile_id
      union all
      select po.landlord_user_id from public.property_ownerships po where po.property_id = v_task.property_id
    ) recipients
    where recipient_id is not null and recipient_id <> NEW.actor_profile_id
  loop
    perform public.enqueue_business_notification(
      'team_task_update', 'property_team_task', v_task.id, v_recipient,
      'New task update', 'There is a new update on a property team task.',
      'action_required', case when v_recipient = v_task.assigned_agent_profile_id then '/agent/team-tasks' else '/landlord/team' end
    );
  end loop;
  return NEW;
end;
$$;
drop trigger if exists property_team_task_updates_notification on public.property_team_task_updates;
create trigger property_team_task_updates_notification
after insert on public.property_team_task_updates
for each row execute function public.notify_property_team_task_update();

create or replace function public.notify_maintenance_work_update()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_request public.maintenance_requests;
  v_recipient uuid;
begin
  if NEW.visibility::text <> 'tenant_visible' or NEW.update_type::text <> 'note' then return NEW; end if;
  select * into v_request from public.maintenance_requests where id = NEW.request_id;
  if not found then return NEW; end if;
  for v_recipient in
    select distinct recipient_id from (
      select v_request.requester_profile_id as recipient_id
      union all
      select po.landlord_user_id from public.property_ownerships po where po.property_id = v_request.property_id
      union all
      select ma.assigned_agent_profile_id from public.maintenance_assignments ma
       where ma.request_id = v_request.id and ma.unassigned_at is null
    ) recipients
    where recipient_id is not null and recipient_id <> NEW.actor_profile_id
  loop
    perform public.enqueue_business_notification(
      'maintenance_update', 'maintenance_request', v_request.id, v_recipient,
      'New maintenance update', 'There is a new update on a maintenance request.',
      'action_required', case when v_recipient = v_request.requester_profile_id then '/student/maintenance' when exists (select 1 from public.maintenance_assignments ma where ma.request_id = v_request.id and ma.assigned_agent_profile_id = v_recipient and ma.unassigned_at is null) then '/agent/maintenance' else '/landlord/maintenance' end
    );
  end loop;
  return NEW;
end;
$$;
drop trigger if exists maintenance_work_updates_notification on public.maintenance_work_updates;
create trigger maintenance_work_updates_notification
after insert on public.maintenance_work_updates
for each row execute function public.notify_maintenance_work_update();

commit;
