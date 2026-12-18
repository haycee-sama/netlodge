-- Phase 6 recipient correction: persist a student-facing booking-created notice.
create or replace function public.notify_booking_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_event_type text := 'booking_update';
  v_title text := 'Booking updated';
  v_message text := 'There is an update to a booking.';
  v_category text := 'informational';
  v_recipient record;
begin
  if TG_OP = 'UPDATE' and NEW.status is not distinct from OLD.status then return NEW; end if;

  if TG_OP = 'INSERT' then
    v_title := 'New booking request';
    v_message := 'A student has submitted a booking request for your property.';
    v_category := 'action_required';

    -- The property-side event above is not appropriate copy for the student.
    -- Enqueue a distinct student-facing event, scoped to the booking itself.
    perform public.enqueue_business_notification(
      'booking.created', 'booking', NEW.id, NEW.student_id,
      'Booking request submitted', 'Your booking request has been submitted.',
      'informational', '/student/bookings'
    );
  else
    case NEW.status::text
      when 'confirmed' then
        v_event_type := 'booking_confirmation';
        v_title := 'Booking confirmed';
        v_message := 'The booking has been confirmed.';
        v_category := 'critical';
      when 'cancelled' then
        v_event_type := 'booking_cancellation';
        v_title := 'Booking cancelled';
        v_message := 'The booking has been cancelled. Review the booking for details.';
        v_category := 'critical';
      when 'expired' then
        v_title := 'Booking expired';
        v_message := 'A booking has expired and its inventory hold has been released.';
        v_category := 'informational';
      when 'checked_in' then
        v_title := 'Guest checked in';
        v_message := 'The booking has been checked in.';
        v_category := 'informational';
      when 'checked_out' then
        v_title := 'Guest checked out';
        v_message := 'The booking has been checked out.';
        v_category := 'informational';
      else
        v_title := 'Booking status updated';
        v_message := 'The booking status has changed. Review the booking for details.';
        v_category := 'action_required';
    end case;
  end if;

  for v_recipient in
    select distinct recipients.user_id
      from (
        select po.landlord_user_id as user_id
          from public.property_ownerships po
         where po.property_id = NEW.property_id
        union all
        select paa.agent_user_id
          from public.property_agent_assignments paa
         where paa.property_id = NEW.property_id
           and paa.status = 'approved'
           and paa.revoked_at is null
           and paa.starts_at <= now()
           and (paa.expires_at is null or paa.expires_at > now())
           and paa.scope in ('property_manager', 'full_authorized_manager')
      ) recipients
     where recipients.user_id is not null
  loop
    perform public.enqueue_business_notification(
      v_event_type, 'booking', NEW.id, v_recipient.user_id,
      v_title, v_message, v_category,
      case when v_recipient.user_id = NEW.student_id then '/student/bookings' else null end
    );
  end loop;
  return NEW;
end;
$function$;
