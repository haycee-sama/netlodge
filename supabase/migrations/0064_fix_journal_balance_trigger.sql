-- ===========================================================================
-- NetLodge Migration 0064: Fix journal balance trigger (corrective)
-- ===========================================================================
-- The original migration 0063 placed the balance enforcement trigger on
-- journal_lines (AFTER INSERT/UPDATE/DELETE). This fires after EACH line
-- insert, so building a balanced entry line-by-line fails because each
-- intermediate state has only one line (always unbalanced).
--
-- Fix: Move the balance check to a BEFORE UPDATE trigger on journal_entries
-- that fires only when status changes from 'draft' to 'posted'.
-- Lines can be freely inserted while status='draft'. The balance is only
-- verified when the entry is finalized (posted).
--
-- Once posted, the existing immutability triggers on journal_lines prevent
-- any further INSERT/UPDATE/DELETE.
-- ===========================================================================

-- 1. Drop the problematic triggers on journal_lines
drop trigger if exists trg_verify_journal_balance_insert on public.journal_lines;
drop trigger if exists trg_verify_journal_balance_update on public.journal_lines;
drop trigger if exists trg_verify_journal_balance_delete on public.journal_lines;

-- 2. Drop the verify_journal_balance function (will recreate with new logic)
drop function if exists public.verify_journal_balance();

-- 3. Change default status from 'posted' to 'draft' so entries start in draft mode
-- (lines are inserted while draft, then status is changed to 'posted' to finalize)
alter table public.journal_entries alter column status set default 'draft';

-- 4. New balance verification function — checks balance when entry is posted
create or replace function public.verify_journal_balance_on_post()
returns trigger language plpgsql as $$
declare
  v_total_debit bigint;
  v_total_credit bigint;
begin
  -- Only check when transitioning to 'posted' status
  if new.status = 'posted' and (old.status is distinct from 'posted') then
    select coalesce(sum(debit_kobo), 0), coalesce(sum(credit_kobo), 0)
    into v_total_debit, v_total_credit
    from public.journal_lines
    where journal_entry_id = new.id;

    if v_total_debit <> v_total_credit then
      raise exception 'Journal entry % cannot be posted — unbalanced: debit=%, credit=%',
        new.id, v_total_debit, v_total_credit
        using errcode = 'P0001';
    end if;

    -- Set posted_at timestamp
    new.posted_at = now();
  end if;
  return new;
end;
$$;

-- 5. Create the trigger on journal_entries (BEFORE UPDATE)
drop trigger if exists trg_verify_journal_balance_on_post on public.journal_entries;
create trigger trg_verify_journal_balance_on_post
  before update of status on public.journal_entries
  for each row execute function public.verify_journal_balance_on_post();

-- 6. Also allow inserting lines only when entry is in 'draft' status
-- (prevents adding lines to a posted/reversed entry)
create or replace function public.prevent_journal_lines_insert_if_not_draft()
returns trigger language plpgsql as $$
declare
  v_status text;
begin
  select status into v_status from public.journal_entries where id = new.journal_entry_id;
  if v_status is null then
    raise exception 'Journal entry does not exist' using errcode = 'P0002';
  end if;
  if v_status <> 'draft' then
    raise exception 'Cannot insert journal lines into entry % — status is % (must be draft)',
      new.journal_entry_id, v_status using errcode = 'P0003';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_journal_lines_insert_if_not_draft on public.journal_lines;
create trigger trg_prevent_journal_lines_insert_if_not_draft
  before insert on public.journal_lines
  for each row execute function public.prevent_journal_lines_insert_if_not_draft();

-- 7. Update the immutability trigger on journal_entries to allow status changes
-- (the original prevent_journal_entries_update already allows status-only changes)
-- No change needed — it already checks that only status changed.

comment on function public.verify_journal_balance_on_post() is
  'Phase 2B corrective: Checks journal balance only when status transitions to posted. Lines are inserted while draft.';
