"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Bell, CheckCheck, Check } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface Notification {
  id: string;
  type: string;
  title: string | null;
  body: string | null;
  data: { href?: string } | null;
  read_at: string | null;
  created_at: string;
}

const TYPE_LINKS: Record<string, string> = {
  booking_update: "/student/bookings",
  payment_update: "/student/bookings",
  verification_update: "/student/kyc",
  message: "/student/messages",
  system: "/student",
};

export default function StudentNotificationsPage() {
  const [notifs, setNotifs] = React.useState<Notification[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<"all" | "unread">("all");

  async function refresh() {
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { data, error } = await supabase
        .from("notifications").select("id, type, title, body, data, read_at, created_at")
        .order("created_at", { ascending: false }).limit(50);
      if (error) setError(error.message);
      else { setNotifs(data ?? []); setError(null); }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { refresh(); }, []);

  async function markAsRead(id: string) {
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
      setNotifs(prev => prev.map(n => n.id === id ? { ...n, read_at: new Date().toISOString() } : n));
    } catch { toast.error("Could not mark as read"); }
  }

  async function markAllAsRead() {
    const unread = notifs.filter(n => !n.read_at);
    if (unread.length === 0) return;
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const nowIso = new Date().toISOString();
      for (const n of unread) {
        await supabase.from("notifications").update({ read_at: nowIso }).eq("id", n.id);
      }
      setNotifs(prev => prev.map(n => ({ ...n, read_at: n.read_at ?? nowIso })));
      toast.success(`Marked ${unread.length} as read`);
    } catch { toast.error("Could not mark all as read"); }
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const filtered = filter === "unread" ? notifs.filter(n => !n.read_at) : notifs;
  const unreadCount = notifs.filter(n => !n.read_at).length;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Notifications" title="Your notifications" description="Recent platform notifications." />
      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : (
        <>
          {/* Filter + actions */}
          <div className="flex items-center justify-between">
            <div className="flex gap-2">
              <Button variant={filter === "all" ? "default" : "outline"} size="sm" onClick={() => setFilter("all")}>All ({notifs.length})</Button>
              <Button variant={filter === "unread" ? "default" : "outline"} size="sm" onClick={() => setFilter("unread")}>Unread ({unreadCount})</Button>
            </div>
            {unreadCount > 0 && (
              <Button variant="ghost" size="sm" onClick={markAllAsRead}>
                <CheckCheck className="mr-1 h-4 w-4" aria-hidden /> Mark all read
              </Button>
            )}
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={<Bell className="h-5 w-5" aria-hidden />} title={filter === "unread" ? "No unread notifications" : "No notifications"} description={filter === "unread" ? "You're all caught up." : "You'll see notifications here when something happens."} />
          ) : (
            <div className="space-y-2">
              {filtered.map(n => {
                const href = n.data?.href ?? TYPE_LINKS[n.type] ?? null;
                const inner = (
                  <CardContent className={cn("p-3", !n.read_at && "bg-primary/5")}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className={cn("text-sm", !n.read_at && "font-semibold")}>{n.title ?? n.type.replace(/_/g, " ")}</p>
                        {n.body && <p className="mt-1 text-sm text-muted-foreground line-clamp-2">{n.body}</p>}
                        <p className="mt-1 text-xs text-muted-foreground">{new Date(n.created_at).toLocaleString()}</p>
                      </div>
                      {!n.read_at && (
                        <Button variant="ghost" size="sm" onClick={(e) => { e.preventDefault(); e.stopPropagation(); markAsRead(n.id); }} className="shrink-0">
                          <Check className="h-4 w-4" aria-hidden />
                        </Button>
                      )}
                    </div>
                  </CardContent>
                );
                return href ? (
                  <Link key={n.id} href={href} onClick={() => { if (!n.read_at) markAsRead(n.id); }}>
                    <Card className="transition-colors hover:bg-muted/20">{inner}</Card>
                  </Link>
                ) : (
                  <Card key={n.id}>{inner}</Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
