"use client";

/**
 * NetLodge — Phase 9.1 landlord reviews page.
 *
 * Lists reviews for properties the landlord owns, lets them submit one
 * response per review via POST /api/v1/landlord/reviews/[id]/respond (which
 * calls respond_to_review RPC). Server-side authorization ensures the
 * landlord only sees reviews on properties they own (RLS) and can only
 * respond to those (owns_property inside the RPC).
 */
import * as React from "react";
import { Star, Loader2, AlertCircle, Send, MessageSquareReply } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

interface LandlordReview {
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
  properties: { id: string; name: string; slug: string };
  review_responses?: {
    id: string;
    responder_id: string;
    body: string;
    created_at: string;
  }[];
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

export default function LandlordReviewsPage() {
  const [statusFilter, setStatusFilter] = React.useState<string>("");
  const [reviews, setReviews] = React.useState<LandlordReview[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [respondTarget, setRespondTarget] = React.useState<LandlordReview | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = statusFilter ? `?status=${statusFilter}` : "";
    const { data, error } = await apiGet<LandlordReview[]>(`/api/v1/landlord/reviews${qs}`);
    if (error) setError(error);
    else setReviews(data ?? []);
    setLoading(false);
  }, [statusFilter]);

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Reviews"
        title="Property reviews"
        description="Reviews submitted by students for properties you own. You may respond once per review."
      />

      <div className="flex items-center gap-2">
        <Label htmlFor="status-filter" className="text-sm">Status</Label>
        <select
          id="status-filter"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded border border-input bg-background px-2 py-1 text-sm"
        >
          <option value="">All visible</option>
          <option value="published">Published</option>
          <option value="hidden">Hidden</option>
          <option value="removed">Removed</option>
        </select>
        <Button variant="ghost" size="sm" onClick={load} disabled={loading}>Refresh</Button>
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
          No reviews to display.
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => (
            <Card key={r.id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{r.properties?.name ?? "Property"}</p>
                    <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleDateString()}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1" aria-label={`Rating ${r.rating} of 5`}>
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star key={i} className={`h-3.5 w-3.5 ${i < r.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} aria-hidden />
                      ))}
                    </div>
                    <Badge variant={r.status === "published" ? "default" : "secondary"}>{r.status}</Badge>
                  </div>
                </div>
                {r.title ? <p className="text-sm font-medium">{r.title}</p> : null}
                {r.body ? <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{r.body}</p> : null}
                {r.review_responses && r.review_responses.length > 0 ? (
                  <div className="rounded-lg bg-muted/40 p-3">
                    <p className="text-xs font-semibold text-muted-foreground">Your response</p>
                    {r.review_responses.map((resp) => (
                      <div key={resp.id}>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm">{resp.body}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{new Date(resp.created_at).toLocaleDateString()}</p>
                      </div>
                    ))}
                  </div>
                ) : r.status === "published" ? (
                  <div className="flex justify-end">
                    <Button size="sm" variant="outline" onClick={() => setRespondTarget(r)}>
                      <MessageSquareReply className="mr-2 h-4 w-4" aria-hidden /> Respond
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {respondTarget ? (
        <RespondDialog
          review={respondTarget}
          onClose={() => setRespondTarget(null)}
          onSubmitted={() => {
            setRespondTarget(null);
            toast.success("Response published.");
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function RespondDialog({
  review,
  onClose,
  onSubmitted,
}: {
  review: LandlordReview;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [body, setBody] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit() {
    if (body.trim().length < 1) { setError("Response body is required."); return; }
    if (body.length > 5000) { setError("Response must be 5,000 characters or fewer."); return; }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/landlord/reviews/${review.id}/respond`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ body: body.trim() }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { response_id: string }; error?: { code?: string; message?: string } } | null;
      if (!res.ok) {
        const code = json?.error?.code;
        if (code === "conflict") setError("A response already exists for this review.");
        else if (code === "unauthorized") setError("You can only respond to reviews on properties you own.");
        else setError(json?.error?.message ?? "Could not submit response.");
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-lg">
        <CardContent className="space-y-4 p-6">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Responding to review of</p>
            <p className="text-sm font-medium">{review.properties?.name ?? "Property"}</p>
            <div className="mt-1 flex items-center gap-1" aria-label={`Rating ${review.rating} of 5`}>
              {Array.from({ length: 5 }).map((_, i) => (
                <Star key={i} className={`h-3.5 w-3.5 ${i < review.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} aria-hidden />
              ))}
            </div>
            {review.title ? <p className="mt-2 text-sm font-medium">{review.title}</p> : null}
            {review.body ? <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{review.body}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="response-body">Your response</Label>
            <Textarea
              id="response-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              maxLength={5000}
              placeholder="Thank the reviewer and address any concerns professionally."
              disabled={submitting}
            />
            <p className="text-xs text-muted-foreground">{body.length}/5000</p>
          </div>
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button onClick={submit} disabled={submitting || body.trim().length < 1}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}
              Publish response
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
