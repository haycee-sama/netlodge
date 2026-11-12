"use client";

/**
 * NetLodge — Phase 9.1 admin reported-reviews queue.
 *
 * Lists review reports filed by students. Moderators can dismiss or action a
 * report. Actioning a report does NOT automatically change the underlying
 * review's status — the moderator must separately use the moderation action
 * card on the review detail page if they want to hide/remove the review.
 * This separation prevents accidental suppression: report resolution is a
 * moderation queue operation, while review status changes are deliberate
 * moderation actions with their own mandatory reason.
 */
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, ChevronRight, Flag } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

interface ReportRow {
  id: string;
  review_id: string;
  reporter_id: string;
  reason: string;
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  resolution_note: string | null;
  created_at: string;
  reviews: {
    id: string;
    rating: number;
    title: string | null;
    body: string | null;
    status: string;
    property_id: string;
    student_id: string;
    properties: { id: string; name: string; slug: string } | null;
  };
}

export default function AdminReportsPage() {
  const [statusFilter, setStatusFilter] = React.useState<string>("pending");
  const [reports, setReports] = React.useState<ReportRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [resolvingId, setResolvingId] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/review-reports?status=${statusFilter}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: ReportRow[]; error?: { message?: string } } | null;
      if (!res.ok) {
        setError(json?.error?.message ?? `HTTP ${res.status}`);
      } else {
        setReports(json?.data ?? []);
      }
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Moderation"
        title="Reported reviews"
        description="Reports filed by students about published reviews. Resolve each report and, if needed, open the review to take moderation action."
        actions={<Button asChild variant="outline" size="sm"><Link href="/admin/reviews">Back to queue</Link></Button>}
      />

      <div className="flex items-center gap-2">
        <Label htmlFor="rep-status">Status</Label>
        <select
          id="rep-status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded border border-input bg-background px-2 py-1 text-sm"
        >
          <option value="pending">Pending</option>
          <option value="reviewed">Reviewed</option>
          <option value="dismissed">Dismissed</option>
          <option value="actioned">Actioned</option>
          <option value="all">All</option>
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
      ) : reports.length === 0 ? (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          No reports in this state.
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {reports.map((rep) => (
            <Card key={rep.id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{rep.reviews?.properties?.name ?? "Property"}</p>
                    <p className="text-xs text-muted-foreground">
                      Reported {new Date(rep.created_at).toLocaleString()} · Review status: <Badge variant="outline">{rep.reviews?.status}</Badge>
                    </p>
                  </div>
                  <Badge variant={rep.status === "pending" ? "secondary" : "outline"}>
                    <Flag className="mr-1 h-3 w-3" aria-hidden /> {rep.status}
                  </Badge>
                </div>
                <div className="rounded-lg bg-muted/40 p-3">
                  <p className="text-xs font-semibold text-muted-foreground">Reported reason</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{rep.reason}</p>
                </div>
                {rep.reviews?.title ? <p className="text-sm font-medium">{rep.reviews.title}</p> : null}
                {rep.reviews?.body ? <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-muted-foreground">{rep.reviews.body}</p> : null}
                {rep.resolution_note ? (
                  <p className="text-xs text-muted-foreground">Resolution note: {rep.resolution_note}</p>
                ) : null}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/admin/reviews/${rep.review_id}`}>
                      Open review <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
                    </Link>
                  </Button>
                  {rep.status === "pending" ? (
                    <Button size="sm" variant="outline" onClick={() => setResolvingId(rep.id)}>Resolve</Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {resolvingId ? (
        <ResolveDialog
          reportId={resolvingId}
          onClose={() => setResolvingId(null)}
          onResolved={(status) => {
            setResolvingId(null);
            toast.success(`Report marked ${status}.`);
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function ResolveDialog({
  reportId,
  onClose,
  onResolved,
}: {
  reportId: string;
  onClose: () => void;
  onResolved: (status: string) => void;
}) {
  const [status, setStatus] = React.useState<"reviewed" | "dismissed" | "actioned">("reviewed");
  const [note, setNote] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/review-reports/${reportId}/resolve`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ status, resolution_note: note.trim() || undefined }),
      });
      const json = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not resolve report.");
        setSubmitting(false);
        return;
      }
      onResolved(status);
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
          <div className="space-y-1.5">
            <Label>Resolution</Label>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant={status === "reviewed" ? "default" : "outline"} onClick={() => setStatus("reviewed")}>Reviewed</Button>
              <Button type="button" size="sm" variant={status === "dismissed" ? "default" : "outline"} onClick={() => setStatus("dismissed")}>Dismissed</Button>
              <Button type="button" size="sm" variant={status === "actioned" ? "default" : "outline"} onClick={() => setStatus("actioned")}>Actioned</Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Use <span className="font-medium">Actioned</span> if you took a separate moderation action on the review. Use <span className="font-medium">Dismissed</span> if the report was unfounded.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="resolve-note">Resolution note (optional)</Label>
            <Textarea
              id="resolve-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Optional context for the audit log."
              disabled={submitting}
            />
            <p className="text-xs text-muted-foreground">{note.length}/2000</p>
          </div>
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button onClick={submit} disabled={submitting}>Confirm</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
