#!/usr/bin/env python3
"""Phase 2 — Task 2: Existing Identity Foundation Audit.

Captures every object related to identity and authorization:
  - Tables: profiles, roles, permissions, role_permissions, user_roles,
    user_permissions, landlord_profiles, student_profiles, agent_profiles,
    property_ownerships, property_agent_assignments, admin_action_approvals,
    admin_invitations, user_status_history (+ any discovered)
  - For each: columns, PK, unique, FK, check constraints, indexes, RLS policies,
    triggers, row counts, sensitive-column flags
  - All authorization helper functions (has_role, has_permission, owns_property,
    has_active_assignment, can_access_*, assign_role, revoke_role, etc.)
  - Grants to identity tables for anon, authenticated, service_role, workers

Output: /home/z/my-project/download/phase2/identity_audit.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase2/identity_audit.json"


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


# Identity domain table list (directive's enumerated tables + discovered)
IDENTITY_TABLES = [
    "profiles", "roles", "permissions", "role_permissions", "user_roles",
    "user_permissions", "landlord_profiles", "student_profiles", "agent_profiles",
    "property_ownerships", "property_agent_assignments",
    "admin_action_approvals", "admin_invitations", "user_status_history",
]


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    out = {"ident": ident, "tables": {}, "functions": {}, "triggers": {}, "policies": {}, "grants": {}}

    # 1. Discover ALL tables that exist (don't assume the list is exhaustive)
    existing = q(cur, """
        select c.relname
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'public'
        order by c.relname
    """)
    existing_names = [r["relname"] for r in existing]

    # Categorize: which of the directive's listed tables exist, which are missing
    out["directive_table_status"] = {
        "listed_in_directive": IDENTITY_TABLES,
        "exist_in_database": [t for t in IDENTITY_TABLES if t in existing_names],
        "missing_from_database": [t for t in IDENTITY_TABLES if t not in existing_names],
        "tables_with_admin_or_approval_or_invitation_in_name": [
            t for t in existing_names if any(k in t for k in ("admin", "approval", "invitation", "invite"))
        ],
    }

    # 2. For every existing identity-domain table, capture full metadata
    audit_tables = list(set(out["directive_table_status"]["exist_in_database"] +
                            out["directive_table_status"]["tables_with_admin_or_approval_or_invitation_in_name"]))
    out["audit_tables"] = audit_tables

    for tname in audit_tables:
        info = {"name": tname}
        # Columns
        info["columns"] = q(cur, """
            select a.attname as name,
                   pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
                   a.attnotnull as not_null,
                   pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) as default,
                   a.attidentity as identity,
                   col_description(a.attrelid, a.attnum) as comment
            from pg_attribute a
            left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
            where a.attrelid = %s::regclass and a.attnum > 0 and not a.attisdropped
            order by a.attnum
        """, (tname,))
        # PK
        info["primary_key"] = q(cur, """
            select k.conname as name,
                   array_agg(a.attname order by u.ord) as columns
            from pg_constraint k
            cross join lateral unnest(k.conkey) with ordinality as u(attnum, ord)
            join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.attnum
            where k.conrelid = %s::regclass and k.contype = 'p'
            group by k.conname
        """, (tname,))
        # Unique
        info["unique_constraints"] = q(cur, """
            select k.conname as name,
                   array_agg(a.attname order by u.ord) as columns
            from pg_constraint k
            cross join lateral unnest(k.conkey) with ordinality as u(attnum, ord)
            join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.attnum
            where k.conrelid = %s::regclass and k.contype = 'u'
            group by k.conname
        """, (tname,))
        # Check
        info["check_constraints"] = q(cur, """
            select k.conname as name, pg_get_constraintdef(k.oid) as definition
            from pg_constraint k
            where k.conrelid = %s::regclass and k.contype = 'c'
            order by k.conname
        """, (tname,))
        # FKs
        info["foreign_keys"] = q(cur, """
            select k.conname as name,
                   array_agg(a.attname order by u.ord) as local_columns,
                   rn.nspname as ref_schema,
                   rc.relname as ref_table,
                   array_agg(ra.attname order by u.ord) as ref_columns,
                   k.confdeltype as on_delete
            from pg_constraint k
            join pg_class rc on rc.oid = k.confrelid
            join pg_namespace rn on rn.oid = rc.relnamespace
            cross join lateral unnest(k.conkey) with ordinality as u(attnum, ord)
            join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.attnum
            join pg_attribute ra on ra.attrelid = k.confrelid and ra.attnum = k.confkey[u.ord]
            where k.conrelid = %s::regclass and k.contype = 'f'
            group by k.conname, rc.relname, rn.nspname, k.confdeltype
            order by k.conname
        """, (tname,))
        # Indexes
        info["indexes"] = q(cur, """
            select i.relname as name,
                   am.amname as using,
                   ix.indisunique as is_unique,
                   ix.indisprimary as is_pk,
                   pg_get_indexdef(ix.indexrelid) as definition,
                   ix.indpred is not null as is_partial
            from pg_index ix
            join pg_class i on i.oid = ix.indexrelid
            join pg_class c on c.oid = ix.indrelid
            join pg_am am on am.oid = i.relam
            where c.relname = %s
            order by i.relname
        """, (tname,))
        # RLS state
        info["rls"] = q(cur, """
            select relrowsecurity as enabled, relforcerowsecurity as forced
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname = %s
        """, (tname,))[0]
        # Triggers
        info["triggers"] = q(cur, """
            select t.tgname as name, pg_get_triggerdef(t.oid) as definition, t.tgenabled as enabled
            from pg_trigger t
            join pg_class c on c.oid = t.tgrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname = %s and not t.tgisinternal
            order by t.tgname
        """, (tname,))
        # Row estimate
        info["row_estimate"] = q(cur, """
            select reltuples::bigint as est_rows
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname = %s
        """, (tname,))[0]["est_rows"]

        out["tables"][tname] = info

    # 3. Authorization helper functions (anything containing has_role, has_permission,
    #    owns_property, has_active_assignment, can_access, is_authorized, assign_role,
    #    revoke_role, is_admin, is_super, check_*)
    auth_fn_keywords = ("has_role","has_permission","owns_property","has_active_assignment",
                        "can_access","is_authorized","assign_role","revoke_role","is_admin",
                        "is_super","check_role","check_permission","check_owner","check_assign")
    out["functions"]["auth_function_names"] = []
    # Capture all functions in public — we'll filter by name OR by body content
    cur.execute("""
        select p.proname as name,
               pg_get_function_identity_arguments(p.oid) as args,
               pg_get_function_result(p.oid) as return_type,
               p.prosecdef as security_definer,
               p.prokind as kind,
               p.oid::text as proc_oid
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
        order by p.proname
    """)
    all_fns = [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]

    # Fetch body per function (tolerant of aggregate name shadow like min(citext))
    for fn in all_fns:
        if fn["name"] in ("min","max","avg","count","sum","stddev","variance","array_agg",
                          "string_agg","bool_or","bool_and","every"):
            fn["body"] = "SKIPPED (shadows built-in aggregate)"
            continue
        try:
            cur.execute("select pg_get_functiondef(%s::oid)", (fn["proc_oid"],))
            row = cur.fetchone()
            fn["body"] = row[0] if row else None
        except Exception as e:
            cur.connection.rollback()
            fn["body"] = f"FETCH FAILED: {e}"

        # Classify as auth-related
        body_lower = (fn["body"] or "").lower()
        is_auth = (any(k in fn["name"].lower() for k in auth_fn_keywords) or
                   any(k in body_lower for k in auth_fn_keywords))
        if is_auth:
            # extract search_path
            sp = "NONE"
            if fn["body"]:
                import re
                m = re.search(r'search_path\s*=\s*([^\s,;]+)', fn["body"])
                if m:
                    sp = m.group(1)
            fn["search_path"] = sp
            out["functions"]["auth_function_names"].append(fn["name"])
            out["functions"][fn["name"] + "(" + fn["args"] + ")"] = {
                "name": fn["name"], "args": fn["args"],
                "return_type": fn["return_type"],
                "security_definer": fn["security_definer"],
                "kind": fn["kind"],
                "search_path": sp,
                "body_length": len(fn["body"]) if isinstance(fn["body"], str) else 0,
                "body": fn["body"][:5000] if isinstance(fn["body"], str) else None,
            }

    # 4. RLS policies on identity tables
    for tname in audit_tables:
        out["policies"][tname] = q(cur, """
            select p.polname as name,
                   case p.polcmd
                      when '*' then 'ALL' when 'r' then 'SELECT' when 'a' then 'INSERT'
                      when 'w' then 'UPDATE' when 'd' then 'DELETE' else p.polcmd::text end as cmd,
                   p.polpermissive as permissive,
                   array(select rolname from pg_roles where oid = any(p.polroles) or p.polroles = '{0}'::oid[]) as roles,
                   pg_get_expr(p.polqual, p.polrelid) as using_expr,
                   pg_get_expr(p.polwithcheck, p.polrelid) as with_check_expr
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relname = %s
            order by p.polname
        """, (tname,))

    # 5. Grants on identity tables — every (table, grantee, privilege)
    out["grants"]["identity_table_grants"] = q(cur, """
        select table_name, grantee, privilege_type, is_grantable
        from information_schema.role_table_grants
        where table_schema = 'public'
          and table_name in %s
        order by table_name, grantee, privilege_type
    """, (tuple(audit_tables),))

    # 6. Grants to identity-related functions
    out["grants"]["identity_function_exec_grants"] = q(cur, """
        select n.nspname as schema,
               p.proname as function_name,
               pg_get_function_identity_arguments(p.oid) as args,
               (select rolname from pg_roles where oid = acl.grantee) as grantee,
               acl.privilege_type, acl.is_grantable
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace,
             lateral aclexplode(p.proacl) as acl
        where n.nspname = 'public'
          and (p.proname in %s
               or p.proname like 'has_%%' or p.proname like 'check_%%'
               or p.proname like 'can_access_%%' or p.proname like 'assign_%%'
               or p.proname like 'revoke_%%' or p.proname like 'is_authorized_%%')
        order by p.proname, grantee
    """, (tuple(set(out["functions"]["auth_function_names"])),))

    # 7. Summary
    out["summary"] = {
        "identity_tables_audited": len(audit_tables),
        "missing_directive_tables": out["directive_table_status"]["missing_from_database"],
        "auth_functions_count": len(out["functions"]["auth_function_names"]),
        "policies_count": sum(len(p) for p in out["policies"].values()),
        "grants_count": len(out["grants"]["identity_table_grants"]),
        "function_grants_count": len(out["grants"]["identity_function_exec_grants"]),
    }

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print(f"\n=== SUMMARY ===")
    print(f"  Identity tables audited: {out['summary']['identity_tables_audited']}")
    print(f"  Missing directive tables: {out['summary']['missing_directive_tables']}")
    print(f"  Auth functions found: {out['summary']['auth_functions_count']}")
    print(f"  RLS policies: {out['summary']['policies_count']}")
    print(f"  Table grants: {out['summary']['grants_count']}")
    print(f"  Function grants: {out['summary']['function_grants_count']}")
    conn.close()


if __name__ == "__main__":
    main()
