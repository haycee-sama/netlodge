import * as React from "react";
import type { Metadata } from "next";
import { RoleShell } from "@/components/shared/role-shell";
import { sanitizeError } from "@/lib/utils/error-sanitize";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return <RoleShell role="student">{children}</RoleShell>;
}
