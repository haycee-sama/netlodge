"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";
import {
  Loader2, Shield, Download, Trash2, AlertTriangle, CheckCircle2,
  Clock, FileText, XCircle,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { sanitizeError } from "@/lib/utils/error-sanitize";

interface ConsentRecord {
  id: string;
  consent_type: string;
  status: "granted" | "withdrawn";
  granted_at: string;
  withdrawn_at: string | null;
  policy_version: string;
  withdrawal_reason: string | null;
}

interface DsarRequest {
  id: string;
  request_type: string;
  description: string;
  status: "pending" | "processing" | "fulfilled" | "rejected" | "cancelled";
  submitted_at: string;
  sla_deadline: string;
  fulfilled_at: string | null;
  rejection_reason: string | null;
  fulfillment_notes: string | null;
}

interface DeletionRequest {
  id: string;
  reason: string;
  status: "pending" | "cancelled" | "processing" | "completed" | "failed" | "blocked_active_booking";
  requested_at: string;
  scheduled_deletion_at: string;
  cancelled_at: string | null;
  completed_at: string | null;
  completion_notes: string | null;
}

const CONSENT_LABELS: Record<string, { label: string; description: string; required: boolean }> = {
  data_processing: {
    label: "Data processing",
    description: "Required to use NetLodge. Withdrawing will freeze your account.",
    required: true,
  },
  marketing: {
    label: "Marketing emails",
    description: "Promotional emails about new features and properties.",
    required: false,
  },
  analytics: {
    label: "Usage analytics",
    description: "Anonymous usage data to improve the platform.",
    required: false,
  },
  third_party_sharing: {
    label: "Third-party sharing",
    description: "Share your data with landlords/agents for booking purposes.",
    required: false,
  },
};

export default function StudentSettingsPage() {
  const { session } = useAuth();
  const isSupabaseAuth = session?.authenticated === true;

  const [consents, setConsents] = React.useState<ConsentRecord[]>([]);
  const [dsarRequests, setDsarRequests] = React.useState<DsarRequest[]>([]);
  const [deletionRequest, setDeletionRequest] = React.useState<DeletionRequest | null>(null);
  const [loading, setLoading] = React.useState(true);

  // Dialogs
  const [dsarDialogOpen, setDsarDialogOpen] = React.useState(false);
  const [deletionDialogOpen, setDeletionDialogOpen] = React.useState(false);
  const [dsarType, setDsarType] = React.useState<"access" | "export" | "rectification" | "objection">("export");
  const [dsarDesc, setDsarDesc] = React.useState("");
  const [deletionReason, setDeletionReason] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const fetchAll = React.useCallback(async () => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    setLoading(true);
    try {
      const [consentsRes, dsarRes, deletionRes] = await Promise.all([
        fetch("/api/account/consent", { credentials: "include" }),
        fetch("/api/account/dsar", { credentials: "include" }),
        fetch("/api/account/delete-request", { credentials: "include" }),
      ]);
      if (consentsRes.ok) setConsents(await consentsRes.json().then(d => d.items ?? []));
      if (dsarRes.ok) setDsarRequests(await dsarRes.json().then(d => d.items ?? []));
      if (deletionRes.ok) setDeletionRequest(await deletionRes.json().then(d => d.status ?? null));
    } catch (e) {
      // silent
    } finally { setLoading(false); }
  }, [isSupabaseAuth]);

  React.useEffect(() => { fetchAll(); }, [fetchAll]);

  async function toggleConsent(consentType: string, currentStatus: "granted" | "withdrawn") {
    const action = currentStatus === "granted" ? "withdraw" : "grant";
    const reason = action === "withdraw"
      ? prompt(`Why are you withdrawing ${consentType.replace(/_/g, " ")} consent? (optional)`)
      : null;
    if (action === "withdraw" && reason === null) return; // user cancelled prompt

    setSubmitting(true);
    try {
      const res = await fetch("/api/account/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action, consentType, reason }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error); return; }
      toast.success(action === "grant" ? "Consent granted" : "Consent withdrawn");
      fetchAll();
    } catch (e) {
      toast.error("Network error");
    } finally { setSubmitting(false); }
  }

  async function submitDsar() {
    if (dsarDesc.trim().length < 10) { toast.error("Description must be at least 10 characters"); return; }
    setSubmitting(true);
    try {
      const res = await fetch("/api/account/dsar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ requestType: dsarType, description: dsarDesc.trim() }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error); return; }
      toast.success("DSAR submitted", { description: "We have 30 days to fulfil your request." });
      setDsarDialogOpen(false);
      setDsarDesc("");
      fetchAll();
    } catch (e) { toast.error("Network error"); }
    finally { setSubmitting(false); }
  }

  async function requestDeletion() {
    if (deletionReason.trim().length < 10) { toast.error("Reason must be at least 10 characters"); return; }
    setSubmitting(true);
    try {
      const res = await fetch("/api/account/delete-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reason: deletionReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error); return; }
      toast.success("Deletion requested", {
        description: "14-day cooling-off period starts now. You can cancel anytime.",
      });
      setDeletionDialogOpen(false);
      setDeletionReason("");
      fetchAll();
    } catch (e) { toast.error("Network error"); }
    finally { setSubmitting(false); }
  }

  async function cancelDeletion() {
    if (!confirm("Cancel your account deletion request?")) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/account/delete-cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error); return; }
      toast.success("Deletion cancelled");
      fetchAll();
    } catch (e) { toast.error("Network error"); }
    finally { setSubmitting(false); }
  }

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <AdminPageHeader eyebrow="Account" title="Settings" />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          Sign in to manage your account settings.
        </CardContent></Card>
      </div>
    );
  }

  const activeConsents = new Map(consents.filter(c => c.status === "granted").map(c => [c.consent_type, c]));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <AdminPageHeader
        eyebrow="Account"
        title="Settings"
        description="Manage your privacy, consent, data rights, and account lifecycle per the Nigeria Data Protection Act (NDPA) 2023."
        breadcrumbs={[{ label: "Student", href: "/student" }, { label: "Settings" }]}
      />

      {/* Language preference */}
      <Card>
        <CardHeader><CardTitle className="text-base">Language preference</CardTitle></CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-3">Choose your preferred language for the NetLodge interface.</p>
          <LanguageSwitcher />
        </CardContent>
      </Card>

      {/* Notification preferences */}
      <Card>
        <CardHeader><CardTitle className="text-base">Notification preferences</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {/* Push notifications */}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Push notifications</p>
              <p className="text-xs text-muted-foreground">Get notified in your browser about booking updates.</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                try {
                  // Check if service worker is available
                  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
                    toast.error("Push not supported", { description: "Your browser doesn't support push notifications." });
                    return;
                  }

                  // Request notification permission first
                  const permission = await Notification.requestPermission();
                  if (permission !== "granted") {
                    toast.error("Permission denied", { description: "Please allow notifications in your browser settings to enable push." });
                    return;
                  }

                  // Get the service worker registration
                  const reg = await navigator.serviceWorker.ready;
                  if (!reg?.pushManager) {
                    toast.error("Push not available", { description: "Could not access push service. Please try again." });
                    return;
                  }

                  // Check if VAPID key is configured
                  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
                  if (!vapidKey) {
                    toast.error("Not configured", { description: "Push notifications are not set up yet. Please contact support." });
                    return;
                  }

                  // Subscribe to push
                  const sub = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: vapidKey,
                  });

                  if (sub) {
                    const res = await fetch("/api/notifications/push/subscribe", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      credentials: "include",
                      body: JSON.stringify({ subscription: sub }),
                    });
                    if (!res.ok) {
                      throw new Error("Subscription request failed");
                    }
                    toast.success("Push notifications enabled", { description: "You'll now receive browser notifications." });
                  }
                } catch (e) {
                  toast.error("Failed to enable push notifications", { description: sanitizeError(e) });
                }
              }}
            >
              Enable push
            </Button>
          </div>
          <Separator />
        </CardContent>
      </Card>

      {loading && (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      )}

      {/* Account deletion banner (if pending) */}
      {!loading && deletionRequest && deletionRequest.status === "pending" && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex items-start gap-3 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
            <div className="flex-1">
              <p className="font-medium text-destructive">Account deletion scheduled</p>
              <p className="text-sm text-muted-foreground mt-1">
                Your account will be anonymised on <strong>{formatDateTime(deletionRequest.scheduled_deletion_at)}</strong>.
                After this date, your personal data (name, email, phone) will be permanently anonymised.
                Financial records will be retained per CAC/FIRS requirements (7 years).
              </p>
              <Button variant="outline" size="sm" className="mt-3" onClick={cancelDeletion} disabled={submitting}>
                Cancel deletion
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Consent registry */}
      {!loading && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="h-4 w-4" /> Consent registry
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Manage which types of data processing you consent to. Required consents cannot be withdrawn without freezing your account.
            </p>
            {Object.entries(CONSENT_LABELS).map(([type, { label, description, required }]) => {
              const consent = activeConsents.get(type);
              const granted = !!consent;
              return (
                <div key={type} className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium">{label}</p>
                      {required && <Badge variant="outline" className="text-xs">required</Badge>}
                      {granted && <Badge variant="outline" className="text-xs text-success">granted</Badge>}
                      {!granted && <Badge variant="outline" className="text-xs text-muted-foreground">withdrawn</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">{description}</p>
                    {consent && (
                      <p className="text-xs text-muted-foreground">
                        Granted {formatRelativeTime(consent.granted_at)} · Policy v{consent.policy_version}
                      </p>
                    )}
                  </div>
                  <Switch
                    checked={granted}
                    onCheckedChange={() => toggleConsent(type, granted ? "granted" : "withdrawn")}
                    disabled={submitting || (required && granted)}
                    aria-label={`${granted ? "Withdraw" : "Grant"} consent for ${label}`}
                  />
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* DSAR */}
      {!loading && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="h-4 w-4" /> Data Subject Access Requests
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <p className="text-sm text-muted-foreground">
                Request access to your data, export a copy, correct inaccurate information, or object to processing.
                NDPA requires us to fulfil requests within 30 days.
              </p>
              <Button size="sm" onClick={() => setDsarDialogOpen(true)}>
                <Download className="mr-1 h-3.5 w-3.5" /> New request
              </Button>
            </div>

            {dsarRequests.length > 0 && (
              <ul className="divide-y divide-border rounded-md border border-border">
                {dsarRequests.map((req) => (
                  <li key={req.id} className="space-y-1 p-3">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-xs">{req.request_type}</Badge>
                      <Badge variant="outline" className={
                        req.status === "fulfilled" ? "text-xs text-success" :
                        req.status === "rejected" ? "text-xs text-destructive" :
                        req.status === "processing" ? "text-xs text-info" :
                        "text-xs"
                      }>{req.status}</Badge>
                      <span className="ml-auto text-xs text-muted-foreground">
                        SLA: {formatRelativeTime(req.sla_deadline)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-1">{req.description}</p>
                    {req.rejection_reason && (
                      <p className="text-xs text-destructive">Rejected: {req.rejection_reason}</p>
                    )}
                    {req.fulfillment_notes && (
                      <p className="text-xs text-muted-foreground">Notes: {req.fulfillment_notes}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {/* Account deletion */}
      {!loading && (
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-destructive">
              <Trash2 className="h-4 w-4" /> Delete account (NDPA right to erasure)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
              <p className="flex items-start gap-2 text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Requesting account deletion starts a <strong>14-day cooling-off period</strong>.
                  After 14 days, your personal data (name, email, phone) will be permanently anonymised.
                </span>
              </p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                <li>• You cannot delete your account if you have active bookings.</li>
                <li>• Financial records (bookings, payments, refunds) are retained 7 years per CAC/FIRS.</li>
                <li>• Audit logs are retained indefinitely (no PII beyond user_id).</li>
                <li>• You can cancel the deletion request during the 14-day cooling-off.</li>
              </ul>
            </div>

            {deletionRequest ? (
              <div className="rounded-md border border-border p-3 text-sm">
                <p className="font-medium">Status: {deletionRequest.status}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Requested {formatRelativeTime(deletionRequest.requested_at)}
                </p>
                {deletionRequest.status === "pending" && (
                  <p className="text-xs text-muted-foreground">
                    Scheduled deletion: {formatDateTime(deletionRequest.scheduled_deletion_at)}
                  </p>
                )}
                {deletionRequest.completion_notes && (
                  <p className="text-xs italic text-muted-foreground mt-1">{deletionRequest.completion_notes}</p>
                )}
              </div>
            ) : (
              <Button variant="destructive" onClick={() => setDeletionDialogOpen(true)}>
                <Trash2 className="mr-2 h-4 w-4" /> Request account deletion
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* DSAR dialog */}
      <Dialog open={dsarDialogOpen} onOpenChange={setDsarDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New data subject access request</DialogTitle>
            <DialogDescription>
              Submit a request under NDPA Section 35. We have 30 days to fulfil it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Request type</Label>
              <Select value={dsarType} onValueChange={(v) => setDsarType(v as typeof dsarType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="export">Export my data (ZIP download)</SelectItem>
                  <SelectItem value="access">Access — view my data</SelectItem>
                  <SelectItem value="rectification">Rectify inaccurate data</SelectItem>
                  <SelectItem value="objection">Object to specific processing</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Description <span className="text-destructive">*</span></Label>
              <Textarea
                value={dsarDesc}
                onChange={(e) => setDsarDesc(e.target.value)}
                placeholder="Describe what data you need or what to correct…"
                rows={4}
                maxLength={2000}
              />
              <p className="text-xs text-muted-foreground">{dsarDesc.length}/2000</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDsarDialogOpen(false)}>Cancel</Button>
            <Button onClick={submitDsar} disabled={submitting || dsarDesc.trim().length < 10}>
              {submitting ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
              Submit request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Account deletion dialog */}
      <Dialog open={deletionDialogOpen} onOpenChange={setDeletionDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request account deletion</DialogTitle>
            <DialogDescription>
              This starts a 14-day cooling-off period. You can cancel during this time.
              After 14 days, your PII will be anonymised (financial records retained).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
              <p className="flex items-start gap-2 text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>You cannot delete your account if you have active bookings.</span>
              </p>
            </div>
            <div className="space-y-2">
              <Label>Reason <span className="text-destructive">*</span></Label>
              <Textarea
                value={deletionReason}
                onChange={(e) => setDeletionReason(e.target.value)}
                placeholder="Why are you deleting your account? (min 10 characters)"
                rows={3}
                maxLength={500}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletionDialogOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={requestDeletion} disabled={submitting || deletionReason.trim().length < 10}>
              {submitting ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-2 h-3.5 w-3.5" />}
              Request deletion
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
