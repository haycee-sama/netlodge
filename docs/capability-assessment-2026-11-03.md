# NetLodge — Capability Assessment (2026-11-03)

## C.1 — Actual command output

| # | Capability | Command | Actual result |
|---|---|---|---|
| 1 | Network egress | `curl -sS -I https://netlodge.vercel.app` | `HTTP/2 200` — production is reachable |
| 2 | Production DB via pooler | `psql $PROD_DATABASE_URL -c "SELECT count(*) FROM properties"` | Connected — 6 properties found |
| 3 | Playwright installed | `bunx playwright --version` | `Version 1.57.0` |
| 4 | Playwright browser installable | `bunx playwright install chromium` | Installed successfully |
| 5 | Playwright can reach production | 15-line script hitting `https://netlodge.vercel.app` | **PASS** — title: "NetLodge — Verified student accommodation in Nigeria" |
| 6 | Playwright can screenshot | Same script + `.screenshot()` | **PASS** — 250,009 bytes saved to `/tmp/production-home.png` |
| 7 | Supabase Auth admin API | `curl -X POST .../auth/v1/admin/users` | **PASS** — user created with ID `8d950947-...` (then cleaned up) |
| 8 | GitHub CLI | `gh auth status` | Not installed (`command not found`) |
| 9 | Vercel CLI | `vercel whoami` | Not installed (`command not found`) |

## C.2 — Capability level

**Level 3 — Full autonomous verification**

Justification:
- ✅ Can reach production via Playwright (browser automation works, screenshots work)
- ✅ Can create Supabase Auth users via the admin API (service_role key works)
- ✅ Can query production DB via pooler (pg client works)
- ✅ Can take screenshots and save them
- ❌ Cannot use `gh` CLI (not installed) — but can push via git directly
- ❌ Cannot use `vercel` CLI (not installed) — but can verify deploy via curl + Playwright

This means: I can create test accounts, sign in via Playwright, navigate pages, take screenshots, query the DB to verify state, and clean up. I can verify everything without human intervention.
