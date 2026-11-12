/**
 * Phase 8.1 §3 — Paystack TEST checkout setup.
 * Creates a booking + payment init, prints the authorization URL.
 * Run: npx tsx scripts/tests/paystack-checkout-setup.ts
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const BASE = "http://localhost:3001";
const admin = createClient(URL, SVC, { auth: { persistSession: false } });

async function main() {
  // Seed
  const { execSync } = await import("node:child_process");
  execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "ignore", env: { ...process.env } });

  const ts = Date.now();
  const email = `checkout_${ts}@example.com`;
  const { data: stuData } = await admin.auth.admin.createUser({ email, password: "Test1234!", email_confirm: true });
  await new Promise(r => setTimeout(r, 2000));
  const { data: profile } = await admin.from("profiles").select("id").eq("auth_user_id", stuData.user?.id).maybeSingle();
  if (!profile) { console.log("FATAL: no profile"); process.exit(1); }
  await admin.from("profiles").update({ account_status: "active" }).eq("id", profile.id);
  const { data: role } = await admin.from("roles").select("id").eq("name", "student").maybeSingle();
  await admin.from("user_roles").insert({ user_id: profile.id, role_id: role!.id, status: "active", assigned_by: profile.id });

  // Sign in
  const jar = new Map<string, string>();
  const s = createServerClient(URL, ANON, {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([n,v]) => ({name:n,value:v})),
      setAll: (cs) => cs.forEach(({name,value}) => jar.set(name,value)),
    },
  });
  await s.auth.signInWithPassword({ email, password: "Test1234!" });
  const cookie = Array.from(jar.entries()).map(([k,v]) => `${k}=${v}`).join("; ");

  const { data: p } = await admin.from("properties").select("id, slug").eq("status", "published").limit(1).maybeSingle();
  const { data: u } = await admin.from("units").select("id").eq("property_id", p!.id).limit(1).maybeSingle();

  // Create booking
  const r1 = await fetch(`${BASE}/api/v1/student/bookings`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ unit_id: u!.id, property_id: p!.id, check_in: "2027-12-01", check_out: "2028-11-30", rental_period: "annual" }),
  });
  const b1: any = await r1.json();
  console.log(`BOOKING_ID=${b1.data?.booking_id}`);
  console.log(`BOOKING_REF=${b1.data?.reference}`);
  console.log(`COST=${b1.data?.cost?.total_kobo}`);

  // Initialize payment
  const r2 = await fetch(`${BASE}/api/v1/student/bookings/${b1.data.booking_id}/payment`, {
    method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}",
  });
  const b2: any = await r2.json();
  console.log(`AUTH_URL=${b2.data?.authorization_url}`);
  console.log(`PAY_REF=${b2.data?.reference}`);
  console.log(`AMOUNT=${b2.data?.amount_kobo}`);
  console.log(`STUDENT_EMAIL=${email}`);
  console.log(`STUDENT_PROFILE=${profile.id}`);
}
main().catch(e => { console.error(e); process.exit(1); });
