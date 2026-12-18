"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { createClient } from "@/lib/supabase/client";
import { formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  data?: { href?: string | null } | null;
  /** Phase 1 fix: notifications table uses `read_at timestamptz` (nullable),
   *  not `read boolean`. Null = unread; non-null = read timestamp. */
  read_at: string | null;
  created_at: string;
}

const TYPE_ICON: Record<string, string> = {
  booking_update: "Bookings",
  payment_update: "Payments",
  verification_update: "Verification",
  "verification.case.assigned": "Verification",
  "verification.case.reassigned": "Verification",
  booking_confirmation: "Bookings",
  booking_cancellation: "Bookings",
  payment_success: "Payments",
  payment_failure: "Payments",
  payment_late_success: "Payments",
  refund: "Refunds",
  "refund.requested": "Refunds",
  "refund.approved": "Refunds",
  "refund.rejected": "Refunds",
  "refund.processed": "Refunds",
  "refund.failed": "Refunds",
  payout_update: "Payouts",
  payout_settlement: "Payouts",
  assignment: "Assignments",
  "assignment.created": "Assignments",
  "assignment.approved": "Assignments",
  "assignment.revoked": "Assignments",
  property_update: "Property",
  maintenance_update: "Maintenance",
  complaint_update: "Complaints",
  inspection_update: "Inspections",
  team_task_update: "Team tasks",
  "support.ticket.created": "Support",
  "support.ticket.assigned": "Support",
  "support.ticket.reassigned": "Support",
  "support.ticket.responded": "Support",
  "support.ticket.escalated": "Support",
  "support.ticket.resolved": "Support",
  "support.ticket.closed": "Support",
  "support.ticket.reopened": "Support",
  message: "Messages",
  system: "System",
  promotion: "Promotions",
};

export function NotificationBell({ notificationsHref }: { notificationsHref: string }) {
  const [items, setItems] = React.useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [open, setOpen] = React.useState(false);

  const fetchNotifications = React.useCallback(async () => {
    try {
      const supabase = createClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        setItems([]);
        setUnreadCount(0);
        return;
      }

      // notifications.user_id stores profiles.id, not auth.users.id.
      // Resolve the caller's own profile before querying the inbox.
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("id")
        .eq("auth_user_id", user.id)
        .maybeSingle();
      if (profileError || !profile) throw new Error("Could not resolve notification recipient");

      const [listResult, unreadResult] = await Promise.all([
        supabase.from("notifications").select("id,type,title,body,data,read_at,created_at").eq("user_id", profile.id).order("created_at", { ascending: false }).limit(8),
        supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", profile.id).is("read_at", null),
      ]);
      if (listResult.error || unreadResult.error) throw listResult.error ?? unreadResult.error;
      const notifs = (listResult.data ?? []).map((row) => ({ ...row, href: typeof (row.data as any)?.href === "string" ? (row.data as any).href : null })) as NotificationItem[];
      setItems(notifs);
      setUnreadCount(unreadResult.count ?? 0);
    } catch {
      // silent fail — dropdown will show empty state
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    fetchNotifications();

    // Supabase Realtime — subscribe to new notifications for this user
    // Replaces the 30s polling with instant push updates.
    let channel: any = null;
    let pollInterval: ReturnType<typeof setInterval> | null = null;

    (async () => {
      try {
        const supabase = createClient();
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) return;
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("id")
          .eq("auth_user_id", user.id)
          .maybeSingle();
        if (profileError || !profile) return;

        // Realtime filters must use profiles.id, matching notifications.user_id.
        channel = supabase
          .channel(`notifications:${profile.id}`)
          .on("postgres_changes",
            { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${profile.id}` },
            () => {
              // Re-fetch the first page and exact unread count. This also
              // deduplicates reconnect/replay events from Supabase Realtime.
              void fetchNotifications();
            })
          .on("postgres_changes",
            { event: "UPDATE", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` },
            (payload: any) => {
              const updated = payload.new as NotificationItem;
              setItems((prev) => prev.map((n) => n.id === updated.id ? { ...n, ...updated, href: typeof (updated.data as any)?.href === "string" ? (updated.data as any).href : n.href } : n));
              void fetchNotifications();
            })
          .subscribe();

        // Fallback: poll every 60s as a safety net (in case realtime disconnects)
        pollInterval = setInterval(fetchNotifications, 60_000);
      } catch {
        // If realtime fails, fall back to polling
        pollInterval = setInterval(fetchNotifications, 30_000);
      }
    })();

    return () => {
      if (channel) {
        const supabase = createClient();
        supabase.removeChannel(channel);
      }
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [fetchNotifications]);

  async function markAsRead(id: string) {
    try {
      const response = await fetch(`/api/v1/notifications/${id}/read`, { method: "POST" });
      if (!response.ok) throw new Error("Could not mark notification as read");
      const now = new Date().toISOString();
      setItems((arr) => arr.map((n) => n.id === id ? { ...n, read_at: now } : n));
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch {
      // silent
    }
  }

  async function markAllAsRead() {
    try {
      if (unreadCount === 0) return;
      const response = await fetch("/api/v1/notifications/read-all", { method: "POST" });
      if (!response.ok) throw new Error("Could not mark all as read");
      const nowIso = new Date().toISOString();
      setItems((arr) => arr.map((n) => ({ ...n, read_at: n.read_at ?? nowIso })));
      setUnreadCount(0);
      toast.success("All notifications marked as read");
    } catch {
      toast.error("Could not mark all as read");
    }
  }

  return (
    <DropdownMenu open={open} onOpenChange={(next) => { setOpen(next); if (next) void fetchNotifications(); }}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
          className="relative"
        >
          <Bell className="h-4 w-4" aria-hidden />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground" aria-hidden>
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-semibold">Notifications</span>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllAsRead}
              className="text-xs text-primary hover:underline"
            >
              Mark all read
            </button>
          )}
        </div>

        <div className="max-h-80 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No notifications
            </div>
          ) : (
            items.map((n) => (
              <DropdownMenuItem
                key={n.id}
                className="flex flex-col items-start gap-0.5 border-b px-3 py-2.5 last:border-0"
                onClick={() => {
                  if (n.read_at === null) markAsRead(n.id);
                  setOpen(false);
                }}
                asChild
              >
                {n.href ? (
                  <Link href={n.href}>
                    <div className="flex w-full items-start gap-2">
                      <span className="mt-0.5 text-base" aria-hidden>{TYPE_ICON[n.type] ?? "System"}</span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <p className={cn("text-xs", n.read_at === null && "font-semibold")}>{n.title}</p>
                          {n.read_at === null && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />}
                        </div>
                        <p className="text-xs text-muted-foreground line-clamp-2">{n.body}</p>
                        <p className="text-[10px] text-muted-foreground">{formatRelativeTime(n.created_at)}</p>
                      </div>
                    </div>
                  </Link>
                ) : (
                  <div>
                    <div className="flex w-full items-start gap-2">
                      <span className="mt-0.5 text-base" aria-hidden>{TYPE_ICON[n.type] ?? "System"}</span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <p className={cn("text-xs", n.read_at === null && "font-semibold")}>{n.title}</p>
                          {n.read_at === null && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />}
                        </div>
                        <p className="text-xs text-muted-foreground line-clamp-2">{n.body}</p>
                        <p className="text-[10px] text-muted-foreground">{formatRelativeTime(n.created_at)}</p>
                      </div>
                    </div>
                  </div>
                )}
              </DropdownMenuItem>
            ))
          )}
        </div>

        <DropdownMenuSeparator className="my-0" />
        <DropdownMenuItem asChild className="justify-center py-2 text-sm font-medium text-primary">
          <Link href={notificationsHref} onClick={() => setOpen(false)}>
            View all notifications
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
