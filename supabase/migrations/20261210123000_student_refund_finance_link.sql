-- Finance refund records are linked to the Student's refund enquiry and
-- successful captured payment. The request RPC is the maker-side transaction.
alter table public.refunds
  add column if not exists payment_attempt_id uuid references public.payment_attempts(id) on delete restrict,
  add column if not exists support_ticket_id uuid references public.support_tickets(id) on delete set null;

create unique index if not exists refunds_payment_attempt_unique
  on public.refunds(payment_attempt_id)
  where payment_attempt_id is not null;
create index if not exists refunds_support_ticket_idx
  on public.refunds(support_ticket_id)
  where support_ticket_id is not null;

create or replace function public.request_student_refund(
  p_booking_id uuid,
  p_payment_attempt_id uuid,
  p_reason text,
  p_details text
)
returns table(refund_id uuid, support_ticket_id uuid, amount_kobo bigint)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor uuid;
  v_booking_reference text;
  v_payment_reference text;
  v_amount_kobo bigint;
  v_ticket_id uuid;
  v_refund_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'support.tickets.create') then
    raise exception 'Not authorized to request a refund';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 or length(p_reason) > 80 then
    raise exception 'Invalid refund reason';
  end if;
  if p_details is null or length(btrim(p_details)) < 10 or length(p_details) > 3000 then
    raise exception 'Refund details must be 10 to 3000 characters';
  end if;

  select b.reference, pa.reference, pa.amount_kobo
    into v_booking_reference, v_payment_reference, v_amount_kobo
  from public.bookings b
  join public.payment_attempts pa
    on pa.booking_id = b.id
   and pa.student_id = v_actor
   and pa.id = p_payment_attempt_id
  where b.id = p_booking_id
    and b.student_id = v_actor
    and pa.status::text = 'success'
  for update of pa;

  if not found then raise exception 'A successful payment for this booking was not found'; end if;
  if v_amount_kobo is null or v_amount_kobo <= 0 then raise exception 'Payment amount is not refundable'; end if;
  if exists (select 1 from public.refunds r where r.payment_attempt_id = p_payment_attempt_id) then
    raise exception 'A refund request already exists for this payment';
  end if;

  v_ticket_id := public.create_ticket(
    'Refund request — ' || v_booking_reference,
    'Reason: ' || p_reason || E'\n\n' || btrim(p_details) || E'\n\nPayment reference: ' || v_payment_reference,
    'refund_enquiry'::public.ticket_category,
    'normal'::public.ticket_priority,
    'student',
    p_booking_id,
    p_payment_attempt_id,
    null, null, null
  );

  insert into public.refunds (
    booking_id, payment_attempt_id, support_ticket_id,
    amount_kobo, status, reason, requested_by
  ) values (
    p_booking_id, p_payment_attempt_id, v_ticket_id,
    v_amount_kobo, 'pending', p_reason, v_actor
  ) returning id into v_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) values (
    'refund.requested', v_actor, 'refund', v_refund_id, 'info',
    jsonb_build_object('booking_id', p_booking_id, 'payment_attempt_id', p_payment_attempt_id, 'support_ticket_id', v_ticket_id, 'amount_kobo', v_amount_kobo)
  );

  return query select v_refund_id, v_ticket_id, v_amount_kobo;
end;
$$;

revoke all on function public.request_student_refund(uuid, uuid, text, text) from public, anon;
grant execute on function public.request_student_refund(uuid, uuid, text, text) to authenticated;
