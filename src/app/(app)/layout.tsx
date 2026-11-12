"use client";

/**
 * Layout for authenticated app routes.
 *
 * Uses the pathname to determine which RoleShell role to render. Each role's
 * shell enforces client-side redirects when the session role doesn't match
 * (a student visiting /admin is redirected to /student). Server-side
 * authorization (requirePermission + RLS) is the actual security boundary.
 */
import * as React from "react";
import { usePathname } from "next/navigation";
import { RoleShell } from "@/components/shared/role-shell";
import type { UserRole } from "@/lib/types";

function roleForPath(pathname: string): UserRole {
  if (pathname.startsWith("/admin")) return "super_admin";
  if (pathname.startsWith("/landlord")) return "landlord";
  if (pathname.startsWith("/agent")) return "agent";
  if (pathname.startsWith("/manager")) return "manager";
  // default student for /student/*
  return "student";
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const role = roleForPath(pathname);
  return <RoleShell role={role}>{children}</RoleShell>;
}
