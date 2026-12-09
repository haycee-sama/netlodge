"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  MessageCircle,
  X,
  Send,
  Loader2,
  HelpCircle,
  Mail,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/shared/logo";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Chat widget — NetLodge's assistant.
 *
 * Uses the server-side /api/chat provider adapter. The route keeps provider
 * credentials on the server and falls back to help centre / contact links
 * when the assistant service is unavailable.
 */
export function ChatWidget() {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [messages, setMessages] = React.useState<ChatMessage[]>([
    {
      role: "assistant",
      content: "Hi! I'm NetLodge's assistant. Ask me about booking, payments, verification, or anything about finding your student home. 🏠",
    },
  ]);
  const [input, setInput] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  // ALL hooks must be called before any early return — React requires
  // the same number of hooks on every render (Error #310 if violated).
  // The ChatWidget is in the root layout, so it renders on EVERY page.
  // When navigating from a non-auth page (isAuthPage=false, all hooks
  // called) to an auth page (isAuthPage=true, early return skips
  // useEffect), the hook count changes → React throws Error #310.

  // Auto-scroll to bottom on new message
  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const isAuthPage =
    pathname?.startsWith("/login") ||
    pathname?.startsWith("/register") ||
    pathname?.startsWith("/forgot-password") ||
    pathname?.startsWith("/reset-password") ||
    pathname?.startsWith("/auth/");

  // This early return is safe — ALL hooks have been called above.
  if (isAuthPage) return null;

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = { role: "user", content: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          history: messages.slice(1).slice(-10).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.response ?? "Sorry, I couldn't process that. Try /help for more info." },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "I'm having trouble connecting. Visit /help or /contact for assistance." },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {/* Floating button */}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Close chat" : "Open chat support"}
        aria-expanded={open}
        className={cn(
          "fixed bottom-5 right-5 z-[60] flex h-14 w-14 items-center justify-center rounded-full shadow-lg transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          open
            ? "bg-destructive text-destructive-foreground rotate-90"
            : "bg-primary text-primary-foreground hover:scale-105 hover:shadow-xl",
        )}
      >
        {open ? (
          <X className="h-6 w-6" aria-hidden />
        ) : (
          <MessageCircle className="h-6 w-6" aria-hidden />
        )}
      </button>

      {/* Chat panel */}
      {open && (
        <div
          role="dialog"
          aria-label="NetLodge support chat"
          className="fixed bottom-24 right-5 z-[60] flex h-[28rem] max-h-[calc(100vh-7rem)] w-[calc(100vw-2.5rem)] max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center gap-3 border-b border-border bg-primary/5 p-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10">
              <Sparkles className="h-5 w-5 text-primary" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">NetLodge Assistant</p>
              <p className="text-xs text-muted-foreground">Ask about booking, payments & more</p>
              <p className="text-[10px] text-muted-foreground">Never share passwords, codes, or payment details.</p>
            </div>
            <Logo variant="mark" size="sm" />
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((msg, i) => (
              <div
                key={i}
                className={cn(
                  "flex gap-2",
                  msg.role === "user" ? "flex-row-reverse" : "flex-row",
                )}
              >
                <div
                  className={cn(
                    "max-w-[80%] rounded-2xl px-3 py-2 text-sm",
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground",
                  )}
                >
                  <p className="text-pretty whitespace-pre-wrap">{msg.content}</p>
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex gap-2">
                <div className="rounded-2xl bg-muted px-3 py-2">
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
                </div>
              </div>
            )}
          </div>

          {/* Quick links */}
          {messages.length <= 2 && (
            <div className="flex flex-wrap gap-2 border-t border-border px-4 py-2">
              <Link href="/help" onClick={() => setOpen(false)} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted">
                <HelpCircle className="h-3 w-3" aria-hidden /> Help centre
              </Link>
              <Link href="/contact" onClick={() => setOpen(false)} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted">
                <Mail className="h-3 w-3" aria-hidden /> Contact us
              </Link>
              <Link href="/safety" onClick={() => setOpen(false)} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted">
                <ShieldCheck className="h-3 w-3" aria-hidden /> Safety
              </Link>
            </div>
          )}

          {/* Input */}
          <form onSubmit={sendMessage} className="flex gap-2 border-t border-border p-3">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about booking, payments, verification…"
              maxLength={1000}
              disabled={loading}
              className="flex-1"
              aria-label="Type your message"
            />
            <Button type="submit" size="icon" disabled={loading || !input.trim()} aria-label="Send message">
              <Send className="h-4 w-4" aria-hidden />
            </Button>
          </form>
        </div>
      )}
    </>
  );
}
