"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, BellOff, Check, CheckCheck, Loader2, Search, ChevronLeft, ChevronRight, CalendarCheck, CreditCard, BadgeCheck, MessageSquare, Gift } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/context";
import { formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";
import { sanitizeError } from "@/lib/utils/error-sanitize";

interface Notification {
  id: string; type: string; title: string; body: string;
  href: string | null; read: boolean; created_at: string;
}

const TYPE_ICON: Record<string, React.ReactNode> = {
  booking_update: <CalendarCheck className="h-4 w-4" />, payment_update: <CreditCard className="h-4 w-4" />, verification_update: <BadgeCheck className="h-4 w-4" />,
  message: <MessageSquare className="h-4 w-4" />, system: <Bell className="h-4 w-4" />, promotion: <Gift className="h-4 w-4" />,
};

const PAGE_SIZE = 20;

export default function StudentNotificationsPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [items, setItems] = React.useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;
  const [typeFilter, setTypeFilter] = React.useState("all");
  const [readFilter, setReadFilter] = React.useState("all");
  const [q, setQ] = React.useState("");
  const [page, setPage] = React.useState(1);

  const fetchNotifications = React.useCallback(async () => {
    
  React.useEffect(() => { setPage(1); }, [q, typeFilter, readFilter]);

if (!isSupabaseAuth) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const res = await fetch("/api/student/notifications", { credentials: "include" });
      const data = await res.json();
      if (!res.ok) setError(data.error || "Failed to load");
      else { setItems(data.items ?? []); setUnreadCount(data.unread_count ?? 0); }
    } catch (e) { setError(sanitizeError(e)); }
    finally { setLoading(false); }
  }, [isSupabaseAuth]);

  React.useEffect(() => { fetchNotifications(); }, [fetchNotifications]);

  async function markOne(id: string) {
    const res = await fetch(`/api/student/notifications/${id}/read`, { method: "POST", credentials: "include" });
    const data = await res.json();
    if (!res.ok) { toast.error(t("common.notifications.couldNotMarkRead"), { description: data.error }); return; }
    setItems((arr) => arr.map((n) => n.id === id ? { ...n, read: true } : n));
    setUnreadCount((c) => Math.max(0, c - 1));
  }

  async function markAllRead() {
    const res = await fetch("/api/student/notifications", { method: "POST", credentials: "include" });
    const data = await res.json();
    if (!res.ok) { toast.error(t("common.notifications.couldNotMarkAll"), { description: data.error }); return; }
    setItems((arr) => arr.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
    toast.success(t("common.notifications.allMarkedRead"));
  }

  // Client-side filter + paginate
  const filtered = React.useMemo(() => {
    let result = [...items];
    if (q) { const ql = q.toLowerCase(); result = result.filter(n => `${n.title} ${n.body}`.toLowerCase().includes(ql)); }
    if (typeFilter !== "all") result = result.filter(n => n.type === typeFilter);
    if (readFilter === "unread") result = result.filter(n => !n.read);
    if (readFilter === "read") result = result.filter(n => n.read);
    return result;
  }, [items, q, typeFilter, readFilter]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  

  if (!isSupabaseAuth) return <div className="mx-auto max-w-3xl space-y-6"><PageHeader eyebrow={t("common.notifications.eyebrow")} title={t("common.notifications.title")} /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">{t("common.notifications.signInPrompt")}</CardContent></Card></div>;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow={t("common.notifications.eyebrow")} title={t("common.notifications.title")} description={unreadCount > 0 ? (unreadCount === 1 ? t("common.notifications.unreadDesc.singular", { n: unreadCount }) : t("common.notifications.unreadDesc.plural", { n: unreadCount })) : t("common.notifications.allCaughtUp")} actions={unreadCount > 0 ? <Button variant="outline" size="sm" onClick={markAllRead} disabled={loading}><CheckCheck className="mr-2 h-4 w-4" /> {t("common.notifications.markAllRead")}</Button> : undefined} />

      {error && <Card className="border-destructive/40 bg-destructive/5"><CardContent className="flex items-center justify-between p-4 text-sm text-destructive"><span>{error}</span><Button variant="outline" size="sm" onClick={fetchNotifications}>{t("common.retry")}</Button></CardContent></Card>}

      {loading ? <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div> : error ? null : items.length === 0 ? (
        <EmptyState icon={<BellOff className="h-5 w-5" aria-hidden />} title={t("common.notifications.noNotifications.title")} description={t("common.notifications.noNotifications.desc")} />
      ) : (
        <>
          {/* Filter bar */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" placeholder="Search notifications…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                <SelectItem value="booking_update">Booking</SelectItem>
                <SelectItem value="payment_update">Payment</SelectItem>
                <SelectItem value="verification_update">Verification</SelectItem>
                <SelectItem value="message">Messages</SelectItem>
                <SelectItem value="system">System</SelectItem>
              </SelectContent>
            </Select>
            <Select value={readFilter} onValueChange={setReadFilter}>
              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="unread">Unread</SelectItem>
                <SelectItem value="read">Read</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {paged.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No notifications match your filters.</CardContent></Card>
          ) : (
            <Card><CardContent className="p-0">
              <ul className="divide-y divide-border">
                {paged.map((n) => (
                  <li key={n.id} className={`flex items-start gap-3 p-4 ${!n.read ? "bg-primary/5" : ""}`}>
                    <span className="mt-0.5" aria-hidden>{TYPE_ICON[n.type] ?? <Bell className="h-4 w-4" />}</span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <p className={`text-sm ${!n.read ? "font-semibold" : "font-medium"}`}>{n.title}</p>
                        {!n.read && <Badge variant="outline" className="text-xs text-primary">{t("common.notifications.new")}</Badge>}
                      </div>
                      <p className="text-sm text-muted-foreground">{n.body}</p>
                      <div className="flex items-center gap-3 text-xs text-muted-foreground">
                        <span>{formatRelativeTime(n.created_at)}</span>
                        {n.href && <Link href={n.href} className="text-primary hover:underline">{t("common.notifications.view")}</Link>}
                      </div>
                    </div>
                    {!n.read && <Button variant="ghost" size="sm" onClick={() => markOne(n.id)} title={t("common.notifications.markAsRead")}><Check className="h-4 w-4" /></Button>}
                  </li>
                ))}
              </ul>
            </CardContent></Card>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}><ChevronLeft className="mr-1 h-3.5 w-3.5" /> Prev</Button>
                <span className="flex items-center px-2 text-sm">{page} / {totalPages}</span>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next <ChevronRight className="ml-1 h-3.5 w-3.5" /></Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
