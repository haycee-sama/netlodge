"use client";

import * as React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime } from "@/lib/utils/format";
import { Loader2, Plus, Megaphone, Pencil, Trash2, Search } from "lucide-react";
import { toast } from "sonner";

interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: string;
  severity: string;
  active: boolean;
  starts_at: string;
  ends_at: string | null;
  created_at: string;
}

const AUDIENCES = ["all", "students", "landlords", "staff", "admins"];
const SEVERITIES = ["info", "warning", "critical"];

const SEVERITY_TONE: Record<string, string> = {
  info: "bg-blue-100 text-blue-800",
  warning: "bg-amber-100 text-amber-800",
  critical: "bg-red-100 text-red-800",
};

export default function AdminAnnouncementsPage() {
  const { session } = useAuth();
  const isSupabaseAuth = session?.authenticated === true;
  const [rows, setRows] = React.useState<Announcement[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [audience, setAudience] = React.useState("all");
  const [severity, setSeverity] = React.useState("all");
  const [activeOnly, setActiveOnly] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Announcement | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const fetchPage = React.useCallback(async () => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (audience !== "all") params.set("audience", audience);
      if (severity !== "all") params.set("severity", severity);
      if (activeOnly) params.set("active", "true");
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/admin/announcements?${params}`, { credentials: "include" });
      const data = await res.json();
      if (!res.ok) toast.error("Failed to load announcements", { description: data.error });
      else { setRows(data.items ?? []); setTotal(data.total ?? 0); }
    } finally { setLoading(false); }
  }, [isSupabaseAuth, audience, severity, activeOnly, q]);

  React.useEffect(() => { fetchPage(); }, [fetchPage]);

  async function handleSave(input: {
    title: string; body: string; audience: string; severity: string;
    active: boolean; startsAt: string; endsAt: string | null;
  }) {
    setSubmitting(true);
    try {
      const url = editing ? `/api/admin/announcements/${editing.id}` : "/api/admin/announcements";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method, headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify(input),
      });
      const data = await res.json();
      if (!res.ok) { toast.error("Save failed", { description: data.error }); return; }
      toast.success(editing ? "Announcement updated" : "Announcement created");
      setEditorOpen(false); setEditing(null);
      await fetchPage();
    } finally { setSubmitting(false); }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this announcement? This cannot be undone.")) return;
    const res = await fetch(`/api/admin/announcements/${id}`, { method: "DELETE", credentials: "include" });
    const data = await res.json();
    if (!res.ok) { toast.error("Delete failed", { description: data.error }); return; }
    toast.success("Announcement deleted");
    await fetchPage();
  }

  async function toggleActive(a: Announcement) {
    const res = await fetch(`/api/admin/announcements/${a.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "include",
      body: JSON.stringify({ active: !a.active }),
    });
    if (!res.ok) { toast.error("Update failed"); return; }
    toast.success(`Announcement ${!a.active ? "activated" : "deactivated"}`);
    await fetchPage();
  }

  if (!isSupabaseAuth) {
    return <div className="mx-auto max-w-7xl"><AdminPageHeader eyebrow="System" title="Announcements" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in with a Super Admin account.</CardContent></Card></div>;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <AdminPageHeader
        eyebrow="System"
        title="Announcements"
        description="Broadcast platform-wide announcements to students, landlords, staff, or admins. Active announcements appear in the notification bell for the targeted audience."
        actions={
          <Button onClick={() => { setEditing(null); setEditorOpen(true); }}>
            <Plus className="mr-2 h-4 w-4" /> New announcement
          </Button>
        }
      />

      <Card>
        <CardContent className="flex flex-wrap gap-3 p-4">
          <div className="flex flex-1 items-center gap-2 min-w-[220px]">
            <Search className="h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search title or body" value={q} onChange={(e) => setQ(e.target.value)} className="h-9" />
          </div>
          <Select value={audience} onValueChange={setAudience}>
            <SelectTrigger className="w-[140px] h-9"><SelectValue placeholder="Audience" /></SelectTrigger>
            <SelectContent>{AUDIENCES.map(a => <SelectItem key={a} value={a} className="capitalize">{a}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={severity} onValueChange={setSeverity}>
            <SelectTrigger className="w-[140px] h-9"><SelectValue placeholder="Severity" /></SelectTrigger>
            <SelectContent>{SEVERITIES.map(s => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent>
          </Select>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={activeOnly} onCheckedChange={setActiveOnly} /> Active only
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <div className="border-b border-border p-4 text-sm text-muted-foreground">
            {loading ? "Loading…" : `${total} announcement${total === 1 ? "" : "s"}`}
          </div>
          {loading ? (
            <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <Megaphone className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm font-medium">No announcements</p>
              <p className="text-xs text-muted-foreground">Create your first announcement to broadcast to users.</p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {rows.map((a) => (
                <li key={a.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium truncate">{a.title}</p>
                        <Badge variant="outline" className={`text-xs capitalize ${SEVERITY_TONE[a.severity]}`}>{a.severity}</Badge>
                        <Badge variant="outline" className="text-xs capitalize">{a.audience}</Badge>
                        {!a.active && <Badge variant="outline" className="text-xs text-muted-foreground">Inactive</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2">{a.body}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(a.starts_at)}
                        {a.ends_at ? ` → ${formatDateTime(a.ends_at)}` : " → no end"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => toggleActive(a)} title={a.active ? "Deactivate" : "Activate"}>
                        <Switch checked={a.active} aria-label="Toggle active" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => { setEditing(a); setEditorOpen(true); }}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => handleDelete(a.id)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AnnouncementEditor
        open={editorOpen}
        editing={editing}
        submitting={submitting}
        onOpenChange={setEditorOpen}
        onSave={handleSave}
      />
    </div>
  );
}

interface EditorProps {
  open: boolean;
  editing: Announcement | null;
  submitting: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (input: { title: string; body: string; audience: string; severity: string; active: boolean; startsAt: string; endsAt: string | null }) => Promise<void>;
}

function AnnouncementEditor({ open, editing, submitting, onOpenChange, onSave }: EditorProps) {
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [audience, setAudience] = React.useState("all");
  const [severity, setSeverity] = React.useState("info");
  const [active, setActive] = React.useState(true);
  const [startsAt, setStartsAt] = React.useState("");
  const [hasEnd, setHasEnd] = React.useState(false);
  const [endsAt, setEndsAt] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setBody(editing.body);
      setAudience(editing.audience);
      setSeverity(editing.severity);
      setActive(editing.active);
      setStartsAt(editing.starts_at.slice(0, 16));
      if (editing.ends_at) { setHasEnd(true); setEndsAt(editing.ends_at.slice(0, 16)); } else { setHasEnd(false); setEndsAt(""); }
    } else {
      setTitle(""); setBody(""); setAudience("all"); setSeverity("info"); setActive(true);
      setStartsAt(new Date().toISOString().slice(0, 16));
      setHasEnd(false); setEndsAt("");
    }
  }, [open, editing]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit announcement" : "New announcement"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1">
            <Label htmlFor="ann-title">Title</Label>
            <Input id="ann-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Scheduled maintenance window" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ann-body">Body</Label>
            <Textarea id="ann-body" value={body} onChange={(e) => setBody(e.target.value)} rows={5} placeholder="Announcement details…" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Audience</Label>
              <Select value={audience} onValueChange={setAudience}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{AUDIENCES.map(a => <SelectItem key={a} value={a} className="capitalize">{a}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Severity</Label>
              <Select value={severity} onValueChange={setSeverity}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{SEVERITIES.map(s => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ann-starts">Starts at</Label>
              <Input id="ann-starts" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ann-ends">Ends at {hasEnd ? "" : "(optional)"}</Label>
              <div className="flex items-center gap-2">
                <Input id="ann-ends" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} disabled={!hasEnd} />
                <label className="flex items-center gap-1 text-xs whitespace-nowrap">
                  <Switch checked={hasEnd} onCheckedChange={setHasEnd} /> Has end
                </label>
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={active} onCheckedChange={setActive} /> Active (visible to audience immediately)
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={submitting || !title.trim() || !body.trim()}
            onClick={() => onSave({
              title, body, audience, severity, active,
              startsAt: startsAt ? new Date(startsAt).toISOString() : new Date().toISOString(),
              endsAt: hasEnd && endsAt ? new Date(endsAt).toISOString() : null,
            })}
          >
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {editing ? "Save changes" : "Create announcement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
