"use client";

import * as React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatRelativeTime, formatDateTime } from "@/lib/utils/format";
import {
  Loader2,
  Plus,
  BookOpen,
  Pencil,
  Trash2,
  Search,
  Eye,
} from "lucide-react";
import { toast } from "sonner";

/**
 * Admin Knowledge Base CRUD page.
 *
 * Visible to super_admin and support_staff. The list endpoint enforces the
 * same role check server-side, so this UI is just a convenience layer —
 * every mutation is authorised by the API.
 */

interface KbArticle {
  id: string;
  slug: string;
  title: string;
  category: string;
  excerpt: string;
  content: string;
  tags: string[];
  views: number;
  published: boolean;
  author_id: string | null;
  updated_at: string;
}

const CATEGORIES = [
  "Getting started",
  "Bookings",
  "Payments",
  "Refunds",
  "Account",
  "Verification",
  "Safety",
  "Other",
] as const;

const SORT_OPTIONS = [
  { value: "updated_at:desc", label: "Newest first" },
  { value: "updated_at:asc", label: "Oldest first" },
  { value: "views:desc", label: "Most viewed" },
  { value: "title:asc", label: "Title (A-Z)" },
] as const;

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80);
}

function tagsToString(tags: string[]): string {
  return tags.join(", ");
}

function parseTags(input: string): string[] {
  return input
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

export default function AdminSupportKnowledgeBasePage() {
  const { session } = useAuth();
  const isSupabaseAuth = session?.authenticated === true;

  const [rows, setRows] = React.useState<KbArticle[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [stats, setStats] = React.useState<{
    total: number;
    published: number;
    drafts: number;
    views: number;
  }>({ total: 0, published: 0, drafts: 0, views: 0 });
  const [statsLoading, setStatsLoading] = React.useState(true);

  // Filter state.
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [published, setPublished] = React.useState("all");
  const [sort, setSort] = React.useState<string>("updated_at:desc");

  // Debounced search.
  const debouncedSearch = React.useDeferredValue(search);

  // Editor dialog state.
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<KbArticle | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const fetchList = React.useCallback(async () => {
    if (!isSupabaseAuth) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set("q", debouncedSearch);
      if (category !== "all") params.set("category", category);
      if (published !== "all") params.set("published", published);
      if (sort) params.set("sort", sort);
      params.set("pageSize", "50");

      const res = await fetch(
        `/api/admin/knowledge-base?${params.toString()}`,
        { credentials: "include" },
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load articles");
        setRows([]);
        setTotal(0);
      } else {
        setRows((data.items as KbArticle[]) ?? []);
        setTotal(data.total ?? 0);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [isSupabaseAuth, debouncedSearch, category, published, sort]);

  const fetchStats = React.useCallback(async () => {
    if (!isSupabaseAuth) {
      setStatsLoading(false);
      return;
    }
    setStatsLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("pageSize", "200");
      const res = await fetch(
        `/api/admin/knowledge-base?${params.toString()}`,
        { credentials: "include" },
      );
      const data = await res.json();
      if (res.ok) {
        const items = (data.items as KbArticle[]) ?? [];
        setStats({
          total: data.total ?? items.length,
          published: items.filter((a) => a.published).length,
          drafts: items.filter((a) => !a.published).length,
          views: items.reduce((sum, a) => sum + (a.views ?? 0), 0),
        });
      }
    } catch {
      // Stats are best-effort — fail silently.
    } finally {
      setStatsLoading(false);
    }
  }, [isSupabaseAuth]);

  React.useEffect(() => {
    fetchList();
  }, [fetchList]);

  React.useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  function openCreate() {
    setEditing(null);
    setEditorOpen(true);
  }

  function openEdit(article: KbArticle) {
    setEditing(article);
    setEditorOpen(true);
  }

  async function handleDelete(article: KbArticle) {
    const confirmed = window.confirm(
      `Delete "${article.title}"? This cannot be undone.`,
    );
    if (!confirmed) return;

    try {
      const res = await fetch(
        `/api/admin/knowledge-base/${encodeURIComponent(article.slug)}`,
        { method: "DELETE", credentials: "include" },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error("Failed to delete article", { description: data.error });
        return;
      }
      toast.success("Article deleted");
      await Promise.all([fetchList(), fetchStats()]);
    } catch (e) {
      toast.error("Network error", {
        description: e instanceof Error ? e.message : undefined,
      });
    }
  }

  function handleSaved() {
    setEditorOpen(false);
    setEditing(null);
    void fetchList();
    void fetchStats();
  }

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <AdminPageHeader eyebrow="Support operations" title="Knowledge base" />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Sign in with a Super Admin or Support Staff account to manage
            knowledge base articles.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <AdminPageHeader
        eyebrow="Support operations"
        title="Knowledge base"
        description="Create and maintain help articles shown in the public help centre. Articles can be saved as drafts and published when ready."
        breadcrumbs={[
          { label: "Support Agent", href: "/admin/support" },
          { label: "Knowledge base" },
        ]}
        actions={
          <Button onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" aria-hidden />
            New article
          </Button>
        }
      />

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          label="Total articles"
          value={stats.total}
          loading={statsLoading}
          icon={<BookOpen className="h-4 w-4 text-muted-foreground" aria-hidden />}
        />
        <StatCard
          label="Published"
          value={stats.published}
          loading={statsLoading}
          accent="text-emerald-600 dark:text-emerald-400"
        />
        <StatCard
          label="Drafts"
          value={stats.drafts}
          loading={statsLoading}
          accent="text-amber-600 dark:text-amber-400"
        />
        <StatCard
          label="Total views"
          value={stats.views}
          loading={statsLoading}
          icon={<Eye className="h-4 w-4 text-muted-foreground" aria-hidden />}
        />
      </div>

      {/* Filter bar */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or excerpt"
              className="pl-9"
              aria-label="Search articles"
            />
          </div>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-9 w-full sm:w-48" aria-label="Filter by category">
              <SelectValue placeholder="All categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={published} onValueChange={setPublished}>
            <SelectTrigger className="h-9 w-full sm:w-40" aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="true">Published</SelectItem>
              <SelectItem value="false">Drafts</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-9 w-full sm:w-44" aria-label="Sort order">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="sm"
            className="h-9 sm:ml-auto"
            onClick={() => {
              void fetchList();
              void fetchStats();
            }}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              "Refresh"
            )}
          </Button>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex items-center justify-between p-4 text-sm text-destructive">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={() => void fetchList()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {!error && (
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2
                  className="h-6 w-6 animate-spin text-muted-foreground"
                  aria-hidden
                />
                <span className="sr-only">Loading articles</span>
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-16 text-center">
                <BookOpen className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="text-sm font-medium">No articles yet</p>
                <p className="max-w-md text-xs text-muted-foreground">
                  {search || category !== "all" || published !== "all"
                    ? "No articles match the current filters. Try clearing them."
                    : "Create your first article to start building the help centre."}
                </p>
                <Button variant="outline" size="sm" className="mt-2" onClick={openCreate}>
                  <Plus className="mr-2 h-4 w-4" aria-hidden />
                  Create your first article
                </Button>
              </div>
            ) : (
              <ul className="max-h-[60vh] divide-y divide-border overflow-y-auto">
                {rows.map((a) => (
                  <li key={a.id} className="p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{a.title}</p>
                          <Badge variant="outline" className="text-xs">
                            {a.category}
                          </Badge>
                          {a.published ? (
                            <Badge
                              variant="outline"
                              className="text-xs text-emerald-600 dark:text-emerald-400"
                            >
                              Published
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-xs text-amber-600 dark:text-amber-400"
                            >
                              Draft
                            </Badge>
                          )}
                        </div>
                        {a.excerpt && (
                          <p className="line-clamp-2 text-sm text-muted-foreground">
                            {a.excerpt}
                          </p>
                        )}
                        {a.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {a.tags.map((tag) => (
                              <Badge key={tag} variant="secondary" className="text-xs">
                                {tag}
                              </Badge>
                            ))}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="h-3.5 w-3.5" aria-hidden />
                            {a.views.toLocaleString()} view{a.views === 1 ? "" : "s"}
                          </span>
                          <span
                            className="inline-flex items-center gap-1"
                            title={formatDateTime(a.updated_at)}
                          >
                            Updated {formatRelativeTime(a.updated_at)}
                          </span>
                          <span className="font-mono text-[11px] opacity-70">/{a.slug}</span>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEdit(a)}
                          aria-label={`Edit ${a.title}`}
                        >
                          <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleDelete(a)}
                          className="text-destructive hover:text-destructive"
                          aria-label={`Delete ${a.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          <span className="sr-only">Delete</span>
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {!error && total > 0 && (
        <p className="text-center text-xs text-muted-foreground">
          {total} article{total === 1 ? "" : "s"} match the current filters
        </p>
      )}

      <ArticleDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        article={editing}
        submitting={submitting}
        setSubmitting={setSubmitting}
        onSaved={handleSaved}
      />
    </div>
  );
}

function StatCard({
  label,
  value,
  loading,
  icon,
  accent,
}: {
  label: string;
  value: number;
  loading: boolean;
  icon?: React.ReactNode;
  accent?: string;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">{label}</p>
          {icon}
        </div>
        <p
          className={`mt-1 text-2xl font-bold tabular-nums ${
            accent ?? ""
          }`}
        >
          {loading ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
          ) : (
            value.toLocaleString()
          )}
        </p>
      </CardContent>
    </Card>
  );
}

function ArticleDialog({
  open,
  onOpenChange,
  article,
  submitting,
  setSubmitting,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  article: KbArticle | null;
  submitting: boolean;
  setSubmitting: (v: boolean) => void;
  onSaved: () => void;
}) {
  const isEdit = article !== null;

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<string>(CATEGORIES[0]);
  const [excerpt, setExcerpt] = React.useState("");
  const [content, setContent] = React.useState("");
  const [tagsInput, setTagsInput] = React.useState("");
  const [published, setPublished] = React.useState(false);
  const [regenerateSlug, setRegenerateSlug] = React.useState(false);

  // Reset form whenever the dialog opens (create) or an article is supplied (edit).
  React.useEffect(() => {
    if (!open) return;
    if (article) {
      setTitle(article.title);
      setCategory(article.category);
      setExcerpt(article.excerpt);
      setContent(article.content);
      setTagsInput(tagsToString(article.tags));
      setPublished(article.published);
      setRegenerateSlug(false);
    } else {
      setTitle("");
      setCategory(CATEGORIES[0]);
      setExcerpt("");
      setContent("");
      setTagsInput("");
      setPublished(false);
      setRegenerateSlug(false);
    }
  }, [open, article]);

  // Preview the slug that will be generated from the current title.
  const slugPreview = React.useMemo(() => {
    if (!title.trim()) return "";
    return slugify(title) || "(needs a title)";
  }, [title]);

  async function handleSubmit() {
    if (!title.trim()) {
      toast.error("Title is required");
      return;
    }
    if (!category) {
      toast.error("Category is required");
      return;
    }
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        title: title.trim(),
        category,
        excerpt: excerpt.trim(),
        content: content.trim(),
        tags: parseTags(tagsInput),
        published,
      };

      if (isEdit && article) {
        if (regenerateSlug) payload.regenerateSlug = true;
        const res = await fetch(
          `/api/admin/knowledge-base/${encodeURIComponent(article.slug)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(payload),
          },
        );
        const data = await res.json();
        if (!res.ok) {
          toast.error("Failed to save article", { description: data.error });
          return;
        }
        toast.success("Article updated", {
          description: regenerateSlug ? "Slug regenerated." : undefined,
        });
        onSaved();
      } else {
        const res = await fetch("/api/admin/knowledge-base", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          toast.error("Failed to create article", { description: data.error });
          return;
        }
        toast.success("Article created", {
          description: published ? "It is now live in the help centre." : "Saved as a draft.",
        });
        onSaved();
      }
    } catch (e) {
      toast.error("Network error", {
        description: e instanceof Error ? e.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit article" : "New article"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update the article fields. Changes are saved to the live help centre immediately."
              : "Create a new help article. Save it as a draft or publish it right away."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="kb-title">Title</Label>
            <Input
              id="kb-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="How to reset your password"
            />
            {isEdit ? (
              <div className="flex items-center gap-2 pt-1">
                <Switch
                  id="kb-regen-slug"
                  checked={regenerateSlug}
                  onCheckedChange={setRegenerateSlug}
                />
                <Label htmlFor="kb-regen-slug" className="text-xs text-muted-foreground">
                  Regenerate slug from new title
                </Label>
              </div>
            ) : (
              slugPreview && (
                <p className="text-xs text-muted-foreground">
                  Slug preview: <span className="font-mono">{slugPreview}</span>
                </p>
              )
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="kb-category">Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger id="kb-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-tags">Tags (comma-separated)</Label>
              <Input
                id="kb-tags"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="password, login, account"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="kb-excerpt">Excerpt</Label>
            <Textarea
              id="kb-excerpt"
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              rows={2}
              placeholder="A short summary shown in article listings and search results."
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="kb-content">Content</Label>
            <Textarea
              id="kb-content"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={10}
              placeholder="Full article body. Plain text is supported."
              className="font-mono text-sm"
            />
          </div>

          <div className="flex items-center justify-between rounded-md border border-border p-3">
            <div className="space-y-0.5">
              <Label htmlFor="kb-published">Published</Label>
              <p className="text-xs text-muted-foreground">
                When on, the article is visible in the public help centre.
              </p>
            </div>
            <Switch
              id="kb-published"
              checked={published}
              onCheckedChange={setPublished}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {isEdit ? "Save changes" : "Create article"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
