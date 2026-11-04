"use client";

import * as React from "react";
import { useParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime } from "@/lib/utils/format";
import { Loader2, ArrowLeft, PlayCircle, CheckCircle2, XCircle, AlertTriangle } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

type DsarStatus = "pending" | "processing" | "fulfilled" | "rejected" | "cancelled";
type DsarRequestType = "access" | "export" | "rectification" | "erasure" | "objection";

interface Requester {
  email: string;
  first_name: string | null;
  last_name: string | null;
}

interface DsarDetail {
  id: string;
  user_id: string;
  request_type: DsarRequestType;
  description: string;
  status: DsarStatus;
  submitted_at: string;
  sla_deadline: string;
  processing_started_at: string | null;
  fulfilled_at: string | null;
  fulfilled_by: string | null;
  export_storage_path: string | null;
  rejection_reason: string | null;
  fulfillment_notes: string | null;
  created_at: string;
  updated_at: string;
  requester: Requester | null;
}

const STATUS_TONE: Record<DsarStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  processing: "bg-blue-100 text-blue-800",
  fulfilled: "bg-green-100 text-green-800",
  rejected: "bg-red-100 text-red-800",
  cancelled: "bg-muted text-muted-foreground",
};

const TYPE_LABEL: Record<DsarRequestType, string> = {
  access: "Access",
  export: "Export",
  rectification: "Rectification",
  erasure: "Erasure",
  objection: "Objection",
};

function isOverdue(detail: DsarDetail): boolean {
  if (detail.status !== "pending" && detail.status !== "processing") return false;
  return new Date(detail.sla_deadline).getTime() < Date.now();
}

export default function DsarDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const { session } = useAuth();
  const isAuthenticated = session?.authenticated === true;

  const [detail, setDetail] = React.useState<DsarDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Action dialog state
  const [activeDialog, setActiveDialog] = React.useState<null | "start" | "fulfill" | "reject">(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Form fields
  const [startNotes, setStartNotes] = React.useState("");
  const [fulfillPath, setFulfillPath] = React.useState("");
  const [fulfillNotes, setFulfillNotes] = React.useState("");
  const [rejectReason, setRejectReason] = React.useState("");

  const fetchDetail = React.useCallback(async () => {
    if (!id || !isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/dsar/${id}`, { credentials: "include" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to load DSAR request");
        setDetail(null);
      } else {
        setDetail(data as DsarDetail);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [id, isAuthenticated]);

  React.useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  async function runAction(
    action: "start" | "fulfill" | "reject",
    payload: Record<string, string | null>,
  ) {
    if (!detail) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/dsar/${detail.id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error("Action failed", { description: data.error });
        return;
      }
      toast.success(`Request marked as ${data.newStatus ?? action}`, {
        description: "The DSAR has been updated.",
      });
      setActiveDialog(null);
      // Reset form fields for next time
      setStartNotes("");
      setFulfillPath("");
      setFulfillNotes("");
      setRejectReason("");
      await fetchDetail();
    } catch (e) {
      toast.error("Action failed", {
        description: e instanceof Error ? e.message : "Network error",
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleStart() {
    void runAction("start", { notes: startNotes.trim() || null });
  }

  function handleFulfill() {
    void runAction("fulfill", {
      exportStoragePath: fulfillPath.trim() || null,
      notes: fulfillNotes.trim() || null,
    });
  }

  function handleReject() {
    const reason = rejectReason.trim();
    if (!reason) {
      toast.error("A rejection reason is required");
      return;
    }
    void runAction("reject", { rejectionReason: reason });
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <AdminPageHeader eyebrow="Privacy operations" title="DSAR request" />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Sign in with a Super Admin or Support Staff account to view this request.
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/dsar">
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to DSAR queue
          </Link>
        </Button>
        <AdminPageHeader eyebrow="Privacy operations" title="DSAR request" />
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <AlertTriangle className="h-8 w-8 text-destructive" aria-hidden />
            <p className="text-sm font-medium">{error ?? "Request not found"}</p>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/dsar">
                <ArrowLeft className="mr-2 h-3.5 w-3.5" /> Back to DSAR queue
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const overdue = isOverdue(detail);
  const requesterName =
    detail.requester
      ? `${detail.requester.first_name ?? ""} ${detail.requester.last_name ?? ""}`.trim() ||
        detail.requester.email
      : "Unknown user";

  const canStart = detail.status === "pending";
  const canFulfill = detail.status === "pending" || detail.status === "processing";
  const canReject = detail.status === "pending" || detail.status === "processing";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Button asChild variant="ghost" size="sm">
        <Link href="/admin/dsar">
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to DSAR queue
        </Link>
      </Button>

      <AdminPageHeader
        eyebrow="Privacy operations"
        title={`${TYPE_LABEL[detail.request_type]} request`}
        description={`Submitted ${formatDateTime(detail.submitted_at)}`}
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "DSAR queue", href: "/admin/dsar" },
          { label: detail.id.slice(0, 8) },
        ]}
        actions={
          <span
            className={`inline-flex rounded-full px-3 py-1 text-xs font-medium capitalize ${STATUS_TONE[detail.status]}`}
          >
            {detail.status}
          </span>
        }
      />

      {overdue && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="flex items-center gap-3 p-4 text-sm text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />
            <div>
              <p className="font-medium">SLA deadline has passed</p>
              <p className="text-xs text-red-700">
                This request is overdue. The SLA deadline was {formatDateTime(detail.sla_deadline)}.
                Please prioritise processing or communicate with the requester.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        {canStart && (
          <Button onClick={() => setActiveDialog("start")}>
            <PlayCircle className="mr-2 h-4 w-4" />
            Start processing
          </Button>
        )}
        {canFulfill && (
          <Button onClick={() => setActiveDialog("fulfill")}>
            <CheckCircle2 className="mr-2 h-4 w-4" />
            Fulfill request
          </Button>
        )}
        {canReject && (
          <Button variant="outline" onClick={() => setActiveDialog("reject")}>
            <XCircle className="mr-2 h-4 w-4" />
            Reject
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="space-y-4 p-6">
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              Request description
            </p>
            <p className="whitespace-pre-wrap text-sm text-foreground">{detail.description}</p>
          </div>

          <dl className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
            <Field label="Request type">
              <Badge variant="outline">{TYPE_LABEL[detail.request_type]}</Badge>
            </Field>
            <Field label="Status">
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_TONE[detail.status]}`}
              >
                {detail.status}
              </span>
            </Field>
            <Field label="Submitted at">{formatDateTime(detail.submitted_at)}</Field>
            <Field label="SLA deadline">
              <span className={overdue ? "font-medium text-red-600" : ""}>
                {formatDateTime(detail.sla_deadline)}
              </span>
            </Field>
            {detail.processing_started_at && (
              <Field label="Processing started at">
                {formatDateTime(detail.processing_started_at)}
              </Field>
            )}
            {detail.fulfilled_at && (
              <Field label="Fulfilled at">{formatDateTime(detail.fulfilled_at)}</Field>
            )}
            {detail.fulfilled_by && (
              <Field label="Fulfilled by" mono>
                {detail.fulfilled_by}
              </Field>
            )}
            {detail.export_storage_path && (
              <Field label="Export storage path" mono>
                {detail.export_storage_path}
              </Field>
            )}
          </dl>

          {detail.fulfillment_notes && (
            <div className="space-y-1 border-t border-border pt-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                Fulfillment notes
              </p>
              <p className="whitespace-pre-wrap text-sm text-foreground">
                {detail.fulfillment_notes}
              </p>
            </div>
          )}

          {detail.rejection_reason && (
            <div className="space-y-1 border-t border-border pt-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                Rejection reason
              </p>
              <p className="whitespace-pre-wrap text-sm text-red-700">
                {detail.rejection_reason}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2 p-6">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Requester</p>
          <p className="font-medium text-foreground">{requesterName}</p>
          {detail.requester && (
            <p className="text-sm text-muted-foreground">{detail.requester.email}</p>
          )}
          <p className="pt-2 font-mono text-xs text-muted-foreground">User ID: {detail.user_id}</p>
          <p className="font-mono text-xs text-muted-foreground">Request ID: {detail.id}</p>
        </CardContent>
      </Card>

      {/* Start processing dialog */}
      <Dialog open={activeDialog === "start"} onOpenChange={(open) => !open && setActiveDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start processing this request?</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="startNotes">Notes (optional)</Label>
            <Textarea
              id="startNotes"
              value={startNotes}
              onChange={(e) => setStartNotes(e.target.value)}
              rows={4}
              placeholder="Add any internal context about how this request will be handled..."
            />
            <p className="text-xs text-muted-foreground">
              This moves the request from pending to processing and records the start time.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={handleStart} disabled={submitting}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Start processing
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Fulfill dialog */}
      <Dialog open={activeDialog === "fulfill"} onOpenChange={(open) => !open && setActiveDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Fulfill this request?</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="fulfillPath">Export storage path (optional)</Label>
              <Input
                id="fulfillPath"
                value={fulfillPath}
                onChange={(e) => setFulfillPath(e.target.value)}
                placeholder="e.g. dsar-exports/{requestId}.zip"
              />
              <p className="text-xs text-muted-foreground">
                For export/access requests, link to the bundle in object storage.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="fulfillNotes">Fulfillment notes (optional)</Label>
              <Textarea
                id="fulfillNotes"
                value={fulfillNotes}
                onChange={(e) => setFulfillNotes(e.target.value)}
                rows={4}
                placeholder="Summarise what was provided to the requester..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={handleFulfill} disabled={submitting}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Confirm fulfillment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject dialog */}
      <Dialog open={activeDialog === "reject"} onOpenChange={(open) => !open && setActiveDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject this request?</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="rejectReason">Rejection reason (required)</Label>
            <Textarea
              id="rejectReason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={4}
              placeholder="Explain why this request cannot be fulfilled. This will be visible to the requester."
            />
            <p className="text-xs text-muted-foreground">
              A non-empty reason is required by the database RPC.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleReject}
              disabled={submitting || !rejectReason.trim()}
            >
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Confirm rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="space-y-1">
      <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className={`text-sm text-foreground ${mono ? "font-mono text-xs" : ""}`}>{children}</dd>
    </div>
  );
}
