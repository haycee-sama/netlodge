import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * OAuth / email-confirmation callback (server-side route handler).
 *
 * GA-AUTH-002 FIX: Previously this was a client-side page.tsx that called
 * `supabase.auth.exchangeCodeForSession(window.location.href)` inside a
 * useEffect. That raced with browser-side session detection and produced
 * the "PKCE code verifier not found in storage" error after Google OAuth.
 *
 * The fix: handle the code exchange server-side, before any client JS
 * loads. The PKCE code_verifier was stored in cookies by `signInWithOAuth`
 * (using @supabase/ssr's createBrowserClient), so the server-side client
 * (which also reads cookies) can find it and complete the exchange
 * atomically.
 *
 * Flow:
 *   1. signInWithGoogle() → signInWithOAuth({ redirectTo: /auth/callback })
 *   2. Browser → Google consent → Supabase callback → /auth/callback?code=...
 *   3. This route handler reads `code` from the URL
 *   4. Calls exchangeCodeForSession(code) server-side (cookies available)
 *   5. Redirects to the original `redirect` path (if safe) or role home
 *
 * The `redirect` query param is preserved through the OAuth flow so users
 * return to the page they were trying to access.
 */
export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const redirectPath = requestUrl.searchParams.get("redirect");
  const errorParam = requestUrl.searchParams.get("error");
  const errorDescription = requestUrl.searchParams.get("error_description");

  // If Supabase/Google returned an error, redirect to login with the error
  if (errorParam) {
    const loginUrl = new URL("/login", requestUrl.origin);
    loginUrl.searchParams.set("error", "oauth_failed");
    if (errorDescription) {
      loginUrl.searchParams.set("error_description", errorDescription);
    }
    return NextResponse.redirect(loginUrl);
  }

  // If no code, redirect to login
  if (!code) {
    const loginUrl = new URL("/login", requestUrl.origin);
    loginUrl.searchParams.set("error", "no_code");
    return NextResponse.redirect(loginUrl);
  }

  // Build the server-side Supabase client with cookie access.
  // This is the SAME storage that signInWithOAuth used to store the PKCE
  // code_verifier, so exchangeCodeForSession can find it.
  const cookieStore = await cookies();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    const loginUrl = new URL("/login", requestUrl.origin);
    loginUrl.searchParams.set("error", "config");
    return NextResponse.redirect(loginUrl);
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // setAll can throw when called from a Server Component that is
          // not in a dynamic route. The middleware refreshes sessions on
          // subsequent requests, so this is safe to ignore here.
        }
      },
    },
  });

  // Exchange the code for a session. This sets the session cookies.
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    // PKCE verifier missing, expired, or already consumed.
    // Redirect to login with a clear error message.
    const loginUrl = new URL("/login", requestUrl.origin);
    loginUrl.searchParams.set("error", "exchange_failed");
    loginUrl.searchParams.set("error_description", error.message);
    return NextResponse.redirect(loginUrl);
  }

  // Validate the redirect path. Must be a relative URL (defense-in-depth
  // against open redirect — middleware also validates this).
  const safeRedirect =
    redirectPath &&
    redirectPath.startsWith("/") &&
    !redirectPath.startsWith("//") &&
    !redirectPath.toLowerCase().startsWith("javascript:") &&
    !redirectPath.toLowerCase().startsWith("data:") &&
    !redirectPath.includes("\\")
      ? redirectPath
      : "/";

  // Redirect to the user's destination. The middleware will refresh the
  // session on the next request and route them based on their role.
  const targetUrl = new URL(safeRedirect, requestUrl.origin);
  return NextResponse.redirect(targetUrl);
}
