"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { Heart, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth/auth-context";
import { authHref } from "@/lib/auth/return-to";
import { toast } from "sonner";

interface SavedButtonProps {
  propertyId: string;
  className?: string;
  size?: "sm" | "md" | "lg";
}

/**
 * Heart-shaped save/unsave button for property cards.
 *
 * Phase 1 fix: the old implementation wrote directly to a `saved_properties`
 * table that DOES NOT EXIST in the live schema (Phase 0 finding #6). Every
 * save attempt failed with a PostgREST "relation does not exist" error
 * surfaced as a toast. The real table is `favourites` (migration 0007),
 * which is read/written by `/api/v1/student/favourites` (POST) and
 * `/api/v1/student/favourites/[id]` (DELETE). The button now uses those
 * HTTP endpoints instead of direct Supabase table writes.
 *
 * - For unauthenticated users: redirects to /register.
 * - For non-student users: shows a toast (only students can save).
 * - Prevents the click from navigating to the property detail page
 *   (stopPropagation + preventDefault).
 */
export function SavedButton({ propertyId, className, size = "md" }: SavedButtonProps) {
  const { session } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [savedId, setSavedId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [toggling, setToggling] = React.useState(false);

  // Check if this property is already saved (Phase 1 fix: via the favourites API).
  React.useEffect(() => {
    if (!session?.userId) {
      setLoading(false);
      return;
    }
    if (session.role !== "student") {
      setLoading(false);
      return;
    }
    fetch("/api/v1/student/favourites?per_page=50", { credentials: "include" })
      .then((r) => r.json().catch(() => null))
      .then((json: { data?: Array<{ id: string; property_id: string }> } | null) => {
        const match = json?.data?.find((f) => f.property_id === propertyId);
        setSavedId(match?.id ?? null);
      })
      .catch(() => {
        // silent — show unsaved state
      })
      .finally(() => setLoading(false));
  }, [propertyId, session?.userId, session?.role]);

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();

    if (!session?.userId) {
      router.push(authHref("/register", pathname || "/"));
      return;
    }
    if (session.role !== "student") {
      toast.error("Only students can save properties");
      return;
    }

    setToggling(true);
    try {
      if (savedId) {
        // Unsave via the favourites DELETE endpoint.
        const res = await fetch(`/api/v1/student/favourites/${savedId}`, {
          method: "DELETE",
          credentials: "include",
        });
        if (!res.ok && res.status !== 204) {
          const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          throw new Error(j?.error?.message ?? `HTTP ${res.status}`);
        }
        setSavedId(null);
      } else {
        // Save via the favourites POST endpoint.
        const res = await fetch("/api/v1/student/favourites", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ property_id: propertyId }),
        });
        if (res.status === 409) {
          // Already favourited (duplicate) — refresh state from the API.
          toast.success("Already in your shortlist");
          const listRes = await fetch("/api/v1/student/favourites?per_page=50", { credentials: "include" });
          const listJson = (await listRes.json().catch(() => null)) as { data?: Array<{ id: string; property_id: string }> } | null;
          const match = listJson?.data?.find((f) => f.property_id === propertyId);
          setSavedId(match?.id ?? null);
        } else if (!res.ok) {
          const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          throw new Error(j?.error?.message ?? `HTTP ${res.status}`);
        } else {
          const j = (await res.json().catch(() => null)) as { data?: { id: string } } | null;
          setSavedId(j?.data?.id ?? null);
          toast.success("Saved", { description: "Added to your shortlist." });
        }
      }
    } catch (e) {
      toast.error("Could not save", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setToggling(false);
    }
  }

  const saved = savedId !== null;
  const iconSize = size === "sm" ? "h-4 w-4" : size === "lg" ? "h-6 w-6" : "h-5 w-5";
  const btnSize = size === "sm" ? "h-8 w-8" : size === "lg" ? "h-11 w-11" : "h-9 w-9";

  return (
    <button
      onClick={toggle}
      disabled={loading || toggling}
      aria-label={saved ? "Remove from saved" : "Save property"}
      aria-pressed={saved}
      className={cn(
        "absolute right-3 top-3 flex items-center justify-center rounded-full border border-border bg-background/90 backdrop-blur-sm shadow-sm transition-all hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        btnSize,
        saved && "border-destructive/30 bg-destructive/10",
        className,
      )}
    >
      {loading || toggling ? (
        <Loader2 className={cn(iconSize, "animate-spin text-muted-foreground")} aria-hidden />
      ) : (
        <Heart
          className={cn(
            iconSize,
            "transition-colors",
            saved ? "fill-destructive text-destructive" : "text-foreground/70 hover:text-foreground",
          )}
          aria-hidden
        />
      )}
    </button>
  );
}
