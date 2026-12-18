"use client";

/**
 * NetLodge — Phase 9.1 student reviews page.
 *
 * Lists the student's submitted reviews and shows eligible bookings they may
 * still review. Submitting a review goes through:
 *   POST /api/v1/student/reviews
 * which calls the SECURITY DEFINER RPC submit_review. Eligibility (booking
 * must be completed/checked_out, owned by the student, not already reviewed)
 * is verified server-side by the RPC — this UI only surfaces bookings for
 * convenience; it is NOT an authorization check.
 */
import * as React from "react";
import { Star, Loader2, AlertCircle, Send, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";

interface EligibleBooking {
  id: string;
  reference: string | null;
  property_id: string;
  status: string;
  check_in_date: string | null;
  check_out_date: string | null;
  properties: { id: string; name: string; slug: string };
}

interface OwnReview {
  id: string;
  property_id: string;
  rating: number;
  title: string | null;
  body: string | null;
  status: string;
  created_at: string;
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

export default function StudentReviewsPage() {
  const [eligible, setEligible] = React.useState<EligibleBooking[]>([]);
  const [reviews, setReviews] = React.useState<OwnReview[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [active, setActive] = React.useState<EligibleBooking | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    const [e, r] = await Promise.all([
      apiGet<EligibleBooking[]>("/api/v1/student/reviews/eligible"),
      apiGet<OwnReview[]>("/api/v1/student/reviews"),
    ]);
    if (e.error || r.error) {
      setError(e.error ?? r.error ?? "Could not load reviews.");
    } else if (!Array.isArray(e.data) || !Array.isArray(r.data)) {
      setError("Review information returned an incomplete response. Please try again.");
    } else {
      setEligible(e.data);
      setReviews(r.data);
    }
    setLoading(false);
  }, []);

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Reviews"
        title="Your reviews"
        description="Share your experience with properties you've lived in. Reviews are public once published."
      />

      {loading ? (
        <WorkspaceLoadingScreen fullPage={false} message="Loading reviews" />
      ) : error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4" aria-hidden /> {error}
          <Button variant="link" size="sm" onClick={load}>Retry</Button>
        </CardContent></Card>
      ) : (
        <>
          {/* Eligible bookings to review */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Bookings ready to review</h2>
              <Button variant="ghost" size="sm" onClick={load}>Refresh</Button>
            </div>
            {eligible.length === 0 ? (
              <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
                No completed bookings are waiting for a review right now.
              </CardContent></Card>
            ) : (
              <div className="space-y-3">
                {eligible.map((b) => (
                  <Card key={b.id}>
                    <CardContent className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{b.properties?.name ?? "Property"}</p>
                        <p className="text-xs text-muted-foreground">
                          {b.reference ?? b.id.slice(0, 8)} · {b.status}
                          {b.check_in_date && b.check_out_date ? ` · ${b.check_in_date} → ${b.check_out_date}` : null}
                        </p>
                      </div>
                      <Button size="sm" onClick={() => setActive(b)}>Write a review</Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          {/* Previously submitted reviews */}
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Your submitted reviews</h2>
            {reviews.length === 0 ? (
              <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
                You haven&apos;t submitted any reviews yet.
              </CardContent></Card>
            ) : (
              <div className="space-y-3">
                {reviews.map((r) => (
                  <Card key={r.id}>
                    <CardContent className="space-y-2 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-1" aria-label={`Rating ${r.rating} of 5`}>
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star key={i} className={`h-3.5 w-3.5 ${i < r.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} aria-hidden />
                          ))}
                        </div>
                        <Badge variant={r.status === "published" ? "default" : "secondary"}>{r.status || "Status unavailable"}</Badge>
                      </div>
                      {r.title ? <p className="text-sm font-medium">{r.title}</p> : null}
                      {r.body ? <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{r.body}</p> : null}
                      <p className="text-xs text-muted-foreground">{r.created_at && Number.isFinite(Date.parse(r.created_at)) ? new Date(r.created_at).toLocaleDateString() : "Date unavailable"}</p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {active ? (
        <ReviewSubmitDialog
          booking={active}
          onClose={() => setActive(null)}
          onSubmitted={() => {
            setActive(null);
            toast.success("Review published.");
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function ReviewSubmitDialog({
  booking,
  onClose,
  onSubmitted,
}: {
  booking: EligibleBooking;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [rating, setRating] = React.useState(5);
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [selectedImages, setSelectedImages] = React.useState<File[]>([]);

  async function submit() {
    if (title.length > 200) { setError("Title must be 200 characters or fewer."); return; }
    if (body.length > 5000) { setError("Review must be 5,000 characters or fewer."); return; }
    setSubmitting(true);
    setError(null);
    try {

      const imagePublicIds: string[] = [];
      for (const file of selectedImages) {
        const authResponse = await fetch("/api/v1/student/reviews/images/upload-auth", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ content_type: file.type, file_size: file.size }),
        });
        const authJson = await authResponse.json().catch(() => null);
        if (!authResponse.ok || !authJson?.data?.upload_url) throw new Error(authJson?.error?.message ?? "Could not authorize review image upload");
        const signed = authJson.data;
        const form = new FormData();
        form.append("file", file);
        form.append("api_key", String(signed.api_key));
        form.append("timestamp", String(signed.timestamp));
        form.append("public_id", String(signed.public_id));
        form.append("folder", String(signed.folder));
        form.append("signature", String(signed.signature));
        form.append("overwrite", String(signed.overwrite ?? "false"));
        if (signed.allowed_formats) form.append("allowed_formats", String(signed.allowed_formats));
        const uploadResponse = await fetch(String(signed.upload_url), { method: "POST", body: form });
        const uploadJson = await uploadResponse.json().catch(() => null);
        if (!uploadResponse.ok || !uploadJson?.public_id) throw new Error(uploadJson?.error?.message ?? "Review image upload failed");
        imagePublicIds.push(String(uploadJson.public_id));
      }
      const res = await fetch("/api/v1/student/reviews", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          property_id: booking.property_id,
          booking_id: booking.id,
          rating,
          title: title.trim() || undefined,
          body: body.trim() || undefined,
          ...(imagePublicIds.length ? { image_public_ids: imagePublicIds } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { review_id: string }; error?: { code?: string; message?: string } } | null;
      if (!res.ok) {
        const code = json?.error?.code;
        if (code === "conflict") {
          setError(json?.error?.message ?? "This booking cannot be reviewed.");
        } else if (code === "unauthorized") {
          setError("You can only review your own completed bookings.");
        } else if (code === "validation_failed") {
          setError(json?.error?.message ?? "Please check your input.");
        } else {
          setError(json?.error?.message ?? "Could not submit review.");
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle className="text-base">Review: {booking.properties?.name ?? "Property"}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label>Rating</Label>
            <div className="flex gap-1" role="radiogroup" aria-label="Rating">
              {Array.from({ length: 5 }).map((_, i) => (
                <button key={i} type="button" onClick={() => setRating(i + 1)} aria-label={`${i + 1} stars`} aria-checked={rating === i + 1} role="radio">
                  <Star className={`h-6 w-6 transition-colors ${i < rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30 hover:text-amber-400"}`} aria-hidden />
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="review-title">Title (optional)</Label>
            <Input id="review-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Summarize your experience" disabled={submitting} />
            <p className="text-xs text-muted-foreground">{title.length}/200</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="review-body">Your review (optional)</Label>
            <Textarea id="review-body" value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={5000} placeholder="What was your experience like?" disabled={submitting} />
            <p className="text-xs text-muted-foreground">{body.length}/5000</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="review-images">Photos (optional, up to 5)</Label>
            <Input id="review-images" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={submitting} onChange={event => {
              const files = Array.from(event.target.files ?? []);
              if (files.length > 5) { setError("Choose no more than five photos."); event.target.value = ""; return; }
              if (files.some(file => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
                setError("Photos must be JPEG, PNG or WebP and no larger than 5 MB each.");
                event.target.value = "";
                return;
              }
              setError(null);
              setSelectedImages(files);
            }} />
            {selectedImages.length > 0 && <p className="text-xs text-muted-foreground">{selectedImages.length} photo(s) selected · {selectedImages.map(file => file.name).join(", ")}</p>}
          </div>
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button onClick={submit} disabled={submitting || rating < 1}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}
              Publish review
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
