import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Supabase session-refresh middleware.
 *
 * - Refreshes the user's Supabase auth session on every request.
 * - Protects dashboard routes — redirects to /login if no real session.
 * - Redirects authenticated users away from auth pages.
 *
 * There is no demo mode. All routes require a real Supabase Auth session.
 * If Supabase is unreachable, protected routes redirect to /login (fail
 * closed — never grant access on auth failure).
 */
export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/api/") ||
    pathname === "/favicon.ico" ||
    pathname.match(/\.(svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$/)
  ) {
    return NextResponse.next();
  }

  const protectedPaths = ["/student", "/landlord", "/manager", "/agent", "/admin"];
  const isProtected = protectedPaths.some((p) => pathname.startsWith(p));

  const authPaths = ["/login", "/register", "/forgot-password", "/reset-password"];
  const isAuthPage = authPaths.some((p) => pathname.startsWith(p));

  let supabaseResponse = NextResponse.next({ request });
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
            supabaseResponse = NextResponse.next({ request });
            cookiesToSet.forEach(({ name, value, options }) =>
              supabaseResponse.cookies.set(name, value, options),
            );
          },
        },
      });

      const result = await supabase.auth.getUser();
      user = result.data.user;

      // KYC / Onboarding gate: after authentication, check if the user has
      // completed onboarding (profile_completed = true). If not, redirect to
      // the role-specific onboarding page before they can access any dashboard.
      // Admin roles (super_admin, verification_officer, support_staff,
      // finance_admin) are EXEMPT from onboarding — they don't have
      // student/landlord profiles to complete.
      if (user && isProtected) {
        // Allow access to the onboarding pages themselves
        const onboardingPaths = ["/student/onboarding", "/landlord/onboarding", "/manager/onboarding", "/agent/onboarding"];
        const isOnboardingPage = onboardingPaths.some((p) => pathname.startsWith(p));
        // Allow access to settings/profile pages
        const isSettingsPage = pathname.endsWith("/settings") || pathname.endsWith("/profile");

        if (!isOnboardingPage && !isSettingsPage) {
          try {
            // GA-AUTH-001 FIX: Resolve the highest-privilege role when a user has
            // multiple roles (e.g., a super_admin who also has a secondary
            // `student` role from registration). Previously we read roles[0]?.role
            // which returned whatever role Postgres returned first — often
            // `student` for admins, causing them to be misidentified and
            // redirected to /student/onboarding.
            //
            // Migration 0018_fix_registration_role.sql assigns a secondary
            // `student` role to non-student marketplace users (landlord,
            // manager, agent). Admin roles (super_admin, verification_officer,
            // support_staff, finance_admin) are NEVER auto-assigned — they are
            // inserted manually by an existing super_admin. As a result, an
            // admin user typically has 2-3 rows in user_roles, and the first
            // row returned by Postgres is not guaranteed to be the
            // highest-privilege one.
            //
            // The fix: sort roles by privilege priority (highest first) and
            // pick the first. This guarantees admins are correctly identified
            // as admins, exempting them from the student onboarding gate.
            const ROLE_PRIORITY: Record<string, number> = {
              super_admin: 7,
              finance_admin: 6,
              support_staff: 5,
              verification_officer: 4,
              landlord: 3,
              property_manager: 3, // alias for "manager"
              manager: 3,
              agent: 2,
              student: 1,
            };
            const { data: roles } = await supabase
              .from("user_roles")
              .select("role")
              .eq("user_id", user.id);
            const dbRole = (roles ?? [])
              .map((r) => r.role)
              .sort((a, b) => (ROLE_PRIORITY[b] ?? 0) - (ROLE_PRIORITY[a] ?? 0))[0] ?? "student";
            // Normalize: DB uses 'property_manager', code uses 'manager'
            const role = dbRole === "property_manager" ? "manager" : dbRole;

            // Admin roles skip onboarding entirely
            const adminRoles = ["super_admin", "verification_officer", "support_staff", "finance_admin"];
            const isAdmin = adminRoles.includes(role);

            if (!isAdmin) {
              const { data: profile } = await supabase
                .from("profiles")
                .select("profile_completed")
                .eq("id", user.id)
                .single();

              if (profile && !profile.profile_completed) {
                // Bug 1 fix: If the user is a landlord with properties,
                // they've clearly completed onboarding — don't redirect.
                // This prevents landlords with existing properties from
                // being trapped at the onboarding page due to a missing
                // profile_completed flag.
                if (role === "landlord") {
                  const { count: propertyCount } = await supabase
                    .from("properties")
                    .select("id", { count: "exact", head: true })
                    .eq("landlord_id", user.id);
                  if ((propertyCount ?? 0) > 0) {
                    // Landlord has properties — auto-fix profile_completed
                    // and allow access (don't block on a stale flag)
                    await supabase
                      .from("profiles")
                      .update({ profile_completed: true, updated_at: new Date().toISOString() })
                      .eq("id", user.id);
                  } else {
                    // No properties — redirect to onboarding
                    const url = request.nextUrl.clone();
                    url.pathname = "/landlord/onboarding";
                    url.searchParams.set("redirect", pathname);
                    return NextResponse.redirect(url);
                  }
                } else {
                  // Map role to onboarding route — BUT only for student and
                  // landlord (they have onboarding pages). Manager and agent
                  // don't have onboarding pages, so exempt them from the gate.
                  if (role === "student" || role === "landlord") {
                    const routeMap: Record<string, string> = {
                      student: "/student/onboarding",
                      landlord: "/landlord/onboarding",
                    };
                    const targetRoute = routeMap[role] ?? "/student/onboarding";

                    const url = request.nextUrl.clone();
                    url.pathname = targetRoute;
                    url.searchParams.set("redirect", pathname);
                    return NextResponse.redirect(url);
                  }
                  // property_manager and agent: no onboarding page exists.
                  // Let them through to their dashboard directly.
                }
              }
            }
          } catch {
            // If profile check fails (DB unreachable), allow access — fail open
          }
        }
      }
    }
  } catch {
    // Supabase unreachable — user stays null. Protected routes will redirect to /login.
  }

  // Protect dashboard routes — redirect to login if no real session.
  if (isProtected && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirect", pathname);
    return NextResponse.redirect(url);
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
        return NextResponse.redirect(url);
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

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
