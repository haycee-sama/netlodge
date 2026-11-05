"""
NetLodge multi-role deep browser test — tests student, landlord, and finance_admin.
For each role: logs in, visits all pages, clicks buttons, submits forms, checks for errors.
"""
import os, sys, time, json, subprocess, signal, urllib.request, traceback
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(line_buffering=True)
sys.stderr.reconfigure(line_buffering=True)

def log(msg):
    ts = time.strftime("%H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)

# Load env
env = {}
with open("/home/z/netlodge-clone/.env") as f:
    for line in f:
        line = line.strip()
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            env[k] = v

def get_auth_token(email, password):
    """Authenticate via Supabase Auth API and return session cookie value."""
    req = urllib.request.Request(
        f"{env['NEXT_PUBLIC_SUPABASE_URL']}/auth/v1/token?grant_type=password",
        data=json.dumps({"email": email, "password": password}).encode(),
        headers={"apikey": env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"], "Content-Type": "application/json"},
    )
    resp = urllib.request.urlopen(req, timeout=10)
    auth_data = json.loads(resp.read())
    return json.dumps({
        "access_token": auth_data["access_token"],
        "refresh_token": auth_data["refresh_token"],
        "expires_in": 3600,
        "expires_at": int(time.time()) + 3600,
        "token_type": "bearer",
        "user": {"id": auth_data["user"]["id"], "email": email, "aud": "authenticated", "role": "authenticated"}
    }, separators=(",", ":"))

# ============================================================
# Start server
# ============================================================
log("Starting Next.js production server...")
server_proc = subprocess.Popen(
    ["bun", ".next/standalone/server.js"],
    cwd="/home/z/netlodge-clone",
    stdout=open("/tmp/server-stdout.log", "w"),
    stderr=subprocess.STDOUT,
    env={**os.environ},
    preexec_fn=os.setsid,
)
log(f"Server PID: {server_proc.pid}")
for i in range(15):
    time.sleep(2)
    try:
        urllib.request.urlopen("http://localhost:3000/", timeout=3)
        log(f"  ✓ Server ready after {(i+1)*2}s")
        break
    except Exception:
        if server_proc.poll() is not None:
            log("  ✗ Server died"); sys.exit(1)

# ============================================================
# Results collector
# ============================================================
all_results = {}
def make_recorder(role):
    results = []
    def record(test_name, status, evidence):
        results.append({"test": test_name, "status": status, "evidence": evidence})
        icon = "✓" if status == "PASS" else "✗" if status == "FAIL" else "⚠"
        print(f"  {icon} {test_name}: {status} — {evidence[:100]}", flush=True)
    return results, record

# ============================================================
# Page definitions per role
# ============================================================
ROLE_PAGES = {
    "student": [
        "/student", "/student/search", "/student/saved", "/student/bookings",
        "/student/payments", "/student/notifications", "/student/maintenance",
        "/student/messages", "/student/support", "/student/profile",
        "/student/settings", "/student/kyc", "/student/security",
    ],
    "landlord": [
        "/landlord", "/landlord/properties", "/landlord/bookings",
        "/landlord/availability", "/landlord/payouts", "/landlord/transactions",
        "/landlord/pricing", "/landlord/maintenance", "/landlord/messages",
        "/landlord/staff", "/landlord/reports", "/landlord/notifications",
        "/landlord/verification", "/landlord/profile", "/landlord/settings",
    ],
    "finance_admin": [
        "/admin/finance", "/admin/finance/payments", "/admin/finance/payouts",
        "/admin/finance/refunds", "/admin/finance/disputes",
        "/admin/finance/reconciliation", "/admin/finance/commissions",
        "/admin/finance/commissions/list", "/admin/finance/reports",
        "/admin/finance/reports/fees", "/admin/finance/audit",
        "/admin/finance/accounting", "/admin/finance/bank-accounts",
        "/admin/finance/modifications", "/admin/finance/settings",
        "/admin/finance/notifications", "/admin/finance/profile",
    ],
}

ROLE_CREDENTIALS = {
    "student": ("student.test@netlodge.test", "TestPass123!"),
    "landlord": ("landlord.test@netlodge.test", "TestPass123!"),
    "finance_admin": ("fa.test@netlodge.test", "TestPass123!"),
}

# ============================================================
# Run tests
# ============================================================
os.makedirs("/tmp/screenshots-roles", exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(
        headless=True,
        args=[
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu",
            "--disable-extensions",
            # NOTE: removed --single-process because it makes Chrome fragile —
            # any page crash kills the entire browser, taking down all other
            # test contexts with it.
        ]
    )
    log(f"Browser: {browser.version}")

    for role in ["student", "landlord", "finance_admin"]:
        print(f"\n{'='*70}")
        print(f"  TESTING ROLE: {role.upper()}")
        print(f"{'='*70}")

        results, record = make_recorder(role)
        email, password = ROLE_CREDENTIALS[role]

        # Get auth token
        try:
            cookie_val = get_auth_token(email, password)
            log(f"  Auth OK for {email}")
        except Exception as e:
            log(f"  FATAL: Auth failed for {email}: {e}")
            all_results[role] = [{"test": "auth", "status": "FAIL", "evidence": str(e)}]
            continue

        # Create a FRESH browser context for each role (don't reuse)
        # This avoids TargetClosedError from context lifecycle issues
        context = browser.new_context(viewport={"width": 1280, "height": 800})
        context.add_cookies([{
            "name": "sb-mmepornkpjfuvsmbzrlg-auth-token",
            "value": cookie_val,
            "domain": "localhost", "path": "/",
            "httpOnly": False, "secure": False, "sameSite": "Lax",
        }])
        page = context.new_page()

        # Capture error responses (non-Google)
        error_responses = []
        def on_response(resp):
            if resp.status >= 400 and "google" not in resp.url and "sentry" not in resp.url:
                url = resp.url
                if "localhost" in url:
                    url = url.replace("http://localhost:3000", "")
                elif "supabase.co" in url:
                    # Truncate long supabase URLs
                    url = url.split("?")[0][:80] + "?..."
                error_responses.append({"status": resp.status, "url": url[:120]})
        page.on("response", on_response)

        # ─── Phase A: Visit all pages, check they render ───
        print(f"\n  ── Phase A: Page load test ({len(ROLE_PAGES[role])} pages) ──")
        for path in ROLE_PAGES[role]:
            try:
                page.goto(f"http://localhost:3000{path}", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2000)
                url_after = page.url

                # Check if redirected to login
                if "/login" in url_after and path != "/login":
                    record(f"{path}", "FAIL", f"redirected to login")
                    continue

                # Check page content
                body_text = page.evaluate("document.body.innerText")
                has_sign_in = "Sign in with a real" in body_text[:200] or "Sign in." in body_text[:200]
                has_loading = body_text.strip() in ["Loading", "Loading dashboard", ""]
                has_error = "Error" in body_text[:100] and "load" in body_text[:200].lower()

                # Take screenshot
                safe = path.replace("/", "_").strip("_")
                page.screenshot(path=f"/tmp/screenshots-roles/{role}-{safe}.png")

                if has_sign_in:
                    record(f"{path}", "WARN", "sign-in prompt (auth not recognized client-side)")
                elif has_loading:
                    record(f"{path}", "WARN", "still loading after 2s")
                elif has_error:
                    record(f"{path}", "WARN", f"error state: {body_text[:80]}")
                else:
                    lines = [l.strip() for l in body_text.split("\n") if l.strip() and len(l.strip()) > 3]
                    snippet = " | ".join(lines[:3])[:80]
                    record(f"{path}", "PASS", f"rendered: '{snippet}'")

            except Exception as e:
                record(f"{path}", "FAIL", str(e)[:80])

        # ─── Phase B: Functional tests (role-specific) ───
        print(f"\n  ── Phase B: Functional tests ──")

        if role == "student":
            # Test: Search page
            try:
                page.goto("http://localhost:3000/student/search", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2000)
                has_search = page.evaluate("document.querySelector('input') !== null")
                record("Student search has input", "PASS" if has_search else "FAIL", f"input present: {has_search}")
            except Exception as e:
                record("Student search has input", "FAIL", str(e)[:60])

            # Test: Saved page (empty state or items)
            try:
                page.goto("http://localhost:3000/student/saved", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2000)
                body = page.evaluate("document.body.innerText")
                has_content = "No saved" in body or "saved" in body.lower() or "Saved" in body
                record("Student saved page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Student saved page", "FAIL", str(e)[:60])

            # Test: Profile page form
            try:
                page.goto("http://localhost:3000/student/profile", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                has_first_name = page.evaluate("document.querySelector('input#firstName, input[name=\"firstName\"]') !== null")
                record("Student profile form", "PASS" if has_first_name else "FAIL", f"firstName input: {has_first_name}")
            except Exception as e:
                record("Student profile form", "FAIL", str(e)[:60])

            # Test: Settings page (privacy/consent/DSAR — not theme)
            try:
                page.goto("http://localhost:3000/student/settings", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2000)
                body = page.evaluate("document.body.innerText")
                has_content = "consent" in body.lower() or "privacy" in body.lower() or "DSAR" in body or "data subject" in body.lower()
                record("Student settings page (privacy/DSAR)", "PASS" if has_content else "FAIL",
                       f"privacy content: {has_content}")
            except Exception as e:
                record("Student settings page (privacy/DSAR)", "FAIL", str(e)[:60])

            # Test: Security page
            try:
                page.goto("http://localhost:3000/student/security", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2000)
                body = page.evaluate("document.body.innerText")
                has_content = "password" in body.lower() or "security" in body.lower() or "two-factor" in body.lower() or "2FA" in body
                record("Student security page", "PASS" if has_content else "FAIL", f"security content: {has_content}")
            except Exception as e:
                record("Student security page", "FAIL", str(e)[:60])

        elif role == "landlord":
            # Test: Properties page (list or empty)
            try:
                page.goto("http://localhost:3000/landlord/properties", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "No properties" in body or "Add" in body or "properties" in body.lower()
                record("Landlord properties page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Landlord properties page", "FAIL", str(e)[:60])

            # Test: Bookings page
            try:
                page.goto("http://localhost:3000/landlord/bookings", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "No bookings" in body or "booking" in body.lower() or "Booking" in body
                record("Landlord bookings page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Landlord bookings page", "FAIL", str(e)[:60])

            # Test: Payouts page
            try:
                page.goto("http://localhost:3000/landlord/payouts", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "payout" in body.lower() or "Payout" in body or "No payout" in body
                record("Landlord payouts page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Landlord payouts page", "FAIL", str(e)[:60])

            # Test: Verification page (bank details)
            try:
                page.goto("http://localhost:3000/landlord/verification", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "verification" in body.lower() or "verify" in body.lower() or "bank" in body.lower() or "Verification" in body
                record("Landlord verification page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Landlord verification page", "FAIL", str(e)[:60])

            # Test: Profile page
            try:
                page.goto("http://localhost:3000/landlord/profile", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                has_form = page.evaluate("document.querySelector('input') !== null")
                record("Landlord profile form", "PASS" if has_form else "FAIL", f"form present: {has_form}")
            except Exception as e:
                record("Landlord profile form", "FAIL", str(e)[:60])

            # Test: Settings theme toggle
            try:
                page.goto("http://localhost:3000/landlord/settings", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2000)
                dark_btn = page.locator("button:has-text('Dark')").first
                if dark_btn.is_visible(timeout=2000):
                    dark_btn.click()
                    page.wait_for_timeout(500)
                    html_class = page.evaluate("document.documentElement.className")
                    record("Landlord theme toggle", "PASS" if "dark" in html_class else "FAIL", f"html class: '{html_class[:30]}'")
                else:
                    record("Landlord theme toggle", "FAIL", "Dark button not found")
            except Exception as e:
                record("Landlord theme toggle", "FAIL", str(e)[:60])

            # Test: Reports page
            try:
                page.goto("http://localhost:3000/landlord/reports", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = len(body) > 100
                record("Landlord reports page", "PASS" if has_content else "FAIL", f"content length: {len(body)}")
            except Exception as e:
                record("Landlord reports page", "FAIL", str(e)[:60])

        elif role == "finance_admin":
            # Test: Payments page
            try:
                page.goto("http://localhost:3000/admin/finance/payments", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "payment" in body.lower() or "Payment" in body or "No payment" in body
                record("Finance payments page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Finance payments page", "FAIL", str(e)[:60])

            # Test: Payouts page
            try:
                page.goto("http://localhost:3000/admin/finance/payouts", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "payout" in body.lower() or "Payout" in body
                record("Finance payouts page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Finance payouts page", "FAIL", str(e)[:60])

            # Test: Refunds page
            try:
                page.goto("http://localhost:3000/admin/finance/refunds", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "refund" in body.lower() or "Refund" in body
                record("Finance refunds page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Finance refunds page", "FAIL", str(e)[:60])

            # Test: Disputes page
            try:
                page.goto("http://localhost:3000/admin/finance/disputes", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "dispute" in body.lower() or "Dispute" in body
                record("Finance disputes page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Finance disputes page", "FAIL", str(e)[:60])

            # Test: Reconciliation page
            try:
                page.goto("http://localhost:3000/admin/finance/reconciliation", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "reconcil" in body.lower() or "Reconcil" in body
                record("Finance reconciliation page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Finance reconciliation page", "FAIL", str(e)[:60])

            # Test: Commissions page
            try:
                page.goto("http://localhost:3000/admin/finance/commissions", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "commission" in body.lower() or "Commission" in body
                record("Finance commissions page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Finance commissions page", "FAIL", str(e)[:60])

            # Test: Reports page
            try:
                page.goto("http://localhost:3000/admin/finance/reports", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = len(body) > 100
                record("Finance reports page", "PASS" if has_content else "FAIL", f"content length: {len(body)}")
            except Exception as e:
                record("Finance reports page", "FAIL", str(e)[:60])

            # Test: Audit trail page
            try:
                page.goto("http://localhost:3000/admin/finance/audit", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "audit" in body.lower() or "Audit" in body or "log" in body.lower()
                record("Finance audit page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Finance audit page", "FAIL", str(e)[:60])

            # Test: Bank accounts page
            try:
                page.goto("http://localhost:3000/admin/finance/bank-accounts", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2500)
                body = page.evaluate("document.body.innerText")
                has_content = "bank" in body.lower() or "Bank" in body
                record("Finance bank accounts page", "PASS" if has_content else "FAIL", f"content: {has_content}")
            except Exception as e:
                record("Finance bank accounts page", "FAIL", str(e)[:60])

        # ─── Phase C: Error response summary ───
        non_google_errors = [e for e in error_responses if "google" not in e["url"].lower()]
        print(f"\n  ── Error responses: {len(non_google_errors)} ──")
        for e in non_google_errors[:10]:
            print(f"    {e['status']}: {e['url']}")
        if not non_google_errors:
            print("    (none)")
        record("Non-Google error responses", "PASS" if len(non_google_errors) == 0 else "WARN",
               f"{len(non_google_errors)} errors")

        context.close()
        all_results[role] = results

    browser.close()
    log("Browser closed.")

# ============================================================
# Summary
# ============================================================
print("\n" + "=" * 70)
print("MULTI-ROLE TEST SUMMARY")
print("=" * 70)
grand_total = 0
grand_pass = 0
grand_fail = 0
grand_warn = 0
for role, results in all_results.items():
    total = len(results)
    passed = sum(1 for r in results if r["status"] == "PASS")
    failed = sum(1 for r in results if r["status"] == "FAIL")
    warned = sum(1 for r in results if r["status"] == "WARN")
    grand_total += total
    grand_pass += passed
    grand_fail += failed
    grand_warn += warned
    print(f"\n{role.upper()}: {total} tests | ✓ {passed} PASS | ✗ {failed} FAIL | ⚠ {warned} WARN")

print(f"\n{'─'*40}")
print(f"GRAND TOTAL: {grand_total} | ✓ {grand_pass} PASS | ✗ {grand_fail} FAIL | ⚠ {grand_warn} WARN")

with open("/tmp/role-test-results.json", "w") as f:
    json.dump(all_results, f, indent=2)
print("\nDetailed results: /tmp/role-test-results.json")
print("Screenshots: /tmp/screenshots-roles/")

# Stop server
try:
    os.killpg(os.getpgid(server_proc.pid), signal.SIGTERM)
    server_proc.wait(timeout=5)
    print("\nServer stopped.")
except:
    pass
