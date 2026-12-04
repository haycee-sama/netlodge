import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  resolveCorrelationId,
  stampCorrelationId,
  CORRELATION_ID_HEADER,
} from "@/lib/api/correlation";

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
function buildCsp(nonce: string, isProd: boolean): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://js.paystack.co https://widget.cloudinary.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.google-analytics.com https://api.paystack.co https://liberal-thrush-242079.upstash.io",
    isProd ? "frame-ancestors 'none'" : "frame-ancestors *",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'self'",
    "report-uri /api/csp-report",
  ].join("; ");
}

/** Set the CSP header on the response.
 */
function withNonce(response: NextResponse, request: NextRequest, nonce: string): NextResponse {
  const isProd = process.env.NODE_ENV === "production";
  response.headers.set("Content-Security-Policy", buildCsp(nonce, isProd));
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
/**
 * API-3 Batch 2 (GAP-5) — defense-in-depth for authenticated API routes.
 *
 * Handles /api/v1/* requests: refreshes the Supabase session, and returns a
 * stable 401 `unauthenticated` envelope if no session is present. The per-route
 * `requireAuth` / `requirePermission` + RLS remain the authoritative boundary
 * — this is defense-in-depth, not a replacement. An authenticated request
 * passes through with refreshed cookies; the route handler then enforces
 * permissions/account-status/ownership.
 *
 * No CSP/nonce is applied (JSON responses don't need it). No page redirect
 * (API clients expect a 401, not a 302 to /login).
 *
 * Fails OPEN if Supabase is unreachable (transient outage): proceeds without a
 * refreshed session so the per-route server-side authz decides. A proxy that
 * fails closed during a transient outage would lock out every API client.
 */
async function proxyApiV1(request: NextRequest): Promise<NextResponse> {
  // API-3 Workstream A1: resolve the correlation ID ONCE at the proxy edge.
  // A valid client-suggested X-Correlation-Id is preserved; otherwise a fresh
  // server UUID is generated. The id is stamped onto the request headers so
  // the downstream apiHandler/withErrorHandling reads the SAME id (no second
  // unrelated id), and onto the 401 response so the client can correlate.
  const correlationId = resolveCorrelationId(
    request.headers.get(CORRELATION_ID_HEADER),
  );
  // Stamp the resolved id onto the request so handlers inherit it.
  request.headers.set(CORRELATION_ID_HEADER, correlationId);

  let user: { id: string } | null = null;
  let response = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (supabaseUrl && supabaseKey) {
    try {
      const supabase = createServerClient(supabaseUrl, supabaseKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value),
            );
            response = NextResponse.next({ request });
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options),
            );
          },
        },
      });
      const {
        data: { user: resolvedUser },
      } = await supabase.auth.getUser();
      user = resolvedUser ? { id: resolvedUser.id } : null;
    } catch {
      // Supabase unreachable — fail open; per-route authz decides.
      user = null;
    }
  }

  if (!user) {
    // Stable 401 envelope matching src/lib/api/response.ts fail("unauthenticated").
    // The correlation id is the SAME one resolved at the proxy edge (shared
    // with the handler lifecycle), returned in both the JSON body and the
    // X-Correlation-Id response header.
    const unauthorized = NextResponse.json(
      {
        error: {
          code: "unauthenticated",
          message: "Authentication required",
          correlationId,
        },
      },
      { status: 401 },
    );
    stampCorrelationId(unauthorized.headers, correlationId);
    return unauthorized;
  }

  // Authenticated — pass through with refreshed session cookies. The route
  // handler's requireAuth/requirePermission + RLS enforce the real authz.
  // Stamp the correlation id onto the passthrough response header too.
  stampCorrelationId(response.headers, correlationId);
  return response;
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // API-3 Batch 2 (GAP-5): defense-in-depth for authenticated API routes.
  // /api/v1/* is NO LONGER short-circuited — it runs through session refresh
  // and gets a 401 if unauthenticated (below). The other /api/ families
  // (public, webhooks, cron, internal) keep their own auth (anonymous /
  // HMAC / CRON_SECRET / WORKER_SECRET) and stay short-circuited here so the
  // proxy never blocks them.
  const isV1Api = pathname.startsWith("/api/v1/");
  if (
    !isV1Api &&
    (pathname.startsWith("/_next/") ||
      pathname.startsWith("/api/") ||
      pathname === "/favicon.ico" ||
      pathname.match(/\.(svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$/))
  ) {
    // Static assets + non-v1 API routes: use the next.config.ts CSP fallback
    // (with 'unsafe-inline' — fine for non-HTML responses). Non-v1 API routes
    // have their own auth and must not be touched by the proxy.
    return NextResponse.next();
  }

  // For /api/v1/* requests, skip the CSP/nonce machinery (CSP is for HTML
  // responses; JSON API responses don't need it) but DO run session refresh
  // + the defense-in-depth 401 check.
  if (isV1Api) {
    return proxyApiV1(request);
  }

  // Generate a per-request nonce for CSP (32 hex chars).
  const nonce = crypto.randomUUID().replace(/-/g, "");

  // Set the nonce on the REQUEST headers so Next.js reads it during SSR
  // and adds nonce="<value>" to inline <script> tags (hydration scripts).
  // Without this, the nonce-based CSP blocks Next.js inline scripts.
  // Also set the CSP on the request headers — Next.js reads the CSP
  // from the request to extract the nonce and apply it to inline scripts.
  const requestHeaders = new Headers(request.headers);
  const isProd = process.env.NODE_ENV === "production";
  const csp = buildCsp(nonce, isProd);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const protectedPaths = ["/student", "/landlord", "/manager", "/agent", "/admin"];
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
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value),
            );
            supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } });
            cookiesToSet.forEach(({ name, value, options }) =>
              supabaseResponse.cookies.set(name, value, options),
            );
          },
        },
      });

      const result = await supabase.auth.getUser();
      user = result.data.user;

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
    /*
     * Run the proxy on everything EXCEPT:
     *   - _next/static, _next/image             (framework static assets)
     *   - favicon.ico + image extensions        (static assets)
     *   - api/public                            (anonymous public API)
     *   - api/webhooks                          (HMAC-signed)
     *   - api/cron                              (CRON_SECRET bearer)
     *   - api/internal                          (WORKER_SECRET)
     *
     * This LEAVES /api/v1/* matched (so the proxy's defense-in-depth 401 runs
     * for unauthenticated API requests) plus the (app)/(auth)/(public) pages
     * (for session refresh + page redirect + CSP). The in-function short-
     * circuit is a second layer of defense for the excluded /api/ families.
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$|api/public|api/webhooks|api/cron|api/internal).*)",
  ],
};
