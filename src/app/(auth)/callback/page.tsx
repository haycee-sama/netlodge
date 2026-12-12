"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import { useAuth } from "@/lib/auth/auth-context";
import { homeRouteForRole } from "@/lib/auth/permissions";
import { safeReturnTo } from "@/lib/auth/return-to";

/** Auth callback handler — Supabase redirects here after email verification or OAuth. */
export default function CallbackPage() {
  const router = useRouter();
  const { session, isLoading } = useAuth();

  React.useEffect(() => {
    if (!isLoading) {
      if (session) {
        const params = new URLSearchParams(window.location.search);
        router.replace(safeReturnTo(params.get("next") ?? params.get("redirect"), homeRouteForRole(session.role)));
      } else {
        // Check if we just completed a password reset (type=recovery)
        const url = new URL(window.location.href);
        const type = url.searchParams.get("type");
        if (type === "recovery") {
          router.replace("/reset-password");
        } else {
          router.replace("/login");
        }
      }
    }
  }, [isLoading, session, router]);

  return (
    <div className="flex min-h-[200px] items-center justify-center">
      <div className="space-y-2 text-center">
        <LoadingIndicator size="sm" label="Processing authentication" className="mx-auto text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Completing authentication...</p>
      </div>
    </div>
  );
}
