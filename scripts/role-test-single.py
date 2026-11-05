"""Run a single role test — much faster than all 3 at once."""
import os, sys, time, json, subprocess, signal, urllib.request
from playwright.sync_api import sync_playwright

ROLE = sys.argv[1]  # student | landlord | finance_admin

env = {}
with open("/home/z/my-project/.env") as f:
    for line in f:
        line = line.strip()
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1); env[k] = v

def get_auth_cookie(email, password):
    req = urllib.request.Request(
        f"{env['NEXT_PUBLIC_SUPABASE_URL']}/auth/v1/token?grant_type=password",
        data=json.dumps({"email": email, "password": password}).encode(),
        headers={"apikey": env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"], "Content-Type": "application/json"})
    auth = json.loads(urllib.request.urlopen(req, timeout=10).read())
    return json.dumps({
        "access_token": auth["access_token"], "refresh_token": auth["refresh_token"],
        "expires_in": 3600, "expires_at": int(time.time())+3600, "token_type": "bearer",
        "user": {"id": auth["user"]["id"], "email": email, "aud": "authenticated", "role": "authenticated"}
    }, separators=(",", ":"))

CREDS = {
    "student": ("student.test@netlodge.test", "TestPass123!"),
    "landlord": ("landlord.test@netlodge.test", "TestPass123!"),
    "finance_admin": ("fa.test@netlodge.test", "TestPass123!"),
    "manager": ("manager.test@netlodge.test", "TestPass123!"),
    "verification_officer": ("vo.test@netlodge.test", "TestPass123!"),
    "super_admin": ("sa.test@netlodge.test", "TestPass123!"),
    "support_staff": ("ss.test@netlodge.test", "TestPass123!"),
}
PAGES = {
    "student": ["/student", "/student/search", "/student/saved", "/student/bookings",
        "/student/payments", "/student/notifications", "/student/maintenance",
        "/student/messages", "/student/support", "/student/profile",
        "/student/settings", "/student/kyc", "/student/security"],
    "landlord": ["/landlord", "/landlord/properties", "/landlord/bookings",
        "/landlord/availability", "/landlord/payouts", "/landlord/transactions",
        "/landlord/pricing", "/landlord/maintenance", "/landlord/messages",
        "/landlord/staff", "/landlord/reports", "/landlord/notifications",
        "/landlord/verification", "/landlord/profile", "/landlord/settings"],
    "finance_admin": ["/admin/finance", "/admin/finance/payments", "/admin/finance/payouts",
        "/admin/finance/refunds", "/admin/finance/disputes",
        "/admin/finance/reconciliation", "/admin/finance/commissions",
        "/admin/finance/commissions/list", "/admin/finance/reports",
        "/admin/finance/reports/fees", "/admin/finance/audit",
        "/admin/finance/accounting", "/admin/finance/bank-accounts",
        "/admin/finance/modifications", "/admin/finance/settings",
        "/admin/finance/notifications", "/admin/finance/profile"],
    "manager": ["/manager", "/manager/properties", "/manager/rooms",
        "/manager/bookings", "/manager/availability", "/manager/inspections",
        "/manager/notifications", "/manager/profile", "/manager/settings"],
    "verification_officer": ["/admin/verification", "/admin/verification/queue",
        "/admin/verification/students", "/admin/verification/landlords",
        "/admin/verification/properties", "/admin/verification/rooms",
        "/admin/verification/escalations", "/admin/verification/history",
        "/admin/verification/notifications", "/admin/verification/profile",
        "/admin/verification/settings"],
    "super_admin": ["/admin", "/admin/users", "/admin/roles", "/admin/staff",
        "/admin/verification", "/admin/verification/queue",
        "/admin/support", "/admin/support/tickets",
        "/admin/finance", "/admin/finance/payments",
        "/admin/universities", "/admin/properties", "/admin/rooms", "/admin/bookings",
        "/admin/reports", "/admin/reports/funnel", "/admin/reports/landlords",
        "/admin/security", "/admin/security/fraud",
        "/admin/security/login-events", "/admin/security/login-alerts",
        "/admin/integrations", "/admin/system-health",
        "/admin/facilities", "/admin/testimonials",
        "/admin/announcements", "/admin/sms-log",
        "/admin/dsar", "/admin/settings", "/admin/profile",
        "/admin/permissions", "/admin/notifications"],
    "support_staff": ["/admin/support", "/admin/support/tickets",
        "/admin/support/conversations", "/admin/support/customers",
        "/admin/support/escalations", "/admin/support/knowledge-base",
        "/admin/support/reports", "/admin/support/notifications",
        "/admin/support/profile", "/admin/support/settings"],
}

results = []
def record(name, status, evidence):
    results.append({"test": name, "status": status, "evidence": evidence})
    icon = "✓" if status == "PASS" else "✗" if status == "FAIL" else "⚠"
    print(f"  {icon} {name}: {status} — {evidence[:100]}", flush=True)

# Start server (check if already running)
try:
    urllib.request.urlopen("http://localhost:3000/", timeout=2)
    server_proc = None
    print("Server already running")
except:
    print("Starting server...")
    server_proc = subprocess.Popen(["bun", ".next/standalone/server.js"],
        cwd="/home/z/my-project",
        stdout=open("/tmp/server.log","w"), stderr=subprocess.STDOUT,
        env={**os.environ}, preexec_fn=os.setsid)
    for i in range(15):
        time.sleep(2)
        try: urllib.request.urlopen("http://localhost:3000/", timeout=3); break
        except: pass

email, password = CREDS[ROLE]
cookie = get_auth_cookie(email, password)
print(f"Auth OK for {email}")

os.makedirs(f"/tmp/screenshots-{ROLE}", exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"])
    context = browser.new_context(viewport={"width": 1280, "height": 800})
    context.add_cookies([{"name": "sb-mmepornkpjfuvsmbzrlg-auth-token", "value": cookie,
        "domain": "localhost", "path": "/", "httpOnly": False, "secure": False, "sameSite": "Lax"}])
    page = context.new_page()

    error_responses = []
    def on_response(resp):
        if resp.status >= 400 and "google" not in resp.url and "sentry" not in resp.url:
            url = resp.url
            if "localhost" in url: url = url.replace("http://localhost:3000", "")
            elif "supabase.co" in url: url = url.split("?")[0][:80] + "?..."
            error_responses.append({"status": resp.status, "url": url[:120]})
    page.on("response", on_response)

    print(f"\n── Phase A: Page loads ({len(PAGES[ROLE])} pages) ──")
    for path in PAGES[ROLE]:
        try:
            page.goto(f"http://localhost:3000{path}", wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(1500)
            url_after = page.url
            # Check for actual login redirect (exact path, not substring —
            # /admin/security/login-events contains "/login" but is NOT a redirect)
            from urllib.parse import urlparse
            parsed_url = urlparse(url_after)
            is_login_redirect = parsed_url.path == "/login" or parsed_url.path.startswith("/login?")
            if is_login_redirect:
                record(path, "FAIL", "redirected to login"); continue
            body = page.evaluate("document.body.innerText")
            has_sign_in = "Sign in with a real" in body[:200] or "Sign in." in body[:200]
            has_loading = body.strip() in ["Loading", "Loading dashboard", ""]
            safe = path.replace("/", "_").strip("_")
            page.screenshot(path=f"/tmp/screenshots-{ROLE}/{safe}.png")
            if has_sign_in: record(path, "WARN", "sign-in prompt")
            elif has_loading: record(path, "WARN", "still loading")
            else:
                lines = [l.strip() for l in body.split("\n") if l.strip() and len(l.strip()) > 3]
                record(path, "PASS", " | ".join(lines[:3])[:80])
        except Exception as e:
            record(path, "FAIL", str(e)[:80])

    print(f"\n── Phase B: Functional tests ──")
    # Theme toggle test (for landlord which has one)
    if ROLE == "landlord":
        try:
            page.goto("http://localhost:3000/landlord/settings", wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(2000)
            dark_btn = page.locator("button:has-text('Dark')").first
            if dark_btn.is_visible(timeout=2000):
                dark_btn.click(); page.wait_for_timeout(500)
                html_class = page.evaluate("document.documentElement.className")
                record("Theme toggle", "PASS" if "dark" in html_class else "FAIL", f"class: '{html_class[:30]}'")
            else: record("Theme toggle", "FAIL", "Dark button not found")
        except Exception as e: record("Theme toggle", "FAIL", str(e)[:60])

    # Profile form test
    if ROLE in ["student", "landlord"]:
        try:
            page.goto(f"http://localhost:3000/{'student' if ROLE=='student' else 'landlord'}/profile", wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(2000)
            has_input = page.evaluate("document.querySelector('input') !== null")
            record("Profile form", "PASS" if has_input else "FAIL", f"input present: {has_input}")
        except Exception as e: record("Profile form", "FAIL", str(e)[:60])

    # Finance-specific: check payments/payouts content
    if ROLE == "finance_admin":
        for check_path, check_text in [
            ("/admin/finance/payments", "payment"),
            ("/admin/finance/payouts", "payout"),
            ("/admin/finance/refunds", "refund"),
            ("/admin/finance/disputes", "dispute"),
            ("/admin/finance/audit", "audit"),
        ]:
            try:
                page.goto(f"http://localhost:3000{check_path}", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(2000)
                body = page.evaluate("document.body.innerText").lower()
                record(f"Finance {check_text} content", "PASS" if check_text in body else "FAIL", f"'{check_text}' in body: {check_text in body}")
            except Exception as e: record(f"Finance {check_text} content", "FAIL", str(e)[:60])

    # Error responses
    non_google = [e for e in error_responses if "google" not in e["url"].lower()]
    print(f"\n── Error responses: {len(non_google)} ──")
    for e in non_google[:8]:
        print(f"    {e['status']}: {e['url']}")
    if not non_google: print("    (none)")
    record("Non-Google errors", "PASS" if not non_google else "WARN", f"{len(non_google)} errors")

    browser.close()

# Summary
total = len(results)
passed = sum(1 for r in results if r["status"] == "PASS")
failed = sum(1 for r in results if r["status"] == "FAIL")
warned = sum(1 for r in results if r["status"] == "WARN")
print(f"\n{'='*50}")
print(f"{ROLE.upper()}: {total} tests | ✓ {passed} PASS | ✗ {failed} FAIL | ⚠ {warned} WARN")
print(f"{'='*50}")

with open(f"/tmp/{ROLE}-results.json", "w") as f:
    json.dump(results, f, indent=2)
print(f"Results: /tmp/{ROLE}-results.json")
