import { createServerClient } from "@supabase/ssr";

const SUPABASE_URL = "https://mmepornkpjfuvsmbzrlg.supabase.co";
const SUPABASE_KEY = "sb_publishable_yQ491tRBGcrqM2U19YPXFg_yHAp0d3c";

let capturedCookies = [];

const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
  cookies: {
    getAll() { return capturedCookies.map(c => ({ name: c.name, value: c.value })); },
    setAll(cookiesToSet) { capturedCookies = cookiesToSet; },
  },
});

const { data, error } = await supabase.auth.signInWithPassword({
  email: "student@netlodge.ng",
  password: "Student123!",
});

if (error) { console.error("Login failed:", error.message); process.exit(1); }

console.log("Logged in:", data.user.email);
console.log("Cookies:", capturedCookies.length);
for (const c of capturedCookies) {
  console.log(`  ${c.name}: ${c.value.length} chars`);
}

const cookieHeader = capturedCookies.map(c => `${c.name}=${c.value}`).join("; ");
const fs = await import("fs");
fs.writeFileSync("/tmp/auth_cookie.txt", cookieHeader);
console.log("Cookie header saved to /tmp/auth_cookie.txt");
