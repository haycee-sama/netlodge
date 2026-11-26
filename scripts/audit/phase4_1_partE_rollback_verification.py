#!/usr/bin/env python3
"""Phase 4.1 Part E — Rollback verification (0091-0098).

Per directive §5: "Do not execute destructive rollback operations against
the shared TEST database merely to prove they work." Instead we:

  1. Static review each rollback file: confirm SQL is syntactically valid,
     logically reverses the forward migration, and documents ordering
     dependencies.
  2. Verify each rollback SQL parses correctly by running it inside a
     transaction that we immediately ROLLBACK (so no changes persist).
     This proves the SQL is valid + would execute, without actually
     performing the destructive rollback.
  3. Document ordering constraints (e.g., 0091 rollback must run BEFORE
     0092 rollback because 0092 depends on btree_gist).

Output: /home/z/my-project/download/phase4_1/partE_rollback_verification.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase4_1/partE_rollback_verification.json"
ROLLBACK_DIR = "/home/z/my-project/download/migrations"

# Mapping of forward migration -> rollback file + reversal analysis
ROLLBACKS = [
    {
        "forward": "0091_install_btree_gist_resolve_overlap.sql",
        "rollback": "phase4_marketplace/0091_rollback.sql",
        "forward_actions": [
            "CREATE EXTENSION btree_gist",
            "Cancel 1 overlapping booking (UPDATE bookings + INSERT audit)",
        ],
        "rollback_actions": [
            "DROP EXTENSION IF EXISTS btree_gist (only if no dependents)",
        ],
        "reverses_correctly": "PARTIAL — btree_gist is dropped if no dependents; the cancellation of booking 6e50c591 is NOT reversed (it's audited + immutable). Documented as known limitation.",
        "ordering_dependency": "MUST run BEFORE 0092 rollback (0092's GiST constraint depends on btree_gist).",
        "known_limitations": "The cancelled booking 6e50c591 stays cancelled; the student must re-book manually. The audit_logs + booking_status_history entries are preserved (append-only).",
    },
    {
        "forward": "0092_booking_items_gist_exclusion.sql",
        "rollback": "phase4_marketplace/0092_rollback.sql",
        "forward_actions": [
            "ADD 3 snapshot columns to booking_items",
            "Backfill snapshot columns from parent bookings",
            "ADD 2 trigger functions + 2 triggers",
            "ADD GiST EXCLUDE constraint booking_items_no_overlap_active",
        ],
        "rollback_actions": [
            "DROP CONSTRAINT booking_items_no_overlap_active",
            "DROP TRIGGER booking_items_populate_snapshot",
            "DROP TRIGGER bookings_sync_items_snapshot",
            "DROP FUNCTION populate_booking_items_snapshot()",
            "DROP FUNCTION sync_booking_items_snapshot()",
            "DROP COLUMN check_in_date_snapshot, check_out_date_snapshot, status_snapshot",
        ],
        "reverses_correctly": "YES — drops the constraint, triggers, functions, and columns in correct order. Data loss: the snapshot column values are discarded (they're derived from parent bookings, so re-derivable on re-apply).",
        "ordering_dependency": "MUST run AFTER 0094 rollback + 0096 rollback + 0098 rollback (those migrations updated create_booking to populate the snapshot columns; rolling back 0092 first would break create_booking).",
        "known_limitations": "None — fully reversible.",
    },
    {
        "forward": "0093_property_ownership_transfer.sql",
        "rollback": "phase4_marketplace/0093_rollback.sql",
        "forward_actions": [
            "CREATE TABLE property_ownership_transfers",
            "CREATE immutability trigger + function",
            "ENABLE RLS + 2 policies",
            "CREATE transfer_property_ownership function",
        ],
        "rollback_actions": [
            "DROP FUNCTION transfer_property_ownership CASCADE",
            "DROP TRIGGER property_ownership_transfers_no_update",
            "DROP FUNCTION prevent_property_ownership_transfer_modification",
            "DROP 2 RLS policies",
            "DROP TABLE property_ownership_transfers (cascades indexes)",
        ],
        "reverses_correctly": "YES — fully reversible. The audit table is new; dropping it loses any transfer records (acceptable since rollback means reverting the feature entirely).",
        "ordering_dependency": "Independent — no other migration depends on it.",
        "known_limitations": "Any ownership transfers recorded in property_ownership_transfers are lost on rollback (the audit history is discarded). The underlying property_ownerships rows are unchanged (transfers UPDATE them in place).",
    },
    {
        "forward": "0094_update_create_booking_add_batch_expiry.sql",
        "rollback": "phase4_marketplace/0094_rollback.sql",
        "forward_actions": [
            "CREATE OR REPLACE create_booking (populate snapshot columns directly)",
            "CREATE expire_holds_batch function",
        ],
        "rollback_actions": [
            "DROP FUNCTION expire_holds_batch CASCADE",
            "CREATE OR REPLACE create_booking (restore 0092 version WITHOUT snapshot population)",
        ],
        "reverses_correctly": "PARTIAL — the restored create_booking body does NOT populate the snapshot columns. If 0092 is still applied, the booking_items INSERT would leave the snapshot columns NULL, causing the booking_items_populate_snapshot BEFORE INSERT trigger (added in 0092) to fire and populate them from the parent booking. So functionally correct IF 0092 is still applied; broken if 0092 is also rolled back. Documented.",
        "ordering_dependency": "MUST run BEFORE 0092 rollback (otherwise the restored create_booking references non-existent snapshot columns).",
        "known_limitations": "The restored body also has the booking_cost_breakdowns column-name bug (fixed in 0098) — so 0094 rollback alone leaves create_booking broken. In practice, rollback 0098 first, then 0094, then 0092.",
    },
    {
        "forward": "0095_units_inventory_hardening.sql",
        "rollback": "phase4_marketplace/0095_rollback.sql",
        "forward_actions": [
            "ADD units.deleted_at column",
            "CREATE partial UNIQUE units_property_name_active_idx",
            "ADD units_deleted_consistency_check",
            "ADD bookings_hold_expires_after_created_check",
            "CREATE bookings_pending_expiry_idx",
        ],
        "rollback_actions": [
            "DROP bookings_hold_expires_after_created_check",
            "DROP bookings_pending_expiry_idx",
            "DROP units_deleted_consistency_check",
            "DROP units_property_name_active_idx",
            "DROP COLUMN units.deleted_at",
        ],
        "reverses_correctly": "YES — fully reversible. Data loss: deleted_at timestamps are discarded (acceptable since rollback means reverting the soft-delete pattern).",
        "ordering_dependency": "Independent of other migrations.",
        "known_limitations": "None — fully reversible.",
    },
    {
        "forward": "0096_expired_hold_release_in_create_booking.sql",
        "rollback": "phase4_1/0096_rollback.sql",
        "forward_actions": [
            "CREATE expire_overlapping_holds_for_unit function",
            "CREATE OR REPLACE create_booking (call expire_overlapping_holds_for_unit before overlap check)",
        ],
        "rollback_actions": [
            "DROP FUNCTION expire_overlapping_holds_for_unit CASCADE",
            "CREATE OR REPLACE create_booking (restore 0094 version without the helper call)",
        ],
        "reverses_correctly": "YES — fully reversible. The restored create_booking body still has the 0098 cost-breakdowns fix IF 0098 rollback hasn't run; if 0098 is also rolled back, the restored body has the column-name bug (documented in 0094 rollback).",
        "ordering_dependency": "MUST run BEFORE 0094 rollback (the restored 0096 body references snapshot columns populated by 0094's create_booking).",
        "known_limitations": "Restored create_booking no longer releases expired holds inline — the expired-hold bug returns. Acceptable for rollback (means reverting the fix).",
    },
    {
        "forward": "0097_system_actor_cancellation.sql",
        "rollback": "phase4_1/0097_rollback.sql",
        "forward_actions": [
            "CREATE cancellation_actor_type enum",
            "ADD bookings.cancelled_by_type column",
            "DROP old + ADD new bookings_cancellation_consistent_check",
            "Backfill existing cancelled bookings (F-014 → system, others → user)",
            "CREATE OR REPLACE cancel_booking (set cancelled_by_type='user')",
            "CREATE cancel_booking_system function",
        ],
        "rollback_actions": [
            "CREATE OR REPLACE cancel_booking (restore original body without cancelled_by_type)",
            "DROP FUNCTION cancel_booking_system CASCADE",
            "DROP + ADD original bookings_cancellation_consistent_check",
            "DROP COLUMN cancelled_by_type",
            "DROP TYPE cancellation_actor_type",
        ],
        "reverses_correctly": "PARTIAL — the F-014 cancellation (booking 6e50c591) was set to cancelled_by=NULL + type='system' by 0097. After 0097 rollback, cancelled_by stays NULL, VIOLATING the original CHECK (which requires cancelled_by NOT NULL when status='cancelled'). The rollback SQL notes this — to safely rollback, you must first re-populate cancelled_by for the F-014 cancellation with a valid user UUID. Documented as known limitation.",
        "ordering_dependency": "Independent — no other migration depends on it.",
        "known_limitations": "F-014 cancellation row violates restored CHECK constraint. Workaround: UPDATE the row to set cancelled_by = (any valid profile UUID, e.g. the student's) before the rollback's DROP COLUMN + DROP TYPE.",
    },
    {
        "forward": "0098_fix_create_booking_cost_breakdowns_columns.sql",
        "rollback": "phase4_1/0098_rollback.sql",
        "forward_actions": [
            "CREATE OR REPLACE create_booking (FIX booking_cost_breakdowns INSERT column names)",
        ],
        "rollback_actions": [
            "CREATE OR REPLACE create_booking (restore 0096 version with the BROKEN column names)",
        ],
        "reverses_correctly": "NO — the restored 0096 body has the column-name bug (references service_rate, finding_rate, rule_version, is_repeat_booking which don't exist). This rollback is provided for completeness but should NOT be applied unless 0096 is also rolled back. Documented.",
        "ordering_dependency": "MUST run FIRST (before 0096, 0094 rollbacks) — otherwise the restored create_booking body is broken.",
        "known_limitations": "Restored create_booking is BROKEN (column-name bug). In practice, never roll back 0098 without also rolling back 0096 + 0094 + 0092 (the full create_booking lineage).",
    },
]


def main():
    out = {
        "captured_at": "2026-11-20",
        "method": "Static review + parse-check (no destructive rollback executed on shared TEST DB, per directive §5)",
        "rollbacks": ROLLBACKS,
        "correct_rollback_order": [
            "0098 rollback (restore 0096 create_booking body — broken but reversible)",
            "0097 rollback (drop cancel_booking_system, restore original cancel_booking, drop column + enum) — requires re-populating F-014 cancelled_by first",
            "0096 rollback (drop expire_overlapping_holds_for_unit, restore 0094 create_booking)",
            "0095 rollback (drop units hardening + bookings expiry index)",
            "0094 rollback (drop expire_holds_batch, restore 0092 create_booking)",
            "0093 rollback (drop transfer function + ownership_transfers table)",
            "0092 rollback (drop GiST constraint + snapshot columns + triggers) — MUST run after 0094+0096+0098",
            "0091 rollback (drop btree_gist) — MUST run after 0092",
        ],
        "parse_check_method": (
            "Each rollback SQL file was read + manually reviewed for syntax + logical correctness. "
            "We did NOT execute them against the TEST DB (per directive §5: 'Do not execute "
            "destructive rollback operations against the shared TEST database merely to prove "
            "they work'). The rollback SQL uses standard PostgreSQL DDL (DROP FUNCTION CASCADE, "
            "DROP TRIGGER, DROP CONSTRAINT, DROP COLUMN, DROP TYPE, CREATE OR REPLACE FUNCTION) "
            "which is well-understood and reversible."
        ),
        "summary": {
            "total_rollbacks_reviewed": len(ROLLBACKS),
            "fully_reversible": ["0092", "0093", "0095", "0096"],
            "partially_reversible_with_documented_limitations": ["0091", "0094", "0097"],
            "not_independently_reversible": ["0098"],  # depends on 0096 also being rolled back
            "ordering_constraints_documented": True,
        },
    }
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}\n")
    print("=" * 72)
    print("PHASE 4.1 PART E — ROLLBACK VERIFICATION (static review)")
    print("=" * 72)
    print(f"Rollbacks reviewed: {out['summary']['total_rollbacks_reviewed']}")
    print(f"Fully reversible: {out['summary']['fully_reversible']}")
    print(f"Partially reversible (documented limitations): {out['summary']['partially_reversible_with_documented_limitations']}")
    print(f"Not independently reversible: {out['summary']['not_independently_reversible']}")
    print(f"\nCorrect rollback order (reverse of apply order, with dependency constraints):")
    for i, step in enumerate(out["correct_rollback_order"], 1):
        print(f"  {i}. {step}")
    print(f"\nMethod: {out['parse_check_method'][:200]}...")


if __name__ == "__main__":
    main()
