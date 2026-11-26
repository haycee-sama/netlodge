#!/usr/bin/env python3
"""Phase 1 Audit — Task 11: Business Rule Enforcement Matrix.

For each of the 18 NetLodge business rules listed in the audit spec,
gather evidence of HOW (or whether) the rule is enforced:

  1. One user holding multiple roles → user_roles + roles + (unique user_id?)
  2. Referrer as separate capability not exclusive role → role vs permission?
  3. Property ownership vs agent assignment separation → properties,
     property_ownerships vs property_agent_assignments
  4. Agent access limited to active authorized assignments →
     property_agent_assignments.is_active + RLS on properties
  5. Property-to-unit-to-booking relationships → FK chain
  6. 5.5% student-paid service fee → booking_cost_breakdowns.service_fee_kobo
     or calculate_booking_cost function body
  7. 10% commission for first qualifying referred booking →
     booking_financial_allocations or commission-related tables
  8. No 10% referral commission on renewal for same property →
     referral_attribution_snapshots
  9. Non-referred booking fees correctly allocated → booking_financial_allocations
  10. Landlord-controlled rent, caution, legal fees → units table columns
  11. Kobo-based integer monetary storage → check column types for *_kobo
  12. Server-verified payment status → payment_attempts.status_source
  13. Immutable financial ledger → financial_ledger_entries + RLS UPDATE/DELETE
  14. Reversals instead of editing → financial_ledger_entries.reversal_of_id
  15. Two-person approval for restricted financial operations →
      platform_config_versions.approved_by vs created_by, payout_requests
  16. Duplicate payment webhook protection → booking_idempotency_keys, webhook_events
  17. Duplicate commission generation protection → unique constraint on
      booking_financial_allocations
  18. Double booking protection → bookings status + unit availability indexes
"""
import sys, os, json, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    out = {"ident": ident, "rules": {}}

    # Rule 1: One user multiple roles — check user_roles uniqueness constraint
    out["rules"]["rule_01_multi_role"] = {
        "description": "One user can hold multiple roles",
        "evidence": q(cur, """
            select c.relname, k.conname, pg_get_constraintdef(k.oid) as def
            from pg_constraint k
            join pg_class c on c.oid = k.conrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname='user_roles'
              and k.contype in ('p','u')
        """),
        "user_roles_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
                   a.attnotnull as not_null
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='user_roles' and a.attnum > 0 and not a.attisdropped
            order by a.attnum
        """),
    }

    # Rule 2: Referrer as capability not exclusive role
    out["rules"]["rule_02_referrer_capability"] = {
        "description": "Referrer is a capability, not an exclusive role",
        "roles_table": q(cur, "select name, is_assignable_via_api from public.roles order by name"),
        "referrer_permissions": q(cur, """
            select code, description from public.permissions
            where code like 'referrer%' or code like '%referral%'
            order by code
        """),
    }

    # Rule 3: Property ownership vs agent assignment separation
    out["rules"]["rule_03_ownership_vs_assignment"] = {
        "description": "Property ownership and agent assignment are separate",
        "ownership_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='property_ownerships' and a.attnum > 0 and not a.attisdropped
            order by a.attnum
        """),
        "assignment_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='property_agent_assignments' and a.attnum > 0 and not a.attisdropped
            order by a.attnum
        """),
        "properties_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='properties' and a.attnum > 0 and not a.attisdropped
            order by a.attnum
        """),
    }

    # Rule 4: Agent access limited to active authorized assignments
    out["rules"]["rule_04_agent_active_assignment"] = {
        "description": "Agent access limited to active authorized assignments",
        "assignment_status_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='property_agent_assignments' and a.attnum > 0
              and not a.attisdropped
              and (a.attname like '%active%' or a.attname like '%status%'
                   or a.attname like '%revoked%' or a.attname like '%expires%')
            order by a.attnum
        """),
    }

    # Rule 5: Property → Unit → Booking chain (FK existence)
    out["rules"]["rule_05_property_unit_booking_chain"] = {
        "description": "Property-to-unit-to-booking FK chain",
        "chain_fks": q(cur, """
            select k.conname, c1.relname as local_table, c2.relname as ref_table,
                   pg_get_constraintdef(k.oid) as def
            from pg_constraint k
            join pg_class c1 on c1.oid = k.conrelid
            join pg_class c2 on c2.oid = k.confrelid
            join pg_namespace n on n.oid = c1.relnamespace
            where n.nspname='public' and k.contype='f'
              and ((c1.relname='units' and c2.relname='properties')
                or (c1.relname='bookings' and c2.relname='units')
                or (c1.relname='bookings' and c2.relname='properties')
                or (c1.relname='bookings' and c2.relname='profiles'))
            order by c1.relname
        """),
    }

    # Rule 6: 5.5% service fee — check calculate_booking_cost function
    out["rules"]["rule_06_service_fee_rate"] = {
        "description": "5.5% student-paid service fee",
        "cost_breakdown_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='booking_cost_breakdowns' and a.attnum > 0 and not a.attisdropped
            order by a.attnum
        """),
        "platform_config_finance": q(cur, """
            select key, value_type, default_value
            from public.platform_config_definitions
            where key like 'finance.%' or key like '%fee%' or key like '%rate%'
            order by key
        """),
    }

    # Rule 7: 10% commission for first qualifying referred booking
    out["rules"]["rule_07_first_booking_commission"] = {
        "description": "10% commission for first qualifying referred booking",
        "allocation_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='booking_financial_allocations' and a.attnum > 0
              and not a.attisdropped
            order by a.attnum
        """),
        "referral_snapshots_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='referral_attribution_snapshots' and a.attnum > 0 and not a.attisdropped
            order by a.attnum
        """),
    }

    # Rule 8: No 10% commission on renewal for same property
    out["rules"]["rule_08_no_renewal_commission"] = {
        "description": "No 10% referral commission on renewal for same property",
        "evidence_look_for": "first_qualifying_booking flag, is_renewal flag, or similar",
        "allocation_flags": q(cur, """
            select a.attname
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname in ('booking_financial_allocations','referral_attribution_snapshots')
              and a.attnum > 0 and not a.attisdropped
              and (a.attname like '%first%' or a.attname like '%qualify%'
                   or a.attname like '%renewal%' or a.attname like '%repeat%')
        """),
    }

    # Rule 9: Non-referred booking fees correctly allocated
    out["rules"]["rule_09_non_referred_allocation"] = {
        "description": "Correct allocation of non-referred booking fees",
        "allocation_distinct_kinds": q(cur, """
            select column_name from information_schema.columns
            where table_name='booking_financial_allocations'
              and (column_name like '%kind%' or column_name like '%type%' or column_name like '%allocation%')
        """),
    }

    # Rule 10: Landlord-controlled rent/caution/legal fees
    out["rules"]["rule_10_landlord_controlled_fees"] = {
        "description": "Landlord-controlled rent, caution and legal fees",
        "unit_fee_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='units' and a.attnum > 0 and not a.attisdropped
              and (a.attname like '%rent%' or a.attname like '%caution%'
                   or a.attname like '%legal%' or a.attname like '%fee%')
            order by a.attnum
        """),
    }

    # Rule 11: Kobo-based integer monetary storage
    out["rules"]["rule_11_kobo_integer_storage"] = {
        "description": "Kobo-based integer monetary storage",
        "money_columns": q(cur, """
            select c.relname, a.attname,
                   pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relkind='r'
              and a.attnum > 0 and not a.attisdropped
              and (a.attname like '%_kobo' or a.attname like '%amount%'
                   or a.attname like '%_fee%' or a.attname like '%_naira%')
            order by c.relname, a.attname
        """),
    }

    # Rule 12: Server-verified payment status
    out["rules"]["rule_12_server_verified_payment"] = {
        "description": "Server-verified payment status",
        "payment_attempts_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='payment_attempts' and a.attnum > 0 and not a.attisdropped
              and (a.attname like '%status%' or a.attname like '%verif%'
                   or a.attname like '%source%' or a.attname like '%provider%')
            order by a.attnum
        """),
    }

    # Rule 13: Immutable financial ledger
    out["rules"]["rule_13_immutable_ledger"] = {
        "description": "Immutable financial ledger records",
        "ledger_update_delete_policies": q(cur, """
            select p.polname, case p.polcmd when 'w' then 'UPDATE' when 'd' then 'DELETE' end as cmd,
                   pg_get_expr(p.polqual, p.polrelid) as using
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname='financial_ledger_entries'
              and p.polcmd in ('w','d')
        """),
        "service_role_grants": q(cur, """
            select privilege_type
            from information_schema.role_table_grants
            where table_name='financial_ledger_entries' and grantee='service_role'
        """),
    }

    # Rule 14: Reversals instead of editing
    out["rules"]["rule_14_reversals_not_edits"] = {
        "description": "Reversals instead of editing historical transactions",
        "reversal_columns": q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            where c.relname='financial_ledger_entries' and a.attnum > 0
              and not a.attisdropped
              and (a.attname like '%revers%' or a.attname like '%original%'
                   or a.attname like '%void%' or a.attname like '%kind%')
            order by a.attnum
        """),
    }

    # Rule 15: Two-person approval for restricted financial operations
    out["rules"]["rule_15_two_person_approval"] = {
        "description": "Two-person approval for restricted financial operations",
        "approval_columns": q(cur, """
            select c.relname, a.attname
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relkind='r'
              and a.attnum > 0 and not a.attisdropped
              and (a.attname like '%approved_by%' or a.attname like '%approved_at%'
                   or a.attname like '%rejected_by%' or a.attname like '%created_by%')
              and c.relname in ('payout_requests','platform_config_versions','refunds')
            order by c.relname, a.attname
        """),
    }

    # Rule 16: Duplicate payment webhook protection
    out["rules"]["rule_16_duplicate_webhook_protection"] = {
        "description": "Protection against duplicate payment webhooks",
        "idempotency_keys_constraints": q(cur, """
            select k.conname, pg_get_constraintdef(k.oid) as def
            from pg_constraint k
            join pg_class c on c.oid = k.conrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname='booking_idempotency_keys'
              and k.contype in ('p','u')
        """),
        "webhook_events_constraints": q(cur, """
            select k.conname, pg_get_constraintdef(k.oid) as def
            from pg_constraint k
            join pg_class c on c.oid = k.conrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname='webhook_events'
              and k.contype in ('p','u')
        """),
    }

    # Rule 17: Duplicate commission generation protection
    out["rules"]["rule_17_duplicate_commission_protection"] = {
        "description": "Protection against duplicate commission generation",
        "allocations_unique_constraints": q(cur, """
            select k.conname, pg_get_constraintdef(k.oid) as def
            from pg_constraint k
            join pg_class c on c.oid = k.conrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname='booking_financial_allocations'
              and k.contype in ('p','u')
        """),
        "allocations_indexes": q(cur, """
            select i.relname, pg_get_indexdef(ix.indexrelid) as def, ix.indisunique
            from pg_index ix
            join pg_class i on i.oid = ix.indexrelid
            join pg_class c on c.oid = ix.indrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname='booking_financial_allocations'
        """),
    }

    # Rule 18: Double booking protection
    out["rules"]["rule_18_double_booking_protection"] = {
        "description": "Protection against double booking",
        "bookings_unique_constraints": q(cur, """
            select k.conname, pg_get_constraintdef(k.oid) as def
            from pg_constraint k
            join pg_class c on c.oid = k.conrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname='bookings'
              and k.contype in ('p','u')
        """),
        "bookings_indexes": q(cur, """
            select i.relname, pg_get_indexdef(ix.indexrelid) as def, ix.indisunique, ix.indpred is not null as is_partial
            from pg_index ix
            join pg_class i on i.oid = ix.indexrelid
            join pg_class c on c.oid = ix.indrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname='bookings'
        """),
        "booking_status_check": q(cur, """
            select pg_get_constraintdef(k.oid) as def
            from pg_constraint k
            join pg_class c on c.oid = k.conrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname='bookings' and k.contype='c'
        """),
    }

    with open("/home/z/my-project/download/audit_evidence/task11_business_rules.json", 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote task11_business_rules.json")
    print(f"  Rules captured: {len(out['rules'])}")
    conn.close()


if __name__ == "__main__":
    main()
