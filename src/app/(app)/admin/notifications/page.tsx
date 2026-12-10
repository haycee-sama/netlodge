"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Bell, Check, CheckCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";

interface NotificationItem {
  id: string;
  type: string;
  title: string | null;
  body: string | null;
  data: { href?: string } | null;
  read_at: string | null;
  created_at: string;
}

const TYPE_LINKS: Record<string, string> = {
  booking_update: "/admin/operations",
  payment_update: "/admin/finance",
  verification_update: "/admin/verification/queue",
  message: "/admin/support/tickets",
  system: "/admin",
};

export default function AdminNotificationsPage() {
  const [items, setItems] = React.useState<NotificationItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<"all" | "unread">("all");

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Your session has expired. Sign in again.");
      const { data, error: queryError } = await supabase
        .from("notifications")
        .select("id,type,title,body,data,read_at,created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (queryError) throw queryError;
      setItems((data ?? []) as NotificationItem[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { void refresh(); }, [refresh]);

  async function markRead(id: string) {
    try {
      const supabase = createClient();
      const now = new Date().toISOString();
      const { error: updateError } = await supabase.from("notifications").update({ read_at: now }).eq("id", id);
      if (updateError) throw updateError;
      setItems((current) => current.map((item) => item.id === id ? { ...item, read_at: now } : item));
    } catch { toast.error("Could not mark notification as read"); }
  }

  async function markAllRead() {
    const unread = items.filter((item) => item.read_at === null);
    if (!unread.length) return;
    try {
      const supabase = createClient();
      const now = new Date().toISOString();
      for (const item of unread) {
        const { error: updateError } = await supabase.from("notifications").update({ read_at: now }).eq("id", item.id);
        if (updateError) throw updateError;
      }
      setItems((current) => current.map((item) => ({ ...item, read_at: item.read_at ?? now })));
      toast.success("All notifications marked as read");
    } catch { toast.error("Some notifications could not be updated"); }
  }

  const unreadCount = items.filter((item) => item.read_at === null).length;
  const visible = filter === "unread" ? items.filter((item) => item.read_at === null) : items;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Inbox" title="Notifications" description="Updates and activity relevant to your signed-in staff account." actions={<Button variant="outline" size="sm" onClick={() => void refresh()} disabled={loading}>Refresh</Button>} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2"><Button size="sm" variant={filter === "all" ? "default" : "outline"} onClick={() => setFilter("all")}>All ({items.length})</Button><Button size="sm" variant={filter === "unread" ? "default" : "outline"} onClick={() => setFilter("unread")}>Unread ({unreadCount})</Button></div>
        {unreadCount > 0 ? <Button size="sm" variant="ghost" onClick={() => void markAllRead()}><CheckCheck className="mr-2 h-4 w-4" />Mark all read</Button> : null}
      </div>
      {loading ? <WorkspaceLoadingScreen fullPage={false} message="Loading notifications" /> : error ? <Card><CardContent className="flex items-center gap-2 p-5 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{error}</CardContent></Card> : visible.length === 0 ? <EmptyState icon={<Bell className="h-5 w-5" />} title={filter === "unread" ? "You're all caught up" : "No notifications yet"} description="New updates for your account will appear here." /> : (
        <div className="space-y-2">
          {visible.map((item) => {
            const href = item.data?.href ?? TYPE_LINKS[item.type];
            const body = <CardContent className="flex items-start gap-3 p-4">
              <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${item.read_at ? "bg-muted-foreground/30" : "bg-primary"}`} />
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold">{item.title ?? item.type.replace(/_/g, " ")}</p>{!item.read_at ? <Badge variant="secondary">New</Badge> : null}</div>{item.body ? <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.body}</p> : null}<p className="mt-2 text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString()}</p></div>
              {!item.read_at ? <Button size="icon" variant="ghost" aria-label="Mark as read" onClick={(event) => { event.preventDefault(); event.stopPropagation(); void markRead(item.id); }}><Check className="h-4 w-4" /></Button> : null}
            </CardContent>;
            return href ? <Link key={item.id} href={href}><Card className="border-border/70 transition-colors hover:bg-muted/20">{body}</Card></Link> : <Card key={item.id} className="border-border/70">{body}</Card>;
          })}
        </div>
      )}
    </div>
  );
}
