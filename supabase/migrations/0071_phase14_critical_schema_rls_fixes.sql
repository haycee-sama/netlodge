-- ===========================================================================
-- NetLodge — Migration 0071: Phase 14 critical schema + RLS fixes
-- ===========================================================================
-- Addresses 5 critical defects identified in the RBAC blueprint audit:
--
--   1. admin.properties.manage_all permission is referenced by ~12 RLS
--      policies (0013b, 0013c, 0023) but was never inserted into
--      public.permissions. Every policy branch requiring it always
--      evaluated false — super_admin/root_admin could not pass any
--      cross-owner property admin gate. This unbreaks those policies.
--
--   2. refunds table is queried by /api/v1/admin/finance/refunds/* routes
--      but no migration creates it (schema drift). The routes expect
--      specific columns (booking_id, amount_kobo, status, reason,
--      requested_by, approved_by, approved_at, decision_reason,
--      rejected_by, rejected_at, rejection_reason, processed_at).
--      This migration creates the table with RLS + grants matching
--      that contract.
--
--   3. public.roles catalogue is fully readable by anon (roles_select_anon
--      using (true)) — root_admin is publicly enumerable via PostgREST.
--      This restricts anon/authenticated to is_assignable_via_api roles
--      (student, landlord, agent) and lets admin.users.read_all holders
--      see the full catalogue including root_admin.
--
--   4. calculate_booking_cost() was created in 0060 as SECURITY DEFINER
--      but never had EXECUTE granted to authenticated. The function is
--      called by the /api/v1/student/bookings/pricing route. Without the
--      grant, the route would fail at runtime for authenticated users
--      (relies on Supabase's default EXECUTE grant, which is not
--      guaranteed for SECURITY DEFINER functions).
--
--   5. 4 legacy storage buckets (property-images, room-photos,
--      ticket-attachments, verification-evidence) are referenced by
--      storage policies in 0018 but were never created via
--      `insert into storage.buckets`. They are assumed to pre-exist
--      from legacy infrastructure. This makes fresh-DB deployments
--      reproducible without out-of-band setup.
--
-- All changes are idempotent (IF NOT EXISTS / ON CONFLICT DO NOTHING).
-- TEST-only. No production resources touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Insert admin.properties.manage_all permission + map to super_admin,
--    root_admin. Unbreaks ~12 RLS policies that reference this code.
-- ---------------------------------------------------------------------------

insert into public.permissions (code, description, category)
values (
  'admin.properties.manage_all',
  'Manage all properties (cross-owner administrative access)',
  'admin'
)
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name in ('super_admin', 'root_admin')
  and p.code = 'admin.properties.manage_all'
on conflict (role_id, permission_id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Create refunds table (fixes schema drift).
--    Column contract derived from:
--      src/app/api/v1/admin/finance/refunds/route.ts (GET list)
--      src/app/api/v1/admin/finance/refunds/[id]/approve/route.ts
--      src/app/api/v1/admin/finance/refunds/[id]/reject/route.ts
-- ---------------------------------------------------------------------------

create table if not exists public.refunds (
  id uuid primary key default uuid_generate_v4(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  amount_kobo bigint not null check (amount_kobo > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'processed')),
  reason text not null,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  -- Approve path (set by /approve route)
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  decision_reason text,
  -- Reject path (set by /reject route)
  rejected_by uuid references public.profiles(id) on delete set null,
  rejected_at timestamptz,
  rejection_reason text,
  -- Consistency: a refund cannot be both approved and rejected.
  -- The status CHECK (pending/approved/rejected/processed) already
  -- prevents contradictory states; this is defense-in-depth on the
  -- actor columns.
  check (not (approved_by is not null and rejected_by is not null))
);

create index if not exists refunds_status_idx on public.refunds (status);
create index if not exists refunds_booking_idx on public.refunds (booking_id);
create index if not exists refunds_requested_by_idx on public.refunds (requested_by);

alter table public.refunds enable row level security;

-- SELECT: booking owner (student) OR finance admin.
-- The booking ownership check uses the canonical student_id FK on bookings.
drop policy if exists refunds_select_own_or_admin on public.refunds;
create policy refunds_select_own_or_admin
  on public.refunds for select
  to authenticated
  using (
    exists (
      select 1 from public.bookings b
      where b.id = refunds.booking_id
        and b.student_id = public.self_profile_id()
    )
    or public.has_permission(auth.uid(), 'finance.refunds.approve')
    or public.has_permission(auth.uid(), 'admin.finance.read_all')
  );

-- INSERT: service_role only. Refund requests are created server-side
-- (currently via the support-ticket workflow; a future RPC will be added
-- in Phase 2 to formalize the maker side of maker-checker).
drop policy if exists refunds_insert_service_role on public.refunds;
create policy refunds_insert_service_role
  on public.refunds for insert
  to service_role
  with check (true);

-- UPDATE: service_role only. The approve/reject routes currently use the
-- service-role client to update status + approved_by/rejected_by +
-- decision_reason/rejection_reason. Phase 2 will move this into a
-- SECURITY DEFINER RPC (approve_refund_request / reject_refund_request)
-- to enforce maker-checker at the DB layer, matching the payout pattern.
drop policy if exists refunds_update_service_role on public.refunds;
create policy refunds_update_service_role
  on public.refunds for update
  to service_role
  using (true)
  with check (true);

-- No DELETE policy for authenticated — refunds are financial records and
-- must remain append-only / state-transitioned, not hard-deleted.
-- service_role can delete (operational cleanup, retention enforcement).
drop policy if exists refunds_delete_service_role on public.refunds;
create policy refunds_delete_service_role
  on public.refunds for delete
  to service_role
  using (true);

grant select on public.refunds to authenticated;
grant all on public.refunds to service_role;

-- ---------------------------------------------------------------------------
-- 3. Restrict public.roles catalogue.
--    root_admin (and all admin roles with is_assignable_via_api=false) are
--    no longer visible to anon or non-admin authenticated users. Admins
--    with admin.users.read_all see the full catalogue.
-- ---------------------------------------------------------------------------

drop policy if exists roles_select_anon on public.roles;
create policy roles_select_anon
  on public.roles for select
  to anon
  using (is_assignable_via_api);

drop policy if exists roles_select_auth on public.roles;
create policy roles_select_auth
  on public.roles for select
  to authenticated
  using (
    is_assignable_via_api
    or public.has_permission(auth.uid(), 'admin.users.read_all')
  );

-- ---------------------------------------------------------------------------
-- 4. Grant EXECUTE on calculate_booking_cost() to authenticated + service_role.
--    Function created in 0060 as SECURITY DEFINER but missing the explicit
--    grant. Without it, /api/v1/student/bookings/pricing relies on
--    Supabase's default EXECUTE grant which is not guaranteed for
--    SECURITY DEFINER functions.
-- ---------------------------------------------------------------------------

grant execute on function public.calculate_booking_cost(
  uuid, date, date, public.rental_period, uuid
) to authenticated;

grant execute on function public.calculate_booking_cost(
  uuid, date, date, public.rental_period, uuid
) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Explicitly create the 4 legacy storage buckets.
--    These are referenced by storage policies in 0018 but were never
--    created via `insert into storage.buckets` — assumed to pre-exist
--    from legacy infrastructure. This makes fresh-DB deployments
--    reproducible. ON CONFLICT DO NOTHING preserves existing buckets.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, avif_autodetection)
values ('property-images', 'property-images', true, false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, avif_autodetection)
values ('room-photos', 'room-photos', true, false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, avif_autodetection)
values ('ticket-attachments', 'ticket-attachments', false, false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, avif_autodetection)
values ('verification-evidence', 'verification-evidence', false, false)
on conflict (id) do nothing;

-- Done.
