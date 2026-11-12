"use client";

/**
 * NetLodge — Phase 9.1 admin review detail page.
 *
 * Shows a review's full content, its reports (if any), and the moderation
 * audit history. Moderators can hide/remove/reinstate the review via
 * POST /api/v1/admin/reviews/[id]/moderate (moderate_review RPC).
 *
 * The original review content (title/body/rating) is NEVER mutated by
 * moderation — only the status changes. The audit log captures every
 * moderator action with the moderator's identity and a mandatory reason.
 */
import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Star, Loader2, AlertCircle, ArrowLeft, ShieldCheck, Flag } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";
import { toast } from "sonner";

interface ReviewDetail {
  review: {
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
  };
  reports: {
    id: string;
    reporter_id: string;
    reason: string;
    status: string;
    reviewed_by: string | null;
    reviewed_at: string | null;
    resolution_note: string | null;
    created_at: string;
  }[];
  moderation_history: {
    actor_user_id: string;
    new_value: { previous_status?: string; new_status?: string; reason?: string; action?: string; new_status_status?: string; resolution_note?: string } | null;
    created_at: string;
    severity: string;
  }[];
}

export default function AdminReviewDetailPage() {
  const params = useParams<{ id: string }>();
  const reviewId = params.id;
  const [detail, setDetail] = React.useState<ReviewDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/reviews/${reviewId}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: ReviewDetail; error?: { message?: string } } | null;
      if (!res.ok) {
        setError(json?.error?.message ?? `HTTP ${res.status}`);
      } else {
        setDetail(json?.data ?? null);
      }
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  }, [reviewId]);

  React.useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader eyebrow="Moderation" title="Review not available" />
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4" aria-hidden /> {error ?? "Review not found."}
        </CardContent></Card>
        <Button asChild variant="outline" size="sm"><Link href="/admin/reviews">Back to queue</Link></Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="Moderation"
        title="Review detail"
        breadcrumbs={[{ label: "Queue", href: "/admin/reviews" }, { label: "Review" }]}
        actions={<Button asChild variant="outline" size="sm"><Link href="/admin/reviews"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Link></Button>}
      />

      {/* Review content (immutable) */}
      <Card>
        <CardHeader><CardTitle className="text-base">Original review</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{detail.review.properties?.name ?? "Property"}</p>
              <p className="text-xs text-muted-foreground">
                {new Date(detail.review.created_at).toLocaleDateString()} · Updated {new Date(detail.review.updated_at).toLocaleDateString()}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1" aria-label={`Rating ${detail.review.rating} of 5`}>
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} className={`h-3.5 w-3.5 ${i < detail.review.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} aria-hidden />
                ))}
              </div>
              <Badge variant={detail.review.status === "published" ? "default" : detail.review.status === "hidden" ? "secondary" : "destructive"}>{detail.review.status}</Badge>
            </div>
          </div>
          {detail.review.title ? <p className="text-sm font-medium">{detail.review.title}</p> : null}
          {detail.review.body ? <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{detail.review.body}</p> : null}
          {detail.review.review_responses && detail.review.review_responses.length > 0 ? (
            <div className="rounded-lg bg-muted/40 p-3">
              <p className="text-xs font-semibold text-muted-foreground">Landlord response</p>
              {detail.review.review_responses.map((resp) => (
                <div key={resp.id}>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{resp.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{new Date(resp.created_at).toLocaleDateString()}</p>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Moderation action */}
      <ModerationActionCard
        reviewId={detail.review.id}
        currentStatus={detail.review.status}
        onDone={() => { load(); toast.success("Moderation action recorded."); }}
      />

      {/* Reports */}
      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><Flag className="h-4 w-4" aria-hidden /> Reports ({detail.reports.length})</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {detail.reports.length === 0 ? (
            <p className="text-sm text-muted-foreground">No reports filed for this review.</p>
          ) : (
            detail.reports.map((rep) => (
              <div key={rep.id} className="rounded-lg border border-border p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={rep.status === "pending" ? "secondary" : "outline"}>{rep.status}</Badge>
                  <span className="text-xs text-muted-foreground">{new Date(rep.created_at).toLocaleString()}</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm">{rep.reason}</p>
                {rep.resolution_note ? (
                  <p className="text-xs text-muted-foreground">Resolution: {rep.resolution_note}</p>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Moderation audit history */}
      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4" aria-hidden /> Moderation history</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {detail.moderation_history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No moderation actions yet.</p>
          ) : (
            detail.moderation_history.map((h, i) => (
              <div key={i} className="rounded-lg border border-border p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium">
                    {h.new_value?.action === "report_resolved" ? "Report resolved" : "Status change"}
                  </span>
                  <span className="text-xs text-muted-foreground">{new Date(h.created_at).toLocaleString()}</span>
                </div>
                <p className="text-xs text-muted-foreground">Actor: {h.actor_user_id.slice(0, 8)}…</p>
                {h.new_value?.previous_status && h.new_value?.new_status ? (
                  <p className="text-xs">
                    {h.new_value.previous_status} → <span className="font-medium">{h.new_value.new_status}</span>
                  </p>
                ) : null}
                {h.new_value?.new_status_status ? (
                  <p className="text-xs">Report → <span className="font-medium">{h.new_value.new_status_status}</span></p>
                ) : null}
                {h.new_value?.reason ? <p className="text-xs">Reason: {h.new_value.reason}</p> : null}
                {h.new_value?.resolution_note ? <p className="text-xs">Note: {h.new_value.resolution_note}</p> : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ModerationActionCard({
  reviewId,
  currentStatus,
  onDone,
}: {
  reviewId: string;
  currentStatus: string;
  onDone: () => void;
}) {
  const [newStatus, setNewStatus] = React.useState<"published" | "hidden" | "removed">(
    currentStatus === "hidden" ? "hidden" : currentStatus === "removed" ? "removed" : "published",
  );
  const [reason, setReason] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setNewStatus(currentStatus === "hidden" ? "hidden" : currentStatus === "removed" ? "removed" : "published");
  }, [currentStatus]);

  async function submit() {
    if (reason.trim().length < 10) { setError("A reason of at least 10 characters is required."); return; }
    if (reason.length > 2000) { setError("Reason must be 2,000 characters or fewer."); return; }
    if (newStatus === currentStatus) { setError("Review already in this status."); return; }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/reviews/${reviewId}/moderate`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ new_status: newStatus, reason: reason.trim() }),
      });
      const json = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not moderate review.");
        setSubmitting(false);
        return;
      }
      setReason("");
      onDone();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const canPublish = currentStatus !== "published";
  const canHide = currentStatus === "published";
  const canRemove = currentStatus === "published" || currentStatus === "hidden";

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Moderation action</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label>Target status</Label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={newStatus === "published" ? "default" : "outline"}
              disabled={!canPublish || submitting}
              onClick={() => setNewStatus("published")}
            >
              Reinstate (publish)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={newStatus === "hidden" ? "default" : "outline"}
              disabled={!canHide || submitting}
              onClick={() => setNewStatus("hidden")}
            >
              Hide
            </Button>
            <Button
              type="button"
              size="sm"
              variant={newStatus === "removed" ? "destructive" : "outline"}
              disabled={!canRemove || submitting}
              onClick={() => setNewStatus("removed")}
            >
              Remove
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Current status: <span className="font-medium">{currentStatus}</span></p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mod-reason">Reason (min 10 characters, mandatory)</Label>
          <Textarea
            id="mod-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="Explain why this review is being moderated. This is recorded in the audit log and visible to other moderators."
            disabled={submitting}
          />
          <p className="text-xs text-muted-foreground">{reason.length}/2000</p>
        </div>
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        <div className="flex justify-end">
          <Button onClick={submit} disabled={submitting || newStatus === currentStatus || reason.trim().length < 10}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
            Apply moderation
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
