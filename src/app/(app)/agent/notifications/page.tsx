"use client";
import * as React from "react";
import { Loader2, AlertCircle, Bell, CheckCheck, BellOff } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Notification {
  id: string; type: string; title: string | null; body: string | null;
  read_at: string | null; created_at: string;
}

function relativeTime(d: string): string {
  const diff = Date.now() - new Date(d).getTime();
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(d).toLocaleDateString();
}

export default function AgentNotificationsPage() {
  const [notifications, setNotifications] = React.useState<Notification[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [markingAll, setMarkingAll] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/notifications?page=1&per_page=50", {
        credentials: "include", headers: { Accept: "application/json" }, cache: "no-store",
      });
      const json = await response.json().catch(() => null) as { data?: Notification[]; error?: { message?: string } } | null;
      if (!response.ok || !Array.isArray(json?.data)) throw new Error(json?.error?.message ?? "Could not load notifications");
      setNotifications(json.data);
    } catch {
      setError("Could not load notifications. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => { load(); }, []);

  async function markAsRead(id: string) {
    try {
      const response = await fetch(`/api/v1/notifications/${id}/read`, {
        method: "POST", credentials: "include", headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Could not mark notification as read");
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, read_at: new Date().toISOString() } : n));
    } catch { toast.error("Could not mark as read"); }
  }

  async function markAllAsRead() {
    const unread = notifications.filter(n => !n.read_at);
    if (unread.length === 0) return;
    setMarkingAll(true);
    try {
      const response = await fetch("/api/v1/notifications/read-all", {
        method: "POST", credentials: "include", headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Could not mark notifications as read");
      const now = new Date().toISOString();
      setNotifications(prev => prev.map(n => ({ ...n, read_at: n.read_at ?? now })));
      toast.success(`Marked ${unread.length} as read`);
    } catch { toast.error("Could not mark all as read"); }
    setMarkingAll(false);
  }

  const unreadCount = notifications.filter(n => !n.read_at).length;

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Notifications" title="Your notifications"
        description={unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
        actions={unreadCount > 0 ? <Button size="sm" variant="outline" onClick={markAllAsRead} disabled={markingAll}>
          {markingAll ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <CheckCheck className="mr-2 h-4 w-4" aria-hidden />} Mark all read</Button> : undefined}
      />
      {error ? (
        <Card><CardContent className="flex items-center justify-between gap-3 p-5 text-sm text-destructive">
          <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden />{error}</span>
          <Button size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
        </CardContent></Card>
      ) : notifications.length === 0 ? (
        <EmptyState icon={<BellOff className="h-5 w-5" aria-hidden />} title="No notifications" description="You'll be notified here about bookings, assignments, and more." />
      ) : (
        <div className="space-y-2">
          {notifications.map(n => (
            <Card key={n.id} className={!n.read_at ? "border-primary/30 bg-primary/5" : ""}>
              <CardContent className="flex items-start gap-3 p-4">
                <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${n.read_at ? "bg-muted text-muted-foreground" : "bg-primary/15 text-primary"}`}>
                  <Bell className="h-4 w-4" aria-hidden />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium">{n.title ?? n.type}</p>
                    {!n.read_at && <Badge variant="default" className="text-[10px]">NEW</Badge>}
                  </div>
                  {n.body && <p className="text-sm text-muted-foreground">{n.body}</p>}
                  <p className="text-xs text-muted-foreground">{relativeTime(n.created_at)}</p>
                </div>
                {!n.read_at && <Button size="sm" variant="ghost" onClick={() => markAsRead(n.id)} className="shrink-0"><CheckCheck className="h-3.5 w-3.5" aria-hidden /></Button>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
