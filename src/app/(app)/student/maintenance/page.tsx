"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Wrench, Send, ArrowRight, Home } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Booking {
  id: string;
  reference: string;
  status: string;
  property?: { name: string | null } | null;
}

interface MaintenanceTicket {
  id: string;
  reference: string;
  subject: string;
  status: string;
  priority: string;
  created_at: string;
}

/**
 * /student/maintenance
 *
 * Lets a student report a maintenance issue (e.g. plumbing, electrical,
 * structural) against a confirmed booking. Maintenance requests are filed
 * as support tickets with category='technical_issue' and a subject
 * prefixed `[MAINTENANCE]` so they can be triaged alongside refunds and
 * general enquiries. The selected booking is linked so the landlord /
 * property manager can see exactly which unit is affected.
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

  const [bookingId, setBookingId] = React.useState<string>("");
  const [subject, setSubject] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [priority, setPriority] = React.useState<string>("normal");

  React.useEffect(() => {
    (async () => {
      try {
        // Fetch bookings (only confirmed / checked_in / occupied are eligible
        // for a maintenance report — you can't report issues on a booking
        // you haven't taken possession of).
        const bRes = await fetch("/api/v1/student/bookings?per_page=50", { credentials: "include", headers: { Accept: "application/json" } });
        const bJson = (await bRes.json().catch(() => null)) as { data?: Booking[]; error?: { message?: string } } | null;
        if (bRes.ok) {
          const eligible = (bJson?.data ?? []).filter(b =>
            ["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(b.status)
          );
          setBookings(eligible);
        }

        // Fetch existing maintenance tickets (support tickets with a
        // [MAINTENANCE] subject prefix). The refunds endpoint already
        // demonstrates filtering by category; here we fetch the student's
        // support tickets and filter client-side.
        const tRes = await fetch("/api/v1/student/support/tickets?per_page=50", { credentials: "include", headers: { Accept: "application/json" } });
        const tJson = (await tRes.json().catch(() => null)) as { data?: MaintenanceTicket[]; error?: { message?: string } } | null;
        if (tRes.ok) {
          const maint = (tJson?.data ?? []).filter(t => /^\[MAINTENANCE\]/i.test(t.subject));
          setTickets(maint);
        }
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!bookingId) { toast.error("Select the booking affected by this issue."); return; }
    if (subject.trim().length < 3) { toast.error("Add a short title for the issue."); return; }
    if (description.trim().length < 10) { toast.error("Describe the issue in at least one sentence."); return; }
    const selected = bookings.find(b => b.id === bookingId);
    const fullSubject = `[MAINTENANCE] ${subject.trim()}`;
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/student/support/tickets", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          subject: fullSubject,
          description: description.trim(),
          category: "technical_issue",
          priority,
          booking_id: bookingId,
          property_id: undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { reference?: string; id?: string }; error?: { message?: string } } | null;
      if (!res.ok) { toast.error("Could not submit maintenance request", { description: json?.error?.message }); return; }
      toast.success("Maintenance request submitted", { description: `Reference ${json?.data?.reference ?? ""}` });
      // Reset form and refresh tickets
      setSubject(""); setDescription(""); setPriority("normal"); setBookingId("");
      const tRes = await fetch("/api/v1/student/support/tickets?per_page=50", { credentials: "include", headers: { Accept: "application/json" } });
      const tJson = (await tRes.json().catch(() => null)) as { data?: MaintenanceTicket[] } | null;
      const maint = (tJson?.data ?? []).filter(t => /^\[MAINTENANCE\]/i.test(t.subject));
      setTickets(maint);
    } catch { toast.error("Network error"); }
    setSubmitting(false);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Maintenance" title="Report a maintenance issue" description="Tell us about a problem with your accommodation — plumbing, electrical, structural, or anything that needs fixing." />

      {error && (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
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
                <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What's wrong? When did it start? Any safety concerns? The more detail you give, the faster we can fix it." rows={5} maxLength={5000} />
                <p className="text-xs text-muted-foreground">{description.length}/5000 characters</p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">This creates a support ticket routed to the property team.</p>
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
          {tickets.map(t => (
            <Card key={t.id}>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{t.subject.replace(/^\[MAINTENANCE\]\s*/i, "")}</p>
                  <p className="text-xs text-muted-foreground">{t.reference} · {new Date(t.created_at).toLocaleDateString()}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={t.priority === "urgent" || t.priority === "high" ? "destructive" : "secondary"}>{t.priority}</Badge>
                  <Badge variant={t.status === "resolved" || t.status === "closed" ? "default" : "outline"}>{t.status.replace(/_/g, " ")}</Badge>
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/student/support"><ArrowRight className="h-4 w-4" aria-hidden /></Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
