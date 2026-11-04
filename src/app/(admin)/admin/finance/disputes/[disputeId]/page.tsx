"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { DisputeStatusBadge } from "@/components/shared/status-badges";
import { useAuth } from "@/lib/auth/auth-context";
import { formatNgn, formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";
import {
  Loader2, ArrowLeft, AlertTriangle, Scale, Gavel, FileText,
  MessageSquare, ChevronRight, Clock, User, ShieldAlert,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-components";

// ---------------------------------------------------------------------------
// Types — mirror the API response shape
// ---------------------------------------------------------------------------

interface DisputeTransition {
  id: string;
  dispute_id: string;
  actor_id: string;
  action: string;
  from_status: string | null;
  to_status: string;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

interface DisputeEvidence {
  id: string;
  dispute_id: string;
  uploader_id: string;
  file_name: string;
  storage_path: string;
  created_at: string;
}

interface DisputeDetail {
  id: string;
  reference: string;
  booking_id: string;
  student_id: string;
  landlord_id: string;
  subject: string;
  description: string;
  status: string;
  amount_kobo: number;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_notes: string | null;
  escalated_to: string | null;
  escalated_at: string | null;
  sla_deadline: string | null;
  created_at: string;
  updated_at: string;
  transitions: DisputeTransition[];
  evidence: DisputeEvidence[];
}

type Action =
  | "open_investigation"
  | "request_evidence"
  | "resume_investigation"
  | "resolve_student"
  | "resolve_landlord"
  | "escalate"
  | "close";

// ---------------------------------------------------------------------------
// Helper: which actions are valid for a given status?
// ---------------------------------------------------------------------------

function validActionsFor(status: string, escalatedTo: string | null): Action[] {
  switch (status) {
    case "open":
      return ["open_investigation"];
    case "under_investigation":
      return escalatedTo
        ? ["resolve_student", "resolve_landlord", "close"] // escalated: super_admin only (enforced server-side)
        : ["request_evidence", "resolve_student", "resolve_landlord", "escalate"];
    case "evidence_requested":
      return ["resume_investigation", "resolve_student", "resolve_landlord", "escalate"];
    case "resolved_in_favor_of_student":
    case "resolved_in_favor_of_landlord":
      return ["close"];
    case "closed":
      return [];
    default:
      return [];
  }
}

const ACTION_LABELS: Record<Action, { label: string; variant: "default" | "outline" | "destructive" | "secondary"; icon: React.ComponentType<{ className?: string }>; reasonRequired?: boolean; escalateToRequired?: boolean }> = {
  open_investigation: { label: "Open investigation", variant: "default", icon: Scale },
  request_evidence: { label: "Request evidence", variant: "outline", icon: FileText, reasonRequired: true },
  resume_investigation: { label: "Resume investigation", variant: "outline", icon: ArrowLeft },
  resolve_student: { label: "Resolve for student", variant: "destructive", icon: Gavel, reasonRequired: true },
  resolve_landlord: { label: "Resolve for landlord", variant: "default", icon: Gavel, reasonRequired: true },
  escalate: { label: "Escalate", variant: "secondary", icon: ShieldAlert, escalateToRequired: true },
  close: { label: "Close dispute", variant: "outline", icon: ChevronRight },
};

// ---------------------------------------------------------------------------
// Page component
// ---------------------------------------------------------------------------

export default function DisputeDetailPage() {
  const params = useParams<{ disputeId: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const disputeId = params.disputeId;

  const [dispute, setDispute] = React.useState<DisputeDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [activeAction, setActiveAction] = React.useState<Action | null>(null);
  const [reason, setReason] = React.useState("");
  const [escalateTo, setEscalateTo] = React.useState<"super_admin" | "finance_admin">("super_admin");
  const [submitting, setSubmitting] = React.useState(false);

  const isSupabaseAuth = session?.authenticated === true;

  const fetchDispute = React.useCallback(async () => {
    if (!isSupabaseAuth || !disputeId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/finance/disputes/${disputeId}`, { credentials: "include" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Failed (${res.status})`);
        setDispute(null);
      } else {
        setDispute(data as DisputeDetail);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [isSupabaseAuth, disputeId]);

  React.useEffect(() => {
    fetchDispute();
  }, [fetchDispute]);

  async function handleTransition() {
    if (!activeAction || !dispute) return;
    const cfg = ACTION_LABELS[activeAction];
    if (cfg.reasonRequired && !reason.trim()) {
      toast.error("Reason is required for this action");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/finance/disputes/${dispute.id}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          action: activeAction,
          reason: reason.trim() || undefined,
          escalateTo: activeAction === "escalate" ? escalateTo : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || `Failed (${res.status})`);
        return;
      }
      toast.success(`Dispute transitioned to: ${data.newStatus}`);
      setActiveAction(null);
      setReason("");
      setEscalateTo("super_admin");
      fetchDispute();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <AdminPageHeader eyebrow="Finance operations" title="Dispute detail" />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Sign in with a real Finance Admin or Super Admin account.
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !dispute) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <AdminPageHeader eyebrow="Finance operations" title="Dispute detail" />
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex items-center justify-between p-4 text-sm text-destructive">
            <span>{error || "Dispute not found"}</span>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/finance/disputes")}>
              Back to disputes
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const validActions = validActionsFor(dispute.status, dispute.escalated_to);
  const slaBreached = dispute.sla_deadline && new Date(dispute.sla_deadline) < new Date();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader
        eyebrow="Finance operations"
        title={`Dispute ${dispute.reference}`}
        description={dispute.subject}
        breadcrumbs={[
          { label: "Finance Admin", href: "/admin/finance" },
          { label: "Disputes", href: "/admin/finance/disputes" },
          { label: dispute.reference },
        ]}
      />

      {/* Status + SLA banner */}
      <Card>
        <CardContent className="flex flex-wrap items-center gap-4 p-4">
          <DisputeStatusBadge status={dispute.status as any} />
          {dispute.escalated_to && (
            <Badge variant="outline" className="text-warning-foreground">
              <ShieldAlert className="mr-1 h-3 w-3" /> Escalated to {dispute.escalated_to}
              {dispute.escalated_at && ` · ${formatRelativeTime(dispute.escalated_at)}`}
            </Badge>
          )}
          {dispute.sla_deadline && (
            <Badge variant={slaBreached ? "destructive" : "outline"} className={slaBreached ? "" : "text-muted-foreground"}>
              <Clock className="mr-1 h-3 w-3" />
              {slaBreached ? "SLA breached" : "SLA"}
              {" "}{formatRelativeTime(dispute.sla_deadline)}
            </Badge>
          )}
          <div className="ml-auto text-right">
            <p className="text-lg font-semibold">{formatNgn(dispute.amount_kobo)}</p>
            <p className="text-xs text-muted-foreground">in dispute</p>
          </div>
        </CardContent>
      </Card>

      {/* Description */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquare className="h-4 w-4" /> Dispute description
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm whitespace-pre-wrap">{dispute.description}</p>
          {dispute.resolution_notes && (
            <div className="rounded-md border border-border bg-muted/30 p-3">
              <p className="text-xs font-medium text-muted-foreground">Resolution notes</p>
              <p className="text-sm mt-1 italic">{dispute.resolution_notes}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Parties + booking */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Parties</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-muted-foreground" />
              <span className="text-muted-foreground">Student:</span>
              <span className="font-mono">{dispute.student_id.slice(0, 8)}…</span>
            </div>
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-muted-foreground" />
              <span className="text-muted-foreground">Landlord:</span>
              <span className="font-mono">{dispute.landlord_id.slice(0, 8)}…</span>
            </div>
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-muted-foreground" />
              <span className="text-muted-foreground">Booking:</span>
              <Link href={`/admin/bookings?ref=${dispute.booking_id}`} className="font-mono text-primary hover:underline">
                {dispute.booking_id.slice(0, 8)}…
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Timeline</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="flex justify-between">
              <span className="text-muted-foreground">Opened</span>
              <span>{formatDateTime(dispute.created_at)}</span>
            </p>
            {dispute.resolved_at && (
              <p className="flex justify-between">
                <span className="text-muted-foreground">Resolved</span>
                <span>{formatDateTime(dispute.resolved_at)}</span>
              </p>
            )}
            <p className="flex justify-between">
              <span className="text-muted-foreground">Last updated</span>
              <span>{formatRelativeTime(dispute.updated_at)}</span>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Evidence */}
      {dispute.evidence.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Evidence ({dispute.evidence.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {dispute.evidence.map((e) => (
                <li key={e.id} className="flex items-center justify-between p-3 text-sm">
                  <div>
                    <p className="font-medium">{e.file_name}</p>
                    <p className="text-xs text-muted-foreground">
                      Uploaded by {e.uploader_id.slice(0, 8)}… · {formatDateTime(e.created_at)}
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" asChild>
                    <Link href={`/api/uploads/signed-url?path=${encodeURIComponent(e.storage_path)}`} target="_blank">
                      View
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Transitions (immutable audit log) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock className="h-4 w-4" /> Transition history ({dispute.transitions.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <ul className="divide-y divide-border">
            {dispute.transitions.length === 0 ? (
              <li className="p-4 text-center text-sm text-muted-foreground">No transitions recorded.</li>
            ) : (
              dispute.transitions.map((t) => (
                <li key={t.id} className="space-y-1 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge variant="outline" className="font-mono text-xs">{t.action}</Badge>
                    {t.from_status && (
                      <>
                        <span className="text-xs text-muted-foreground">{t.from_status}</span>
                        <ChevronRight className="h-3 w-3 text-muted-foreground" />
                      </>
                    )}
                    <span className="text-xs font-medium">{t.to_status}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(t.created_at)}</span>
                  </div>
                  {t.reason && (
                    <p className="text-xs italic text-muted-foreground pl-2 border-l-2 border-border">
                      {t.reason}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">Actor: {t.actor_id.slice(0, 8)}…</p>
                </li>
              ))
            )}
          </ul>
        </CardContent>
      </Card>

      {/* Action buttons */}
      {validActions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Gavel className="h-4 w-4" /> Actions
            </CardTitle>
          </CardHeader>
          <CardContent>
            {dispute.escalated_to && dispute.status !== "closed" && (
              <div className="mb-4 flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-warning-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">This dispute is escalated to {dispute.escalated_to}.</p>
                  <p className="text-xs">Only a super_admin can resolve escalated disputes.</p>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {validActions.map((action) => {
                const cfg = ACTION_LABELS[action];
                const Icon = cfg.icon;
                return (
                  <Button
                    key={action}
                    variant={cfg.variant}
                    size="sm"
                    onClick={() => {
                      setActiveAction(action);
                      setReason("");
                    }}
                  >
                    <Icon className="mr-1.5 h-3.5 w-3.5" />
                    {cfg.label}
                  </Button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Transition dialog */}
      <Dialog open={activeAction !== null} onOpenChange={(open) => !open && setActiveAction(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {activeAction && ACTION_LABELS[activeAction].label}
            </DialogTitle>
            <DialogDescription>
              {activeAction && (
                <>
                  Transition dispute <span className="font-mono">{dispute.reference}</span> from{" "}
                  <span className="font-medium">{dispute.status.replace(/_/g, " ")}</span>{" "}
                  {activeAction === "open_investigation" && "to under investigation"}
                  {activeAction === "request_evidence" && "to evidence requested"}
                  {activeAction === "resume_investigation" && "back to under investigation"}
                  {activeAction === "resolve_student" && "— resolved in favour of student (refund will be issued)"}
                  {activeAction === "resolve_landlord" && "— resolved in favour of landlord (payout will be released)"}
                  {activeAction === "escalate" && "to escalated status"}
                  {activeAction === "close" && "to closed"}
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {activeAction === "escalate" && (
              <div className="space-y-2">
                <Label htmlFor="escalateTo">Escalate to</Label>
                <Select value={escalateTo} onValueChange={(v) => setEscalateTo(v as "super_admin" | "finance_admin")}>
                  <SelectTrigger id="escalateTo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="super_admin">Super Admin</SelectItem>
                    <SelectItem value="finance_admin">Finance Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {activeAction && ACTION_LABELS[activeAction].reasonRequired && (
              <div className="space-y-2">
                <Label htmlFor="reason">
                  Reason <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    activeAction === "request_evidence"
                      ? "Describe what additional evidence is needed and from whom…"
                      : activeAction === "resolve_student"
                        ? "Explain why this dispute is being resolved in the student's favour (will be visible to both parties)…"
                        : activeAction === "resolve_landlord"
                          ? "Explain why this dispute is being resolved in the landlord's favour (will be visible to both parties)…"
                          : "Provide a reason for this action…"
                  }
                  rows={4}
                  maxLength={2000}
                />
                <p className="text-xs text-muted-foreground">
                  {reason.length}/2000 characters · This will be recorded in the immutable audit log.
                </p>
              </div>
            )}

            {activeAction && !ACTION_LABELS[activeAction].reasonRequired && (
              <p className="text-sm text-muted-foreground">
                This action does not require a reason but will be audit-logged with your user ID and timestamp.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setActiveAction(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              variant={activeAction === "resolve_student" ? "destructive" : "default"}
              onClick={handleTransition}
              disabled={
                submitting ||
                (activeAction !== null &&
                  ACTION_LABELS[activeAction].reasonRequired &&
                  !reason.trim())
              }
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Processing…
                </>
              ) : (
                <>
                  {activeAction && (() => {
                    const Icon = ACTION_LABELS[activeAction].icon;
                    return <Icon className="mr-2 h-3.5 w-3.5" />;
                  })()}
                  Confirm
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
