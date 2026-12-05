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
  email: "admin@netlodge.ng",
  password: "Admin123!",
});
if (error) { console.error("Login failed:", error.message); process.exit(1); }
console.log("Logged in as admin:", data.user.email);
const cookieHeader = capturedCookies.map(c => `${c.name}=${c.value}`).join("; ");
const fs = await import("fs");
fs.writeFileSync("/tmp/admin_cookie.txt", cookieHeader);
console.log("Admin cookie saved");
