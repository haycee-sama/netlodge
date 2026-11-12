"use client";

/**
 * NetLodge — Phase 9.1 public reviews display + student report flow.
 *
 * Replaces the placeholder `review-section.tsx` that referenced columns and
 * direct table writes that do not exist in the Phase 9 schema. This version:
 *
 *   • Loads published reviews from GET /api/public/reviews?property_id=...
 *     (anon-accessible endpoint; no auth required).
 *   • Paginates reviews with a "Load more" button.
 *   • Shows aggregate average rating + review count.
 *   • Empty state when no published reviews exist.
 *   • Authenticated students can report a published review via
 *     POST /api/v1/student/reviews/[id]/report (uses report_review RPC).
 *
 * No mock data. No direct table writes. No HTML rendering of review bodies —
 * React escapes by default.
 */
import * as React from "react";
import { Star, Loader2, Flag, AlertCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";

interface PublicReview {
  id: string;
  property_id: string;
  rating: number;
  title: string | null;
  body: string | null;
  created_at: string;
  review_responses?: {
    id: string;
    body: string;
    created_at: string;
  }[];
}

interface ReviewSectionProps {
  propertyId: string;
  /** Optional signed-in student profile id — used to surface the "Report" action. */
  studentProfileId?: string | null;
}

export function ReviewSection({ propertyId, studentProfileId }: ReviewSectionProps) {
  const [reviews, setReviews] = React.useState<PublicReview[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [page, setPage] = React.useState(1);
  const [perPage] = React.useState(5);
  const [total, setTotal] = React.useState(0);
  const [reportTarget, setReportTarget] = React.useState<PublicReview | null>(null);

  const [aggregate, setAggregate] = React.useState<{ avg_rating: number; count: number } | null>(null);

  const load = React.useCallback(async (p: number) => {
    setLoading(p === 1);
    setError(null);
    try {
      const url = `/api/public/reviews?property_id=${encodeURIComponent(propertyId)}&page=${p}&per_page=${perPage}`;
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as {
        data?: PublicReview[];
        meta?: {
          pagination?: { total?: number };
          aggregate?: { avg_rating: number; count: number } | null;
        };
      } | null;
      if (!res.ok) {
        setError("Could not load reviews.");
        return;
      }
      const newRows = json?.data ?? [];
      setTotal(json?.meta?.pagination?.total ?? 0);
      // Phase 10: use the server-computed aggregate (computed from ALL
      // published reviews for the property, not just the loaded page).
      setAggregate(json?.meta?.aggregate ?? null);
      setReviews((prev) => (p === 1 ? newRows : [...prev, ...newRows]));
    } catch {
      setError("Network error loading reviews.");
    } finally {
      setLoading(false);
    }
  }, [propertyId, perPage]);

  React.useEffect(() => {
    load(1);
    setPage(1);
  }, [load]);

  // Phase 10: prefer server-provided aggregate; fall back to client-side
  // computation only if the server didn't return one (defensive).
  const avgRating = React.useMemo(() => {
    if (aggregate && aggregate.count > 0) return aggregate.avg_rating.toFixed(1);
    if (reviews.length === 0) return null;
    const sum = reviews.reduce((s, r) => s + (r.rating || 0), 0);
    return (sum / reviews.length).toFixed(1);
  }, [aggregate, reviews]);

  const reviewCount = aggregate?.count ?? total;

  const hasMore = reviews.length < total;

  return (
    <section className="space-y-4" aria-labelledby="reviews-heading">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h3 id="reviews-heading" className="font-display text-lg font-semibold">Reviews</h3>
          {avgRating ? (
            <div className="flex items-center gap-1" aria-label={`Average rating ${avgRating} from ${reviewCount} reviews`}>
              <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden />
              <span className="font-medium">{avgRating}</span>
              <span className="text-sm text-muted-foreground">({reviewCount})</span>
            </div>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading reviews" />
        </div>
      ) : error ? (
        <Card>
          <CardContent className="p-6 text-sm text-destructive flex items-center gap-2">
            <AlertCircle className="h-4 w-4" aria-hidden /> {error}
            <Button variant="link" size="sm" onClick={() => load(1)}>Retry</Button>
          </CardContent>
        </Card>
      ) : reviews.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            No reviews yet for this property.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => (
            <Card key={r.id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-8 w-8">
                      <AvatarFallback className="bg-primary/10 text-primary text-xs">R</AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        {new Date(r.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1" aria-label={`Rating ${r.rating} of 5`}>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`h-3.5 w-3.5 ${i < r.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`}
                        aria-hidden
                      />
                    ))}
                  </div>
                </div>
                {r.title ? <p className="text-sm font-medium">{r.title}</p> : null}
                {r.body ? <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{r.body}</p> : null}
                {r.review_responses && r.review_responses.length > 0 ? (
                  <div className="space-y-2 rounded-lg bg-muted/40 p-3">
                    <p className="text-xs font-semibold text-muted-foreground">Landlord response</p>
                    {r.review_responses.map((resp) => (
                      <div key={resp.id}>
                        <p className="whitespace-pre-wrap break-words text-sm">{resp.body}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {new Date(resp.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
                {studentProfileId ? (
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setReportTarget(r)}
                      className="text-xs text-muted-foreground"
                    >
                      <Flag className="mr-1 h-3.5 w-3.5" aria-hidden /> Report
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
          {hasMore ? (
            <div className="flex justify-center">
              <Button variant="outline" size="sm" onClick={() => { const next = page + 1; setPage(next); load(next); }} disabled={loading}>
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                Load more reviews
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {reportTarget ? (
        <ReportDialog
          review={reportTarget}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => {
            setReportTarget(null);
            toast.success("Report submitted. Our moderation team will review it.");
          }}
        />
      ) : null}
    </section>
  );
}

function ReportDialog({
  review,
  onClose,
  onSubmitted,
}: {
  review: PublicReview;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [reason, setReason] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit() {
    if (reason.trim().length < 10) {
      setError("Please provide at least 10 characters explaining the issue.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/student/reviews/${review.id}/report`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { report_id: string }; error?: { code?: string; message?: string } } | null;
      if (!res.ok) {
        const code = json?.error?.code;
        if (code === "duplicate") {
          setError("You have already reported this review.");
        } else if (code === "conflict") {
          setError(json?.error?.message ?? "This review cannot be reported.");
        } else if (code === "unauthorized") {
          setError("You must be signed in as a student to report a review.");
        } else {
          setError(json?.error?.message ?? "Could not submit report.");
        }
        setSubmitting(false);
        return;
      }
      onSubmitted();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report this review</DialogTitle>
          <DialogDescription>
            Report reviews that violate NetLodge&apos;s content policy. False reports may affect your account standing.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="report-reason">Reason (min 10 characters)</Label>
            <Textarea
              id="report-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={4}
              maxLength={2000}
              placeholder="Explain why this review violates policy (spam, harassment, false information, etc.)"
              disabled={submitting}
            />
            <p className="text-xs text-muted-foreground">{reason.length}/2000</p>
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">{error}</p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button onClick={submit} disabled={submitting || reason.trim().length < 10}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
            Submit report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
