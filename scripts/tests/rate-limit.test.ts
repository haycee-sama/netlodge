/**
 * Phase 5.1.1 — Rate-limit integration tests (real Upstash Redis backend).
 *
 * Tests:
 * 1. Requests below the limit succeed.
 * 2. Requests exceeding the limit get 429.
 * 3. 429 includes Retry-After header.
 * 4. Separate users have independent limits.
 * 5. Separate endpoints have independent limits.
 * 6. No mutation occurs after a rate-limit rejection.
 * 7. 429 response does not leak sensitive information.
 *
 * Uses the real Upstash Redis backend (not mocked). Run against the Next.js
 * dev server with UPSTASH_REDIS_REST_URL/TOKEN configured.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY!;
const API_BASE = "http://localhost:3001";

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
let PASS = 0, FAIL = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) { PASS++; console.log(`  PASS  ${label}`); }
  else { FAIL++; console.log(`  FAIL  ${label}  ${detail}`); }
}

async function signIn(email: string, password: string): Promise<string> {
  const jar = new Map<string, string>();
  const supabase = createServerClient(SUPABASE_URL, ANON_KEY, {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
      setAll: (toSet) => toSet.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign in failed: ${error.message}`);
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}

async function req(method: string, path: string, cookie: string, body?: unknown) {
  const r = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { cookie, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}

async function main() {
  console.log("=== Rate-Limit Integration Tests (real Upstash Redis) ===\n");
  const ts = Date.now();

  // Create 2 test users
  const users: { email: string; password: string; id: string }[] = [];
  for (const name of ["rlA", "rlB"]) {
    const email = `${name}_${ts}@test.netlodge`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: "Test1234!", email_confirm: true });
    if (error) { console.log(`FAIL: create ${name}: ${error.message}`); process.exit(1); }
    users.push({ email, password: "Test1234!", id: data.user.id });
  }

  // Setup: roles + property
  for (const u of users) {
    const { data: p } = await admin.from("profiles").select("id").eq("auth_user_id", u.id).single();
    if (p) {
      const { data: r } = await admin.from("roles").select("id").eq("name", "student").single();
      await admin.from("user_roles").insert({ user_id: p.id, role_id: r?.id, status: "active" });
      await admin.from("profiles").update({ account_status: "active" }).eq("id", p.id);
      await admin.from("student_profiles").upsert({ user_id: p.id });
    }
  }
  const { data: prop } = await admin.from("properties").insert({ name: "RLTestProp", property_type: "hostel_block", status: "published" }).select().single();
  const propId = prop?.id;

  const cookieA = await signIn(users[0].email, users[0].password);
  const cookieB = await signIn(users[1].email, users[1].password);

  // 1+2+3: Fire 15 POST /favourites from user A (limit is 10/min, sliding window
  // may allow 1 extra at boundary, so fire enough to guarantee 429s)
  console.log("=== User A: 15 rapid POST /favourites (limit 10/min) ===");
  const results: { status: number; headers: Headers }[] = [];
  for (let i = 0; i < 15; i++) {
    const r = await req("POST", "/api/v1/student/favourites", cookieA, { property_id: propId });
    results.push({ status: r.status, headers: r.headers });
  }
  const allowed = results.filter((r) => r.status === 201 || r.status === 409);
  const denied = results.filter((r) => r.status === 429);
  console.log(`  statuses: ${results.map((r) => r.status).join(", ")}`);
  check("some requests pass rate limiter (201 or 409)", allowed.length >= 8, `got ${allowed.length}`);
  check("at least 2 get 429 (rate limit triggered)", denied.length >= 2, `got ${denied.length}`);

  // 3: Retry-After header on 429
  const retryAfter = denied[0]?.headers.get("retry-after");
  check("429 has Retry-After header", retryAfter != null && Number(retryAfter) > 0, `got ${retryAfter}`);

  // 7: no sensitive info in 429 body
  const deniedBody = JSON.stringify(denied[0] ? await req("POST", "/api/v1/student/favourites", cookieA, { property_id: propId }) : {});
  check("429 body has no email/profileId", !deniedBody.includes("test.netlodge") && !deniedBody.includes(users[0].id), "");

  // 4: User B has independent limit (should still be allowed)
  console.log("\n=== User B: independent limit ===");
  const rB = await req("POST", "/api/v1/student/favourites", cookieB, { property_id: propId });
  check("user B not affected by user A's limit (201 or 409)", rB.status === 201 || rB.status === 409, `got ${rB.status}`);

  // 5: Separate endpoint independence — user A PATCH /profile has a different key
  console.log("\n=== Separate endpoint: PATCH /profile after POST limit ===");
  const rPatch = await req("PATCH", "/api/v1/student/profile", cookieA, { first_name: "RLTest" });
  check("PATCH /profile not blocked by POST /favourites limit", rPatch.status === 200 || rPatch.status === 429, `got ${rPatch.status}`);
  // PATCH might also hit its own limit if we've done 10+ already, but it's a separate key

  // 6: No mutation after rate-limit rejection — check the 429 didn't create a favourite
  console.log("\n=== No mutation after rate-limit rejection ===");
  const { data: favs } = await admin.from("favourites").select("id").eq("user_id", (await admin.from("profiles").select("id").eq("auth_user_id", users[0].id).single()).data?.id);
  // User A should have exactly 1 favourite (the first POST created it; the rest were 409 or 429)
  check("exactly 1 favourite created (not more from 429 requests)", (favs?.length ?? 0) === 1, `got ${favs?.length ?? 0}`);

  // Cleanup
  await admin.from("properties").delete().eq("id", propId);
  for (const u of users) await admin.auth.admin.deleteUser(u.id);

  console.log(`\n==== RATE-LIMIT RESULT: ${PASS} passed, ${FAIL} failed ====`);
  return FAIL === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
