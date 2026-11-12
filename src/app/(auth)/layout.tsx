import * as React from "react";

/** Layout for authentication pages (login, register, etc.) */
import { Logo } from "@/components/shared/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-background to-muted/30 p-4">
      <a href="/" className="mb-8 flex items-center gap-2">
        <Logo />
      </a>
      <div className="w-full max-w-md">{children}</div>
    </div>
  );
}
