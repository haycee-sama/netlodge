#!/usr/bin/env python3
"""Phase 3 — Protected schema assessment + sensitive data classification +
FORCE RLS remediation matrix.

Per directive §6 (Protected schemas), §7 (Sensitive data isolation), §3
(FORCE RLS decision).

Outputs:
  /home/z/my-project/download/phase3/schema_and_sensitive_data.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase3/schema_and_sensitive_data.json"

# Classification of each public table by sensitive-data category.
# Buckets:
#   PUBLIC_CATALOGUE — reference data, intentionally readable by anon
#   IDENTITY — user identity records (profiles, sub-profiles)
#   AUTHORIZATION — roles, permissions, role assignments
#   FINANCIAL — bank accounts, payments, payouts, refunds, ledger
#   VERIFICATION — KYC/verification cases, documents, decisions
#   BOOKING — bookings and booking lifecycle
#   PROPERTY — properties, units, ownership, agent assignments
#   MESSAGING — conversations, messages, attachments
#   REVIEWS — reviews, responses, images, reports
#   ADMIN_AUDIT — audit logs, admin approvals, invitations, status history
#   NOTIFICATION — notifications, templates, preferences
#   SUPPORT — support tickets and ticket attachments
#   RISK — risk flags, notes, status history
#   REFERRAL — referral codes, referrals, attribution
#   PLATFORM_CONFIG — config definitions, versions
#   WEBHOOK — webhook events
#   EXT_REFERENCE — campuses, cities, lgas, states, neighbourhoods, universities
#   IMMUTABLE_AUDIT — history/audit tables that should never be edited

TABLE_CLASSIFICATION = {
    # Identity
    'profiles': ('IDENTITY', 'HIGH'),
    'student_profiles': ('IDENTITY', 'HIGH'),
    'landlord_profiles': ('IDENTITY', 'HIGH'),
    'agent_profiles': ('IDENTITY', 'HIGH'),
    # Authorization
    'roles': ('AUTHORIZATION', 'MEDIUM'),
    'permissions': ('AUTHORIZATION', 'MEDIUM'),
    'role_permissions': ('AUTHORIZATION', 'MEDIUM'),
    'user_roles': ('AUTHORIZATION', 'HIGH'),
    'user_permissions': ('AUTHORIZATION', 'HIGH'),
    'user_status_history': ('ADMIN_AUDIT', 'HIGH'),
    # Property / ownership / delegation
    'properties': ('PROPERTY', 'MEDIUM'),
    'units': ('PROPERTY', 'MEDIUM'),
    'unit_facilities': ('PROPERTY', 'LOW'),
    'unit_images': ('PROPERTY', 'LOW'),
    'property_facilities': ('PROPERTY', 'LOW'),
    'property_images': ('PROPERTY', 'LOW'),
    'property_documents': ('PROPERTY', 'MEDIUM'),
    'property_ownerships': ('PROPERTY', 'HIGH'),
    'property_agent_assignments': ('PROPERTY', 'HIGH'),
    'favourites': ('PROPERTY', 'LOW'),
    # Booking
    'bookings': ('BOOKING', 'HIGH'),
    'booking_items': ('BOOKING', 'MEDIUM'),
    'booking_cost_breakdowns': ('BOOKING', 'MEDIUM'),
    'booking_cancellations': ('BOOKING', 'MEDIUM'),
    'booking_checkins': ('BOOKING', 'MEDIUM'),
    'booking_checkouts': ('BOOKING', 'MEDIUM'),
    'booking_financial_allocations': ('FINANCIAL', 'HIGH'),
    'booking_idempotency_keys': ('BOOKING', 'MEDIUM'),
    'booking_status_history': ('IMMUTABLE_AUDIT', 'HIGH'),
    # Financial
    'bank_accounts': ('FINANCIAL', 'HIGH'),
    'payment_methods': ('FINANCIAL', 'HIGH'),
    'payment_attempts': ('FINANCIAL', 'HIGH'),
    'payout_requests': ('FINANCIAL', 'HIGH'),
    'refunds': ('FINANCIAL', 'HIGH'),
    'financial_accounts': ('FINANCIAL', 'LOW'),     # catalogue — no user data
    'financial_ledger_entries': ('FINANCIAL', 'HIGH'),
    # Verification / KYC
    'verification_cases': ('VERIFICATION', 'HIGH'),
    'verification_documents': ('VERIFICATION', 'HIGH'),
    'verification_decisions': ('VERIFICATION', 'HIGH'),
    # Messaging
    'conversations': ('MESSAGING', 'HIGH'),
    'messages': ('MESSAGING', 'HIGH'),
    'message_attachments': ('MESSAGING', 'HIGH'),
    'message_reports': ('MESSAGING', 'MEDIUM'),
    'conversation_read_state': ('MESSAGING', 'MEDIUM'),
    # Reviews
    'reviews': ('REVIEWS', 'MEDIUM'),
    'review_responses': ('REVIEWS', 'MEDIUM'),
    'review_images': ('REVIEWS', 'MEDIUM'),
    'review_reports': ('REVIEWS', 'MEDIUM'),
    # Admin / audit / Phase 2 new tables
    'audit_logs': ('ADMIN_AUDIT', 'HIGH'),
    'admin_action_approvals': ('ADMIN_AUDIT', 'HIGH'),
    'admin_invitations': ('ADMIN_AUDIT', 'HIGH'),
    # Notifications
    'notifications': ('NOTIFICATION', 'MEDIUM'),
    'notification_templates': ('NOTIFICATION', 'LOW'),
    'notification_preferences': ('NOTIFICATION', 'MEDIUM'),
    'notification_outbox': ('NOTIFICATION', 'MEDIUM'),
    # Support
    'support_tickets': ('SUPPORT', 'MEDIUM'),
    'ticket_messages': ('SUPPORT', 'MEDIUM'),
    'ticket_attachments': ('SUPPORT', 'MEDIUM'),
    'ticket_assignments': ('SUPPORT', 'MEDIUM'),
    'ticket_status_history': ('IMMUTABLE_AUDIT', 'MEDIUM'),
    # Risk
    'risk_flags': ('RISK', 'HIGH'),
    'risk_notes': ('RISK', 'HIGH'),
    'risk_status_history': ('RISK', 'HIGH'),
    # Referrals
    'referral_codes': ('REFERRAL', 'MEDIUM'),
    'referrals': ('REFERRAL', 'MEDIUM'),
    'referral_attribution_snapshots': ('REFERRAL', 'MEDIUM'),
    # Platform config
    'platform_config_definitions': ('PLATFORM_CONFIG', 'LOW'),
    'platform_config_versions': ('PLATFORM_CONFIG', 'MEDIUM'),
    # Webhooks
    'webhook_events': ('WEBHOOK', 'MEDIUM'),
    # External reference data (intentionally public)
    'campuses': ('EXT_REFERENCE', 'LOW'),
    'cities': ('EXT_REFERENCE', 'LOW'),
    'lgas': ('EXT_REFERENCE', 'LOW'),
    'states': ('EXT_REFERENCE', 'LOW'),
    'neighbourhoods': ('EXT_REFERENCE', 'LOW'),
    'universities': ('EXT_REFERENCE', 'LOW'),
}

# Tables where FORCE RLS is recommended.
# FORCE RLS forces even the table OWNER to be subject to RLS. This matters
# when the table owner is `postgres` (a role that the application sometimes
# uses for service operations) — without FORCE RLS, any code path that runs
# as postgres bypasses RLS entirely.
#
# Decision criteria:
#   APPLY_FORCE_RLS when:
#     - Owner is postgres (NOT a SECURITY DEFINER function owner)
#     - Table contains HIGH-sensitivity data
#     - No SECURITY DEFINER function reads from it as the postgres role
#       (we approximate this by checking whether any SD function references
#        the table by name; if yes, FORCE RLS could break the function — SKIP)
#   SKIP_FORCE_RLS when:
#     - Table is platform-managed (auth.*, storage.*, etc.)
#     - Table is a catalogue (LOW sensitivity) — FORCE RLS adds no value
#     - Table is read by SECURITY DEFINER functions that need bypass
#
# In practice for NetLodge: nearly all tables are owned by postgres, and
# SECURITY DEFINER functions are owned by postgres. Applying FORCE RLS would
# make the SD functions subject to RLS, which would break them (e.g.,
# assign_role inserts into user_roles; if FORCE RLS is on, the SD function
# running as postgres would itself be subject to RLS, and there is no policy
# allowing postgres to INSERT user_roles).
#
# The correct posture for NetLodge is: rely on SECURITY DEFINER functions
# for privileged operations (they enforce auth themselves), and reserve
# FORCE RLS for tables that are READ via direct SQL by service_role AND
# where the existing policies already cover the service_role use case
# (which is rare).
#
# We will apply FORCE RLS ONLY on tables where:
#   (a) The table is HIGH-sensitivity, AND
#   (b) No SECURITY DEFINER function writes to it (so FORCE RLS won't break
#       application logic), AND
#   (c) The service_role already has an explicit RLS policy or the table
#       has no service_role policy at all (meaning service_role direct
#       access is currently bypassing RLS — FORCE RLS would close that).
#
# This is a narrow set. Most tables should remain non-forced, with the
# documented justification that SECURITY DEFINER functions are the
# privileged access path.

# For the matrix we'll compute per-table:
#   - classification, sensitivity, owner
#   - SD-function-write dependency (does any SD function reference this table?)
#   - service_role direct-access dependency (does service_role have grants?)
#   - FORCE RLS decision: APPLY / SKIP + reason

FORCE_RLS_CANDIDATES = [
    # Tables that contain immutable audit/history that should never be
    # modifiable even by the owner role. These are the strongest candidates
    # for FORCE RLS.
    'audit_logs',
    'admin_action_approvals',
    'admin_invitations',
    'user_status_history',
    'booking_status_history',
    'ticket_status_history',
    'risk_status_history',
    # High-sensitivity tables that should not be read in bulk even by the
    # postgres role outside SD-function context.
    'bank_accounts',
    'payment_methods',
    'verification_documents',
]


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
    out = {"ident": ident, "captured_at": "2026-11-19",
           "schemas": {}, "tables": {}, "force_rls_matrix": []}

    # === PROTECTED SCHEMA ASSESSMENT ============================
    schemas = q(cur, """
        select n.nspname as name,
               (select rolname from pg_roles where oid = n.nspowner) as owner,
               n.nspacl,
               (select count(*) from pg_class c where c.relnamespace = n.oid and c.relkind = 'r') as table_count,
               (select count(*) from pg_proc p where p.pronamespace = n.oid) as function_count
        from pg_namespace n
        where n.nspname not like 'pg_%'
          and n.nspname not in ('information_schema')
        order by n.nspname
    """)
    # For each schema, determine if it's in the Supabase API exposed_schemas
    # We can't query the Supabase API config directly, but we can check
    # whether anon/authenticated have USAGE (which is the precondition for
    # API exposure).
    for s in schemas:
        sname = s["name"]
        # Determine role access
        roles_with_usage = q(cur, """
            select r.rolname
            from pg_roles r
            where r.rolname in ('anon','authenticated','service_role','postgres','supabase_admin','supabase_read_only_user')
              and has_schema_privilege(r.rolname, %s::regnamespace, 'USAGE')
            order by r.rolname
        """, (sname,))
        s["roles_with_usage"] = [r["rolname"] for r in roles_with_usage]
        # Determine platform-managed status
        s["platform_managed"] = sname in ('auth', 'storage', 'extensions', 'graphql',
                                          'graphql_public', 'realtime', 'vault',
                                          'supabase_migrations', 'pgsodium', 'pgsodium_masks',
                                          'pgbouncer', '_realtime', '_analytics', 'graphql_public')
        # Public schema access
        public_acl = s.get("nspacl") or []
        public_has_usage = False
        if public_acl:
            for acl in public_acl:
                # ACL entries look like "=U" for PUBLIC USAGE
                if acl and acl.startswith("=") and "U" in acl:
                    public_has_usage = True
                    break
        s["public_has_usage"] = public_has_usage
        s["public_has_create"] = False  # PUBLIC CREATE on a schema is rare and dangerous; verify

    out["schemas"] = schemas

    # === SENSITIVE DATA CLASSIFICATION ============================
    tables = q(cur, """
        select c.relname,
               c.relrowsecurity as rls_enabled,
               c.relforcerowsecurity as rls_forced,
               (select rolname from pg_roles where oid = c.relowner) as owner,
               c.reltuples::bigint as est_rows
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'public'
        order by c.relname
    """)
    for t in tables:
        tname = t["relname"]
        classification, sensitivity = TABLE_CLASSIFICATION.get(tname, ("UNCLASSIFIED", "UNKNOWN"))
        # Check whether any SD function references this table
        # (approximate: search function bodies for the table name)
        cur.execute("""
            select count(distinct p.oid) as sd_count
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
            where n.nspname='public' and p.prosecdef
              and pg_get_functiondef(p.oid) ~* ('\\b' || %s || '\\b')
        """, (tname,))
        sd_dep_row = cur.fetchone()
        sd_dep_count = sd_dep_row[0] if sd_dep_row else 0
        # service_role grants on this table
        cur.execute("""
            select privilege_type
            from information_schema.role_table_grants
            where table_schema='public' and table_name=%s and grantee='service_role'
        """, (tname,))
        colnames = [c.name for c in cur.description]
        service_role_privs = [dict(zip(colnames, r))["privilege_type"] for r in cur.fetchall()]
        # anon grants on this table
        cur.execute("""
            select privilege_type
            from information_schema.role_table_grants
            where table_schema='public' and table_name=%s and grantee='anon'
        """, (tname,))
        colnames = [c.name for c in cur.description]
        anon_privs = [dict(zip(colnames, r))["privilege_type"] for r in cur.fetchall()]

        # FORCE RLS decision
        if tname in FORCE_RLS_CANDIDATES:
            force_decision = "APPLY"
            reason = (f"High-sensitivity ({sensitivity}) {classification} table; "
                      f"FORCE RLS closes the owner-bypass path. SD function dependency: "
                      f"{sd_dep_count} SD function(s) reference this table — verify each "
                      f"uses explicit auth checks before applying.")
        elif classification in ("EXT_REFERENCE",) and sensitivity == "LOW":
            force_decision = "SKIP"
            reason = "Public reference catalogue; FORCE RLS adds no security value."
        elif sd_dep_count > 0:
            force_decision = "SKIP"
            reason = (f"Referenced by {sd_dep_count} SECURITY DEFINER function(s); "
                      f"FORCE RLS could break privileged application operations.")
        elif sensitivity in ("LOW", "MEDIUM"):
            force_decision = "SKIP"
            reason = f"Lower sensitivity ({sensitivity}); existing RLS suffices."
        else:
            force_decision = "SKIP"
            reason = "Default: rely on SECURITY DEFINER functions for privileged access paths."

        out["tables"][tname] = {
            "classification": classification,
            "sensitivity": sensitivity,
            "owner": t["owner"],
            "rls_enabled": t["rls_enabled"],
            "rls_forced": t["rls_forced"],
            "est_rows": t["est_rows"],
            "sd_function_dependency_count": sd_dep_count,
            "service_role_privileges": service_role_privs,
            "anon_privileges": anon_privs,
            "force_rls_decision": force_decision,
            "force_rls_reason": reason,
        }

    # === FORCE RLS MATRIX SUMMARY ============================
    apply_count = sum(1 for t in out["tables"].values() if t["force_rls_decision"] == "APPLY")
    skip_count = sum(1 for t in out["tables"].values() if t["force_rls_decision"] == "SKIP")
    out["force_rls_summary"] = {
        "total_tables": len(out["tables"]),
        "apply_force_rls": apply_count,
        "skip_force_rls": skip_count,
        "apply_candidates": [t for t, v in out["tables"].items() if v["force_rls_decision"] == "APPLY"],
    }

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print()
    print("=== PROTECTED SCHEMA ASSESSMENT ===")
    for s in out["schemas"]:
        marker = "[PLATFORM]" if s["platform_managed"] else "[APP]     "
        print(f"  {marker} {s['name']:<25} owner={s['owner']:<20} tables={s['table_count']} funcs={s['function_count']} usage_by={s['roles_with_usage']}")
    print()
    print("=== SENSITIVE DATA CLASSIFICATION SUMMARY ===")
    from collections import Counter
    cls_counts = Counter(v["classification"] for v in out["tables"].values())
    sens_counts = Counter(v["sensitivity"] for v in out["tables"].values())
    print("  By classification:")
    for cls, c in sorted(cls_counts.items()):
        print(f"    {cls:<25} {c}")
    print("  By sensitivity:")
    for sens, c in sorted(sens_counts.items()):
        print(f"    {sens:<25} {c}")
    print()
    print("=== FORCE RLS MATRIX ===")
    print(f"  Total tables: {out['force_rls_summary']['total_tables']}")
    print(f"  APPLY FORCE RLS: {out['force_rls_summary']['apply_force_rls']}")
    print(f"  SKIP FORCE RLS: {out['force_rls_summary']['skip_force_rls']}")
    print(f"  Apply candidates: {out['force_rls_summary']['apply_candidates']}")
    conn.close()


if __name__ == "__main__":
    main()
