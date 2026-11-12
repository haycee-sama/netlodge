/**
 * Phase 5.2.2 — Landlord Cloudinary image management HTTP integration tests.
 * Tests upload authorization, real Cloudinary upload, registration, cross-landlord
 * denial, invalid file types, cover management, and deletion.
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

// Valid 1x1 PNG (67 bytes)
const MIN_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function uploadToCloudinary(signedParams: Record<string, unknown>, file: Buffer): Promise<{ public_id?: string; error?: string }> {
  const form = new FormData();
  for (const [k, v] of Object.entries(signedParams)) {
    if (k === "upload_url" || k === "expires_at" || k === "instructions") continue;
    form.append(k, String(v));
  }
  form.append("file", new Blob([new Uint8Array(file)], { type: "image/png" }));
  const r = await fetch(signedParams.upload_url as string, { method: "POST", body: form });
  const j = await r.json();
  if (j.error) return { error: j.error.message };
  return { public_id: j.public_id };
}

async function main() {
  console.log("=== Phase 5.2.2 Cloudinary Image HTTP Tests ===\n");
  const ts = Date.now();
  const users: { email: string; pw: string; id: string }[] = [];
  for (const n of ["imgA", "imgB"]) {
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
  const { data: propA } = await admin.from("properties").insert({ name: "ImgPropA", property_type: "hostel_block", status: "draft" }).select().single();
  await admin.from("property_ownerships").insert({ property_id: propA?.id, landlord_user_id: llAProf?.id });
  const propAId = propA?.id;
  const { data: propB } = await admin.from("properties").insert({ name: "ImgPropB", property_type: "hostel_block", status: "draft" }).select().single();
  await admin.from("property_ownerships").insert({ property_id: propB?.id, landlord_user_id: llBProf?.id });

  const cA = await signIn(llA.email, llA.pw);
  const cB = await signIn(llB.email, llB.pw);

  console.log("=== Upload authorization ===");
  const r1 = await req("POST", `/api/v1/landlord/properties/${propAId}/images`, cA, { content_type: "image/png", file_size: 67 });
  check("landlord A POST upload auth → 200", r1.status === 200, `got ${r1.status}`);
  const signedParams = (r1.json as { data?: { upload_url?: string; public_id?: string; signature?: string; api_key?: string; timestamp?: number; folder?: string } })?.data;
  check("signed upload params returned", Boolean(signedParams?.signature), `got ${JSON.stringify(signedParams).slice(0,100)}`);
  check("public_id starts with property folder", signedParams?.public_id?.startsWith(`netlodge/properties/${propAId}/`) ?? false, `got ${signedParams?.public_id}`);

  // Invalid file type (SVG)
  const r2 = await req("POST", `/api/v1/landlord/properties/${propAId}/images`, cA, { content_type: "image/svg+xml", file_size: 1000 });
  check("SVG rejected", r2.status === 400 || r2.status === 422, `got ${r2.status}`);

  // Oversized
  const r3 = await req("POST", `/api/v1/landlord/properties/${propAId}/images`, cA, { content_type: "image/jpeg", file_size: 20 * 1024 * 1024 });
  check("oversized rejected", r3.status === 400 || r3.status === 422, `got ${r3.status}`);

  // Cross-landlord
  const r4 = await req("POST", `/api/v1/landlord/properties/${propAId}/images`, cB, { content_type: "image/png", file_size: 67 });
  check("landlord B CANNOT upload to propA → 404", r4.status === 404, `got ${r4.status}`);

  console.log("\n=== Real Cloudinary upload + register ===");
  let imageId: string | undefined;
  if (signedParams?.upload_url && signedParams.signature) {
    // Upload to Cloudinary
    const uploadResult = await uploadToCloudinary(signedParams as { upload_url: string; api_key: string; timestamp: number; public_id: string; folder: string; signature: string }, MIN_PNG);
    check("Cloudinary upload succeeded", Boolean(uploadResult.public_id), `error: ${uploadResult.error}`);
    if (uploadResult.public_id) {
      // Register
      const r5 = await req("POST", `/api/v1/landlord/properties/${propAId}/images/register`, cA, { cloudinary_public_id: uploadResult.public_id, is_cover: true });
      check("register image → 201", r5.status === 201, `got ${r5.status} ${JSON.stringify(r5.json).slice(0,100)}`);
      imageId = (r5.json as { data?: { id?: string } })?.data?.id;
    }
  }

  console.log("\n=== Image management ===");
  const r6 = await req("GET", `/api/v1/landlord/properties/${propAId}/images`, cA);
  check("list images → 200", r6.status === 200, `got ${r6.status}`);
  check("list has 1 image", ((r6.json as { data?: unknown[] })?.data?.length ?? 0) === 1, `got ${JSON.stringify(r6.json).slice(0,80)}`);

  if (imageId) {
    // PATCH display_order
    const r7 = await req("PATCH", `/api/v1/landlord/properties/${propAId}/images/${imageId}`, cA, { display_order: 5 });
    check("PATCH display_order → 200", r7.status === 200, `got ${r7.status}`);
    // Cross-landlord PATCH
    const r8 = await req("PATCH", `/api/v1/landlord/properties/${propAId}/images/${imageId}`, cB, { display_order: 99 });
    check("landlord B CANNOT PATCH → 404", r8.status === 404, `got ${r8.status}`);
    // Cross-landlord DELETE
    const r9 = await req("DELETE", `/api/v1/landlord/properties/${propAId}/images/${imageId}`, cB);
    check("landlord B CANNOT DELETE → 404", r9.status === 404, `got ${r9.status}`);
    // DELETE own image
    const r10 = await req("DELETE", `/api/v1/landlord/properties/${propAId}/images/${imageId}`, cA);
    check("DELETE own image", r10.status === 204, `got ${r10.status} ${JSON.stringify(r10.json).slice(0,200)}`);
    // Verify deleted
    const r11 = await req("GET", `/api/v1/landlord/properties/${propAId}/images`, cA);
    check("image deleted (0 images)", ((r11.json as { data?: unknown[] })?.data?.length ?? 0) === 0, `got ${JSON.stringify(r11.json).slice(0,80)}`);
  }

  console.log("\n=== Invalid path registration ===");
  const r12 = await req("POST", `/api/v1/landlord/properties/${propAId}/images/register`, cA, { cloudinary_public_id: "netlodge/properties/wrong-id/hack.jpg" });
  check("path mismatch rejected", r12.status === 400 || r12.status === 422, `got ${r12.status}`);

  console.log("\n=== Unauthenticated ===");
  const r13 = await req("GET", `/api/v1/landlord/properties/${propAId}/images`, null);
  check("unauthenticated GET images → 401", r13.status === 401, `got ${r13.status}`);

  // Cleanup
  await admin.from("properties").delete().eq("id", propAId);
  await admin.from("properties").delete().eq("id", propB?.id);
  for (const u of users) await admin.auth.admin.deleteUser(u.id);

  console.log(`\n==== CLOUDINARY IMAGE HTTP RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
