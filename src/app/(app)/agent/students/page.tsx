"use client";
import * as React from "react";
import { Loader2, AlertCircle, Users, MessageSquare, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface BookingStudent {
  id: string;
  reference: string;
  status: string;
  student_id: string;
  property_id: string;
  created_at: string;
}

interface StudentInfo {
  student_id: string;
  booking_count: number;
  latest_booking: string;
  latest_status: string;
}

export default function AgentStudentsPage() {
  const [students, setStudents] = React.useState<StudentInfo[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Derive relevant students from assigned bookings
      const res = await fetch("/api/v1/agent/bookings?limit=100", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: BookingStudent[]; error?: { message?: string } } | null;
      if (!res.ok) { setError(json?.error?.message ?? `HTTP ${res.status}`); setLoading(false); return; }
      const bookings = json?.data ?? [];
      // Group by student_id
      const map = new Map<string, StudentInfo>();
      for (const b of bookings) {
        const existing = map.get(b.student_id);
        if (existing) {
          existing.booking_count++;
          if (new Date(b.created_at) > new Date(existing.latest_booking)) {
            existing.latest_booking = b.created_at;
            existing.latest_status = b.status;
          }
        } else {
          map.set(b.student_id, {
            student_id: b.student_id,
            booking_count: 1,
            latest_booking: b.created_at,
            latest_status: b.status,
          });
        }
      }
      setStudents(Array.from(map.values()).sort((a, b) => new Date(b.latest_booking).getTime() - new Date(a.latest_booking).getTime()));
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }, []);

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Agent"
        title="Students"
        description="Students you've interacted with through assigned property bookings."
        actions={<Button size="sm" variant="ghost" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>}
      />

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : students.length === 0 ? (
        <EmptyState icon={<Users className="h-5 w-5" aria-hidden />} title="No students yet" description="Students who book your assigned properties will appear here." />
      ) : (
        <div className="space-y-3">
          {students.map((s) => (
            <Card key={s.student_id}>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium">Student {s.student_id.slice(0, 8)}</p>
                    <Badge variant="secondary">{s.booking_count} booking{s.booking_count !== 1 ? "s" : ""}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Last activity: {new Date(s.latest_booking).toLocaleDateString()} · {s.latest_status.replace(/_/g, " ")}
                  </p>
                </div>
                <Button asChild size="sm" variant="ghost">
                  <a href="/agent/messages"><MessageSquare className="mr-2 h-4 w-4" aria-hidden />Message</a>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
