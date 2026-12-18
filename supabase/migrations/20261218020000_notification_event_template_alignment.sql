-- Give verification decisions stable event names so the worker can select the
-- correct lifecycle template and critical-channel policy. Keep generic updates
-- for intermediate states that do not represent a final decision.
CREATE OR REPLACE FUNCTION public.notify_verification_decision()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_event text := 'verification_update';
  v_title text := 'Verification status updated';
  v_message text := 'Your verification status has changed. Sign in to review the update.';
  v_category text := 'action_required';
  v_owner uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.status::text = 'approved' THEN
    v_event := 'verification.approved';
    v_title := 'Verification approved';
    v_message := 'Your verification has been approved. Sign in to NetLodge to continue.';
    v_category := 'critical';
  ELSIF NEW.status::text IN ('rejected', 'resubmission_required') THEN
    v_event := 'verification.rejected';
    v_title := 'Verification requires attention';
    v_message := 'Your verification requires attention. Sign in to NetLodge to review the decision and resubmit any requested documents.';
    v_category := 'critical';
  END IF;
  IF NEW.entity_type::text = 'property' AND NEW.entity_property_id IS NOT NULL THEN
    FOR v_owner IN
      SELECT po.landlord_user_id FROM public.property_ownerships po
      WHERE po.property_id = NEW.entity_property_id
    LOOP
      PERFORM public.enqueue_business_notification(
        v_event, 'verification_case', NEW.id, v_owner, v_title, v_message,
        v_category, '/landlord/verification'
      );
    END LOOP;
  ELSIF NEW.entity_user_id IS NOT NULL THEN
    PERFORM public.enqueue_business_notification(
      v_event, 'verification_case', NEW.id, NEW.entity_user_id, v_title, v_message,
      v_category,
      CASE NEW.entity_type::text
        WHEN 'student' THEN '/student/verification'
        WHEN 'landlord' THEN '/landlord/verification'
        WHEN 'agent' THEN '/agent/verification'
        ELSE '/admin/verification/queue'
      END
    );
  END IF;
  RETURN NEW;
END;
$function$;

-- Outbox producers store bounded event copy, not identifiers, amounts or
-- display-name fields. Templates must not assume unavailable placeholders.
UPDATE public.notification_templates
SET subject = CASE code
    WHEN 'booking.created' THEN 'Booking request submitted'
    WHEN 'booking.cancelled' THEN 'Booking cancelled'
    WHEN 'payment.confirmed' THEN 'Payment confirmed'
    WHEN 'payment.failed' THEN 'Payment unsuccessful'
    WHEN 'verification.approved' THEN 'Verification approved'
    WHEN 'verification.rejected' THEN 'Verification requires attention'
    ELSE subject
  END,
  body_template = CASE code
    WHEN 'booking.created' THEN 'Your booking request has been submitted. Sign in to NetLodge to review your booking and complete payment if required.'
    WHEN 'booking.cancelled' THEN 'Your booking has been cancelled. Sign in to NetLodge to review the details.'
    WHEN 'payment.confirmed' THEN 'Your payment has been confirmed. Sign in to NetLodge to view your booking and payment details.'
    WHEN 'payment.failed' THEN 'Your payment could not be confirmed. Sign in to NetLodge to review the payment and retry if appropriate.'
    WHEN 'verification.approved' THEN 'Your verification has been approved. Sign in to NetLodge to continue.'
    WHEN 'verification.rejected' THEN 'Your verification requires attention. Sign in to NetLodge to review the decision and resubmit any requested documents.'
    ELSE body_template
  END,
  updated_at = now()
WHERE code IN ('booking.created','booking.cancelled','payment.confirmed','payment.failed','verification.approved','verification.rejected');

-- Message events intentionally contain no message text; never interpolate
-- private conversation content into a notification.
UPDATE public.notification_templates
SET subject='New message',
    body_template='You have a new message in NetLodge. Sign in to read it.',
    updated_at=now()
WHERE code='message.received' AND channel='in_app';
