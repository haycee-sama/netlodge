"use client";

import * as React from "react";
import { Megaphone, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export interface Announcement {
  id: string;
  title: string;
  body: string;
  severity: "info" | "warning" | "critical";
  audience: string;
  starts_at: string;
  ends_at: string;
}

/**
 * AnnouncementBanner — displays active system announcements for the
 * current user's audience. Queries system_announcements filtered by
 * audience (all + role-specific), active=true, and current time within
 * starts_at/ends_at window.
 *
 * Used on student and landlord dashboards.
 */
export function AnnouncementBanner({ audience }: { audience: "students" | "landlords" }) {
  const [announcements, setAnnouncements] = React.useState<Announcement[]>([]);
  const [dismissed, setDismissed] = React.useState<Set<string>>(new Set());

  React.useEffect(() => {
    const supabase = createClient();
    const now = new Date().toISOString();
    supabase
      .from("system_announcements")
      .select("id, title, body, severity, audience, starts_at, ends_at")
      .eq("active", true)
      .in("audience", ["all", audience])
      .lte("starts_at", now)
      .gte("ends_at", now)
      .order("starts_at", { ascending: false })
      .limit(5)
      .then(({ data }) => {
        if (data) setAnnouncements(data as Announcement[]);
      });
  }, [audience]);

  const visible = announcements.filter((a) => !dismissed.has(a.id));
  if (visible.length === 0) return null;

  return (
    <div className="space-y-2">
      {visible.map((a) => {
        const styles = {
          critical: "border-destructive/30 bg-destructive/5 text-destructive",
          warning: "border-warning/30 bg-warning/5 text-warning-foreground",
          info: "border-primary/20 bg-primary/5 text-primary",
        };
        const iconColor = {
          critical: "text-destructive",
          warning: "text-warning",
          info: "text-primary",
        };
        return (
          <div
            key={a.id}
            className={`relative rounded-lg border p-4 pr-10 ${styles[a.severity] || styles.info}`}
          >
            <div className="flex items-start gap-3">
              <Megaphone className={`h-5 w-5 flex-shrink-0 mt-0.5 ${iconColor[a.severity] || iconColor.info}`} />
              <div className="flex-1">
                <p className="font-semibold text-sm">{a.title}</p>
                {a.body && <p className="text-xs mt-1 opacity-90">{a.body}</p>}
              </div>
            </div>
            <button
              onClick={() => setDismissed((prev) => new Set(prev).add(a.id))}
              className="absolute top-3 right-3 text-muted-foreground hover:text-foreground"
              aria-label="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
