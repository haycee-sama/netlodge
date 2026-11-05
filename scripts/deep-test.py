"""
NetLodge deep functional test — clicks buttons, submits forms, tests interactions.
Extends the basic page-load test with actual UI manipulation.
"""
import os, sys, time, json, subprocess, signal, urllib.request, traceback
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(line_buffering=True)
sys.stderr.reconfigure(line_buffering=True)

def log(msg):
    ts = time.strftime("%H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)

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
        req = urllib.request.Request("http://localhost:3000/", method="HEAD")
        urllib.request.urlopen(req, timeout=3)
        log(f"  ✓ Server ready after {(i+1)*2}s")
        break
    except Exception:
        if server_proc.poll() is not None:
            log(f"  ✗ Server died"); sys.exit(1)

# ============================================================
# Get auth token
# ============================================================
env = {}
with open("/home/z/netlodge-clone/.env") as f:
    for line in f:
        line = line.strip()
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            env[k] = v

req = urllib.request.Request(
    f"{env['NEXT_PUBLIC_SUPABASE_URL']}/auth/v1/token?grant_type=password",
    data=json.dumps({"email": "agent.test@netlodge.test", "password": "TestPass123!"}).encode(),
    headers={"apikey": env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"], "Content-Type": "application/json"},
)
auth_data = json.loads(urllib.request.urlopen(req, timeout=10).read())
SESSION_COOKIE = json.dumps({
    "access_token": auth_data["access_token"],
    "refresh_token": auth_data["refresh_token"],
    "expires_in": 3600,
    "expires_at": int(time.time()) + 3600,
    "token_type": "bearer",
    "user": {"id": auth_data["user"]["id"], "email": "agent.test@netlodge.test", "aud": "authenticated", "role": "authenticated"}
}, separators=(",", ":"))
log(f"  ✓ Auth OK for {auth_data['user']['email']}")

# ============================================================
# Results
# ============================================================
results = []
def record(test_name, status, evidence):
    results.append({"test": test_name, "status": status, "evidence": evidence})
    icon = "✓" if status == "PASS" else "✗" if status == "FAIL" else "⚠"
    print(f"  {icon} {test_name}: {status} — {evidence[:120]}", flush=True)

os.makedirs("/tmp/screenshots-deep", exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(
        headless=True,
        args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--single-process"]
    )
    log(f"Browser: {browser.version}")

    context = browser.new_context(viewport={"width": 1280, "height": 800})
    context.add_cookies([{
        "name": "sb-mmepornkpjfuvsmbzrlg-auth-token",
        "value": SESSION_COOKIE,
        "domain": "localhost", "path": "/",
        "httpOnly": False, "secure": False, "sameSite": "Lax",
    }])
    page = context.new_page()
    console_errors = []
    page.on("console", lambda msg: console_errors.append(f"{msg.type}: {msg.text[:100]}") if msg.type == "error" and "google" not in msg.text.lower() else None)

    # ─── TEST 1: Dashboard quick-link cards are clickable ───
    print("\n─── Test 1: Dashboard quick-link cards ───")
    try:
        page.goto("http://localhost:3000/agent", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2000)
        # Find the "My properties" quick-link card
        my_props_link = page.locator("a:has-text('My properties')").first
        if my_props_link.is_visible():
            my_props_link.click()
            page.wait_for_timeout(2000)
            url_after = page.url
            record("Dashboard 'My properties' card click", "PASS" if "/agent/properties" in url_after else "FAIL",
                   f"navigated to {url_after.replace('http://localhost:3000', '')}")
        else:
            record("Dashboard 'My properties' card click", "FAIL", "card not found")
    except Exception as e:
        record("Dashboard 'My properties' card click", "FAIL", str(e)[:80])

    # ─── TEST 2: Notifications quick-link ───
    try:
        page.goto("http://localhost:3000/agent", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2000)
        notif_link = page.locator("a:has-text('Notifications')").first
        if notif_link.is_visible():
            notif_link.click()
            page.wait_for_timeout(2000)
            url_after = page.url
            record("Dashboard 'Notifications' card click", "PASS" if "/agent/notifications" in url_after else "FAIL",
                   f"navigated to {url_after.replace('http://localhost:3000', '')}")
        else:
            record("Dashboard 'Notifications' card click", "FAIL", "card not found")
    except Exception as e:
        record("Dashboard 'Notifications' card click", "FAIL", str(e)[:80])

    # ─── TEST 3: Sidebar nav links work ───
    print("\n─── Test 3: Sidebar navigation ───")
    nav_targets = [
        ("Assignments", "/agent/assignments"),
        ("Properties", "/agent/properties"),
        ("Enquiries", "/agent/enquiries"),
        ("Referrals", "/agent/referrals"),
        ("Commissions", "/agent/commissions"),
        ("Bank details", "/agent/bank-details"),
        ("Profile", "/agent/profile"),
        ("Settings", "/agent/settings"),
        ("Dashboard", "/agent"),
    ]
    for label, expected_path in nav_targets:
        try:
            # Find the nav link in the sidebar
            link = page.locator(f"nav a:has-text('{label}')").first
            if not link.is_visible(timeout=3000):
                record(f"Nav to {label}", "FAIL", "link not visible")
                continue
            link.click()
            page.wait_for_timeout(1500)
            url_after = page.url
            ok = expected_path in url_after
            record(f"Nav to {label}", "PASS" if ok else "FAIL",
                   f"navigated to {url_after.replace('http://localhost:3000', '')}")
        except Exception as e:
            record(f"Nav to {label}", "FAIL", str(e)[:80])

    # ─── TEST 4: Profile form save ───
    print("\n─── Test 4: Profile form save ───")
    try:
        page.goto("http://localhost:3000/agent/profile", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        # Check the agency_name field is present and fillable
        agency_input = page.locator("input#agencyName")
        if agency_input.is_visible():
            current = agency_input.input_value()
            new_val = f"Test Agency {int(time.time()) % 1000}"
            agency_input.fill(new_val)
            # Click save
            save_btn = page.locator("button:has-text('Save profile')")
            save_btn.click()
            page.wait_for_timeout(2000)
            # Check for success toast
            toast = page.locator("[data-sonner-toast]:has-text('Profile saved')")
            toast_visible = toast.is_visible(timeout=3000) if toast.count() > 0 else False
            record("Profile form save (agency_name)", "PASS" if toast_visible else "WARN",
                   f"set agency_name to '{new_val}', toast shown: {toast_visible}")
            # Take screenshot
            page.screenshot(path="/tmp/screenshots-deep/profile-after-save.png")
        else:
            record("Profile form save (agency_name)", "FAIL", "agencyName input not found")
    except Exception as e:
        record("Profile form save (agency_name)", "FAIL", str(e)[:80])

    # ─── TEST 5: Referral copy button ───
    print("\n─── Test 5: Referral copy button ───")
    try:
        page.goto("http://localhost:3000/agent/referrals", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        copy_btn = page.locator("button:has-text('Copy')").first
        if copy_btn.is_visible():
            copy_btn.click()
            page.wait_for_timeout(1000)
            # Check for "Copied" toast or button text change
            copied_btn = page.locator("button:has-text('Copied')").first
            ok = copied_btn.is_visible(timeout=2000) if copied_btn.count() > 0 else False
            record("Referral copy button", "PASS" if ok else "WARN",
                   f"copy clicked, 'Copied' shown: {ok}")
        else:
            record("Referral copy button", "FAIL", "Copy button not found")
    except Exception as e:
        record("Referral copy button", "FAIL", str(e)[:80])

    # ─── TEST 6: Settings theme toggle ───
    print("\n─── Test 6: Settings theme toggle ───")
    try:
        page.goto("http://localhost:3000/agent/settings", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2000)
        # Click "Dark" theme button
        dark_btn = page.locator("button:has-text('Dark')").first
        if dark_btn.is_visible():
            dark_btn.click()
            page.wait_for_timeout(500)
            # Check if html class changed to 'dark'
            html_class = page.evaluate("document.documentElement.className")
            record("Theme toggle to Dark", "PASS" if "dark" in html_class else "WARN",
                   f"html class: '{html_class[:50]}'")
            # Switch back to light
            light_btn = page.locator("button:has-text('Light')").first
            light_btn.click()
            page.wait_for_timeout(500)
            html_class = page.evaluate("document.documentElement.className")
            record("Theme toggle back to Light", "PASS" if "dark" not in html_class else "FAIL",
                   f"html class: '{html_class[:50]}'")
        else:
            record("Theme toggle", "FAIL", "Dark button not found")
    except Exception as e:
        record("Theme toggle", "FAIL", str(e)[:80])

    # ─── TEST 7: Settings notification preference toggle ───
    print("\n─── Test 7: Settings notification toggle ───")
    try:
        page.goto("http://localhost:3000/agent/settings", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        # Find the first switch (email_enabled)
        switches = page.locator("[role='switch']")
        if switches.count() > 0:
            initial = switches.nth(0).get_attribute("aria-checked")
            switches.nth(0).click()
            page.wait_for_timeout(1000)
            after = switches.nth(0).get_attribute("aria-checked")
            record("Notification preference toggle", "PASS" if initial != after else "WARN",
                   f"initial={initial}, after={after}")
        else:
            record("Notification preference toggle", "FAIL", "no switches found")
    except Exception as e:
        record("Notification preference toggle", "FAIL", str(e)[:80])

    # ─── TEST 8: Enquiries search filter ───
    print("\n─── Test 8: Enquiries search filter ───")
    try:
        page.goto("http://localhost:3000/agent/enquiries", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2000)
        search_input = page.locator("input[placeholder*='Search']").first
        if search_input.is_visible():
            search_input.fill("nonexistentquery12345")
            page.wait_for_timeout(1000)
            # Should show "No matching enquiries" empty state
            empty = page.locator("text=No matching enquiries").first
            ok = empty.is_visible(timeout=2000) if empty.count() > 0 else False
            record("Enquiries search filter", "PASS" if ok else "WARN",
                   f"typed query, 'No matching' shown: {ok}")
            # Clear search
            search_input.fill("")
            page.wait_for_timeout(500)
        else:
            record("Enquiries search filter", "FAIL", "search input not found")
    except Exception as e:
        record("Enquiries search filter", "FAIL", str(e)[:80])

    # ─── TEST 9: New pages render correctly ───
    print("\n─── Test 9: New pages (commissions + bank-details) ───")
    for path, name in [("/agent/commissions", "Commissions"), ("/agent/bank-details", "Bank details")]:
        try:
            page.goto(f"http://localhost:3000{path}", wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(2500)
            url_after = page.url
            if "/login" in url_after:
                record(f"{name} page", "FAIL", "redirected to login")
                continue
            body_text = page.evaluate("document.body.innerText.slice(0, 400)")
            has_sign_in = "Sign in with a real" in body_text
            has_loading = body_text.strip() in ["Loading", "Loading dashboard", ""]
            safe = path.replace("/", "_").strip("_")
            page.screenshot(path=f"/tmp/screenshots-deep/new-page{safe}.png")
            if has_sign_in:
                record(f"{name} page", "WARN", "sign-in prompt shown")
            elif has_loading:
                record(f"{name} page", "WARN", "still loading")
            else:
                lines = [l.strip() for l in body_text.split("\n") if l.strip() and len(l.strip()) > 3]
                snippet = " | ".join(lines[:4])[:80]
                record(f"{name} page", "PASS", f"rendered: '{snippet}'")
        except Exception as e:
            record(f"{name} page", "FAIL", str(e)[:80])

    # ─── TEST 10: Bank details add account dialog opens ───
    print("\n─── Test 10: Bank details dialog ───")
    try:
        page.goto("http://localhost:3000/agent/bank-details", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        # Click "Add bank account" button
        add_btn = page.locator("button:has-text('Add bank account'), button:has-text('Add account')").first
        if add_btn.is_visible():
            add_btn.click()
            page.wait_for_timeout(1000)
            # Dialog should be visible
            dialog = page.locator("[role='dialog']").first
            ok = dialog.is_visible(timeout=2000) if dialog.count() > 0 else False
            record("Bank details add dialog opens", "PASS" if ok else "FAIL",
                   f"dialog visible: {ok}")
            page.screenshot(path="/tmp/screenshots-deep/bank-details-dialog.png")
        else:
            record("Bank details add dialog opens", "FAIL", "Add button not found")
    except Exception as e:
        record("Bank details add dialog opens", "FAIL", str(e)[:80])

    # ─── TEST 11: Commissions filter ───
    print("\n─── Test 11: Commissions filter ───")
    try:
        page.goto("http://localhost:3000/agent/commissions", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        # Check if the status filter select exists
        status_select = page.locator("select, [role='combobox']").first
        if status_select.is_visible():
            record("Commissions filter present", "PASS", "filter control visible")
        else:
            # Maybe it uses a different structure
            body = page.evaluate("document.body.innerText")
            has_filter_text = "pending" in body.lower() or "all" in body.lower()
            record("Commissions filter present", "PASS" if has_filter_text else "WARN",
                   f"filter select: {status_select.is_visible()}, filter text: {has_filter_text}")
    except Exception as e:
        record("Commissions filter present", "FAIL", str(e)[:80])

    # ─── TEST 12: Profile shows referral code ───
    print("\n─── Test 12: Profile shows referral code ───")
    try:
        page.goto("http://localhost:3000/agent/profile", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        # Look for the referral code in a readonly input
        code_input = page.locator("input[readonly]").first
        if code_input.is_visible():
            val = code_input.input_value()
            has_code = "AGENT" in val.upper()
            record("Profile shows referral code", "PASS" if has_code else "FAIL",
                   f"code: '{val}'")
        else:
            record("Profile shows referral code", "WARN", "no readonly input found (code may not be set)")
    except Exception as e:
        record("Profile shows referral code", "FAIL", str(e)[:80])

    # ─── TEST 13: Notifications mark-as-read button ───
    print("\n─── Test 13: Notifications page ───")
    try:
        page.goto("http://localhost:3000/agent/notifications", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2000)
        # Check if notifications list renders (either with items or empty state)
        body = page.evaluate("document.body.innerText")
        has_notif_content = "No notifications" in body or "Your notifications" in body
        record("Notifications page renders", "PASS" if has_notif_content else "FAIL",
               f"content shown: {has_notif_content}")
    except Exception as e:
        record("Notifications page renders", "FAIL", str(e)[:80])

    # ─── TEST 14: Assignments page renders cards ───
    print("\n─── Test 14: Assignments page ───")
    try:
        page.goto("http://localhost:3000/agent/assignments", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        body = page.evaluate("document.body.innerText")
        has_content = "No assignments" in body or "Your assignments" in body or "Assigned by" in body
        record("Assignments page content", "PASS" if has_content else "FAIL",
               f"content shown: {has_content}")
    except Exception as e:
        record("Assignments page content", "FAIL", str(e)[:80])

    # ─── TEST 15: Properties page renders list ───
    print("\n─── Test 15: Properties page ───")
    try:
        page.goto("http://localhost:3000/agent/properties", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        body = page.evaluate("document.body.innerText")
        has_content = "No assigned properties" in body or "Assigned properties" in body or "available" in body.lower()
        record("Properties page content", "PASS" if has_content else "FAIL",
               f"content shown: {has_content}")
    except Exception as e:
        record("Properties page content", "FAIL", str(e)[:80])

    # ─── Console errors summary ───
    print(f"\n─── Console errors (non-Google): {len(console_errors)} ───")
    for err in console_errors[:5]:
        print(f"  • {err[:120]}")
    if not console_errors:
        print("  (none)")
    record("Non-Google console errors", "PASS" if len(console_errors) == 0 else "WARN",
           f"{len(console_errors)} errors")

    context.close()
    browser.close()
    print("\nBrowser closed.")

# ============================================================
# Summary
# ============================================================
print("\n" + "=" * 70)
print("DEEP FUNCTIONAL TEST SUMMARY")
print("=" * 70)
total = len(results)
passed = sum(1 for r in results if r["status"] == "PASS")
failed = sum(1 for r in results if r["status"] == "FAIL")
warned = sum(1 for r in results if r["status"] == "WARN")
print(f"Total: {total} | ✓ PASS: {passed} | ✗ FAIL: {failed} | ⚠ WARN: {warned}")

with open("/tmp/deep-test-results.json", "w") as f:
    json.dump(results, f, indent=2)
print("\nDetailed results: /tmp/deep-test-results.json")
print("Screenshots: /tmp/screenshots-deep/")

# Stop server
try:
    os.killpg(os.getpgid(server_proc.pid), signal.SIGTERM)
    server_proc.wait(timeout=5)
    print("\nServer stopped.")
except:
    pass
