"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Wrench, Send, Home } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";

interface Booking {
  id: string;
  reference: string;
  status: string;
  property?: { name: string | null } | null;
}

interface MaintenanceWorkUpdate {
  id: string;
  update_type: string;
  visibility: "tenant_visible" | "internal";
  message: string;
  created_at: string;
}

interface MaintenanceAttachment { id:string; original_filename:string; size_bytes:number; signed_url:string; created_at:string; }

interface MaintenanceTicket {
  id: string;
  title: string;
  status: string;
  priority: string;
  category: string;
  created_at: string;
  maintenance_work_updates?: MaintenanceWorkUpdate[];
}

/**
 * /student/maintenance
 *
 * Lets a student report a maintenance issue (e.g. plumbing, electrical,
 * structural) against a confirmed booking. Maintenance requests are filed
 * as dedicated property-scoped maintenance requests. The selected booking
 * determines the property and unit on the server; tenant identity and resource
 * scope are never accepted from the client.
 */
const PRIORITIES = [
  { value: "low", label: "Low — minor, not urgent" },
  { value: "normal", label: "Normal — needs fixing this week" },
  { value: "high", label: "High — affects daily living" },
  { value: "urgent", label: "Urgent — safety / habitability risk" },
] as const;

export default function StudentMaintenancePage() {
  const [bookings, setBookings] = React.useState<Booking[]>([]);
  const [tickets, setTickets] = React.useState<MaintenanceTicket[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [expandedTicket, setExpandedTicket] = React.useState<string | null>(null);
  const [attachments, setAttachments] = React.useState<Record<string, MaintenanceAttachment[]>>({});
  const [selectedFiles, setSelectedFiles] = React.useState<Record<string, File | null>>({});
  const [uploading, setUploading] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  const [bookingId, setBookingId] = React.useState<string>("");
  const [subject, setSubject] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [priority, setPriority] = React.useState<string>("normal");
  const [category, setCategory] = React.useState<string>("other");

  React.useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [bookingsResponse, maintenanceResponse] = await Promise.all([
          fetch("/api/v1/student/bookings?per_page=50", { credentials: "include", headers: { Accept: "application/json" } }),
          fetch("/api/v1/student/maintenance?per_page=50", { credentials: "include", headers: { Accept: "application/json" } }),
        ]);
        const [bookingsJson, maintenanceJson] = await Promise.all([
          bookingsResponse.json().catch(() => null) as Promise<{ data?: Booking[]; error?: { message?: string } } | null>,
          maintenanceResponse.json().catch(() => null) as Promise<{ data?: MaintenanceTicket[]; error?: { message?: string } } | null>,
        ]);
        if (!active) return;
        if (!bookingsResponse.ok) {
          setError(bookingsJson?.error?.message ?? `Could not load bookings (${bookingsResponse.status})`);
        } else if (!Array.isArray(bookingsJson?.data)) {
          setError("Booking information returned an incomplete response. Please try again.");
        } else {
          setBookings(bookingsJson.data.filter(b =>
            ["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(b.status)
          ));
        }
        if (!maintenanceResponse.ok) {
          setError(maintenanceJson?.error?.message ?? `Could not load maintenance requests (${maintenanceResponse.status})`);
        } else if (!Array.isArray(maintenanceJson?.data)) {
          setError("Maintenance history returned an incomplete response. Please try again.");
        } else {
          setTickets(maintenanceJson.data);
        }
      } catch {
        if (active) setError("Could not connect to load maintenance information. Try again.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [reloadKey]);

  async function loadAttachments(requestId: string) {
    try {
      const response = await fetch("/api/v1/student/maintenance/" + requestId + "/attachments", { credentials: "include", headers: { Accept: "application/json" } });
      const json = await response.json().catch(() => null) as { data?: MaintenanceAttachment[]; error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not load attachments");
      if (!Array.isArray(json?.data)) throw new Error("Attachment list returned an unexpected response");
      const attachmentItems = json.data;
      setAttachments(current => ({ ...current, [requestId]: attachmentItems }));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not load attachments");
    }
  }

  async function uploadAttachment(requestId: string) {
    const file = selectedFiles[requestId];
    if (!file) { toast.error("Choose a file first."); return; }
    const form = new FormData(); form.append("file", file); setUploading(requestId);
    try {
      const response = await fetch("/api/v1/student/maintenance/" + requestId + "/attachments", { method: "POST", credentials: "include", body: form });
      const json = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not upload attachment");
      toast.success("Attachment uploaded");
      setSelectedFiles(current => ({ ...current, [requestId]: null }));
      await loadAttachments(requestId);
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not upload attachment"); }
    finally { setUploading(null); }
  }
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!bookingId) { toast.error("Select the booking affected by this issue."); return; }
    if (subject.trim().length < 5) { toast.error("Add a title of at least five characters."); return; }
    if (description.trim().length < 10) { toast.error("Describe the issue in at least one sentence."); return; }
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/student/maintenance", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          title: subject.trim(),
          description: description.trim(),
          category,
          priority,
          booking_id: bookingId,
        }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { id?: string }; error?: { message?: string } } | null;
      if (!res.ok || !json?.data?.id) { toast.error("Could not submit maintenance request", { description: json?.error?.message ?? "The server did not confirm the new request." }); return; }
      toast.success("Maintenance request submitted", { description: "Your property team can now review the request." });
      // Reset form and refresh tickets
      setSubject(""); setDescription(""); setPriority("normal"); setCategory("other"); setBookingId("");
      const tRes = await fetch("/api/v1/student/maintenance?per_page=50", { credentials: "include", headers: { Accept: "application/json" } });
      const tJson = (await tRes.json().catch(() => null)) as { data?: MaintenanceTicket[] } | null;
      if (tRes.ok && Array.isArray(tJson?.data)) setTickets(tJson.data);
      else setReloadKey(value => value + 1);
    } catch { toast.error("Network error"); }
    setSubmitting(false);
  }

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading maintenance" />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Maintenance" title="Report a maintenance issue" description="Report an issue with your current accommodation." />

      {error && (
        <Card><CardContent className="flex flex-col items-start gap-3 p-5 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card>
      )}

      {bookings.length === 0 ? (
        <EmptyState
          icon={<Home className="h-5 w-5" aria-hidden />}
          title="No active bookings"
          description="You can only report maintenance issues for bookings you've confirmed or moved into. Once you have an active booking, you'll be able to file a maintenance request here."
          action={<Button asChild size="sm"><Link href="/properties">Browse properties</Link></Button>}
        />
      ) : (
        <Card>
          <CardContent className="p-6 space-y-4">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="booking">Affected booking</Label>
                <Select value={bookingId} onValueChange={setBookingId}>
                  <SelectTrigger id="booking"><SelectValue placeholder="Select a booking" /></SelectTrigger>
                  <SelectContent>
                    {bookings.map(b => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.reference} — {b.property?.name ?? "Unknown property"} ({b.status.replace(/_/g, " ")})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="subject">Issue title</Label>
                <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Leaking tap in the kitchen" maxLength={150} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="category">Issue category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger id="category"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="plumbing">Plumbing</SelectItem>
                    <SelectItem value="electrical">Electrical</SelectItem>
                    <SelectItem value="appliance">Appliance</SelectItem>
                    <SelectItem value="structural">Structural</SelectItem>
                    <SelectItem value="cleaning">Cleaning</SelectItem>
                    <SelectItem value="pest_control">Pest control</SelectItem>
                    <SelectItem value="security">Security</SelectItem>
                    <SelectItem value="internet">Internet</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="priority">Priority</Label>
                <Select value={priority} onValueChange={setPriority}>
                  <SelectTrigger id="priority"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">Describe the issue</Label>
                <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What's wrong? When did it start? Any safety concerns? The more detail you give, the faster we can fix it." rows={5} maxLength={8000} />
                <p className="text-xs text-muted-foreground">{description.length}/8000 characters</p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">Your request is linked to this booking and routed to the property team.</p>
                <Button type="submit" disabled={submitting}>
                  {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}
                  Submit request
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Existing maintenance tickets */}
      {tickets.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm font-semibold flex items-center gap-2"><Wrench className="h-4 w-4" aria-hidden /> Your maintenance requests</p>
          {tickets.map(t => {
            const isExpanded = expandedTicket === t.id;
            const updates = t.maintenance_work_updates ?? [];
            return (
              <Card key={t.id}>
                <CardContent className="space-y-3 p-4">
                  <button type="button" className="flex w-full items-center justify-between gap-3 text-left" onClick={() => { setExpandedTicket(isExpanded ? null : t.id); if (!isExpanded) void loadAttachments(t.id); }} aria-expanded={isExpanded}>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{t.title || "Maintenance request"}</p>
                      <p className="text-xs text-muted-foreground">{t.category.replace(/_/g, " ")} · {new Date(t.created_at).toLocaleDateString()}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant={t.priority === "urgent" || t.priority === "high" ? "destructive" : "secondary"}>{t.priority}</Badge>
                      <Badge variant={t.status === "resolved" || t.status === "closed" ? "default" : "outline"}>{(t.status || "status unavailable").replace(/_/g, " ")}</Badge>
                    </div>
                  </button>
                  {isExpanded && <section className="space-y-2 border-t pt-3">
                    <h3 className="text-sm font-semibold">Attachments</h3>
                    {(attachments[t.id] ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No attachments yet.</p> : <ul className="space-y-2">{(attachments[t.id] ?? []).map(file => <li key={file.id} className="flex items-center justify-between gap-3 rounded-md bg-muted/40 p-2"><span className="truncate text-sm">{file.original_filename} · {Math.ceil(file.size_bytes / 1024)} KB</span><a className="text-sm underline" href={file.signed_url} target="_blank" rel="noreferrer">Open</a></li>)}</ul>}
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center"><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain" onChange={event => setSelectedFiles(current => ({ ...current, [t.id]: event.target.files?.[0] ?? null }))} className="min-w-0 flex-1 text-sm"/><Button size="sm" variant="outline" onClick={() => void uploadAttachment(t.id)} disabled={uploading === t.id || !selectedFiles[t.id]}>{uploading === t.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}Upload file</Button></div>
                    <p className="text-xs text-muted-foreground">Private files only. Maximum 10 MB per file.</p>
                    <h3 className="text-sm font-semibold">Updates from your property team</h3>
                    {updates.length === 0 ? <p className="text-sm text-muted-foreground">No updates yet. Your property team will post progress here.</p> : <ol className="space-y-3 border-l pl-4">
                      {updates.filter(update => update.visibility === "tenant_visible").map(update => <li key={update.id} className="space-y-1">
                        <p className="text-xs text-muted-foreground">{update.update_type.replace(/_/g, " ")} · {new Date(update.created_at).toLocaleString()}</p>
                        <p className="whitespace-pre-wrap text-sm">{update.message}</p>
                      </li>)}
                    </ol>}
                  </section>}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
