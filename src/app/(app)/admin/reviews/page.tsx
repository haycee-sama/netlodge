"use client";

/**
 * NetLodge — Phase 9.1 admin review moderation queue.
 *
 * Lists all reviews (including hidden/removed) for moderators. Server-side
 * requirePermission('admin.reviews.moderate') gates the API; RLS allows
 * moderators to see all rows.
 */
import * as React from "react";
import Link from "next/link";
import { Star, Loader2, AlertCircle, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";

interface AdminReview {
  id: string;
  property_id: string;
  booking_id: string;
  student_id: string;
  rating: number;
  title: string | null;
  body: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  properties: { id: string; name: string; slug: string } | null;
  review_responses?: { id: string; body: string; created_at: string }[];
}

async function apiGet<T>(path: string): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await fetch(path, { credentials: "include", headers: { Accept: "application/json" } });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
    if (!res.ok) return { data: null, error: json?.error?.message ?? `HTTP ${res.status}` };
    return { data: (json?.data ?? null) as T | null, error: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : "Network error" };
  }
}

export default function AdminReviewsQueuePage() {
  const [statusFilter, setStatusFilter] = React.useState<string>("published");
  const [page, setPage] = React.useState(1);
  const [perPage] = React.useState(20);
  const [reviews, setReviews] = React.useState<AdminReview[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ page: String(page), per_page: String(perPage) });
    if (statusFilter) qs.set("status", statusFilter);
    const { data, error } = await apiGet<AdminReview[]>(`/api/v1/admin/reviews/queue?${qs.toString()}`);
    if (error) setError(error);
    else {
      setReviews(data ?? []);
      // total comes via meta in the response body; fetch it separately for simplicity.
    }
    setLoading(false);
  }, [page, perPage, statusFilter]);

  React.useEffect(() => { load(); }, [load]);

  // Fetch total count separately
  React.useEffect(() => {
    (async () => {
      const qs = new URLSearchParams({ page: "1", per_page: "1" });
      if (statusFilter) qs.set("status", statusFilter);
      const res = await fetch(`/api/v1/admin/reviews/queue?${qs.toString()}`, { credentials: "include" });
      const json = (await res.json().catch(() => null)) as { meta?: { pagination?: { total?: number } } } | null;
      setTotal(json?.meta?.pagination?.total ?? 0);
    })();
  }, [statusFilter]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Moderation"
        title="Review moderation queue"
        description="All reviews across the platform. Click a review to see reports, history, and take moderation action."
        actions={
          <>
            <Button asChild variant="outline" size="sm"><Link href="/admin/review-reports">Reported reviews</Link></Button>
          </>
        }
      />

      <div className="flex items-center gap-2">
        <label htmlFor="status-filter" className="text-sm">Status</label>
        <select
          id="status-filter"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="rounded border border-input bg-background px-2 py-1 text-sm"
        >
          <option value="">All</option>
          <option value="published">Published</option>
          <option value="hidden">Hidden</option>
          <option value="removed">Removed</option>
        </select>
        <Button variant="ghost" size="sm" onClick={load} disabled={loading}>Refresh</Button>
        <span className="ml-auto text-xs text-muted-foreground">{total} total</span>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
        </div>
      ) : error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4" aria-hidden /> {error}
          <Button variant="link" size="sm" onClick={load}>Retry</Button>
        </CardContent></Card>
      ) : reviews.length === 0 ? (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          No reviews match this filter.
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => (
            <Card key={r.id}>
              <CardContent className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{r.properties?.name ?? "Property"}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(r.created_at).toLocaleDateString()} · Updated {new Date(r.updated_at).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1" aria-label={`Rating ${r.rating} of 5`}>
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star key={i} className={`h-3.5 w-3.5 ${i < r.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} aria-hidden />
                      ))}
                    </div>
                    <Badge variant={r.status === "published" ? "default" : r.status === "hidden" ? "secondary" : "destructive"}>{r.status}</Badge>
                  </div>
                </div>
                {r.title ? <p className="text-sm font-medium">{r.title}</p> : null}
                {r.body ? <p className="line-clamp-2 text-sm text-muted-foreground">{r.body}</p> : null}
                {r.review_responses && r.review_responses.length > 0 ? (
                  <p className="text-xs text-muted-foreground">Has landlord response</p>
                ) : null}
                <div className="flex justify-end">
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/admin/reviews/${r.id}`}>
                      Open <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {total > perPage ? (
        <div className="flex items-center justify-between">
          <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>Previous</Button>
          <span className="text-sm text-muted-foreground">Page {page}</span>
          <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={reviews.length < perPage}>Next</Button>
        </div>
      ) : null}
    </div>
  );
}
