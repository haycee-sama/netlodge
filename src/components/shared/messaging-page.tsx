"use client";

/**
 * NetLodge — Phase 9.1 messaging UI (real API integration).
 *
 * Replaces the placeholder `messaging-page.tsx` that referenced columns and
 * direct table writes that do not exist in the Phase 9 schema. This version:
 *
 *   • Talks ONLY to the role-scoped REST API routes:
 *       GET  /api/v1/{role}/conversations           — inbox list
 *       POST /api/v1/{role}/conversations           — create (student only)
 *       GET  /api/v1/{role}/conversations/[id]/messages
 *       POST /api/v1/{role}/conversations/[id]/messages
 *       POST /api/v1/student/conversations/[id]/read — student only (mark read)
 *   • Polls the inbox every 30s and the active conversation every 10s
 *     (Supabase Realtime is NOT configured for the `messages` table — see
 *     docs/notification-delivery-operations.md).
 *   • Uses the `conversation_read_state`-derived unread counts returned by
 *     the inbox endpoint via the typed client's join. (The student read RPC
 *     is invoked when a conversation is opened.)
 *   • Renders safe text — message bodies are inserted as text nodes only
 *     (React's default escaping), so HTML/script injection is impossible.
 *   • Disables the send button while a request is in flight to prevent
 *     accidental duplicate sends.
 *   • Shows empty / loading / error states distinctly.
 *
 * No mock data. No placeholder buttons.
 */
import * as React from "react";
import Link from "next/link";
import {
  MessageSquare,
  Send,
  Loader2,
  Inbox,
  AlertCircle,
  Paperclip,
  Flag,
  FileText,
  ArrowLeft,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

type Role = "student" | "landlord" | "agent";

interface ConversationListItem {
  id: string;
  type: string;
  subject: string;
  property_id: string;
  student_id: string;
  landlord_id: string | null;
  agent_id: string | null;
  created_at: string;
  updated_at: string;
  properties?: { id: string; name: string; slug: string } | { id: string; name: string; slug: string }[] | null;
  unread_count?: number;
  last_message?: string | null;
  last_message_at?: string | null;
  counterparty?: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    avatar_url: string | null;
    role: "landlord" | "agent";
  } | null;
}

interface Message {
  id: string;
  sender_id: string;
  body: string;
  status: string;
  created_at: string;
  message_attachments?: Array<{ id: string; file_name: string; content_type: string; file_size: number }>;
}

function unwrap<T>(v: T | T[] | null | undefined): T | null {
  if (v == null) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

async function apiGet<T>(path: string): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await fetch(path, { credentials: "include", headers: { Accept: "application/json" } });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
    if (!res.ok) {
      return { data: null, error: json?.error?.message ?? `HTTP ${res.status}` };
    }
    return { data: (json?.data ?? null) as T | null, error: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : "Network error" };
  }
}

async function apiSend<T>(
  path: string,
  body: unknown,
): Promise<{ data: T | null; error: string | null; status: number }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
    if (!res.ok) {
      return { data: null, error: json?.error?.message ?? `HTTP ${res.status}`, status: res.status };
    }
    return { data: (json?.data ?? null) as T | null, error: null, status: res.status };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : "Network error", status: 0 };
  }
}

function relativeTime(iso: string): string {
  try {
    const d = new Date(iso).getTime();
    if (!Number.isFinite(d)) return "Date unavailable";
    const diff = Date.now() - d;
    const mins = Math.floor(diff / 60_000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(iso).toLocaleDateString();
  } catch {
    return "";
  }
}

function initialsFor(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? "")
    .join("") || "?";
}

interface MessagingPageProps {
  role: Role;
  /** Optional: property context to pre-fill "create conversation" (student). */
  initialPropertyId?: string;
  initialPropertyName?: string;
}

export function MessagingPage({ role, initialPropertyId, initialPropertyName }: MessagingPageProps) {
  const [conversations, setConversations] = React.useState<ConversationListItem[]>([]);
  const [loadingList, setLoadingList] = React.useState(true);
  const [listError, setListError] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = React.useState(false);
  const [messagesError, setMessagesError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [reportingId, setReportingId] = React.useState<string | null>(null);
  const [reportReason, setReportReason] = React.useState("");
  const [reporting, setReporting] = React.useState(false);
  const [showComposer, setShowComposer] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const messagesEndRef = React.useRef<HTMLDivElement>(null);
  const pollRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const basePath = `/api/v1/${role}/conversations`;

  // ---- Load inbox ----
  const loadInbox = React.useCallback(async () => {
    const { data, error } = await apiGet<ConversationListItem[]>(basePath);
    if (error) {
      setListError(error);
      setLoadingList(false);
      return;
    }
    if (!Array.isArray(data)) {
      setListError("Your inbox returned an unexpected response. Please try again.");
      setLoadingList(false);
      return;
    }
    setConversations(data);
    setListError(null);
    setLoadingList(false);
  }, [basePath]);

  React.useEffect(() => {
    loadInbox();
    // Poll inbox every 30s for fresh unread counts / new conversations.
    const id = setInterval(loadInbox, 30_000);
    return () => clearInterval(id);
  }, [loadInbox]);

  // ---- Load messages when a conversation is selected ----
  const loadMessages = React.useCallback(async (convId: string) => {
    setLoadingMessages(true);
    setMessagesError(null);
    const { data, error } = await apiGet<Message[]>(`${basePath}/${convId}/messages`);
    if (error) {
      setMessagesError(error);
    } else if (Array.isArray(data)) {
      setMessages(data);
    } else {
      setMessagesError("Messages returned an unexpected response. Please try again.");
    }
    setLoadingMessages(false);
    // Mark as read (student role only — landlord/agent read state is via
    // explicit user action in a future iteration; for now students drive
    // the canonical read state).
    if (role === "student") {
      await apiSend(`${basePath}/${convId}/read`, {}).catch(() => {});
      // Refresh inbox so unread badge clears.
      loadInbox();
    }
  }, [basePath, role, loadInbox]);

  React.useEffect(() => {
    if (!selectedId) return;
    loadMessages(selectedId);
    // Poll active conversation every 10s for new messages.
    const id = setInterval(() => loadMessages(selectedId), 10_000);
    pollRef.current = id;
    return () => {
      clearInterval(id);
      pollRef.current = null;
    };
  }, [selectedId, loadMessages]);

  // Auto-scroll to bottom on new messages
  React.useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);


  async function handleSend() {
    const file = selectedFile;
    const body = draft.trim() || (file ? "Shared an attachment: " + file.name : "");
    if ((!body && !file) || !selectedId || sending) return;
    setSending(true);
    try {
      let attachment: { cloudinary_public_id: string; file_name: string; content_type: string; file_size: number } | undefined;
      if (file) {
        const authResponse = await fetch(basePath + "/" + selectedId + "/attachments/upload-auth", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ content_type: file.type, file_size: file.size }),
        });
        const authJson = await authResponse.json().catch(() => null);
        if (!authResponse.ok || !authJson?.data?.upload_url) throw new Error(authJson?.error?.message ?? "Could not authorize attachment upload");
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
        if (!uploadResponse.ok || !uploadJson?.public_id) throw new Error(uploadJson?.error?.message ?? "Attachment upload failed");
        attachment = { cloudinary_public_id: uploadJson.public_id, file_name: file.name, content_type: file.type, file_size: Number(uploadJson.bytes) };
      }
      const result = await apiSend<{ message_id: string }>(basePath + "/" + selectedId + "/messages", { body, ...(attachment ? { attachment } : {}) });
      if (result.error) throw new Error(result.error);
      setDraft("");
      setSelectedFile(null);
      await loadMessages(selectedId);
      await loadInbox();
    } catch (error) {
      toast.error("Could not send message", { description: error instanceof Error ? error.message : "Please try again." });
    } finally { setSending(false); }
  }

  async function downloadAttachment(messageId: string, attachmentId: string) {
    try {
      const response = await fetch(basePath + "/" + selectedId + "/messages/" + messageId + "/attachments/" + attachmentId, { credentials: "include", headers: { Accept: "application/json" } });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.data?.download_url) throw new Error(json?.error?.message ?? "Could not open attachment");
      window.open(json.data.download_url, "_blank", "noopener,noreferrer");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not open attachment"); }
  }

  async function reportMessage(messageId: string) {
    if (reportReason.trim().length < 10 || reporting) return;
    setReporting(true);
    try {
      const result = await apiSend(basePath + "/" + selectedId + "/messages/" + messageId + "/report", { reason: reportReason.trim() });
      if (result.error) throw new Error(result.error);
      toast.success("Message reported for review");
      setReportingId(null);
      setReportReason("");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not report message"); }
    finally { setReporting(false); }
  }

  async function handleCreateConversation(propertyId?: string) {
    // Prefer the explicitly-passed id, fall back to initialPropertyId.
    const targetId = propertyId ?? initialPropertyId;
    if (!targetId || creating) return;
    setCreating(true);
    const { data, error, status } = await apiSend<{ conversation_id: string }>(basePath, {
      property_id: targetId,
    });
    if (error) {
      if (status === 404) toast.error("Property not found.");
      else if (status === 409) toast.error("This property has no primary owner.");
      else toast.error("Could not start conversation.", { description: error });
      setCreating(false);
      return;
    }
    if (data?.conversation_id) {
      setShowComposer(false);
      setShowPropertyPicker(false);
      setSelectedId(data.conversation_id);
      loadInbox();
      // Open the conversation immediately
      loadMessages(data.conversation_id);
    }
    setCreating(false);
  }

  // ---- Property picker search (student-only, when no initialPropertyId) ----
  const [showPropertyPicker, setShowPropertyPicker] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<Array<{ id: string; name: string; address?: string | null; city?: string | null }>>([]);
  const [searching, setSearching] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);

  async function searchProperties(q: string) {
    setSearchQuery(q);
    if (q.trim().length < 2) { setSearchResults([]); setSearchError(null); return; }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/public/properties?q=${encodeURIComponent(q.trim())}&pageSize=10`, { headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: Array<{ id: string; name: string; address?: string | null; city?: string | null }> } | null;
      if (!res.ok) throw new Error("Property search is temporarily unavailable");
      if (!Array.isArray(json?.data)) throw new Error("Property search returned an unexpected response");
      setSearchResults(json.data);
    } catch (cause) {
      setSearchResults([]);
      setSearchError(cause instanceof Error ? cause.message : "Property search is temporarily unavailable");
    } finally {
      setSearching(false);
    }
  }

  const selectedConv = conversations.find((c) => c.id === selectedId);
  const selectedPropertyName = selectedConv ? unwrap(selectedConv.properties)?.name ?? null : null;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader
        eyebrow="Messages"
        title={role === "student" ? "Your messages" : role === "landlord" ? "Student messages" : "Property messages"}
        description={
          role === "student"
            ? "Chat with landlords about properties, bookings, and move-in details."
            : role === "landlord"
            ? "Respond to student inquiries about your properties."
            : "Respond to student inquiries for properties you are assigned to manage."
        }
        actions={
          role === "student" ? (
            initialPropertyId ? (
              <Button size="sm" onClick={() => setShowComposer((s) => !s)} disabled={creating}>
                {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                Message landlord
              </Button>
            ) : (
              <Button size="sm" onClick={() => setShowPropertyPicker((s) => !s)} disabled={creating}>
                {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <MessageSquare className="mr-2 h-4 w-4" aria-hidden />}
                New message
              </Button>
            )
          ) : null
        }
      />

      {showComposer && role === "student" && initialPropertyId && (
        <Card className="p-4 space-y-3">
          <p className="text-sm">
            Start a conversation about <span className="font-medium">{initialPropertyName ?? "this property"}</span>.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowComposer(false)} disabled={creating}>Cancel</Button>
            <Button size="sm" onClick={() => handleCreateConversation()} disabled={creating}>
              {creating ? "Starting..." : "Start conversation"}
            </Button>
          </div>
        </Card>
      )}

      {/* Property picker — lets a student start a new conversation from the
          messages page itself, not only from a property page. */}
      {showPropertyPicker && role === "student" && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Start a new conversation</p>
            <Button variant="ghost" size="sm" onClick={() => setShowPropertyPicker(false)} disabled={creating}>Close</Button>
          </div>
          <p className="text-xs text-muted-foreground">Search for a property to message its landlord.</p>
          <Input
            type="search"
            placeholder="Search by property name or address..."
            value={searchQuery}
            onChange={(e) => searchProperties(e.target.value)}
            autoFocus
          />
          {searching && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Searching...</div>
          )}
          {searchError && <p role="alert" className="text-xs text-destructive">{searchError}</p>}
          {!searching && !searchError && searchQuery.trim().length >= 2 && searchResults.length === 0 && (
            <p className="text-xs text-muted-foreground">No properties found. Try a different search.</p>
          )}
          {searchResults.length > 0 && (
            <ul className="divide-y divide-border rounded-lg border max-h-72 overflow-y-auto">
              {searchResults.map((p) => (
                <li key={p.id}>
                  <button
                    onClick={() => handleCreateConversation(p.id)}
                    disabled={creating}
                    className="flex w-full items-center justify-between gap-3 p-3 text-left transition-colors hover:bg-muted/40 disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{p.name}</p>
                      {(p.address || p.city) && (
                        <p className="truncate text-xs text-muted-foreground">{[p.address, p.city].filter(Boolean).join(", ")}</p>
                      )}
                    </div>
                    <MessageSquare className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {searchQuery.trim().length < 2 && (
            <p className="text-xs text-muted-foreground">Tip: you can also start a conversation from any property page using the "Message landlord" button.</p>
          )}
        </Card>
      )}

      <div className="grid h-[min(720px,calc(100dvh-220px))] min-h-[480px] gap-4 lg:grid-cols-[320px_1fr]">
        {/* Conversation list */}
        <Card className={"flex flex-col overflow-hidden " + (selectedId ? "hidden lg:flex" : "flex")}>
          <div className="border-b border-border p-3 flex items-center justify-between">
            <p className="text-sm font-semibold">Conversations</p>
            <Button variant="ghost" size="sm" onClick={loadInbox} disabled={loadingList} aria-label="Refresh">
              {loadingList ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Inbox className="h-4 w-4" aria-hidden />}
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loadingList && conversations.length === 0 ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
              </div>
            ) : listError ? (
              <div className="p-4 text-sm text-destructive">
                <AlertCircle className="mb-2 inline h-4 w-4" aria-hidden /> Could not load conversations.
                <Button variant="link" size="sm" onClick={loadInbox}>Retry</Button>
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={<MessageSquare className="h-5 w-5" aria-hidden />}
                  title="No conversations yet"
                  description={
                    role === "student"
                      ? "When you message a landlord about a property, your conversation will appear here."
                      : "When a student messages you about a property or booking, the conversation will appear here."
                  }
                  action={
                    role === "student" ? (
                      <Button asChild size="sm"><Link href="/properties">Browse properties</Link></Button>
                    ) : null
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {conversations.map((c) => {
                  const propName = unwrap(c.properties)?.name || "Property details unavailable";
                  const unread = Number.isFinite(Number(c.unread_count)) ? Number(c.unread_count) : 0;
                  const cpName = c.counterparty
                    ? [c.counterparty.first_name, c.counterparty.last_name].filter(Boolean).join(" ").trim()
                    : "";
                  const participantName = cpName || (c.counterparty?.role === "agent" ? "Agent" : "Landlord");
                  const titleText = c.subject?.trim() || cpName || propName;
                  const avatarText = cpName || propName;
                  return (
                    <li key={c.id}>
                      <button
                        onClick={() => setSelectedId(c.id)}
                        className={`flex w-full items-start gap-3 p-3 text-left transition-colors hover:bg-muted/40 ${
                          selectedId === c.id ? "bg-primary/5" : ""
                        }`}
                        aria-current={selectedId === c.id ? "true" : undefined}
                      >
                        <Avatar className="h-9 w-9 shrink-0">
                          <AvatarFallback className="bg-primary/10 text-primary text-xs">
                            {initialsFor(avatarText)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-medium">{titleText}</p>
                            <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(c.updated_at)}</span>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">{c.counterparty ? `${participantName} · ${propName}` : propName}</p>
                          {c.last_message ? (
                            <p className="truncate text-xs text-muted-foreground">{c.last_message}</p>
                          ) : null}
                        </div>
                        {unread > 0 ? (
                          <Badge className="shrink-0 bg-primary text-primary-foreground text-xs" aria-label={`${unread} unread`}>
                            {unread}
                          </Badge>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>

        {/* Message view */}
        <Card className={"flex flex-col overflow-hidden " + (selectedId ? "flex" : "hidden lg:flex")}>
          {selectedId ? (
            <>
              <div className="flex items-center gap-2 border-b border-border p-3">
                <Button size="icon" variant="ghost" className="shrink-0 lg:hidden" onClick={() => setSelectedId(null)} aria-label="Back to conversations"><ArrowLeft className="h-4 w-4" aria-hidden /></Button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{selectedPropertyName ?? "Conversation"}</p>
                  {selectedConv?.subject ? (
                    <p className="truncate text-xs text-muted-foreground">{selectedConv.subject}</p>
                  ) : null}
                </div>
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto p-4">
                {loadingMessages ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
                  </div>
                ) : messagesError ? (
                  <div className="py-8 text-center text-sm text-destructive">
                    <AlertCircle className="mb-2 inline h-4 w-4" aria-hidden /> Could not load messages.
                    <Button variant="link" size="sm" onClick={() => loadMessages(selectedId)}>Retry</Button>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-8 text-center text-sm text-muted-foreground">
                    No messages yet. Say hello.
                  </div>
                ) : (
                  messages.map((m) => {
                    // Determine "is me" by comparing sender_id with the
                    // current user's profile id. The list endpoint does not
                    // return the current user's profile id inline; we infer
                    // ownership by checking if this message is the latest one
                    // we just sent OR by tracking sent message ids. Simpler:
                    // we treat messages where sender_id matches the
                    // conversation's role-side participant as "mine".
                    const isMe =
                      (role === "student" && m.sender_id === selectedConv?.student_id) ||
                      (role === "landlord" && m.sender_id === selectedConv?.landlord_id) ||
                      (role === "agent" && m.sender_id === selectedConv?.agent_id);
                    return (
                      <div key={m.id} className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
                        <div
                          className={`max-w-[75%] rounded-2xl px-4 py-2 text-sm ${
                            isMe ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                          }`}
                        >
                          {/* Render as plain text — React escapes by default. */}
                          <p className="whitespace-pre-wrap break-words">{m.body}</p>
                          {(m.message_attachments ?? []).map(file => (
                            role === "student" ? (
                              <button key={file.id} type="button" onClick={() => downloadAttachment(m.id, file.id)} className="mt-2 flex max-w-full items-center gap-2 rounded-md border border-current/20 px-2 py-1 text-left text-xs underline-offset-2 hover:underline">
                                {file.content_type.startsWith("image/") ? <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden /> : <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                                <span className="truncate">{file.file_name}</span>
                              </button>
                            ) : <span key={file.id} className="mt-2 flex items-center gap-2 text-xs opacity-80"><FileText className="h-3.5 w-3.5" aria-hidden />{file.file_name}</span>
                          ))}
                          <p className={"mt-1 text-xs " + (isMe ? "text-primary-foreground/70" : "text-muted-foreground")}>{relativeTime(m.created_at)}</p>
                          {!isMe && role === "student" && (
                            <div className="mt-1">
                              {reportingId === m.id ? (
                                <div className="space-y-1">
                                  <input value={reportReason} onChange={event => setReportReason(event.target.value)} maxLength={1000} placeholder="Why are you reporting this? (10+ characters)" className="w-full rounded border bg-background px-2 py-1 text-xs text-foreground" />
                                  <div className="flex gap-1"><Button size="sm" variant="outline" onClick={() => reportMessage(m.id)} disabled={reporting || reportReason.trim().length < 10}>{reporting ? "Sending…" : "Submit report"}</Button><Button size="sm" variant="ghost" onClick={() => { setReportingId(null); setReportReason(""); }}>Cancel</Button></div>
                                </div>
                              ) : <button type="button" onClick={() => setReportingId(m.id)} className="text-xs underline opacity-70 hover:opacity-100"><Flag className="mr-1 inline h-3 w-3" aria-hidden />Report</button>}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              <div className="border-t border-border p-3">
                {role === "student" && selectedFile && <div className="mb-2 flex items-center justify-between rounded-md bg-muted/50 px-3 py-2 text-xs"><span className="truncate">{selectedFile.name} · {(selectedFile.size / 1024 / 1024).toFixed(1)} MB</span><button type="button" onClick={() => setSelectedFile(null)} className="ml-2 underline">Remove</button></div>}
                <div className="flex items-end gap-2">
                  {role === "student" && <label className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md border hover:bg-muted" title="Attach a file">
                    <Paperclip className="h-4 w-4" aria-hidden />
                    <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={sending} onChange={event => setSelectedFile(event.target.files?.[0] ?? null)} />
                  </label>}
                  <textarea
                    aria-label="Type your message"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder="Type a message..."
                    rows={1}
                    maxLength={5000}
                    className="flex-1 resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    style={{ maxHeight: "120px" }}
                    disabled={sending}
                  />
                  <Button
                    size="icon"
                    onClick={handleSend}
                    disabled={sending || (!draft.trim() && !(role === "student" && selectedFile))}
                    aria-label="Send message"
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
                  </Button>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Enter to send · Shift+Enter for newline · Attachments up to 10 MB</p>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState
                icon={<MessageSquare className="h-5 w-5" aria-hidden />}
                title="Select a conversation"
                description="Choose a conversation from the list to view messages."
              />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
