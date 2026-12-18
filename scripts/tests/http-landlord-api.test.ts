/**
 * Phase 5.2 — Landlord API HTTP integration tests.
 * Creates 2 landlord accounts with properties/units and tests authorization,
 * ownership enforcement, cross-landlord denial, mass-assignment, and CRUD.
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
  const text = await r.text();
  let j: unknown = null; try { j = JSON.parse(text); } catch {}
  return { status: r.status, json: j, text };
}

async function reqMultipart(path: string, cookie: string, evidenceType: "address" | "ownership" | "management_authority") {
  const form = new FormData();
  form.set("evidence_type", evidenceType);
  form.set("file", new Blob([`NetLodge TEST property evidence: ${evidenceType}`], { type: "application/pdf" }), `${evidenceType}.pdf`);
  const response = await fetch(`${BASE}${path}`, { method: "POST", headers: { cookie }, body: form });
  const text = await response.text();
  let json: unknown = null; try { json = JSON.parse(text); } catch {}
  return { status: response.status, json, text };
}

async function main() {
  console.log("=== Phase 5.2 Landlord API HTTP Integration Tests ===\n");
  const ts = Date.now();
  // Create 2 landlords + 1 non-landlord
  const users: { email: string; pw: string; id: string }[] = [];
  for (const n of ["llA", "llB", "llUnverified", "nonll"]) {
    const e = `${n}_${ts}@test.netlodge`;
    const { data, error } = await admin.auth.admin.createUser({ email: e, password: "Test1234!", email_confirm: true });
    if (error) { console.log(`FAIL create ${n}: ${error.message}`); process.exit(1); }
    users.push({ email: e, pw: "Test1234!", id: data.user.id });
  }
  const [llA, llB, llUnverified, nonll] = users;
  // Setup roles + profiles
  const { data: roles } = await admin.from("roles").select("id, name").in("name", ["landlord", "student"]);
  const landlordRoleId = roles?.find((r) => r.name === "landlord")?.id;
  const studentRoleId = roles?.find((r) => r.name === "student")?.id;
  for (const u of users) {
    const { data: p } = await admin.from("profiles").select("id").eq("auth_user_id", u.id).single();
    if (p) {
      await admin.from("profiles").update({ account_status: "active" }).eq("id", p.id);
      await admin.from("user_roles").insert({ user_id: p.id, role_id: u === nonll ? studentRoleId : landlordRoleId, status: "active" });
      // Property creation is intentionally gated on landlord identity KYC.
      // These two accounts model identity-verified landlords; each newly
      // created property must still pass its own separate property review.
      if (u === llA || u === llB) await admin.from("landlord_profiles").upsert({
        user_id: p.id,
        verification_status: "approved",
        verified_at: new Date().toISOString(),
        payouts_enabled: false,
      }, { onConflict: "user_id" });
      if (u === llUnverified) await admin.from("landlord_profiles").upsert({
        user_id: p.id,
        verification_status: "not_submitted",
        payouts_enabled: false,
      }, { onConflict: "user_id" });
    }
  }
  // Create a property for llB (so llA can't access it)
  const { data: propB } = await admin.from("properties").insert({ name: "PropB", property_type: "hostel_block", status: "published" }).select().single();
  const { data: llBProfile } = await admin.from("profiles").select("id").eq("auth_user_id", llB.id).single();
  await admin.from("property_ownerships").insert({ property_id: propB?.id, landlord_user_id: llBProfile?.id });

  const cA = await signIn(llA.email, llA.pw);
  const cB = await signIn(llB.email, llB.pw);
  const cUnverified = await signIn(llUnverified.email, llUnverified.pw);
  const cN = await signIn(nonll.email, nonll.pw);
  let landlordReferralCodeId: string | null = null;

  console.log("=== Auth & account status ===");
  check("unauthenticated GET landlord/properties → 401", (await req("GET", "/api/v1/landlord/properties", null)).status === 401);
  check("non-landlord GET landlord/properties → 403", (await req("GET", "/api/v1/landlord/properties", cN)).status === 403);
  check("landlord A GET landlord/properties → 200", (await req("GET", "/api/v1/landlord/properties", cA)).status === 200);
  const overviewResponse = await req("GET", "/api/v1/landlord/overview", cA);
  check("landlord A GET landlord/overview → 200", overviewResponse.status === 200, `got ${overviewResponse.status} ${overviewResponse.text.slice(0,260)}`);
  check("landlord A GET landlord/profile → 200", (await req("GET", "/api/v1/landlord/profile", cA)).status === 200);

  console.log("\n=== Landlord referrals ===");
  const landlordReferralProfile = await req("GET", "/api/v1/referrer/profile", cA);
  const landlordReferralData = (landlordReferralProfile.json as { data?: { referralCode?: string; referralLink?: string; referralCodeId?: string } })?.data;
  landlordReferralCodeId = landlordReferralData?.referralCodeId ?? null;
  check("landlord receives an absolute referral link", landlordReferralProfile.status === 200 && !!landlordReferralData?.referralCode && !!landlordReferralData?.referralLink && (() => { try { const url = new globalThis.URL(landlordReferralData.referralLink!); return url.pathname === "/register" && url.searchParams.get("ref") === landlordReferralData.referralCode; } catch { return false; } })(), `got ${landlordReferralProfile.status} ${JSON.stringify(landlordReferralProfile.json).slice(0,180)}`);
  const landlordReferralLedger = await req("GET", "/api/v1/referrer/finance/ledger", cA);
  const landlordReferralPayouts = await req("GET", "/api/v1/referrer/finance/payouts", cA);
  check("landlord referral commission ledger loads", landlordReferralLedger.status === 200, `got ${landlordReferralLedger.status}`);
  check("landlord referral payout history loads", landlordReferralPayouts.status === 200, `got ${landlordReferralPayouts.status}`);

  console.log("\n=== Property CRUD ===");
  const unverifiedCreate = await req("POST", "/api/v1/landlord/properties", cUnverified, { name: "Unverified Prop", property_type: "hostel_block" });
  check("unverified landlord property creation blocked → 403", unverifiedCreate.status === 403, `got ${unverifiedCreate.status} ${JSON.stringify(unverifiedCreate.json).slice(0,180)}`);
  check("unverified landlord receives actionable KYC guidance", JSON.stringify(unverifiedCreate.json).includes("identity verification"));
  // Create property
  const rCreate = await req("POST", "/api/v1/landlord/properties", cA, { name: "PropA HTTP", property_type: "hostel_block", address: "123 Test St" });
  check("landlord A POST property → 201", rCreate.status === 201, `got ${rCreate.status} ${JSON.stringify(rCreate.json).slice(0,200)}`);
  const propAId = (rCreate.json as { data?: { id?: string } })?.data?.id;
  check("property created with status=draft", (rCreate.json as { data?: { status?: string } })?.data?.status === "draft", `got ${(rCreate.json as { data?: { status?: string } })?.data?.status}`);
  // GET own property
  check("landlord A GET own property → 200", (await req("GET", `/api/v1/landlord/properties/${propAId}`, cA)).status === 200);
  // Property verification is isolated per owned property.
  const ownVerification = await req("GET", `/api/v1/landlord/properties/${propAId}/verification`, cA);
  check("landlord A GET own property verification → 200", ownVerification.status === 200, `got ${ownVerification.status}`);
  const ownEvidence = await req("GET", `/api/v1/landlord/properties/${propAId}/verification/documents`, cA);
  check("landlord A GET own property evidence → 200", ownEvidence.status === 200, `got ${ownEvidence.status}`);
  check("new property has no fabricated verification case", (ownVerification.json as { data?: { verification_case?: unknown } })?.data?.verification_case === null);
  // GET llB's property → 404 (concealed)
  check("landlord A GET llB's property → 404", (await req("GET", `/api/v1/landlord/properties/${propB?.id}`, cA)).status === 404);
  check("landlord A cannot read llB property verification → 404", (await req("GET", `/api/v1/landlord/properties/${propB?.id}/verification`, cA)).status === 404);
  check("landlord A cannot read llB property evidence → 404", (await req("GET", `/api/v1/landlord/properties/${propB?.id}/verification/documents`, cA)).status === 404);
  // Publishing must remain blocked until this property's own verification is approved.
  const prematurePublish = await req("POST", `/api/v1/landlord/properties/${propAId}/publish`, cA);
  check("unverified property cannot be published → 409", prematurePublish.status === 409, `got ${prematurePublish.status} ${JSON.stringify(prematurePublish.json).slice(0,180)}`);
  // PATCH own property
  check("landlord A PATCH own property → 200", (await req("PATCH", `/api/v1/landlord/properties/${propAId}`, cA, { name: "PropA Updated" })).status === 200);
  // PATCH llB's property → 404
  check("landlord A PATCH llB's property → 404", (await req("PATCH", `/api/v1/landlord/properties/${propB?.id}`, cA, { name: "hacked" })).status === 404);
  // Mass assignment: try to set status=published directly
  const rMassAssign = await req("PATCH", `/api/v1/landlord/properties/${propAId}`, cA, { status: "published" } as unknown as Record<string, unknown>);
  check("mass-assign status=published rejected (not in allowlist)", rMassAssign.status === 400 || rMassAssign.status === 422, `got ${rMassAssign.status}`);

  console.log("\n=== Unit CRUD ===");
  // Create unit in own property
  const rUnit = await req("POST", `/api/v1/landlord/properties/${propAId}/units`, cA, { name: "Room1", unit_type: "single_room", capacity: 1, rent_kobo: 25000000 });
  check("landlord A POST unit → 201", rUnit.status === 201, `got ${rUnit.status}`);
  const unitId = (rUnit.json as { data?: { id?: string } })?.data?.id;
  // GET units in own property
  check("landlord A GET units → 200", (await req("GET", `/api/v1/landlord/properties/${propAId}/units`, cA)).status === 200);
  // GET unit detail
  check("landlord A GET unit detail → 200", (await req("GET", `/api/v1/landlord/properties/${propAId}/units/${unitId}`, cA)).status === 200);
  // PATCH unit
  check("landlord A PATCH unit → 200", (await req("PATCH", `/api/v1/landlord/properties/${propAId}/units/${unitId}`, cA, { rent_kobo: 30000000 })).status === 200);
  check("PATCH missing unit in owned property → 404", (await req("PATCH", `/api/v1/landlord/properties/${propAId}/units/00000000-0000-0000-0000-000000000000`, cA, { rent_kobo: 30000000 })).status === 404);
  // Create unit in llB's property → 404
  check("landlord A POST unit in llB's property → 404", (await req("POST", `/api/v1/landlord/properties/${propB?.id}/units`, cA, { name: "hack", unit_type: "single_room", capacity: 1, rent_kobo: 100 })).status === 404);
  // Invalid capacity
  const invalidCapacity = await req("POST", `/api/v1/landlord/properties/${propAId}/units`, cA, { name: "bad", unit_type: "single_room", capacity: 0, rent_kobo: 100 });
  check("invalid capacity (0) → validation error", invalidCapacity.status === 400 || invalidCapacity.status === 422, `got ${invalidCapacity.status}`);
  // Invalid unit type
  const invalidType = await req("POST", `/api/v1/landlord/properties/${propAId}/units`, cA, { name: "bad", unit_type: "mansion", capacity: 1, rent_kobo: 100 });
  check("invalid unit_type → validation error", invalidType.status === 400 || invalidType.status === 422, `got ${invalidType.status}`);

  console.log("\n=== Per-property verification submission ===");
  const preparedVerification = await req("POST", `/api/v1/landlord/properties/${propAId}/verification`, cA);
  const preparedCaseId = (preparedVerification.json as { data?: { id?: string } })?.data?.id;
  check("landlord prepares verification case for own property → 201", preparedVerification.status === 201 && !!preparedCaseId, `got ${preparedVerification.status} ${JSON.stringify(preparedVerification.json).slice(0,200)}`);
  const uploadedEvidence: string[] = [];
  if (preparedCaseId) {
    for (const evidenceType of ["address", "ownership"] as const) {
      const uploaded = await reqMultipart(`/api/v1/landlord/properties/${propAId}/verification/documents`, cA, evidenceType);
      check(`landlord uploads ${evidenceType} evidence for this property → 201`, uploaded.status === 201, `got ${uploaded.status} ${JSON.stringify(uploaded.json).slice(0,180)}`);
    }
    const { data: propertyEvidence } = await admin.from("verification_documents").select("storage_path,evidence_type")
      .eq("verification_case_id", preparedCaseId);
    uploadedEvidence.push(...(propertyEvidence ?? []).map(row => row.storage_path));
    check("property evidence is stored against this property's own case", (propertyEvidence ?? []).some(row => row.evidence_type === "address") && (propertyEvidence ?? []).some(row => row.evidence_type === "ownership"));
    const submitted = await req("POST", `/api/v1/landlord/properties/${propAId}/submit`, cA);
    const submittedData = (submitted.json as { data?: { submitted?: boolean; verification_case_id?: string; status?: string } })?.data;
    check("landlord submits property only after required evidence is present → 200", submitted.status === 200 && submittedData?.submitted === true && submittedData.verification_case_id === preparedCaseId && submittedData.status === "pending_verification", `got ${submitted.status} ${JSON.stringify(submitted.json).slice(0,220)}`);
    const { data: persistedCase } = await admin.from("verification_cases").select("status").eq("id", preparedCaseId).maybeSingle();
    const { data: persistedProperty } = await admin.from("properties").select("status,verification_status").eq("id", propAId).maybeSingle();
    check("property verification case and listing status transition together", persistedCase?.status === "pending" && persistedProperty?.status === "pending_verification" && persistedProperty?.verification_status === "pending", `case=${persistedCase?.status} property=${JSON.stringify(persistedProperty)}`);
  }
  const secondOwnedProperty = await req("POST", "/api/v1/landlord/properties", cA, { name: "PropA Second Verification Fixture", property_type: "hostel_block", address: "456 Test St" });
  const secondOwnedPropertyId = (secondOwnedProperty.json as { data?: { id?: string } })?.data?.id;
  check("landlord can create a second independently verifiable property → 201", secondOwnedProperty.status === 201 && !!secondOwnedPropertyId, `got ${secondOwnedProperty.status} ${JSON.stringify(secondOwnedProperty.json).slice(0,180)}`);
  let secondCaseId: string | null = null;
  if (secondOwnedPropertyId) {
    const secondCaseBefore = await req("GET", `/api/v1/landlord/properties/${secondOwnedPropertyId}/verification`, cA);
    check("second property starts with its own empty verification state", secondCaseBefore.status === 200 && (secondCaseBefore.json as { data?: { verification_case?: unknown } })?.data?.verification_case === null);
    const secondPrepared = await req("POST", `/api/v1/landlord/properties/${secondOwnedPropertyId}/verification`, cA);
    secondCaseId = (secondPrepared.json as { data?: { id?: string } })?.data?.id ?? null;
    check("second property receives a separate verification case", secondPrepared.status === 201 && !!secondCaseId && secondCaseId !== preparedCaseId, `got ${secondPrepared.status}`);
  }

  console.log("\n=== Ownership integrity ===");
  // Verify ownership was created
  const { data: llAProf } = await admin.from("profiles").select("id").eq("auth_user_id", llA.id).single();
  const { data: owns } = await admin.from("property_ownerships").select("landlord_user_id").eq("property_id", propAId);
  check("ownership created for landlord A", owns?.length === 1 && owns[0].landlord_user_id === llAProf?.id, `got ${JSON.stringify(owns)}`);

  // Cleanup referral and verification objects before removing test accounts.
  if (landlordReferralCodeId) await admin.from("referral_codes").delete().eq("id", landlordReferralCodeId);
  if (uploadedEvidence.length) await admin.storage.from("verification-evidence").remove(uploadedEvidence);
  await admin.from("properties").delete().eq("id", secondOwnedPropertyId ?? "00000000-0000-0000-0000-000000000000");
  await admin.from("properties").delete().eq("id", propAId);
  await admin.from("properties").delete().eq("id", propB?.id);
  for (const u of users) await admin.auth.admin.deleteUser(u.id);

  console.log(`\n==== LANDLORD HTTP RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
