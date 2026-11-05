"""
NetLodge browser test suite — starts its own server, runs tests, stops server.
This guarantees the server stays alive for the entire test duration.
"""
import os, sys, time, json, subprocess, signal, urllib.request, traceback
from playwright.sync_api import sync_playwright

# Force unbuffered output so we see progress in real time
sys.stdout.reconfigure(line_buffering=True)
sys.stderr.reconfigure(line_buffering=True)

def log(msg):
    """Print with timestamp and flush."""
    ts = time.strftime("%H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)

# ============================================================
# Start the Next.js production server as a child process
# ============================================================
log("Starting Next.js production server...")
try:
    server_proc = subprocess.Popen(
        ["bun", ".next/standalone/server.js"],
        cwd="/home/z/netlodge-clone",
        stdout=open("/tmp/server-stdout.log", "w"),
        stderr=subprocess.STDOUT,
        env={**os.environ},
        preexec_fn=os.setsid,
    )
    log(f"Server PID: {server_proc.pid}, waiting for ready...")
except Exception as e:
    log(f"FATAL: Failed to start server: {e}")
    traceback.print_exc()
    sys.exit(1)

# Wait for server to be ready (max 30 seconds)
log(f"Server PID: {server_proc.pid}, waiting for ready...")
ready = False
for i in range(15):
    time.sleep(2)
    try:
        req = urllib.request.Request("http://localhost:3000/", method="HEAD")
        urllib.request.urlopen(req, timeout=3)
        ready = True
        log(f"  ✓ Server ready after {(i+1)*2}s")
        break
    except Exception:
        # Check if process died
        if server_proc.poll() is not None:
            print(f"  ✗ Server process died with code {server_proc.returncode}")
            print("  Server log:")
            with open("/tmp/server-stdout.log") as f:
                print(f.read()[-500:])
            sys.exit(1)

if not ready:
    print("  ✗ Server failed to become ready in 30s")
    sys.exit(1)

# ============================================================
# Get auth token
# ============================================================
log("Loading .env and authenticating agent.test@netlodge.test...")
try:
    env = {}
    with open("/home/z/netlodge-clone/.env") as f:
        for line in f:
            line = line.strip()
            if "=" in line and not line.startswith("#"):
                k, v = line.split("=", 1)
                env[k] = v
    log(f"  Loaded {len(env)} env vars from .env")

    SUPABASE_URL = env["NEXT_PUBLIC_SUPABASE_URL"]
    SUPABASE_KEY = env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]
    log(f"  Supabase URL: {SUPABASE_URL}")

    req = urllib.request.Request(
        f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
        data=json.dumps({"email": "agent.test@netlodge.test", "password": "TestPass123!"}).encode(),
        headers={"apikey": SUPABASE_KEY, "Content-Type": "application/json"},
    )
    resp = urllib.request.urlopen(req, timeout=10)
    auth_data = json.loads(resp.read())
    ACCESS_TOKEN = auth_data["access_token"]
    REFRESH_TOKEN = auth_data["refresh_token"]
    USER_ID = auth_data["user"]["id"]
    EXPIRES_AT = int(time.time()) + 3600
    SESSION_COOKIE = json.dumps({
        "access_token": ACCESS_TOKEN,
        "refresh_token": REFRESH_TOKEN,
        "expires_in": 3600,
        "expires_at": EXPIRES_AT,
        "token_type": "bearer",
        "user": {"id": USER_ID, "email": "agent.test@netlodge.test", "aud": "authenticated", "role": "authenticated"}
    }, separators=(",", ":"))
    log(f"  ✓ Auth OK for {auth_data['user']['email']} (user_id: {USER_ID[:8]}...)")
except Exception as e:
    log(f"FATAL: Auth failed: {e}")
    traceback.print_exc()
    # Kill server before exiting
    try:
        os.killpg(os.getpgid(server_proc.pid), signal.SIGTERM)
    except:
        pass
    sys.exit(1)

# ============================================================
# Results collector
# ============================================================
results = []
def record(test_name, status, evidence):
    results.append({"test": test_name, "status": status, "evidence": evidence})
    icon = "✓" if status == "PASS" else "✗" if status == "FAIL" else "⚠"
    print(f"  {icon} {test_name}: {status} — {evidence[:120]}")

# ============================================================
# Run tests with Playwright
# ============================================================
os.makedirs("/tmp/screenshots", exist_ok=True)

log("Launching Playwright chromium...")
try:
    pw = sync_playwright().start()
    browser = pw.chromium.launch(
        headless=True,
        args=[
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu",
            "--disable-extensions",
            "--single-process",
        ]
    )
    log(f"  ✓ Browser launched: {browser.version}")

    context = browser.new_context(
        viewport={"width": 1280, "height": 800},
        user_agent="Mozilla/5.0 (X11; Linux x86_64) NetLodge-Test/1.0",
    )
    context.add_cookies([{
        "name": "sb-mmepornkpjfuvsmbzrlg-auth-token",
        "value": SESSION_COOKIE,
        "domain": "localhost",
        "path": "/",
        "httpOnly": False,
        "secure": False,
        "sameSite": "Lax",
    }])

    page = context.new_page()
    console_errors = []
    page.on("console", lambda msg: console_errors.append(f"{msg.type}: {msg.text}") if msg.type == "error" else None)

    # ─── Phase 8A: Public pages ───
    print("\n─── Phase 8A: Public pages ───")
    public_pages = [
        ("http://localhost:3000/", "Homepage"),
        ("http://localhost:3000/properties", "Properties listing"),
        ("http://localhost:3000/universities", "Universities"),
        ("http://localhost:3000/search", "Search"),
        ("http://localhost:3000/login", "Login"),
        ("http://localhost:3000/register", "Register"),
        ("http://localhost:3000/help", "Help"),
        ("http://localhost:3000/safety", "Safety"),
        ("http://localhost:3000/how-it-works", "How it works"),
    ]
    for i, (url, name) in enumerate(public_pages, 1):
        try:
            page.goto(url, wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(1500)
            title = page.title()
            body_text = page.evaluate("document.body.innerText.slice(0, 200)")
            page.screenshot(path=f"/tmp/screenshots/{i:02d}-{name.lower().replace(' ', '-')}.png")
            record(name, "PASS", f"title='{title[:40]}', body starts: '{body_text[:60]}'")
        except Exception as e:
            record(name, "FAIL", str(e)[:100])

    # ─── Phase 8B: Agent pages ───
    print("\n─── Phase 8B: Agent account (auth cookie pre-set) ───")
    agent_pages = [
        ("/agent", "Agent dashboard"),
        ("/agent/properties", "Assigned properties"),
        ("/agent/referrals", "Referrals"),
        ("/agent/assignments", "Assignments"),
        ("/agent/enquiries", "Enquiries"),
        ("/agent/notifications", "Notifications"),
        ("/agent/profile", "Profile"),
        ("/agent/settings", "Settings"),
    ]
    for path, name in agent_pages:
        try:
            page.goto(f"http://localhost:3000{path}", wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(2500)  # extra time for client-side data fetch
            url_after = page.url
            if "/login" in url_after:
                record(f"{name} ({path})", "FAIL", "redirected to login — auth cookie not honored")
                continue
            body_text = page.evaluate("document.body.innerText")
            # Strip nav noise to find real content
            has_sign_in = "Sign in with a real" in body_text or "Sign in." in body_text[:200]
            has_loading_only = body_text.strip() in ["Loading", "Loading dashboard", ""]
            safe = path.replace("/", "_").strip("_") or "root"
            page.screenshot(path=f"/tmp/screenshots/agent-{safe}.png")
            if has_sign_in:
                record(f"{name} ({path})", "WARN", "auth cookie not recognized client-side — sign-in prompt shown")
            elif has_loading_only:
                record(f"{name} ({path})", "WARN", "still loading after 2.5s")
            else:
                # Find a content snippet (skip the nav)
                lines = [l.strip() for l in body_text.split("\n") if l.strip() and len(l.strip()) > 3]
                snippet = " | ".join(lines[:3])[:80]
                record(f"{name} ({path})", "PASS", f"content: '{snippet}'")
        except Exception as e:
            record(f"{name} ({path})", "FAIL", str(e)[:100])

    # ─── Phase 8C: Functional verification ───
    print("\n─── Phase 8C: Functional verification ───")

    # Agent dashboard nav links
    try:
        page.goto("http://localhost:3000/agent", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2000)
        nav_links = page.evaluate("""
            Array.from(document.querySelectorAll('a[href]')).map(a => a.getAttribute('href'))
              .filter(h => h && h.startsWith('/agent/'))
        """)
        unique_links = list(set(nav_links))
        record("Agent nav links", "PASS" if len(unique_links) >= 4 else "FAIL",
               f"found {len(unique_links)} unique agent links: {sorted(unique_links)[:6]}")
    except Exception as e:
        record("Agent nav links", "FAIL", str(e)[:80])

    # Referral link should be visible
    try:
        page.goto("http://localhost:3000/agent/referrals", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        # The referral code is in a readonly input's value attribute, not innerText
        input_value = page.evaluate("document.querySelector('input[readonly]')?.value || ''")
        body_text = page.evaluate("document.body.innerText")
        has_code = "AGENT-TEST" in input_value or "AGENT-TEST" in body_text
        has_input = bool(input_value)
        record("Referral link visible", "PASS" if has_code else "FAIL",
               f"input value: '{input_value[:60]}', code found: {has_code}")
    except Exception as e:
        record("Referral link visible", "FAIL", str(e)[:80])

    # Profile form interactive
    try:
        page.goto("http://localhost:3000/agent/profile", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2500)
        first_name = page.evaluate("document.querySelector('input#firstName')?.value || '(none)'")
        save_btn = page.evaluate("Array.from(document.querySelectorAll('button')).find(b => /save/i.test(b.textContent))?.textContent?.trim() || '(none)'")
        record("Profile form interactive", "PASS" if first_name != "(none)" else "FAIL",
               f"firstName='{first_name}', save btn='{save_btn[:30]}'")
    except Exception as e:
        record("Profile form interactive", "FAIL", str(e)[:80])

    # Settings theme toggle
    try:
        page.goto("http://localhost:3000/agent/settings", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(2000)
        theme_count = page.evaluate("""
            Array.from(document.querySelectorAll('button')).filter(b => /Light|Dark|System/.test(b.textContent)).length
        """)
        switches = page.evaluate("document.querySelectorAll('button[role=\"switch\"], [role=\"switch\"]').length")
        record("Settings interactive", "PASS" if theme_count >= 3 else "FAIL",
               f"theme buttons: {theme_count}, switches: {switches}")
    except Exception as e:
        record("Settings interactive", "FAIL", str(e)[:80])

    # ─── Phase 8D: Visual verification at different viewports ───
    print("\n─── Phase 8D: Visual verification (mobile/tablet/desktop) ───")
    for width, height, label in [(375, 667, "mobile"), (768, 1024, "tablet"), (1280, 800, "desktop")]:
        try:
            page.set_viewport_size({"width": width, "height": height})
            page.goto("http://localhost:3000/agent", wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(2000)
            page.screenshot(path=f"/tmp/screenshots/visual-{label}-agent.png")
            overflow = page.evaluate("document.body.scrollWidth > window.innerWidth + 5")
            body_w = page.evaluate("document.body.scrollWidth")
            record(f"Agent at {label} ({width}w)", "PASS" if not overflow else "WARN",
                   f"body={body_w}px, viewport={width}px, overflow={overflow}")
        except Exception as e:
            record(f"Agent at {label}", "FAIL", str(e)[:80])
    # Also check homepage at mobile
    try:
        page.set_viewport_size({"width": 375, "height": 667})
        page.goto("http://localhost:3000/", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(1500)
        page.screenshot(path=f"/tmp/screenshots/visual-mobile-home.png")
        overflow = page.evaluate("document.body.scrollWidth > window.innerWidth + 5")
        record("Homepage at mobile", "PASS" if not overflow else "WARN", f"overflow={overflow}")
    except Exception as e:
        record("Homepage at mobile", "FAIL", str(e)[:80])
    page.set_viewport_size({"width": 1280, "height": 800})

    # ─── Phase 8E: Security / authorization ───
    print("\n─── Phase 8E: Security / authorization ───")
    admin_paths = [
        ("/admin", "Admin dashboard"),
        ("/admin/finance", "Finance dashboard"),
        ("/admin/finance/payments", "Payments"),
        ("/admin/users", "User management"),
        ("/admin/security", "Security center"),
        ("/landlord", "Landlord dashboard"),
        ("/landlord/properties", "Landlord properties"),
        ("/manager", "Manager dashboard"),
        ("/student", "Student dashboard"),
    ]
    for path, name in admin_paths:
        try:
            page.goto(f"http://localhost:3000{path}", wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(2000)
            url_after = page.url
            body_text = page.evaluate("document.body.innerText.slice(0, 300)")
            # Success = either redirected away, OR shows forbidden/sign-in message
            redirected_away = not url_after.startswith(f"http://localhost:3000{path}")
            blocked_msg = any(s in body_text for s in ["Forbidden", "Sign in", "not authorized", "Not authorized"])
            blocked = redirected_away or blocked_msg
            final_url = url_after.replace("http://localhost:3000", "")[:40]
            record(f"Agent blocked from {name}", "PASS" if blocked else "FAIL",
                   f"redirected={redirected_away}, url={final_url}")
        except Exception as e:
            record(f"Agent blocked from {name}", "FAIL", str(e)[:80])

    # ─── Console errors ───
    print(f"\n─── Console errors ({len(console_errors)} total) ───")
    for err in console_errors[:8]:
        print(f"  • {err[:140]}")
    if not console_errors:
        print("  (none — clean console)")
    record("Browser console errors", "PASS" if len(console_errors) == 0 else "WARN",
           f"{len(console_errors)} errors captured")

    context.close()
    browser.close()
    pw.stop()
    print("\nBrowser closed.")
except Exception as e:
    log(f"FATAL: Playwright error: {e}")
    traceback.print_exc()
    try:
        browser.close()
    except:
        pass
    try:
        pw.stop()
    except:
        pass

# ============================================================
# Summary
# ============================================================
print("\n" + "=" * 70)
print("TEST SUMMARY")
print("=" * 70)
total = len(results)
passed = sum(1 for r in results if r["status"] == "PASS")
failed = sum(1 for r in results if r["status"] == "FAIL")
warned = sum(1 for r in results if r["status"] == "WARN")
print(f"Total: {total} | ✓ PASS: {passed} | ✗ FAIL: {failed} | ⚠ WARN: {warned}")
print()

# Write JSON results
with open("/tmp/test-results.json", "w") as f:
    json.dump(results, f, indent=2)
print("Detailed results: /tmp/test-results.json")
print("Screenshots directory: /tmp/screenshots/")

# ============================================================
# Stop the server
# ============================================================
print("\nStopping server...")
try:
    os.killpg(os.getpgid(server_proc.pid), signal.SIGTERM)
    server_proc.wait(timeout=5)
    print("  Server stopped.")
except Exception as e:
    print(f"  Server stop issue: {e}")
    try:
        server_proc.kill()
    except:
        pass
