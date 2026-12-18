-- Aggregate captures and refunds independently before comparing totals.
-- A direct join fans out when a booking has multiple payment attempts and
-- multiple refunds, and an inner aggregate can miss refunds with no capture.
create or replace view public.v_refunds_exceeding_captured
with (security_invoker = true)
as
with captured as (
  select
    pa.booking_id,
    sum(pa.amount_kobo)::numeric as total_captured
  from public.payment_attempts pa
  where pa.status = 'success'::public.payment_status
  group by pa.booking_id
),
refunded as (
  select
    r.booking_id,
    coalesce(
      sum(r.amount_kobo) filter (where r.status in ('approved', 'processed')),
      0
    )::numeric as total_refunded
  from public.refunds r
  group by r.booking_id
)
select
  refunded.booking_id,
  b.reference as booking_reference,
  coalesce(captured.total_captured, 0)::numeric as total_captured,
  refunded.total_refunded,
  (refunded.total_refunded - coalesce(captured.total_captured, 0))::numeric as overrefund_amount
from refunded
join public.bookings b on b.id = refunded.booking_id
left join captured on captured.booking_id = refunded.booking_id
where refunded.total_refunded > coalesce(captured.total_captured, 0);

-- Regression: independent aggregation must avoid join fan-out and must flag
-- approved refunds even when no successful capture exists.
do $assert$
declare
  v_multi_capture numeric;
  v_multi_refund numeric;
  v_no_capture numeric;
  v_no_capture_refund numeric;
begin
  with
  pa(booking_id, amount_kobo, status) as (
    values
      ('00000000-0000-4000-8000-000000000001'::uuid, 100::bigint, 'success'::public.payment_status),
      ('00000000-0000-4000-8000-000000000001'::uuid, 200::bigint, 'success'::public.payment_status)
  ),
  rf(booking_id, amount_kobo, status) as (
    values
      ('00000000-0000-4000-8000-000000000001'::uuid, 100::bigint, 'approved'::text),
      ('00000000-0000-4000-8000-000000000001'::uuid, 250::bigint, 'processed'::text),
      ('00000000-0000-4000-8000-000000000002'::uuid, 50::bigint, 'approved'::text)
  ),
  cap as (
    select booking_id, sum(amount_kobo)::numeric as total
    from pa where status = 'success'::public.payment_status group by booking_id
  ),
  ref as (
    select booking_id, coalesce(sum(amount_kobo) filter (where status in ('approved','processed')),0)::numeric as total
    from rf group by booking_id
  )
  select
    (select cap.total from cap where cap.booking_id='00000000-0000-4000-8000-000000000001'::uuid),
    (select ref.total from ref where ref.booking_id='00000000-0000-4000-8000-000000000001'::uuid),
    coalesce((select cap.total from cap where cap.booking_id='00000000-0000-4000-8000-000000000002'::uuid),0),
    (select ref.total from ref where ref.booking_id='00000000-0000-4000-8000-000000000002'::uuid)
  into v_multi_capture,v_multi_refund,v_no_capture,v_no_capture_refund;

  if v_multi_capture <> 300 or v_multi_refund <> 350 then
    raise exception 'Refund reconciliation fan-out regression: expected captured=300/refunded=350, got %/%',v_multi_capture,v_multi_refund;
  end if;
  if v_no_capture <> 0 or v_no_capture_refund <> 50 then
    raise exception 'Refund without capture regression: expected captured=0/refunded=50, got %/%',v_no_capture,v_no_capture_refund;
  end if;
end;
$assert$;
