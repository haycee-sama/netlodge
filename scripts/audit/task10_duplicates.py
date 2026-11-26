#!/usr/bin/env python3
"""Phase 1 Audit — Task 10: Duplicate & Redundant Structure Detection.

Targeted queries to detect:
  - Tables with overlapping names (e.g., audit_logs vs *_audit)
  - Multiple "history" tables (booking_status_history, ticket_status_history,
    risk_status_history, user_status_history)
  - Multiple "report" tables (message_reports, review_reports, risk_flags?)
  - Permission storage duplication (permissions + role_permissions + user_permissions)
  - Profile fragmentation (profiles + student_profiles + landlord_profiles + agent_profiles)
  - Tables that store the same column name with possibly conflicting types
  - Tables with identical column sets
  - Payment-related tables (payment_attempts, payment_methods, booking_financial_allocations)
  - Notification-related (notifications, notification_outbox, notification_templates, notification_preferences)
  - Verification-related (verification_cases, verification_decisions, verification_documents)

Output: /home/z/my-project/download/audit_evidence/task10_duplicates.json
"""
import sys, os, json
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
    out = {"ident": ident, "findings": {}}

    # 1. Group tables by semantic prefix (suspected domain overlap)
    out["findings"]["table_groups"] = q(cur, """
        select
          case
            when relname like 'booking%' then 'booking'
            when relname like 'payment%' or relname like 'payout%' then 'payment'
            when relname like 'notification%' then 'notification'
            when relname like 'verification%' then 'verification'
            when relname like 'audit%' then 'audit'
            when relname like 'risk%' then 'risk'
            when relname like 'ticket%' then 'ticket'
            when relname like 'review%' then 'review'
            when relname like 'message%' then 'message'
            when relname like 'conversation%' then 'conversation'
            when relname like 'property%' then 'property'
            when relname like 'unit%' then 'unit'
            when relname like 'profile%' then 'profile'
            when relname like 'referral%' then 'referral'
            when relname like 'platform_config%' then 'platform_config'
            when relname like 'user%' or relname = 'roles' or relname = 'permissions'
              or relname like 'role_%' then 'identity_rbac'
            when relname like '%history%' then 'history'
            when relname like '%report%' then 'report'
            when relname like '%log%' then 'log'
            when relname like '%attachment%' then 'attachment'
            when relname like '%image%' then 'image'
            when relname like '%document%' then 'document'
            when relname like '%decision%' then 'decision'
            else 'misc'
          end as domain,
          array_agg(relname order by relname) as tables,
          count(*) as n
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'public'
        group by 1
        order by n desc, domain
    """)

    # 2. Tables with identical column-name sets (genuine duplicates)
    out["findings"]["identical_column_sets"] = q(cur, """
        with cols as (
          select c.relname, array_agg(a.attname order by a.attname) as col_set
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = c.oid
          where c.relkind = 'r' and n.nspname = 'public' and a.attnum > 0 and not a.attisdropped
          group by c.relname
        )
        select col_set, array_agg(relname order by relname) as tables, count(*) as n
        from cols
        group by col_set
        having count(*) > 1
        order by n desc
    """)

    # 3. Tables that share many columns (overlapping responsibilities)
    out["findings"]["column_overlap_pairs"] = q(cur, """
        with cols as (
          select c.relname, a.attname
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = c.oid
          where c.relkind = 'r' and n.nspname = 'public' and a.attnum > 0 and not a.attisdropped
        ),
        pairs as (
          select a.relname as t1, b.relname as t2,
                 count(*) as shared_cols
          from cols a
          join cols b on a.attname = b.attname and a.relname < b.relname
          group by a.relname, b.relname
        ),
        sizes as (
          select relname, count(*) as total_cols
          from cols
          group by relname
        )
        select p.t1, p.t2, p.shared_cols,
               s1.total_cols as t1_cols, s2.total_cols as t2_cols,
               round(p.shared_cols::numeric / greatest(s1.total_cols, s2.total_cols) * 100, 1) as overlap_pct
        from pairs p
        join sizes s1 on s1.relname = p.t1
        join sizes s2 on s2.relname = p.t2
        where p.shared_cols >= 4
          and p.t1 not like '%_%_idx' and p.t2 not like '%_%_idx'
        order by overlap_pct desc, p.shared_cols desc
        limit 40
    """)

    # 4. Permission storage: count rows in each permissions-related table
    out["findings"]["permission_storage"] = q(cur, """
        select 'permissions' as table_name,
               (select count(*) from public.permissions) as total_rows,
               (select count(distinct code) from public.permissions) as distinct_codes
        union all
        select 'role_permissions',
               (select count(*) from public.role_permissions), null
        union all
        select 'user_permissions',
               (select count(*) from public.user_permissions), null
        union all
        select 'roles',
               (select count(*) from public.roles),
               (select count(distinct name) from public.roles)
    """)

    # 5. Profile fragmentation analysis
    out["findings"]["profile_tables"] = q(cur, """
        select relname, (select count(*) from public.profiles) as base_profiles,
               (select count(*) from pg_attribute where attrelid = c.oid and attnum > 0 and not attisdropped) as cols
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'public'
          and relname in ('profiles','student_profiles','landlord_profiles','agent_profiles')
        order by relname
    """)

    # 6. Column with same name across tables — possibly conflicting types
    out["findings"]["same_column_different_types"] = q(cur, """
        with coltypes as (
          select a.attname,
                 c.relname,
                 pg_catalog.format_type(a.atttypid, a.atttypmod) as type_name,
                 a.attnotnull as not_null
          from pg_attribute a
          join pg_class c on c.oid = a.attrelid
          join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind = 'r'
            and a.attnum > 0 and not a.attisdropped
            and a.attname in ('user_id','student_id','property_id','booking_id','amount','amount_kobo','status','created_at','updated_at')
        )
        select attname,
               array_agg(distinct type_name order by type_name) as distinct_types,
               array_agg(relname || ':' || type_name order by relname) as usage
        from coltypes
        group by attname
        having count(distinct type_name) > 1
        order by attname
    """)

    # 7. Audit log vs status history redundancy
    out["findings"]["history_vs_audit"] = q(cur, """
        select c.relname, count(*) as cols
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a on a.attrelid = c.oid
        where c.relkind='r' and n.nspname='public'
          and (c.relname like '%_status_history' or c.relname = 'audit_logs')
          and a.attnum > 0 and not a.attisdropped
        group by c.relname
        order by c.relname
    """)

    # 8. Tables with zero rows (possibly abandoned)
    out["findings"]["empty_tables"] = q(cur, """
        select c.relname, c.reltuples::bigint as row_estimate
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind='r' and n.nspname='public'
          and c.reltuples <= 0
        order by c.relname
    """)

    # 9. Snapshot/duplicate-looking tables
    out["findings"]["snapshot_like_tables"] = q(cur, """
        select relname
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind='r' and n.nspname='public'
          and (relname like '%snapshot%' or relname like '%backup%' or relname like '%archive%'
               or relname like '%_old%' or relname like '%_v2%' or relname like '%temp%')
        order by relname
    """)

    with open("/home/z/my-project/download/audit_evidence/task10_duplicates.json", 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print("Wrote task10_duplicates.json")
    for k, v in out["findings"].items():
        n = len(v) if isinstance(v, list) else 'n/a'
        print(f"  {k}: {n}")
    conn.close()


if __name__ == "__main__":
    main()
