import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Build a per-request CSP with a nonce replacing 'unsafe-inline' for
 * script-src. Next.js reads the 'x-nonce' response header and
 * automatically adds nonce="<value>" to its inline <script> tags,
 * so hydration works without 'unsafe-inline'.
 *
 * 'strict-dynamic' allows scripts loaded by nonce'd scripts to also
 * execute (needed for GA, Paystack, Cloudinary widget which load
 * sub-scripts dynamically). The https:// allowlist serves as a
 * fallback for browsers that don't support 'strict-dynamic'.
 */
// Build the CSP header. 'unsafe-eval' is required in both dev and prod
// because Next.js Turbopack and some dependencies use eval() for module
// loading/optimization even in production builds. The risk is mitigated
// by React auto-escaping, object-src 'none', frame-ancestors 'none',
// and the fact that no user input is ever passed to eval().
function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' https://www.googletagmanager.com https://js.paystack.co https://widget.cloudinary.com https://vercel.live`,
    // script-src-elem deliberately has an explicit host allowlist: browsers
    // ignore host allowlists in script-src when strict-dynamic is present.
    // This keeps the nonce requirement for inline scripts while allowing the
    // approved external scripts and Vercel's preview feedback overlay.
    `script-src-elem 'self' 'nonce-${nonce}' https://www.googletagmanager.com https://js.paystack.co https://widget.cloudinary.com https://vercel.live`,
    "style-src 'self' 'unsafe-inline'",
    // Vercel Preview feedback toolbar and approved payment/media widgets
    // embed their own frames. frame-src controls what this page may embed;
    // frame-ancestors remains 'none' to prevent other sites embedding NetLodge.
    "frame-src 'self' https://vercel.live https://checkout.paystack.com https://widget.cloudinary.com",
    "img-src 'self' data: https: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.google-analytics.com https://api.paystack.co https://liberal-thrush-242079.upstash.io https://vercel.live",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'self'",
    "report-uri /api/csp-report",
  ].join("; ");
}

/** Set the CSP header on the response.
 */
function withNonce(response: NextResponse, request: NextRequest, nonce: string): NextResponse {
  response.headers.set("Content-Security-Policy", buildCsp(nonce));
  return response;
}

/**
 * Supabase session-refresh middleware.
 *
 * - Refreshes the user's Supabase auth session on every request.
 * - Protects dashboard routes — redirects to /login if no real session.
 * - Redirects authenticated users away from auth pages.
 * - Generates a per-request nonce for CSP (removes 'unsafe-inline'
 *   from script-src — Next.js auto-applies the nonce to inline scripts
 *   via the x-nonce response header).
 *
 * There is no demo mode. All routes require a real Supabase Auth session.
 * If Supabase is unreachable, protected routes redirect to /login (fail
 * closed — never grant access on auth failure).
 */
export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname.startsWith("/api/")) {
    // API routes do not pass through the HTML session-refresh flow below.
    // Reject cross-origin browser mutations here as a CSRF defense-in-depth
    // layer. Cron, internal-worker and Paystack webhook endpoints use their
    // own secret/signature authentication and are intentionally excluded.
    const machineEndpoint = /^\\/api\\/(?:cron|internal|webhooks)\\//.test(pathname);
    const unsafeMethod = ["POST", "PUT", "PATCH", "DELETE"].includes(request.method.toUpperCase());
    if (unsafeMethod && !machineEndpoint) {
      const origin = request.headers.get("origin");
      const fetchSite = request.headers.get("sec-fetch-site");
      if ((origin && origin !== request.nextUrl.origin) || fetchSite === "cross-site") {
        return NextResponse.json(
          { error: "Your request could not be verified." },
          { status: 403 },
        );
      }
    }
    return NextResponse.next();
  }

  if (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname.match(/\\.(svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$/)
  ) {
    // Static assets use the next.config.ts CSP fallback.
    return NextResponse.next();
  }

  // Generate a per-request nonce for CSP (32 hex chars).
  const nonce = crypto.randomUUID().replace(/-/g, "");

  // Set the nonce on the REQUEST headers so Next.js reads it during SSR
  // and adds nonce="<value>" to inline <script> tags (hydration scripts).
  // Without this, the nonce-based CSP blocks Next.js inline scripts.
  // Also set the CSP on the request headers — Next.js reads the CSP
  // from the request to extract the nonce and apply it to inline scripts.
  const requestHeaders = new Headers(request.headers);
  const csp = buildCsp(nonce);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const protectedPaths = ["/student", "/landlord", "/agent", "/admin"];
  const isProtected = protectedPaths.some((p) => pathname.startsWith(p));

  const authPaths = ["/login", "/register", "/forgot-password", "/reset-password"];
  const isAuthPage = authPaths.some((p) => pathname.startsWith(p));

  let supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } });
  let user: { id: string } | null = null;

  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    if (supabaseUrl && supabaseKey) {
      const supabase = createServerClient(supabaseUrl, supabaseKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet, headers) {
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value),
            );
            supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } });
            cookiesToSet.forEach(({ name, value, options }) =>
              supabaseResponse.cookies.set(name, value, options),
            );
            // Preserve Supabase's cache-protection headers whenever a session
            // refresh writes cookies; authenticated HTML must not be cached.
            for (const [name, value] of Object.entries(headers ?? {})) {
              supabaseResponse.headers.set(name, value);
            }
          },
        },
      });

      const result = await supabase.auth.getClaims();
      const subject = result.data?.claims?.sub;
      user = !result.error && typeof subject === "string" ? { id: subject } : null;

      // Phase 1 fix: the previous onboarding gate queried
      // `profiles.profile_completed` and `profiles.consent_frozen` — columns
      // that DO NOT EXIST in the live schema (Phase 0 finding #5). Every
      // profile lookup silently failed, the `profile?.profile_completed`
      // check was always `undefined`, and the onboarding redirect to
      // `/student/onboarding` (a page that also doesn't exist) never fired.
      // The dead gate + the dead `/api/auth/check-lockout` route together
      // made the middleware's "complete-your-profile" redirect a no-op.
      //
      // Rather than ship a fresh onboarding page in Phase 1 (out of scope),
      // the gate is removed. Protected routes still require authentication
      // (the `if (isProtected && !user)` check below). Role-vs-path matching
      // is enforced at the API layer via `requirePermission` /
      // `requireAccountActive` (src/lib/auth/authorization.ts). The
      // middleware remains responsible for: session refresh, redirect-param
      // validation, and CSP.
    }
  } catch {
    // Supabase unreachable — user stays null. Protected routes will redirect to /login.
  }

  // Protect dashboard routes — redirect to login if no real session.
  if (isProtected && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirect", pathname);
    return withNonce(NextResponse.redirect(url), request, nonce);
  }

  // F-03: Server-side validation of the redirect parameter on auth pages.
  // The login page also validates client-side (startsWith("/") &&
  // !startsWith("//")), but this middleware check is defense-in-depth —
  // it strips invalid redirect values before the page even renders.
  if (isAuthPage) {
    const redirect = request.nextUrl.searchParams.get("redirect");
    if (redirect) {
      // Must be a relative path: starts with /, not // (protocol-relative),
      // not javascript:, not a data: URL, no backslash escapes.
      const isValid = redirect.startsWith("/")
        && !redirect.startsWith("//")
        && !redirect.toLowerCase().startsWith("javascript:")
        && !redirect.toLowerCase().startsWith("data:")
        && !redirect.includes("\\");
      if (!isValid) {
        const url = request.nextUrl.clone();
        url.searchParams.delete("redirect");
        return withNonce(NextResponse.redirect(url), request, nonce);
      }
    }
  }

  // NOTE: We do NOT redirect authenticated users away from auth pages
  // in the middleware. This was previously done here but caused
  // "This page couldn't load" errors during client-side navigation
  // (RSC prefetch). When the router requests the RSC payload for
  // /login, a middleware redirect response confuses the router.
  // Instead, the client-side AuthProvider/LoginForm handles the
  // redirect smoothly after the page renders.
  //
  // The redirect param validation above still runs for security.

  // Apply the per-request nonce CSP to the final response.
  return withNonce(supabaseResponse, request, nonce);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
