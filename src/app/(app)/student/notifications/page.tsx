"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Bell, Check, CheckCheck, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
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

type ApiResponse<T> = { data?: T; error?: { message?: string }; meta?: { unread_count?: number; pagination?: { page: number; perPage: number; total: number; hasMore: boolean } } };

export default function StudentNotificationsPage() {
  const [notifs, setNotifs] = React.useState<Notification[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [markingAll, setMarkingAll] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<"all" | "unread">("all");
  const [page, setPage] = React.useState(1);
  const [hasMore, setHasMore] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [unreadTotal, setUnreadTotal] = React.useState(0);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: "1", per_page: "50" });
      if (filter === "unread") params.set("filter", "unread");
      const response = await fetch("/api/v1/student/notifications?" + params.toString(), {
        credentials: "include", headers: { Accept: "application/json" }, cache: "no-store",
      });
      const json = await response.json().catch(() => null) as ApiResponse<Notification[]> | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not load notifications");
      if (!Array.isArray(json?.data)) throw new Error("Notifications returned an unexpected response");
      setNotifs(json.data);
      setPage(1);
      setHasMore(Boolean(json?.meta?.pagination?.hasMore));
      setUnreadTotal(Number.isFinite(Number(json?.meta?.unread_count)) ? Number(json?.meta?.unread_count) : 0);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load notifications");
    } finally { setLoading(false); }
  }, [filter]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const params = new URLSearchParams({ page: String(nextPage), per_page: "50" });
      if (filter === "unread") params.set("filter", "unread");
      const response = await fetch("/api/v1/student/notifications?" + params.toString(), { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" });
      const json = await response.json().catch(() => null) as ApiResponse<Notification[]> | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not load more notifications");
      if (!Array.isArray(json?.data)) throw new Error("Notifications returned an unexpected response");
      const nextItems = json.data;
      setNotifs(current => {
        const ids = new Set(current.map(item => item.id));
        return [...current, ...nextItems.filter(item => !ids.has(item.id))];
      });
      setPage(nextPage);
      setHasMore(Boolean(json?.meta?.pagination?.hasMore));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not load more notifications");
    } finally { setLoadingMore(false); }
  }

  React.useEffect(() => { void refresh(); }, [refresh]);

  async function markAsRead(id: string) {
    setBusyId(id);
    try {
      const response = await fetch(`/api/v1/student/notifications/${id}/read`, {
        method: "POST", credentials: "include", headers: { Accept: "application/json" },
      });
      const json = (await response.json().catch(() => null)) as ApiResponse<unknown> | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not mark as read");
      const now = new Date().toISOString();
      setNotifs(current => current.map(item => item.id === id ? { ...item, read_at: item.read_at ?? now } : item));
      setUnreadTotal(current => Math.max(0, current - 1));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not mark as read");
    } finally {
      setBusyId(null);
    }
  }

  async function markAllAsRead() {
    if (markingAll || !notifs.some(item => !item.read_at)) return;
    setMarkingAll(true);
    try {
      const response = await fetch("/api/v1/student/notifications/read-all", {
        method: "POST", credentials: "include", headers: { Accept: "application/json" },
      });
      const json = (await response.json().catch(() => null)) as ApiResponse<{ marked_read?: number }> | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not mark notifications as read");
      const now = new Date().toISOString();
      setNotifs(current => current.map(item => ({ ...item, read_at: item.read_at ?? now })));
      setUnreadTotal(0);
      toast.success("Notifications marked as read");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not mark notifications as read");
    } finally {
      setMarkingAll(false);
    }
  }

  const unreadCount = unreadTotal;
  const filtered = notifs;

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading notifications" />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Communication"
        title="Notifications"
        description="Updates about your bookings, payments and account."
        actions={<Button size="sm" variant="outline" onClick={() => void refresh()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>}
      />
      {error ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center"><p className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" aria-hidden />{error}</p><Button size="sm" variant="outline" onClick={() => void refresh()}>Try again</Button></CardContent></Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              <Button size="sm" variant={filter === "all" ? "default" : "outline"} onClick={() => setFilter("all")}>All</Button>
              <Button size="sm" variant={filter === "unread" ? "default" : "outline"} onClick={() => setFilter("unread")}>Unread ({unreadCount})</Button>
            </div>
            {unreadCount > 0 && <Button size="sm" variant="ghost" onClick={() => void markAllAsRead()} disabled={markingAll}><CheckCheck className="mr-2 h-4 w-4" aria-hidden />{markingAll ? "Marking…" : "Mark all read"}</Button>}
          </div>
          {filtered.length === 0 ? (
            <EmptyState icon={<Bell className="h-5 w-5" aria-hidden />} title={filter === "unread" ? "You're all caught up" : "No notifications yet"} description={filter === "unread" ? "There are no unread updates." : "New booking and account updates will appear here."} />
          ) : (
            <div className="space-y-2">
              {filtered.map(item => {
                const href = item.data?.href ?? TYPE_LINKS[item.type] ?? null;
                const content = (
                  <CardContent className={cn("flex items-start justify-between gap-3 p-4", !item.read_at && "bg-primary/[0.04]")}>
                    <div className="min-w-0">
                      <p className={cn("text-sm", !item.read_at && "font-semibold")}>{item.title ?? item.type.replace(/_/g, " ")}</p>
                      {item.body && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{item.body}</p>}
                      <p className="mt-2 text-xs text-muted-foreground">{item.created_at && Number.isFinite(Date.parse(item.created_at)) ? new Date(item.created_at).toLocaleString() : "Date unavailable"}</p>
                    </div>
                    {!item.read_at && <Button type="button" size="icon" variant="ghost" aria-label="Mark as read" disabled={busyId === item.id} onClick={event => { event.preventDefault(); event.stopPropagation(); void markAsRead(item.id); }}><Check className="h-4 w-4" aria-hidden /></Button>}
                  </CardContent>
                );
                return href ? <Link key={item.id} href={href} onClick={() => { if (!item.read_at) void markAsRead(item.id); }}><Card className="transition-colors hover:bg-muted/20">{content}</Card></Link> : <Card key={item.id}>{content}</Card>;
              })}
            </div>
          )}
          {hasMore && <div className="flex justify-center pt-2"><Button variant="outline" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load more"}</Button></div>}
        </>
      )}
    </div>
  );
}
