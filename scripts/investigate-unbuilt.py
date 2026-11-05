"""
Cross-reference API routes, DB tables, RPCs against page source code
to find unbuilt/unconsumed features per role.
"""
import os, re, json
from pathlib import Path

PROJECT = "/home/z/my-project"
SRC = Path(PROJECT) / "src"

# ─── 1. Collect all API routes ───
api_routes = []
for route_file in SRC.rglob("route.ts"):
    rel = str(route_file.relative_to(SRC / "app"))
    # Convert filesystem path to URL path
    url_path = rel.replace("app/", "").replace("/route.ts", "").replace("[id]", "[id]").replace("[", "{").replace("]", "}")
    if not url_path.startswith("/"):
        url_path = "/" + url_path
    api_routes.append(url_path)

# ─── 2. Collect all page source files per role group ───
def get_pages_for_role_group(group_dir):
    """Get all .tsx files under a role group directory."""
    pages = []
    d = SRC / "app" / group_dir
    if not d.exists(): return pages
    for f in d.rglob("page.tsx"):
        pages.append(f)
    return pages

role_groups = {
    "student": "(student)",
    "landlord": "(landlord)",
    "agent": "(agent)",
    "manager": "(manager)",
    "finance_admin": "(admin)/admin/finance",
    "verification_officer": "(admin)/admin/verification",
}

# ─── 3. For each role group, find which API routes + tables + RPCs are referenced ───
all_source_files = list(SRC.rglob("*.tsx")) + list(SRC.rglob("*.ts"))

def search_code(pattern, files=None):
    """Search for a pattern in source files."""
    found = False
    for f in (files or all_source_files):
        try:
            content = f.read_text()
            if re.search(pattern, content):
                found = True
                break
        except: pass
    return found

# ─── 4. DB tables and which are queried by .from("table") ───
tables_queried = {}
for f in all_source_files:
    try:
        content = f.read_text()
        for m in re.finditer(r'\.from\(["\']([a-z_]+)["\']', content):
            table = m.group(1)
            if table not in tables_queried:
                tables_queried[table] = []
            tables_queried[table].append(str(f.relative_to(SRC)))
    except: pass

# ─── 5. RPCs and which are called via .rpc("name") ───
rpcs_called = {}
for f in all_source_files:
    try:
        content = f.read_text()
        for m in re.finditer(r'\.rpc\(["\']([a-z_]+)["\']', content):
            rpc = m.group(1)
            if rpc not in rpcs_called:
                rpcs_called[rpc] = []
            rpcs_called[rpc].append(str(f.relative_to(SRC)))
    except: pass

# ─── 6. Print results ───
print("=" * 70)
print("API ROUTES NOT REFERENCED IN ANY SOURCE FILE")
print("=" * 70)
# Check which API routes are never fetched/called
for route in sorted(api_routes):
    # Convert to a search pattern (handle dynamic segments)
    search = route.replace("{id}", "").replace("{", "").replace("}", "")
    search = search.rstrip("/")
    # Look for fetch("...route") or the route in API client calls
    pattern = re.escape(search[1:])  # remove leading /
    if not search_code(pattern):
        print(f"  UNUSED: {route}")

print()
print("=" * 70)
print("DB TABLES — WHERE QUERIED")
print("=" * 70)
all_tables = [
    "account_deletion_requests", "additional_charges", "agent_bank_accounts",
    "agent_commissions", "agent_profiles", "analytics_events", "audit_logs",
    "booking_modifications", "booking_status_history", "bookings",
    "chart_of_accounts", "consent_records", "conversations",
    "dispute_evidence", "dispute_transitions", "disputes", "dsar_requests",
    "floors", "fraud_signals", "inspection_records", "integration_health",
    "internal_notes", "journal_entries", "journal_lines", "knowledge_base_articles",
    "kyc_provider_responses", "kyc_verifications", "landlord_bank_accounts",
    "landlord_profiles", "ledger_entries", "login_alerts", "login_events",
    "maintenance_requests", "manager_permissions", "manager_profiles",
    "messages", "move_in_out_records", "neighbourhoods", "notification_preferences",
    "notifications", "payments", "payout_approvals", "payouts", "platform_settings",
    "platform_settings_changes", "profiles", "properties", "property_assignments",
    "property_facilities", "property_images", "property_rules", "push_subscriptions",
    "reconciliation_records", "referral_clicks", "referrals", "refund_components",
    "refunds", "rentable_units", "reviews", "saved_properties", "saved_searches",
    "sms_log", "student_profiles", "student_property_fees_paid", "support_tickets",
    "system_announcements", "testimonials", "ticket_attachments", "ticket_messages",
    "unit_facilities", "unit_images", "universities", "user_roles",
    "verification_cases", "verification_evidence",
]
never_queried = []
for t in sorted(all_tables):
    if t in tables_queried:
        files = set(tables_queried[t])
        print(f"  {t}: {len(files)} files")
    else:
        never_queried.append(t)
        print(f"  {t}: NEVER QUERIED")

print()
print(f"Tables NEVER queried directly: {len(never_quied)}")
for t in never_queried:
    print(f"  - {t}")

print()
print("=" * 70)
print("RPCs — WHERE CALLED")
print("=" * 70)
all_rpcs = [
    "apply_booking_modification", "approve_booking_modification", "approve_payout",
    "approve_setting_change", "cancel_account_deletion", "cancel_booking",
    "close_student_ticket", "confirm_booking", "confirm_payment", "create_booking",
    "create_commission_for_booking", "create_dispute", "create_notification",
    "create_refund", "create_student_ticket", "flag_reconciliation_discrepancy",
    "fulfill_dsar", "get_all_payouts_summary", "get_booking_pricing",
    "get_finance_dashboard_metrics", "get_payout_approval_status", "get_payout_details",
    "grant_consent", "mark_payout_transfer_failed", "mark_payout_transfer_succeeded",
    "mark_refund_completed_webhook", "platform_metrics", "post_journal_for_chargeback",
    "post_journal_for_payment", "post_journal_for_refund", "process_account_deletion",
    "process_chargeback", "process_expired_bookings", "record_audit",
    "reject_booking_modification", "reject_dsar", "reject_payout", "reject_setting_change",
    "release_expired_holds", "reply_to_ticket", "request_account_deletion",
    "request_booking_modification", "request_booking_renewal", "resolve_reconciliation",
    "reverse_commission", "reverse_journal_entry", "review_refund", "review_testimonial",
    "review_verification_case", "run_accounting_reconciliation", "run_reconciliation",
    "schedule_payout_after_confirm", "schedule_payout_for_payment", "set_user_active_status",
    "set_user_role", "start_dsar_processing", "submit_dsar", "submit_property_for_verification",
    "submit_setting_change", "transition_dispute", "try_booking_lock", "update_support_ticket",
    "verify_journal_balance", "withdraw_consent",
]
never_called = []
for r in sorted(all_rpcs):
    if r in rpcs_called:
        files = set(rpcs_called[r])
        print(f"  {r}: {len(files)} files")
    else:
        never_called.append(r)
        print(f"  {r}: NEVER CALLED")

print()
print(f"RPCs NEVER called from frontend: {len(never_called)}")
for r in never_called:
    print(f"  - {r}")
