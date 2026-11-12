/**
 * Phase 5.2.3 — Unit image Cloudinary HTTP integration tests.
 * Tests upload authorization, real Cloudinary upload, registration, listing,
 * cross-landlord denial, wrong property/unit combination, and deletion.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const BASE = "http://localhost:3001";
const admin = createClient(URL, SVC, { auth: { persistSession: false } });
let P = 0, F = 0;
function check(l: string, c: boolean, d = "") { if (c) { P++; console.log(`  PASS  ${l}`); } else { F++; console.log(`  FAIL  ${l}  ${d}`); } }

async function signIn(email: string, pw: string): Promise<string> {
  const jar = new Map<string, string>();
  const s = createServerClient(URL, ANON, { cookies: { getAll: () => Array.from(jar.entries()).map(([n, v]) => ({ name: n, value: v })), setAll: (ts) => ts.forEach(({ name, value }) => jar.set(name, value)) } });
  const { error } = await s.auth.signInWithPassword({ email, password: pw });
  if (error) throw new Error(`signin: ${error.message}`);
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}
async function req(method: string, path: string, cookie: string | null, body?: unknown) {
  const h: Record<string, string> = {};
  if (cookie) h["cookie"] = cookie;
  if (body) h["content-type"] = "application/json";
  const r = await fetch(`${BASE}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let j: unknown = null; try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}

const MIN_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function main() {
  console.log("=== Phase 5.2.3 Unit Image HTTP Tests ===\n");
  const ts = Date.now();
  const users: { email: string; pw: string; id: string }[] = [];
  for (const n of ["uimgA", "uimgB"]) {
    const e = `${n}_${ts}@test.netlodge`;
    const { data, error } = await admin.auth.admin.createUser({ email: e, password: "Test1234!", email_confirm: true });
    if (error) { console.log(`FAIL create ${n}: ${error.message}`); process.exit(1); }
    users.push({ email: e, pw: "Test1234!", id: data.user.id });
  }
  const [llA, llB] = users;
  const { data: roles } = await admin.from("roles").select("id, name").eq("name", "landlord").single();
  for (const u of users) {
    const { data: p } = await admin.from("profiles").select("id").eq("auth_user_id", u.id).single();
    if (p) {
      await admin.from("profiles").update({ account_status: "active" }).eq("id", p.id);
      await admin.from("user_roles").insert({ user_id: p.id, role_id: roles?.id, status: "active" });
      await admin.from("landlord_profiles").upsert({ user_id: p.id });
    }
  }
  const { data: llAProf } = await admin.from("profiles").select("id").eq("auth_user_id", llA.id).single();
  const { data: llBProf } = await admin.from("profiles").select("id").eq("auth_user_id", llB.id).single();
  // Create properties + units
  const { data: propA } = await admin.from("properties").insert({ name: "UImgPropA", property_type: "hostel_block", status: "draft" }).select().single();
  await admin.from("property_ownerships").insert({ property_id: propA?.id, landlord_user_id: llAProf?.id });
  const { data: unitA } = await admin.from("units").insert({ property_id: propA?.id, name: "UnitA", unit_type: "single_room", rent_kobo: 25000000 }).select().single();
  const propAId = propA?.id, unitAId = unitA?.id;
  const { data: propB } = await admin.from("properties").insert({ name: "UImgPropB", property_type: "hostel_block", status: "draft" }).select().single();
  await admin.from("property_ownerships").insert({ property_id: propB?.id, landlord_user_id: llBProf?.id });
  const { data: unitB } = await admin.from("units").insert({ property_id: propB?.id, name: "UnitB", unit_type: "single_room", rent_kobo: 30000000 }).select().single();

  const cA = await signIn(llA.email, llA.pw);
  const cB = await signIn(llB.email, llB.pw);

  console.log("=== Upload authorization ===");
  const r1 = await req("POST", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images`, cA, { content_type: "image/png", file_size: 67 });
  check("landlord A POST unit upload auth → 200", r1.status === 200, `got ${r1.status}`);
  const signedParams = (r1.json as { data?: Record<string, unknown> })?.data;
  check("signed params returned", Boolean(signedParams?.signature), "");
  check("public_id starts with unit folder", String(signedParams?.public_id ?? '').startsWith(`netlodge/units/${unitAId}/`) ?? false, `got ${signedParams?.public_id}`);

  // Cross-landlord
  const r2 = await req("POST", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images`, cB, { content_type: "image/png", file_size: 67 });
  check("landlord B CANNOT upload to llA's unit → 404", r2.status === 404, `got ${r2.status}`);

  // Wrong property/unit combination (unitB under propA)
  const r3 = await req("POST", `/api/v1/landlord/properties/${propAId}/units/${unitB?.id}/images`, cA, { content_type: "image/png", file_size: 67 });
  check("wrong property/unit combination → 404", r3.status === 404, `got ${r3.status}`);

  console.log("\n=== Real Cloudinary upload + register ===");
  let imageId: string | undefined;
  if (signedParams?.upload_url && signedParams.signature) {
    const form = new FormData();
    for (const [k, v] of Object.entries(signedParams)) {
      if (k === "upload_url" || k === "expires_at" || k === "instructions") continue;
      form.append(k, String(v));
    }
    form.append("file", new Blob([new Uint8Array(MIN_PNG)], { type: "image/png" }));
    const upRes = await fetch(signedParams.upload_url as string, { method: "POST", body: form });
    const upJson = await upRes.json();
    check("Cloudinary upload succeeded", Boolean(upJson.public_id), `error: ${upJson.error?.message}`);
    if (upJson.public_id) {
      const r4 = await req("POST", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images/register`, cA, { cloudinary_public_id: upJson.public_id, is_cover: true });
      check("register unit image → 201", r4.status === 201, `got ${r4.status} ${JSON.stringify(r4.json).slice(0,100)}`);
      imageId = (r4.json as { data?: { id?: string } })?.data?.id;
    }
  }

  console.log("\n=== Image management ===");
  const r5 = await req("GET", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images`, cA);
  check("list unit images → 200", r5.status === 200, `got ${r5.status}`);
  check("list has 1 image", ((r5.json as { data?: unknown[] })?.data?.length ?? 0) === 1, `got ${JSON.stringify(r5.json).slice(0,80)}`);

  if (imageId) {
    const r6 = await req("PATCH", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images/${imageId}`, cA, { display_order: 3 });
    check("PATCH display_order → 200", r6.status === 200, `got ${r6.status}`);
    // Cross-landlord DELETE
    const r7 = await req("DELETE", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images/${imageId}`, cB);
    check("landlord B CANNOT DELETE → 404", r7.status === 404, `got ${r7.status}`);
    // DELETE own image
    const r8 = await req("DELETE", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images/${imageId}`, cA);
    check("DELETE own unit image → 204", r8.status === 204, `got ${r8.status}`);
    // Idempotent re-delete
    const r9 = await req("DELETE", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images/${imageId}`, cA);
    check("idempotent re-delete → 204", r9.status === 204, `got ${r9.status}`);
  }

  console.log("\n=== Invalid path ===");
  const r10 = await req("POST", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images/register`, cA, { cloudinary_public_id: "netlodge/units/wrong-id/hack.png" });
  check("path mismatch rejected", r10.status === 400 || r10.status === 422, `got ${r10.status}`);

  console.log("\n=== Unauthenticated ===");
  const r11 = await req("GET", `/api/v1/landlord/properties/${propAId}/units/${unitAId}/images`, null);
  check("unauthenticated → 401", r11.status === 401, `got ${r11.status}`);

  // Cleanup
  await admin.from("properties").delete().eq("id", propAId);
  await admin.from("properties").delete().eq("id", propB?.id);
  for (const u of users) await admin.auth.admin.deleteUser(u.id);

  console.log(`\n==== UNIT IMAGE HTTP RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
