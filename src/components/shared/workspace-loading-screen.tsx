import * as React from "react";
import { Logo } from "@/components/shared/logo";
import { cn } from "@/lib/utils";

interface WorkspaceLoadingScreenProps {
  message?: string;
  fullPage?: boolean;
  className?: string;
}

/** One consistent NetLodge loading state for authenticated workspace transitions. */
export function WorkspaceLoadingScreen({
  message = "Loading your workspace",
  fullPage = true,
  className,
}: WorkspaceLoadingScreenProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center gap-5 text-center",
        fullPage ? "min-h-screen bg-background px-6" : "min-h-[240px] py-12",
        className,
      )}
    >
      <Logo variant="full" size="lg" />
      <div className="flex flex-col items-center gap-2">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary/25 border-t-primary" aria-hidden />
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}
