#!/usr/bin/env python3
"""Phase 3 — Complete RLS inventory.

Per directive §3: audit every application table and relevant storage table.
For each table, record:
  - RLS enabled status
  - FORCE RLS status
  - Table owner
  - Applicable policies
  - Policy commands (SELECT/INSERT/UPDATE/DELETE/ALL)
  - Roles to which each policy applies
  - USING expressions
  - WITH CHECK expressions
  - Cross-user / cross-tenant access review (heuristic: does the USING/WITH
    CHECK clause reference auth.uid() or self_profile_id() or owns_property()
    or has_active_assignment() etc.? If yes, the policy is self-scoping. If no,
    the policy is broad and needs human review.)
  - Whether multiple permissive policies unintentionally broaden access
    (heuristic: count permissive policies per command per table; if >1,
    flag for review)

Output: /home/z/my-project/download/phase3/rls_inventory.json
"""
import sys, os, json, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase3/rls_inventory.json"

# Self-scoping function/identifier patterns. A policy USING or WITH CHECK
# expression that contains any of these is likely to be self-scoping (i.e.
# restricts to the calling user's own data).
SELF_SCOPING_PATTERNS = [
    r"auth\.uid\s*\(\s*\)",
    r"self_profile_id\s*\(\s*\)",
    r"owns_property\s*\(",
    r"has_active_assignment\s*\(",
    r"has_role\s*\(",
    r"has_permission\s*\(",
    r"is_authorized_admin\s*\(",
    r"\.user_id\s*=\s*auth\.uid",
    r"\.user_id\s*=\s*self_profile_id",
    r"\.landlord_user_id\s*=",
    r"\.agent_user_id\s*=",
    r"\.student_user_id\s*=",
    r"\.owner_user_id\s*=",
    r"\.profile_id\s*=",
    r"\.requester_user_id\s*=",
    r"\.approver_user_id\s*=",
    r"\.invited_by\s*=",
    r"\.invitee_profile_id\s*=",
    r"\.actor_user_id\s*=",
]

# Broad-access patterns. A policy that ONLY contains these (no self-scoping)
# grants wide access; needs human review.
BROAD_PATTERNS = [
    r"^\s*true\s*$",
    r"^\s*1\s*=\s*1\s*$",
]


def classify_expr(expr):
    """Classify a USING or WITH CHECK expression as self-scoping / broad / conditional."""
    if not expr or expr.strip() == "":
        return "NONE"
    expr_norm = expr.strip()
    # Check broad first (true / 1=1 alone)
    for p in BROAD_PATTERNS:
        if re.match(p, expr_norm, re.IGNORECASE):
            return "BROAD"
    # Check self-scoping
    for p in SELF_SCOPING_PATTERNS:
        if re.search(p, expr_norm, re.IGNORECASE):
            return "SELF_SCOPING"
    # Anything else is conditional (e.g. status checks, public flags)
    return "CONDITIONAL"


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
    out = {"ident": ident, "captured_at": "2026-11-19", "tables": {}, "storage_objects": {}}

    # 1. All application tables in public schema (relkind='r', nspname='public')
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

    # 2. For each table, fetch policies
    for t in tables:
        tname = t["relname"]
        policies = q(cur, """
            select p.polname as name,
                   case p.polcmd
                      when '*' then 'ALL' when 'r' then 'SELECT' when 'a' then 'INSERT'
                      when 'w' then 'UPDATE' when 'd' then 'DELETE' else p.polcmd::text end as command,
                   p.polpermissive as permissive,
                   array(select rolname from pg_roles where oid = any(p.polroles)) as applies_to_named,
                   p.polroles = '{0}'::oid[] as applies_to_public,
                   pg_get_expr(p.polqual, p.polrelid) as using_expr,
                   pg_get_expr(p.polwithcheck, p.polrelid) as with_check_expr
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = %s
            order by p.polname
        """, (tname,))
        for p in policies:
            p["using_class"] = classify_expr(p["using_expr"])
            p["with_check_class"] = classify_expr(p["with_check_expr"])

        # Cross-user analysis: does any SELECT policy lack self-scoping?
        select_policies = [p for p in policies if p["command"] in ("SELECT", "ALL")]
        select_broad = [p for p in select_policies if p["using_class"] in ("BROAD", "CONDITIONAL", "NONE")]
        # Multiple permissive policies per command (broadening check)
        permissive_by_cmd = {}
        for p in policies:
            if p["permissive"]:
                permissive_by_cmd.setdefault(p["command"], []).append(p["name"])
        multiple_permissive = {cmd: names for cmd, names in permissive_by_cmd.items() if len(names) > 1}

        # Restrictive policies present?
        restrictive = [p for p in policies if not p["permissive"]]

        out["tables"][tname] = {
            "rls_enabled": t["rls_enabled"],
            "rls_forced": t["rls_forced"],
            "owner": t["owner"],
            "est_rows": t["est_rows"],
            "policy_count": len(policies),
            "policies": policies,
            "select_broad_or_conditional": [p["name"] for p in select_broad],
            "multiple_permissive_per_command": multiple_permissive,
            "has_restrictive_policies": len(restrictive) > 0,
            "restrictive_policy_names": [p["name"] for p in restrictive],
        }

    # 3. storage.objects table (in storage schema) — the central Supabase
    # Storage RLS surface
    storage_tables = q(cur, """
        select c.relname,
               c.relrowsecurity as rls_enabled,
               c.relforcerowsecurity as rls_forced,
               (select rolname from pg_roles where oid = c.relowner) as owner,
               c.reltuples::bigint as est_rows
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'storage'
        order by c.relname
    """)
    for t in storage_tables:
        tname = t["relname"]
        policies = q(cur, """
            select p.polname as name,
                   case p.polcmd
                      when '*' then 'ALL' when 'r' then 'SELECT' when 'a' then 'INSERT'
                      when 'w' then 'UPDATE' when 'd' then 'DELETE' else p.polcmd::text end as command,
                   p.polpermissive as permissive,
                   array(select rolname from pg_roles where oid = any(p.polroles)) as applies_to_named,
                   p.polroles = '{0}'::oid[] as applies_to_public,
                   pg_get_expr(p.polqual, p.polrelid) as using_expr,
                   pg_get_expr(p.polwithcheck, p.polrelid) as with_check_expr
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'storage' and c.relname = %s
            order by p.polname
        """, (tname,))
        for p in policies:
            p["using_class"] = classify_expr(p["using_expr"])
            p["with_check_class"] = classify_expr(p["with_check_expr"])
        out["storage_objects"][tname] = {
            "rls_enabled": t["rls_enabled"],
            "rls_forced": t["rls_forced"],
            "owner": t["owner"],
            "est_rows": t["est_rows"],
            "policy_count": len(policies),
            "policies": policies,
        }

    # 4. Summary
    all_tables = list(out["tables"].keys())
    rls_enabled = sum(1 for t in all_tables if out["tables"][t]["rls_enabled"])
    rls_forced = sum(1 for t in all_tables if out["tables"][t]["rls_forced"])
    rls_enabled_not_forced = [t for t in all_tables if out["tables"][t]["rls_enabled"] and not out["tables"][t]["rls_forced"]]
    rls_disabled = [t for t in all_tables if not out["tables"][t]["rls_enabled"]]
    broad_select_tables = [t for t in all_tables if out["tables"][t]["select_broad_or_conditional"]]
    multi_permissive_tables = [t for t in all_tables if out["tables"][t]["multiple_permissive_per_command"]]

    out["summary"] = {
        "public_table_count": len(all_tables),
        "rls_enabled_count": rls_enabled,
        "rls_forced_count": rls_forced,
        "rls_enabled_not_forced_count": len(rls_enabled_not_forced),
        "rls_enabled_not_forced_tables": rls_enabled_not_forced,
        "rls_disabled_count": len(rls_disabled),
        "rls_disabled_tables": rls_disabled,
        "tables_with_broad_or_conditional_select": broad_select_tables,
        "tables_with_multiple_permissive_per_command": multi_permissive_tables,
        "storage_objects_count": len(out["storage_objects"]),
    }

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print()
    print("=== RLS INVENTORY SUMMARY ===")
    print(f"public tables: {out['summary']['public_table_count']}")
    print(f"  RLS enabled: {out['summary']['rls_enabled_count']}")
    print(f"  RLS forced:  {out['summary']['rls_forced_count']}")
    print(f"  RLS enabled but NOT forced: {out['summary']['rls_enabled_not_forced_count']}")
    print(f"  RLS disabled: {out['summary']['rls_disabled_count']}")
    if rls_disabled:
        print(f"    RLS-disabled tables: {', '.join(rls_disabled[:20])}")
    print(f"  Tables with broad/conditional SELECT (no self-scoping): {len(broad_select_tables)}")
    if broad_select_tables:
        print(f"    {', '.join(broad_select_tables[:15])}")
    print(f"  Tables with multiple permissive policies per command: {len(multi_permissive_tables)}")
    if multi_permissive_tables:
        print(f"    {', '.join(multi_permissive_tables[:15])}")
    print(f"storage.objects tables: {out['summary']['storage_objects_count']}")
    for sname, s in out["storage_objects"].items():
        print(f"  {sname}: enabled={s['rls_enabled']} forced={s['rls_forced']} policies={s['policy_count']}")
    conn.close()


if __name__ == "__main__":
    main()
