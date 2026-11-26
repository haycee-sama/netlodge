#!/usr/bin/env python3
"""Phase 3 — Grants & SECURITY DEFINER function audit.

Per directive §4 (PostgreSQL grants and least privilege) and §5 (Restricted
database functions). Captures:

GRANTS:
  - Database CONNECT and TEMP privileges
  - Schema USAGE and CREATE privileges (all schemas)
  - Table SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER privileges
  - Sequence USAGE/SELECT/UPDATE privileges
  - Function EXECUTE privileges
  - Default privileges for future objects (per grantor/type/schema)

FUNCTIONS:
  - Owner, SECURITY DEFINER vs INVOKER, search_path config
  - EXECUTE grants (per function)
  - Body inspection: dynamic SQL (EXECUTE / format with % or {}), auth.uid()
    vs caller-supplied user IDs, has_permission/has_role checks, RLS bypass
    patterns
  - Impersonation risk: does the function trust a caller-supplied user_id
    instead of self_profile_id()/auth.uid()?

Output: /home/z/my-project/download/phase3/grants_and_functions.json
"""
import sys, os, json, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase3/grants_and_functions.json"

# Roles of interest
APP_ROLES = ['anon', 'authenticated', 'service_role', 'postgres', 'supabase_admin',
             'supabase_read_only_user', 'supabase_auth_admin', 'supabase_storage_admin',
             'supabase_functions_admin', 'supabase_replication_admin', 'supabase_vault_admin']

# Patterns indicating dynamic SQL
DYNAMIC_SQL_PATTERNS = [
    (r'\bEXECUTE\s+', 'EXECUTE statement (dynamic SQL)'),
    (r'format\s*\([^)]*%[sw]', 'format() with % placeholders'),
    (r'format\s*\([^)]*\{[a-z_]+\}', 'format() with {} placeholders'),
]

# Patterns indicating trusted-identity derivation
TRUSTED_IDENTITY_PATTERNS = [
    r'self_profile_id\s*\(\s*\)',
    r'auth\.uid\s*\(\s*\)',
    r'auth\.role\s*\(\s*\)',
    r'current_user',
    r'session_user',
]

# Patterns indicating caller-supplied user IDs (impersonation risk when used
# as the acting identity for an authorization check)
CALLER_SUPPLIED_ID_PATTERNS = [
    r'p_user_id',
    r'p_target_user',
    r'p_actor',
    r'p_requester',
    r'p_approver',
    r'p_user\s+uuid',
]


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def inspect_function_body(body):
    """Return a dict of body inspection findings."""
    if not body:
        return {"size": 0, "findings": []}
    findings = []
    for pat, label in DYNAMIC_SQL_PATTERNS:
        if re.search(pat, body, re.IGNORECASE | re.DOTALL):
            findings.append({"category": "DYNAMIC_SQL", "label": label, "evidence": pat})
    # Trusted identity
    trusted_hits = []
    for pat in TRUSTED_IDENTITY_PATTERNS:
        if re.search(pat, body, re.IGNORECASE):
            trusted_hits.append(pat)
    if trusted_hits:
        findings.append({"category": "TRUSTED_IDENTITY", "label": "uses trusted identity function", "patterns": trusted_hits})
    # Caller-supplied user-id parameter
    caller_supplied_hits = []
    for pat in CALLER_SUPPLIED_ID_PATTERNS:
        if re.search(pat, body, re.IGNORECASE):
            caller_supplied_hits.append(pat)
    if caller_supplied_hits:
        findings.append({"category": "CALLER_SUPPLIED_ID_PARAM", "label": "accepts a user-id parameter (impersonation risk if used for authz)", "patterns": caller_supplied_hits})
    # Authorization checks
    authz_patterns = []
    for pat in [r'has_permission\s*\(', r'has_role\s*\(', r'has_verified_mfa\s*\(',
                r'is_account_active\s*\(', r'owns_property\s*\(', r'has_active_assignment\s*\(',
                r'is_authorized_admin\s*\(', r'is_ticket_participant\s*\(',
                r'can_manage_property\s*\(', r'can_access_']:
        if re.search(pat, body, re.IGNORECASE):
            authz_patterns.append(pat)
    if authz_patterns:
        findings.append({"category": "AUTHORIZATION_CHECK", "label": "performs authorization check", "patterns": authz_patterns})
    # BypassRLS risk
    if re.search(r'\bBYPASSRLS\b', body, re.IGNORECASE) or re.search(r'\bSECURITY\s+DEFINER\b', body, re.IGNORECASE):
        findings.append({"category": "PRIVILEGED_CONTEXT", "label": "runs in privileged context"})
    # search_path in body
    sp_match = re.search(r"search_path\s*=\s*['\"]([^'\"]+)['\"]", body)
    if sp_match:
        findings.append({"category": "SEARCH_PATH_PINNED", "label": f"search_path pinned to {sp_match.group(1)}"})
    return {"size": len(body), "findings": findings}


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    out = {"ident": ident, "captured_at": "2026-11-19", "grants": {}, "functions": {}}

    # ===== GRANTS =====
    # 1. Database CONNECT / TEMP / CREATE
    out["grants"]["database_privileges_named_roles"] = q(cur, """
        select rolname as grantee,
               has_database_privilege(rolname, current_database(), 'CONNECT') as can_connect,
               has_database_privilege(rolname, current_database(), 'TEMP') as can_create_temp
        from pg_roles
        where rolname in ('anon','authenticated','service_role','postgres','supabase_admin','supabase_read_only_user')
        order by rolname
    """)
    out["grants"]["database_privileges_public"] = q(cur, """
        select
          coalesce(array_to_string(
            array(
              select acl.privilege_type
              from aclexplode(d.datacl) as acl
              where (acl.grantee = 0) -- PUBLIC
            ), ','
          ), '') as public_grants_on_database,
          (select count(*) from aclexplode(d.datacl) acl where acl.grantee = 0) as public_acl_count
        from pg_database d where d.datname = current_database()
    """)

    # 2. Schema USAGE / CREATE (all schemas)
    # Note: PUBLIC is a pseudo-role; treat it separately.
    out["grants"]["schema_privileges_named_roles"] = q(cur, """
        select n.nspname as schema,
               r.rolname as grantee,
               has_schema_privilege(r.rolname, n.oid, 'USAGE') as can_usage,
               has_schema_privilege(r.rolname, n.oid, 'CREATE') as can_create
        from pg_namespace n
        cross join (values ('anon'), ('authenticated'), ('service_role'), ('postgres'),
                          ('supabase_admin'), ('supabase_read_only_user')) as r(rolname)
        where n.nspname not like 'pg_%'
          and n.nspname not in ('information_schema')
        order by n.nspname, r.rolname
    """)
    # PUBLIC (pseudo-role) schema grants — inspect pg_namespace.nspacl directly
    out["grants"]["schema_privileges_public"] = q(cur, """
        select n.nspname as schema,
               coalesce(array_to_string(
                 array(
                   select acl.privilege_type
                   from aclexplode(n.nspacl) acl
                   where acl.grantee = 0  -- PUBLIC
                 ), ','
               ), '') as public_grants
        from pg_namespace n
        where n.nspname not like 'pg_%'
          and n.nspname not in ('information_schema')
        order by n.nspname
    """)

    # 3. Table privileges — summary by (grantee, privilege_type)
    out["grants"]["table_privileges_summary"] = q(cur, """
        select grantee, privilege_type, count(*) as table_count
        from information_schema.role_table_grants
        where table_schema = 'public'
        group by grantee, privilege_type
        order by grantee, privilege_type
    """)

    # 4. Sensitive-table privileges (focus on private data tables)
    SENSITIVE_TABLES = [
        'profiles', 'student_profiles', 'landlord_profiles', 'agent_profiles',
        'user_roles', 'user_permissions', 'user_status_history',
        'property_ownerships', 'property_agent_assignments',
        'bank_accounts', 'payment_methods', 'payment_attempts',
        'payout_requests', 'refunds', 'financial_ledger_entries', 'booking_financial_allocations',
        'verification_cases', 'verification_documents', 'verification_decisions',
        'audit_logs', 'admin_action_approvals', 'admin_invitations',
        'messages', 'message_attachments', 'conversations', 'support_tickets',
        'risk_flags', 'risk_notes', 'risk_status_history',
        'referrals', 'referral_codes', 'referral_attribution_snapshots',
    ]
    out["grants"]["sensitive_table_privileges"] = q(cur, """
        select table_name, grantee, privilege_type
        from information_schema.role_table_grants
        where table_schema = 'public' and table_name in %s
        order by table_name, grantee, privilege_type
    """, (tuple(SENSITIVE_TABLES),))

    # 5. Sequence privileges
    out["grants"]["sequence_privileges"] = q(cur, """
        select object_name as sequence_name, grantee, privilege_type
        from information_schema.role_usage_grants
        where object_schema = 'public'
        order by object_name, grantee, privilege_type
    """)

    # 6. Function EXECUTE grants (public schema)
    out["grants"]["function_execute_grants"] = q(cur, """
        select p.proname as function_name,
               pg_get_function_identity_arguments(p.oid) as args,
               (select rolname from pg_roles where oid = acl.grantee) as grantee,
               acl.privilege_type, acl.is_grantable
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace,
             lateral aclexplode(p.proacl) as acl
        where n.nspname = 'public'
        order by p.proname, grantee
    """)

    # 7. Functions with NO explicit grants (would inherit from PUBLIC default)
    out["grants"]["functions_with_no_explicit_grants"] = q(cur, """
        select p.proname as function_name,
               pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        left join lateral aclexplode(p.proacl) as acl on true
        where n.nspname = 'public' and acl.grantee is null
        order by p.proname
    """)

    # 8. Default privileges (what will future objects get?)
    out["grants"]["default_privileges"] = q(cur, """
        select
          (select rolname from pg_roles where oid = dp.defaclrole) as grantor_role,
          n.nspname as schema,
          dp.defaclobjtype as object_type_code,
          case dp.defaclobjtype
            when 'r' then 'TABLE'
            when 'S' then 'SEQUENCE'
            when 'f' then 'FUNCTION'
            when 'T' then 'TYPE'
            when 'n' then 'SCHEMA'
            else dp.defaclobjtype::text
          end as object_type,
          (select rolname from pg_roles where oid = acl.grantee) as grantee,
          acl.privilege_type
        from pg_default_acl dp
        left join lateral aclexplode(dp.defaclacl) as acl on true
        left join pg_namespace n on n.oid = dp.defaclnamespace
        order by grantor_role, schema, object_type, grantee
    """)

    # ===== FUNCTIONS =====
    # All functions in public schema
    fns = q(cur, """
        select p.proname as name,
               pg_get_function_identity_arguments(p.oid) as args,
               pg_get_function_result(p.oid) as return_type,
               p.prosecdef as security_definer,
               p.prokind as kind,
               (select rolname from pg_roles where oid = p.proowner) as owner,
               p.proconfig as search_path_config,
               p.oid::text as proc_oid
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
        order by p.proname, p.oid
    """)

    out["functions"]["summary"] = {
        "total_functions": len(fns),
        "security_definer_count": sum(1 for f in fns if f["security_definer"]),
        "security_invoker_count": sum(1 for f in fns if not f["security_definer"]),
        "search_path_pinned_count": 0,  # filled below
        "search_path_unpinned_security_definer": [],
    }

    # Fetch body for each function + grants
    for fn in fns:
        if fn["name"] in ("min","max","avg","count","sum","stddev","variance","array_agg",
                          "string_agg","bool_or","bool_and","every"):
            fn["body"] = "SKIPPED (shadows built-in aggregate)"
            fn["body_inspection"] = {"size": 0, "findings": [{"category": "SKIP", "label": "shadows built-in aggregate"}]}
            fn["grants"] = []
            continue
        try:
            cur.execute("select pg_get_functiondef(%s::oid)", (fn["proc_oid"],))
            row = cur.fetchone()
            fn["body"] = row[0] if row else None
        except Exception as e:
            conn.rollback()
            fn["body"] = f"FETCH FAILED: {e}"
        fn["body_inspection"] = inspect_function_body(fn["body"])

        # Extract pinned search_path
        sp = "UNPINNED"
        if fn["search_path_config"]:
            for s in fn["search_path_config"]:
                if s.startswith("search_path="):
                    sp = s.replace("search_path=", "")
                    break
        fn["pinned_search_path"] = sp
        if sp != "UNPINNED":
            out["functions"]["summary"]["search_path_pinned_count"] += 1

        # Grants for this function
        fn["grants"] = q(cur, """
            select (select rolname from pg_roles where oid = acl.grantee) as grantee,
                   acl.privilege_type, acl.is_grantable
            from pg_proc p, lateral aclexplode(p.proacl) as acl
            where p.oid = %s::oid
        """, (fn["proc_oid"],))

        # Flag if SECURITY DEFINER + unpinned
        if fn["security_definer"] and sp == "UNPINNED":
            out["functions"]["summary"]["search_path_unpinned_security_definer"].append(
                f'{fn["name"]}({fn["args"][:60]})')

        out["functions"][f'{fn["name"]}({fn["args"]})'] = fn

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print()
    print("=== GRANTS SUMMARY ===")
    print(f"  Database privileges (named roles): {len(out['grants']['database_privileges_named_roles'])}")
    print(f"  Database privileges (PUBLIC): {len(out['grants']['database_privileges_public'])}")
    print(f"  Schema privileges (named roles): {len(out['grants']['schema_privileges_named_roles'])}")
    print(f"  Schema privileges (PUBLIC): {len(out['grants']['schema_privileges_public'])}")
    print(f"  Table privilege summary rows: {len(out['grants']['table_privileges_summary'])}")
    print(f"  Sensitive table privileges rows: {len(out['grants']['sensitive_table_privileges'])}")
    print(f"  Sequence privileges rows: {len(out['grants']['sequence_privileges'])}")
    print(f"  Function EXECUTE grants rows: {len(out['grants']['function_execute_grants'])}")
    print(f"  Functions with no explicit grants: {len(out['grants']['functions_with_no_explicit_grants'])}")
    print(f"  Default privileges rows: {len(out['grants']['default_privileges'])}")
    print()
    print("=== FUNCTIONS SUMMARY ===")
    s = out["functions"]["summary"]
    print(f"  Total functions: {s['total_functions']}")
    print(f"  SECURITY DEFINER: {s['security_definer_count']}")
    print(f"  SECURITY INVOKER: {s['security_invoker_count']}")
    print(f"  search_path pinned: {s['search_path_pinned_count']}")
    print(f"  SECURITY DEFINER + search_path UNPINNED: {len(s['search_path_unpinned_security_definer'])}")
    if s['search_path_unpinned_security_definer']:
        for fn in s['search_path_unpinned_security_definer']:
            print(f"    - {fn}")
    conn.close()


if __name__ == "__main__":
    main()
