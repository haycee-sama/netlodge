-- Correct outer-row qualification in maintenance intake booking checks.
drop policy if exists maintenance_requests_insert_authorized on public.maintenance_requests;
create policy maintenance_requests_insert_authorized
on public.maintenance_requests for insert to authenticated
with check (
  created_by = public.self_profile_id()
  and (
    (
      requester_profile_id = public.self_profile_id()
      and booking_id is not null
      and exists (
        select 1 from public.bookings b
        where b.id = maintenance_requests.booking_id
          and b.property_id = maintenance_requests.property_id
          and b.student_id = maintenance_requests.requester_profile_id
      )
    )
    or (
      public.owns_property(public.self_profile_id(), maintenance_requests.property_id)
      and (
        maintenance_requests.booking_id is null
        or exists (
          select 1 from public.bookings b
          where b.id = maintenance_requests.booking_id
            and b.property_id = maintenance_requests.property_id
            and b.student_id = maintenance_requests.requester_profile_id
        )
      )
    )
    or (
      public.has_agent_assignment_permission(public.self_profile_id(), maintenance_requests.property_id, 'agent.maintenance.create_assigned')
      and (
        (maintenance_requests.booking_id is null and maintenance_requests.requester_profile_id = public.self_profile_id())
        or exists (
          select 1 from public.bookings b
          where b.id = maintenance_requests.booking_id
            and b.property_id = maintenance_requests.property_id
            and b.student_id = maintenance_requests.requester_profile_id
        )
      )
    )
  )
);
