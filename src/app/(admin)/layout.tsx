"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { RoleShell } from "@/components/shared/role-shell";
import { useAuth } from "@/lib/auth/auth-context";
import type { UserRole } from "@/lib/types";
import { ADMIN_ROLES } from "@/lib/types";

/**
 * Admin layout.
 *
 * All four administrative roles (verification_officer, support_staff,
 * finance_admin, super_admin) live under the /admin route prefix.
 *
 * Super admin ALWAYS gets the super_admin shell — they have oversight
 * access to all sections and should never see a different role's sidebar.
 *
 * Other admin roles get the shell matching their role when viewing their
 * own section, or the path-inferred role when previewing another section.
 */
function inferRoleFromPath(pathname: string | null): UserRole {
  if (!pathname) return "super_admin";
  if (pathname.startsWith("/admin/verification")) return "verification_officer";
  if (pathname.startsWith("/admin/support")) return "support_staff";
  if (pathname.startsWith("/admin/finance")) return "finance_admin";
  return "super_admin";
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { session, isLoading } = useAuth();
  const pathRole = inferRoleFromPath(pathname);

  // Super admin always gets their own shell — they have oversight access
  // to all sections (verification, support, finance) and should never see
  // a different role's sidebar when navigating between sections.
  let shellRole: UserRole = pathRole;
  if (session && session.role === "super_admin") {
    shellRole = "super_admin";
  } else if (session && ADMIN_ROLES.includes(session.role)) {
    // For other admin roles, use their role when viewing their own section,
    // otherwise use the path's role (dev preview).
    if (inferRoleFromPath(homeRoute(session.role)) === pathRole) {
      shellRole = session.role;
    }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-label="Loading" />
      </div>
    );
  }

  return <RoleShell role={shellRole}>{children}</RoleShell>;
}

function homeRoute(role: UserRole): string {
  switch (role) {
    case "verification_officer":
      return "/admin/verification";
    case "support_staff":
      return "/admin/support";
    case "finance_admin":
      return "/admin/finance";
    case "super_admin":
      return "/admin";
    default:
      return "/admin";
  }
}
