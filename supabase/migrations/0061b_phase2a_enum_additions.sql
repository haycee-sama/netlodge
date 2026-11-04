-- ===========================================================================
-- 0061b_phase2a_enum_additions.sql
-- ===========================================================================
-- Extracted from 0062_phase2a_financial_remediation.sql.
--
-- PostgreSQL restriction: when ALTER TYPE ... ADD VALUE runs inside a
-- transaction block, the new value cannot be used in a partial index
-- predicate or constraint until the transaction commits. The migration
-- runner wraps each file in BEGIN/COMMIT, so 0062's enum additions and its
-- partial index `WHERE status IN (..., 'on_hold', 'transfer_initiated')`
-- cannot coexist in the same file.
--
-- This file adds the enum values in their own transaction so they are
-- committed before 0062 runs. The DO-block wrappers in 0062 become no-ops
-- (IF NOT EXISTS skips already-added values).
-- ===========================================================================

do $$ begin alter type public.payout_status add value if not exists 'on_hold'; exception when duplicate_object then null; end $$;
do $$ begin alter type public.payout_status add value if not exists 'transfer_initiated'; exception when duplicate_object then null; end $$;
do $$ begin alter type public.payout_status add value if not exists 'returned'; exception when duplicate_object then null; end $$;
do $$ begin alter type public.ledger_entry_type add value if not exists 'payout_reversal'; exception when duplicate_object then null; end $$;
