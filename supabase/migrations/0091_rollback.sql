-- ============================================================================
-- Phase 4 / Migration 0091 — ROLLBACK
-- ============================================================================
-- Reverses 0091. WARNING: cannot un-cancel the resolved booking (the
-- cancellation is audited and the student would need to re-book manually).
-- The btree_gist extension can be dropped if no objects depend on it.
-- ============================================================================

-- Drop btree_gist ONLY IF no objects depend on it (migration 0092 will add
-- a GiST index, so this rollback must run BEFORE 0092 rollback).
DO $$
declare
  v_dep_count integer;
begin
  select count(*) into v_dep_count
  from pg_depend d
  join pg_extension e on e.oid = d.refobjid
  where e.extname = 'btree_gist' and d.deptype in ('n', 'a');
  if v_dep_count = 0 then
    DROP EXTENSION IF EXISTS btree_gist;
    raise notice 'Dropped btree_gist extension';
  else
    raise notice 'btree_gist has % dependents; not dropping', v_dep_count;
  end if;
end $$;

-- NOTE: the cancellation of booking 6e50c591-cf6a-4da9-b654-75c54239e8a7
-- is NOT reversed. The student must re-book manually if needed. The
-- audit_logs and booking_status_history entries are preserved (they are
-- append-only / immutable).
