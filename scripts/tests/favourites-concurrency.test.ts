/**
 * Phase 5.1 closure — Favourites concurrency test.
 *
 * Sends multiple simultaneous HTTP POST requests for the same property-level
 * (and unit-level) favourite using the same authenticated student. Verifies:
 *   - Exactly one request succeeds (201).
 *   - All others receive 409.
 *   - Exactly one database row exists afterward.
 *
 * This is NOT a sequential test — requests are fired with Promise.all.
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
  return { status: r.status };
}

async function main() {
  console.log("=== Favourites Concurrency Test ===\n");
  const ts = Date.now();
  const email = `conc_${ts}@test.netlodge`;
  const password = "Test1234!";

  // Create test user
  const { data: userData, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (ue) { console.log("FAIL: create user:", ue.message); process.exit(1); }
  const userId = userData.user.id;
  const { data: profile } = await admin.from("profiles").select("id").eq("auth_user_id", userId).single();
  const profileId = profile?.id;
  if (!profileId) { console.log("FAIL: no profile"); process.exit(1); }

  // Assign student role + activate
  const { data: roles } = await admin.from("roles").select("id").eq("name", "student").single();
  await admin.from("user_roles").insert({ user_id: profileId, role_id: roles?.id, status: "active" });
  await admin.from("profiles").update({ account_status: "active" }).eq("id", profileId);
  await admin.from("student_profiles").upsert({ user_id: profileId });

  // Create a published property + unit
  const { data: prop } = await admin.from("properties").insert({ name: "ConcTestProp", property_type: "hostel_block", status: "published" }).select().single();
  const propId = prop?.id;
  const { data: unit } = await admin.from("units").insert({ property_id: propId, name: "ConcRoom", unit_type: "single_room", rent_kobo: 25000000, status: "available" }).select().single();
  const unitId = unit?.id;

  const cookie = await signIn(email, password);

  // === Property-level concurrency (unit_id = null) ===
  console.log("=== Property-level favourite concurrency (5 simultaneous) ===");
  const N = 5;
  const propResults = await Promise.all(
    Array.from({ length: N }, () => req("POST", "/api/v1/student/favourites", cookie, { property_id: propId })),
  );
  const propStatuses = propResults.map((r) => r.status).sort();
  const prop201 = propStatuses.filter((s) => s === 201).length;
  const prop409 = propStatuses.filter((s) => s === 409).length;
  console.log(`  statuses: ${propStatuses.join(", ")}`);
  check(`exactly one 201 (got ${prop201})`, prop201 === 1, `statuses: ${propStatuses}`);
  check(`rest are 409 (got ${prop409}/${N - 1})`, prop409 === N - 1, `statuses: ${propStatuses}`);
  const { count: propCount } = await admin.from("favourites").select("*", { count: "exact", head: true }).eq("user_id", profileId).eq("property_id", propId).is("unit_id", null);
  check(`exactly one DB row (got ${propCount})`, propCount === 1, `count: ${propCount}`);

  // === Unit-level concurrency ===
  console.log("\n=== Unit-level favourite concurrency (5 simultaneous) ===");
  const unitResults = await Promise.all(
    Array.from({ length: N }, () => req("POST", "/api/v1/student/favourites", cookie, { property_id: propId, unit_id: unitId })),
  );
  const unitStatuses = unitResults.map((r) => r.status).sort();
  const unit201 = unitStatuses.filter((s) => s === 201).length;
  const unit409 = unitStatuses.filter((s) => s === 409).length;
  console.log(`  statuses: ${unitStatuses.join(", ")}`);
  check(`exactly one 201 (got ${unit201})`, unit201 === 1, `statuses: ${unitStatuses}`);
  check(`rest are 409 (got ${unit409}/${N - 1})`, unit409 === N - 1, `statuses: ${unitStatuses}`);
  const { count: unitCount } = await admin.from("favourites").select("*", { count: "exact", head: true }).eq("user_id", profileId).eq("property_id", propId).eq("unit_id", unitId);
  check(`exactly one DB row (got ${unitCount})`, unitCount === 1, `count: ${unitCount}`);

  // Cleanup
  await admin.from("properties").delete().eq("id", propId);
  await admin.auth.admin.deleteUser(userId);

  console.log(`\n==== CONCURRENCY RESULT: ${PASS} passed, ${FAIL} failed ====`);
  return FAIL === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
