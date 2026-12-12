-- Transactional business-event notifications for booking, payment, refund,
-- verification assignment, agent delegation and student-agent messaging.
-- Events are inserted in the same transaction as the underlying state change.
begin;

create or replace function public.enqueue_business_notification(
  p_event_type text,
  p_resource_type text,
  p_resource_id uuid,
  p_recipient_id uuid,
  p_title text,
  p_message text,
  p_category text default 'informational',
  p_href text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_recipient_id is null then return; end if;
  insert into public.notification_outbox (
    event_type, resource_type, resource_id, recipient_id, payload
  )
  select p_event_type, p_resource_type, p_resource_id, p.id,
         jsonb_build_object(
           'title', left(coalesce(p_title, 'NetLodge update'), 200),
           'message', left(coalesce(p_message, 'You have a new NetLodge update.'), 1000),
           'category', coalesce(p_category, 'informational'),
           'href', p_href
         )
    from public.profiles p
   where p.id = p_recipient_id
     and (p.account_status in ('active', 'pending_verification') or p_event_type = 'security_alert');
end;
$$;
revoke all on function public.enqueue_business_notification(text,text,uuid,uuid,text,text,text,text) from public, anon, authenticated;

-- Booking lifecycle: student, primary property owner and only currently
-- approved agents with booking-management scope.
create or replace function public.notify_booking_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
        select NEW.student_id as user_id where TG_OP = 'UPDATE'
        union all
        select po.landlord_user_id
          from public.property_ownerships po
         where po.property_id = NEW.property_id and po.is_primary_owner = true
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
$$;

drop trigger if exists bookings_notification_lifecycle on public.bookings;
create trigger bookings_notification_lifecycle
after insert or update of status on public.bookings
for each row execute function public.notify_booking_lifecycle();

-- Payment failures require student action. Successful/late payments continue
-- through the verified Paystack webhook and booking confirmation transition.
create or replace function public.notify_payment_failure()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if NEW.status::text <> 'failed' then return NEW; end if;
  if TG_OP = 'UPDATE' and NEW.status is not distinct from OLD.status then return NEW; end if;
  perform public.enqueue_business_notification(
    'payment_failure', 'payment_attempt', NEW.id, NEW.student_id,
    'Payment unsuccessful', 'Your payment could not be confirmed. Review the payment and retry if appropriate.',
    'critical', '/student/payments'
  );
  return NEW;
end;
$$;
drop trigger if exists payment_attempts_notification_failure on public.payment_attempts;
create trigger payment_attempts_notification_failure
after insert or update of status on public.payment_attempts
for each row execute function public.notify_payment_failure();

-- Refund requests and provider settlement/failure. Finance staff receive new
-- requests; the requester receives each meaningful state transition.
create or replace function public.notify_refund_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event text;
  v_title text;
  v_message text;
  v_category text := 'action_required';
  v_finance record;
begin
  if TG_OP = 'INSERT' then
    v_event := 'refund.requested';
    v_title := 'Refund request received';
    v_message := 'Your refund request has been received and is awaiting review.';
  elsif NEW.status is distinct from OLD.status then
    case NEW.status::text
      when 'approved' then v_event := 'refund.approved'; v_title := 'Refund approved'; v_message := 'Your refund request has been approved.';
      when 'rejected' then v_event := 'refund.rejected'; v_title := 'Refund not approved'; v_message := 'Your refund request was not approved. Sign in to review the decision.';
      when 'processed' then v_event := 'refund.processed'; v_title := 'Refund processed'; v_message := 'Your refund has been processed by the payment provider.'; v_category := 'critical';
      else v_event := 'refund_update'; v_title := 'Refund status updated'; v_message := 'There is an update to your refund request.';
    end case;
  elsif TG_OP = 'UPDATE' and NEW.provider_status is distinct from OLD.provider_status then
    if NEW.provider_status = 'processed' then
      v_event := 'refund.processed'; v_title := 'Refund processed'; v_message := 'Your refund has been processed by the payment provider.'; v_category := 'critical';
    elsif NEW.provider_status = 'failed' then
      v_event := 'refund.failed'; v_title := 'Refund needs attention'; v_message := 'The payment provider could not complete your refund. Our finance team is reviewing it.'; v_category := 'critical';
    else
      v_event := 'refund_update'; v_title := 'Refund status updated'; v_message := 'There is an update to your refund request.';
    end if;
  else
    return NEW;
  end if;

  perform public.enqueue_business_notification(v_event, 'refund', NEW.id, NEW.requested_by, v_title, v_message, v_category, '/student/refunds');

  if v_event = 'refund.requested' or v_event = 'refund.failed' then
    for v_finance in
      select ur.user_id
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        join public.profiles p on p.id = ur.user_id
       where r.name in ('finance_admin', 'super_admin', 'root_admin')
         and ur.status = 'active'
         and p.account_status = 'active'
    loop
      perform public.enqueue_business_notification(v_event, 'refund', NEW.id, v_finance.user_id, v_title, v_message, v_category, '/admin/finance/refunds');
    end loop;
  end if;
  return NEW;
end;
$$;
drop trigger if exists refunds_notification_lifecycle on public.refunds;
create trigger refunds_notification_lifecycle
after insert or update of status, provider_status on public.refunds
for each row execute function public.notify_refund_lifecycle();

-- Verification decisions notify only the applicant/owner. Reviewer work
-- assignment notifications are handled separately below.
create or replace function public.notify_verification_decision()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event text := 'verification_update';
  v_title text := 'Verification status updated';
  v_message text := 'Your verification status has changed. Sign in to review the update.';
  v_category text := 'action_required';
  v_owner uuid;
begin
  if TG_OP = 'UPDATE' and NEW.status is not distinct from OLD.status then return NEW; end if;
  if NEW.status::text in ('approved', 'rejected', 'resubmission_required') then v_category := 'critical'; end if;

  if NEW.entity_type::text = 'property' and NEW.entity_property_id is not null then
    select po.landlord_user_id into v_owner
      from public.property_ownerships po
     where po.property_id = NEW.entity_property_id and po.is_primary_owner = true
     limit 1;
    perform public.enqueue_business_notification(v_event, 'verification_case', NEW.id, v_owner, v_title, v_message, v_category, '/landlord/verification');
  elsif NEW.entity_user_id is not null then
    perform public.enqueue_business_notification(v_event, 'verification_case', NEW.id, NEW.entity_user_id, v_title, v_message, v_category,
      case NEW.entity_type::text when 'student' then '/student/verification' when 'landlord' then '/landlord/verification' when 'agent' then '/agent/verification' else '/admin/verification/queue' end);
  end if;
  return NEW;
end;
$$;
drop trigger if exists verification_cases_notification_decision on public.verification_cases;
create trigger verification_cases_notification_decision
after insert or update of status on public.verification_cases
for each row execute function public.notify_verification_decision();

-- Verification reviewer assignment/reassignment: only the affected reviewers
-- are notified, not every verification officer in the platform.
create or replace function public.notify_verification_case_assignment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_case_id uuid;
  v_reviewer uuid;
  v_event text;
  v_title text;
  v_message text;
begin
  v_case_id := coalesce(NEW.verification_case_id, OLD.verification_case_id);
  if TG_OP = 'INSERT' then
    v_event := 'verification.case.assigned';
    v_title := 'Verification case assigned';
    v_message := 'A verification case has been assigned to you for review.';
    v_reviewer := NEW.reviewer_id;
    perform public.enqueue_business_notification(v_event, 'verification_case', v_case_id, v_reviewer, v_title, v_message, 'action_required', '/admin/verification/queue');
  elsif TG_OP = 'UPDATE' and NEW.reviewer_id is distinct from OLD.reviewer_id then
    v_event := 'verification.case.reassigned';
    v_title := 'Verification case reassigned';
    v_message := 'A verification case assignment has changed.';
    perform public.enqueue_business_notification(v_event, 'verification_case', v_case_id, OLD.reviewer_id, v_title, v_message, 'informational', '/admin/verification/queue');
    perform public.enqueue_business_notification(v_event, 'verification_case', v_case_id, NEW.reviewer_id, v_title, v_message, 'action_required', '/admin/verification/queue');
  elsif TG_OP = 'DELETE' then
    v_event := 'verification.case.reassigned';
    v_title := 'Verification case unassigned';
    v_message := 'A verification case has been removed from your review queue.';
    perform public.enqueue_business_notification(v_event, 'verification_case', v_case_id, OLD.reviewer_id, v_title, v_message, 'informational', '/admin/verification/queue');
  end if;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;
drop trigger if exists verification_case_assignment_notifications on public.verification_case_assignments;
create trigger verification_case_assignment_notifications
after insert or update of reviewer_id or delete on public.verification_case_assignments
for each row execute function public.notify_verification_case_assignment();

-- Agent delegation lifecycle: notify only the two parties to the assignment.
create or replace function public.notify_agent_assignment_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event text;
  v_title text;
  v_message text;
  v_recipient uuid;
begin
  if TG_OP = 'INSERT' then
    v_event := 'assignment.created'; v_title := 'Property assignment invitation'; v_message := 'You have a new property assignment invitation.';
  elsif NEW.status is distinct from OLD.status then
    if NEW.status = 'approved' then
      v_event := 'assignment.approved'; v_title := 'Property assignment accepted'; v_message := 'The property assignment is now active.';
    elsif NEW.status in ('revoked', 'expired', 'rejected') then
      v_event := 'assignment.revoked'; v_title := 'Property assignment changed'; v_message := 'Your property assignment is no longer active.';
    else
      return NEW;
    end if;
  else
    return NEW;
  end if;

  perform public.enqueue_business_notification(v_event, 'property', NEW.property_id, NEW.agent_user_id, v_title, v_message, 'action_required', '/agent/assignments');
  perform public.enqueue_business_notification(v_event, 'property', NEW.property_id, NEW.landlord_user_id, v_title, v_message, 'informational', '/landlord/agents');
  return NEW;
end;
$$;
drop trigger if exists property_agent_assignment_notifications on public.property_agent_assignments;
create trigger property_agent_assignment_notifications
after insert or update of status on public.property_agent_assignments
for each row execute function public.notify_agent_assignment_lifecycle();

-- Existing student-landlord send_message RPC already enqueues its own event.
-- Add only student-agent conversation notifications here to avoid duplicates.
create or replace function public.notify_student_agent_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conversation public.conversations;
  v_recipient uuid;
begin
  select * into v_conversation from public.conversations where id = NEW.conversation_id;
  if not found or v_conversation.type::text <> 'student_agent' then return NEW; end if;
  if NEW.sender_id = v_conversation.student_id then
    v_recipient := v_conversation.agent_id;
  elsif NEW.sender_id = v_conversation.agent_id then
    v_recipient := v_conversation.student_id;
  else
    return NEW;
  end if;
  if v_recipient is not null then
    perform public.enqueue_business_notification(
      'message', 'conversation', v_conversation.id, v_recipient,
      'New message', 'You have a new message in NetLodge.',
      'informational', null
    );
  end if;
  return NEW;
end;
$$;
drop trigger if exists student_agent_message_notification on public.messages;
create trigger student_agent_message_notification
after insert on public.messages
for each row execute function public.notify_student_agent_message();

-- Payout lifecycle: notify the payee and finance queue without exposing bank details.
create or replace function public.notify_payout_lifecycle()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $
declare
  v_event text; v_title text; v_message text; v_category text := 'action_required';
  v_finance record; v_href text;
begin
  if TG_OP = 'INSERT' then
    v_event := 'payout_update'; v_title := 'Payout request received';
    v_message := 'Your payout request has been received and is awaiting review.';
  elsif NEW.status is distinct from OLD.status then
    if NEW.status::text = 'executed' then
      v_event := 'payout_settlement'; v_title := 'Payout completed';
      v_message := 'Your payout has been marked as completed.'; v_category := 'critical';
    elsif NEW.status::text = 'rejected' then
      v_event := 'payout_update'; v_title := 'Payout request declined';
      v_message := 'Your payout request was declined. Sign in to review the decision.';
    elsif NEW.status::text = 'approved' then
      v_event := 'payout_update'; v_title := 'Payout approved';
      v_message := 'Your payout request has been approved for processing.';
    else
      v_event := 'payout_update'; v_title := 'Payout status updated';
      v_message := 'There is an update to your payout request.';
    end if;
  elsif TG_OP = 'UPDATE' and NEW.transfer_status is distinct from OLD.transfer_status then
    v_event := 'payout_update'; v_title := 'Payout transfer update';
    v_message := 'There is an update to your payout transfer.';
    if NEW.transfer_status in ('failed', 'reversed') then v_category := 'critical'; end if;
  else
    return NEW;
  end if;

  v_href := case NEW.party_type::text when 'landlord' then '/landlord/payouts' else '/agent/earnings' end;
  perform public.enqueue_business_notification(v_event, 'payout_request', NEW.id, NEW.request_user_id, v_title, v_message, v_category, v_href);

  if TG_OP = 'INSERT' and NEW.status::text = 'pending' then
    for v_finance in
      select ur.user_id
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        join public.profiles p on p.id = ur.user_id
       where r.name in ('finance_admin', 'super_admin', 'root_admin')
         and ur.status = 'active' and p.account_status = 'active'
    loop
      perform public.enqueue_business_notification('payout_update', 'payout_request', NEW.id, v_finance.user_id,
        'Payout requires review', 'A payout request is waiting in the finance queue.',
        'action_required', '/admin/finance/payouts');
    end loop;
  end if;
  return NEW;
end;
$;
drop trigger if exists payout_requests_notification_lifecycle on public.payout_requests;
create trigger payout_requests_notification_lifecycle
after insert or update of status, transfer_status on public.payout_requests
for each row execute function public.notify_payout_lifecycle();

commit;
