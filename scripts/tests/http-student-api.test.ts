/**
 * Phase 5.1 — Student API HTTP integration tests.
 *
 * Creates test users via the Supabase Auth admin API, sets up DB fixtures via
 * the service-role client, signs each user in via the anon client, constructs
 * the @supabase/ssr session cookie (base64url), starts the Next.js dev server,
 * and exercises the Student API endpoints via real HTTP requests.
 *
 * Run: bun run scripts/tests/http-student-api.test.ts
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { randomUUID } from "node:crypto";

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

/** Sign in via @supabase/ssr createServerClient with an in-memory cookie jar,
 *  capturing the exact cookies the library sets (guarantees encoding match). */
async function signIn(email: string, password: string): Promise<string> {
  const jar = new Map<string, string>();
  const supabase = createServerClient(SUPABASE_URL, ANON_KEY, {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
      setAll: (toSet) => toSet.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign in failed for ${email}: ${error.message}`);
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}

async function req(method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = {};
  if (cookie) headers["cookie"] = cookie;
  if (body) { headers["content-type"] = "application/json"; }
  const r = await fetch(`${API_BASE}${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}

async function main() {
  console.log("=== Phase 5.1 Student API HTTP integration tests ===\n");

  // 1. Create test users via admin API
  const ts = Date.now();
  const users = [
    { email: `studA_${ts}@test.netlodge`, password: "Test1234!", role: "student", name: "StudentA" },
    { email: `studB_${ts}@test.netlodge`, password: "Test1234!", role: "student", name: "StudentB" },
    { email: `multi_${ts}@test.netlodge`, password: "Test1234!", role: "student+landlord", name: "MultiRole" },
    { email: `susp_${ts}@test.netlodge`, password: "Test1234!", role: "student(suspended)", name: "Suspended" },
  ];
  const created: { name: string; email: string; id: string; password: string }[] = [];
  for (const u of users) {
    const { data, error } = await admin.auth.admin.createUser({
      email: u.email, password: u.password, email_confirm: true,
    });
    if (error) { console.log(`  create ${u.name} failed: ${error.message}`); continue; }
    created.push({ name: u.name, email: u.email, id: data.user.id, password: u.password });
  }
  if (created.length < 4) { console.log("FAIL: could not create all test users"); process.exit(1); }

  const [studA, studB, multi, susp] = created;

  // 2. Set up DB fixtures via service-role client (bypasses RLS)
  // Assign roles
  const { data: roles } = await admin.from("roles").select("id, name").in("name", ["student", "landlord"]);
  const studentRoleId = roles?.find((r) => r.name === "student")?.id;
  const landlordRoleId = roles?.find((r) => r.name === "landlord")?.id;

  // Get profile IDs
  const profiles: Record<string, string> = {};
  for (const u of created) {
    const { data } = await admin.from("profiles").select("id").eq("auth_user_id", u.id).single();
    if (data) profiles[u.name] = data.id;
  }

  // Assign student role to all; landlord to multi
  for (const [name, pid] of Object.entries(profiles)) {
    await admin.from("user_roles").insert({ user_id: pid, role_id: studentRoleId, status: "active" });
  }
  await admin.from("user_roles").insert({ user_id: profiles["MultiRole"], role_id: landlordRoleId, status: "active" });

  // Activate accounts
  for (const pid of Object.values(profiles)) {
    await admin.from("profiles").update({ account_status: "active" }).eq("id", pid);
  }
  // Suspend the suspended user
  await admin.from("profiles").update({ account_status: "suspended" }).eq("id", profiles["Suspended"]);

  // Create student_profiles
  for (const [name, pid] of Object.entries(profiles)) {
    if (name !== "StudentA") await admin.from("student_profiles").upsert({ user_id: pid, department: "CS", faculty: "Engineering" });
  }

  // Create a genuinely verified public property fixture. A bare status=published
  // row must remain hidden by the public-verification RLS gate.
  const { data: prop, error: publicPropertyError } = await admin.from("properties").insert({
    name: "Student Favourite Verified Fixture", property_type: "hostel_block",
    status: "published", verification_status: "approved",
  }).select("id").single();
  if (publicPropertyError || !prop?.id) throw new Error(`Property fixture failed: ${publicPropertyError?.message}`);
  const { data: verifiedLandlord, error: landlordLookupError } = await admin.from("profiles")
    .select("id").eq("email", "seed_landlord_phase57@test.netlodge").single();
  if (landlordLookupError || !verifiedLandlord?.id) throw new Error(`Verified seed landlord missing: ${landlordLookupError?.message}`);
  const { error: ownerError } = await admin.from("property_ownerships").insert({
    property_id: prop.id, landlord_user_id: verifiedLandlord.id,
  });
  if (ownerError) throw new Error(`Property ownership fixture failed: ${ownerError.message}`);
  const { data: propertyCase, error: caseError } = await admin.from("verification_cases").insert({
    entity_type: "property", entity_property_id: prop.id, status: "approved",
  }).select("id").single();
  if (caseError || !propertyCase?.id) throw new Error(`Property verification fixture failed: ${caseError?.message}`);
  const evidencePaths: string[] = [];
  for (const evidenceType of ["address", "ownership"] as const) {
    const storagePath = `${propertyCase.id}/${randomUUID()}`;
    const { error: uploadError } = await admin.storage.from("verification-evidence").upload(
      storagePath, Buffer.from(`Verified TEST fixture: ${evidenceType}`),
      { contentType: "application/pdf", upsert: false },
    );
    if (uploadError) throw new Error(`Property evidence upload failed: ${uploadError.message}`);
    evidencePaths.push(storagePath);
    const { error: documentError } = await admin.from("verification_documents").insert({
      verification_case_id: propertyCase.id, evidence_type: evidenceType,
      storage_path: storagePath, uploaded_by: verifiedLandlord.id, review_status: "approved",
    });
    if (documentError) throw new Error(`Property evidence metadata failed: ${documentError.message}`);
  }
  const { data: publicCheck, error: publicCheckError } = await admin.from("properties")
    .select("id").eq("id", prop.id).maybeSingle();
  if (publicCheckError || !publicCheck) throw new Error(`Verified property fixture is not public: ${publicCheckError?.message ?? "hidden by RLS"}`);

  // 3. Sign in each user
  const cookieA = await signIn(studA.email, studA.password);
  const cookieB = await signIn(studB.email, studB.password);
  const cookieMulti = await signIn(multi.email, multi.password);
  const cookieSusp = await signIn(susp.email, susp.password);

  // 4. Run HTTP tests
  console.log("=== Unauthenticated ===");
  const r0 = await req("GET", "/api/v1/student/profile", null);
  check("unauthenticated GET profile → 401", r0.status === 401, `got ${r0.status}`);

  console.log("\n=== Authenticated student ===");
  const r1 = await req("GET", "/api/v1/student/profile", cookieA);
  check("student GET profile → 200", r1.status === 200, `got ${r1.status} ${JSON.stringify(r1.json).slice(0,200)}`);
  check("profile contains student's email", (r1.json as { data?: { profile?: { email?: string } } })?.data?.profile?.email?.toLowerCase() === studA.email.toLowerCase(), `expected ${studA.email}, got ${(r1.json as { data?: { profile?: { email?: string } } })?.data?.profile?.email}`);
  const studentProfile = (r1.json as { data?: { student_profile?: { verification_status?: string } | null } })?.data?.student_profile;
  check("active Student role auto-provisions an unverified student profile", !!studentProfile && studentProfile.verification_status === "not_submitted", `got ${JSON.stringify(studentProfile)}`);

  const r2 = await req("GET", "/api/v1/student/overview", cookieA);
  check("student GET overview → 200", r2.status === 200, `got ${r2.status}`);

  const r3 = await req("GET", "/api/v1/student/account", cookieA);
  check("student GET account → 200", r3.status === 200, `got ${r3.status}`);

  console.log("\n=== Student records ===");
  const bookingsResponse = await req("GET", "/api/v1/student/bookings", cookieA);
  check("student GET bookings → 200", bookingsResponse.status === 200, `got ${bookingsResponse.status} ${bookingsResponse.text.slice(0,180)}`);
  const paymentsResponse = await req("GET", "/api/v1/student/payments", cookieA);
  check("student GET payment history → 200 (including empty history)", paymentsResponse.status === 200, `got ${paymentsResponse.status} ${paymentsResponse.text.slice(0,180)}`);
  const refundsResponse = await req("GET", "/api/v1/student/refunds", cookieA);
  check("student GET refund requests → 200 (read-own permission)", refundsResponse.status === 200, `got ${refundsResponse.status} ${refundsResponse.text.slice(0,180)}`);

  console.log("\n=== Favourites ===");
  const propId = prop?.id;
  // POST favourite
  const r4 = await req("POST", "/api/v1/student/favourites", cookieA, { property_id: propId });
  check("student POST favourite → 201", r4.status === 201, `got ${r4.status} ${JSON.stringify(r4.json).slice(0,100)}`);
  // Duplicate → 409
  const r5 = await req("POST", "/api/v1/student/favourites", cookieA, { property_id: propId });
  check("duplicate favourite → 409", r5.status === 409, `got ${r5.status}`);
  // GET favourites
  const r6 = await req("GET", "/api/v1/student/favourites", cookieA);
  check("student GET favourites → 200", r6.status === 200, `got ${r6.status}`);
  const favId = (r6.json as { data?: { id: string }[] })?.data?.[0]?.id;
  check("favourite list includes the newly saved property", typeof favId === "string" && favId.length > 0);
  // DELETE own favourite
  if (favId) {
    const r7 = await req("DELETE", `/api/v1/student/favourites/${favId}`, cookieA);
    check("student DELETE own favourite → 204", r7.status === 204, `got ${r7.status}`);
  }
  // DELETE non-existent → 404
  const r8 = await req("DELETE", `/api/v1/student/favourites/00000000-0000-0000-0000-000000000000`, cookieA);
  check("DELETE non-existent favourite → 404", r8.status === 404, `got ${r8.status}`);

  console.log("\n=== Cross-user access (IDOR) ===");
  // StudentB creates a favourite
  const r9 = await req("POST", "/api/v1/student/favourites", cookieB, { property_id: propId });
  check("studentB POST favourite → 201", r9.status === 201, `got ${r9.status} ${JSON.stringify(r9.json).slice(0,200)}`);
  const favBId = (r9.json as { data?: { id?: string } })?.data?.id;
  check("studentB favourite response contains its own ID", typeof favBId === "string" && favBId.length > 0);
  // Do not silently skip the IDOR assertion if the response shape changes.
  if (favBId) {
    const r10 = await req("DELETE", `/api/v1/student/favourites/${favBId}`, cookieA);
    check("studentA DELETE studentB favourite → 404", r10.status === 404, `got ${r10.status}`);
    const r10b = await req("GET", "/api/v1/student/favourites", cookieB);
    const studentBFavourites = (r10b.json as { data?: { id?: string }[] })?.data ?? [];
    check("studentB favourite remains after denied delete", r10b.status === 200 && studentBFavourites.some((f) => f.id === favBId), `status=${r10b.status}`);
  }

  console.log("\n=== Suspended user ===");
  const r11 = await req("GET", "/api/v1/student/profile", cookieSusp);
  check("suspended GET profile → 403", r11.status === 403, `got ${r11.status}`);

  console.log("\n=== Multi-role user ===");
  const r12 = await req("GET", "/api/v1/student/profile", cookieMulti);
  check("multi-role GET student profile → 200", r12.status === 200, `got ${r12.status}`);

  console.log("\n=== Profile update (mass-assignment protection) ===");
  const r13 = await req("PATCH", "/api/v1/student/profile", cookieA, { first_name: "UpdatedName" });
  check("PATCH allowed field → 200", r13.status === 200, `got ${r13.status}`);
  const r13b = await req("PATCH", "/api/v1/student/profile", cookieA, { department: "Mechanical Engineering", faculty: "Engineering", level: "500" });
  const { data: provisionedStudentProfile } = await admin.from("student_profiles")
    .select("department, faculty, level").eq("user_id", profiles["StudentA"]).maybeSingle();
  check("onboarding PATCH provisions a missing student_profiles row", r13b.status === 200 && provisionedStudentProfile?.department === "Mechanical Engineering" && provisionedStudentProfile?.faculty === "Engineering" && provisionedStudentProfile?.level === "500", `status=${r13b.status} profile=${JSON.stringify(provisionedStudentProfile)}`);
  // Try to update privileged field (account_status) — must be rejected
  const r14 = await req("PATCH", "/api/v1/student/profile", cookieA, { account_status: "active" } as unknown as Record<string, unknown>);
  check("PATCH privileged field (account_status) → validation_failed", r14.status === 400 || r14.status === 422, `got ${r14.status}`);

  console.log("\n=== Discover ===");
  const r15 = await req("GET", "/api/v1/student/discover", cookieA);
  check("student GET discover → 200", r15.status === 200, `got ${r15.status}`);

  console.log("\n=== Invalid input ===");
  const r16 = await req("POST", "/api/v1/student/favourites", cookieA, { property_id: "not-a-uuid" });
  check("invalid UUID → 400/422", r16.status === 400 || r16.status === 422, `got ${r16.status}`);
  const r17 = await req("POST", "/api/v1/student/favourites", cookieA, { property_id: "00000000-0000-0000-0000-000000000000" });
  check("non-existent property → 404", r17.status === 404, `got ${r17.status}`);

  // 5. Cleanup
  await admin.from("verification_cases").delete().eq("id", propertyCase.id);
  await admin.storage.from("verification-evidence").remove(evidencePaths);
  if (propId) await admin.from("properties").delete().eq("id", propId);
  for (const u of created) {
    await admin.auth.admin.deleteUser(u.id);
  }

  console.log(`\n==== HTTP INTEGRATION RESULT: ${PASS} passed, ${FAIL} failed ====`);
  return FAIL === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
