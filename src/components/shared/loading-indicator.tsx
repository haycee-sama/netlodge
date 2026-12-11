import * as React from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type LoadingSize = "xs" | "sm" | "md" | "lg";
const sizes: Record<LoadingSize, string> = { xs: "h-3 w-3", sm: "h-4 w-4", md: "h-6 w-6", lg: "h-9 w-9" };

/** Use xs/sm in controls, md in cards/panels, lg only for page-level waits. */
export function LoadingIndicator({ size = "sm", label = "Loading", className }: { size?: LoadingSize; label?: string; className?: string }) {
  return <span role="status" aria-label={label} className={cn("inline-flex items-center justify-center", className)}><LoaderCircle aria-hidden className={cn("animate-spin text-current", sizes[size])} /><span className="sr-only">{label}</span></span>;
}
