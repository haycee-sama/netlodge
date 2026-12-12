import * as React from "react";
import { NetLodgeLoader } from "@/components/shared/netlodge-loader";
import { cn } from "@/lib/utils";

interface WorkspaceLoadingScreenProps {
  message?: string;
  fullPage?: boolean;
  className?: string;
}

/**
 * Shared authenticated-workspace loading surface.
 *
 * Always uses the same branded orbit animation and NetLodge mark as the
 * public app-level loader. Keep page-specific loading states routed through
 * this component so the brand and animation cannot drift between workspaces.
 */
export function WorkspaceLoadingScreen({
  message = "Loading your workspace",
  fullPage = true,
  className,
}: WorkspaceLoadingScreenProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-5 text-center",
        fullPage ? "min-h-screen bg-background px-6" : "min-h-[240px] px-4 py-12",
        className,
      )}
    >
      <NetLodgeLoader size={96} label={message} className="scale-[0.72] sm:scale-90 md:scale-100" />
      <p className="text-sm text-muted-foreground" aria-live="polite">{message}</p>
    </div>
  );
}
