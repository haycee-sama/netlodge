import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * Knowledge base per-article admin API.
 *
 * GET    /api/admin/knowledge-base/[slug]   — fetch one article by slug
 * PATCH  /api/admin/knowledge-base/[slug]   — update fields (optionally regen slug)
 * DELETE /api/admin/knowledge-base/[slug]   — hard delete
 *
 * All three require `super_admin` or `support_staff`.
 */

const ALLOWED_CATEGORIES = [
  "Getting started",
  "Bookings",
  "Payments",
  "Refunds",
  "Account",
  "Verification",
  "Safety",
  "Other",
] as const;

/** Generate a URL-friendly slug from arbitrary text (kebab-case, max 80). */
function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80)
    .replace(/^-|-$/g, "");
}

/** Coerce a tags value (string or array) into a clean string array. */
function normalizeTags(input: unknown): string[] {
  if (Array.isArray(input)) {
    return input.map((t) => String(t).trim()).filter(Boolean);
  }
  if (typeof input === "string") {
    return input.split(",").map((t) => t.trim()).filter(Boolean);
  }
  return [];
}

/** Shared auth + role check for super_admin / support_staff. */
async function requireStaff(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Not authenticated" }, { status: 401 }),
    };
  }
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r) => r.role as string);
  if (!userRoles.includes("super_admin") && !userRoles.includes("support_staff")) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }
  return { ok: true };
}

/**
 * Generate a unique slug. If the slug already exists (excluding the current
 * one), append a numeric suffix until a free slug is found.
 */
async function uniqueSlug(
  supabase: Awaited<ReturnType<typeof createClient>>,
  title: string,
  excludeSlug: string,
): Promise<string> {
  const base = slugify(title);
  const candidate = base || `article-${Date.now()}`;
  if (candidate === excludeSlug) return candidate;

  const { data: clash } = await supabase
    .from("knowledge_base_articles")
    .select("slug")
    .eq("slug", candidate)
    .maybeSingle();
  if (!clash) return candidate;

  let suffix = 2;
  while (suffix < 100) {
    const next = `${base}-${suffix}`.slice(0, 80).replace(/-+$/g, "");
    if (next === excludeSlug) {
      suffix += 1;
      continue;
    }
    const { data: dup } = await supabase
      .from("knowledge_base_articles")
      .select("slug")
      .eq("slug", next)
      .maybeSingle();
    if (!dup) return next;
    suffix += 1;
  }
  return `${base}-${Date.now()}`.slice(0, 80).replace(/-+$/g, "");
}

/**
 * GET /api/admin/knowledge-base/[slug]
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  if (!slug) {
    return NextResponse.json({ error: "slug is required" }, { status: 400 });
  }

  const sec = await securityCheck(request, "admin-kb-get", {
    capacity: 30,
    refillPerSecond: 2,
  });
  if (sec) return sec;

  const supabase = await createClient();
  const auth = await requireStaff(supabase);
  if (!auth.ok) return auth.response;

  const { data, error } = await supabase
    .from("knowledge_base_articles")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Article not found" }, { status: 404 });
  }
  return NextResponse.json({ article: data });
}

/**
 * PATCH /api/admin/knowledge-base/[slug]
 *
 * Body (all optional): { title, category, excerpt, content, tags, published, regenerateSlug }
 * If `regenerateSlug` is true and a new `title` is supplied, the slug is
 * regenerated from the new title (with a uniqueness check).
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  if (!slug) {
    return NextResponse.json({ error: "slug is required" }, { status: 400 });
  }

  const sec = await securityCheck(request, "admin-kb-update", {
    capacity: 10,
    refillPerSecond: 0.5,
  });
  if (sec) return sec;

  const supabase = await createClient();
  const auth = await requireStaff(supabase);
  if (!auth.ok) return auth.response;

  let body: {
    title?: string;
    category?: string;
    excerpt?: string;
    content?: string;
    tags?: unknown;
    published?: boolean;
    regenerateSlug?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Fetch the existing row first so we can validate slug regeneration.
  const { data: existing, error: fetchError } = await supabase
    .from("knowledge_base_articles")
    .select("slug, title")
    .eq("slug", slug)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: sanitizeMessage(fetchError.message) }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Article not found" }, { status: 404 });
  }

  // Build the update payload — only fields that are present.
  const update: Record<string, unknown> = {};

  if (body.title !== undefined) {
    const t = body.title.trim();
    if (!t) {
      return NextResponse.json({ error: "title cannot be empty" }, { status: 400 });
    }
    update.title = t;
  }

  if (body.category !== undefined) {
    const c = body.category.trim();
    if (!(ALLOWED_CATEGORIES as readonly string[]).includes(c)) {
      return NextResponse.json(
        { error: "category must be one of the predefined categories" },
        { status: 400 },
      );
    }
    update.category = c;
  }

  if (body.excerpt !== undefined) update.excerpt = body.excerpt.trim();
  if (body.content !== undefined) update.content = body.content.trim();
  if (body.tags !== undefined) update.tags = normalizeTags(body.tags);
  if (typeof body.published === "boolean") update.published = body.published;

  // Optional slug regeneration.
  if (body.regenerateSlug === true && typeof update.title === "string") {
    const newSlug = await uniqueSlug(supabase, update.title, slug);
    update.slug = newSlug;
  }

  // updated_at is maintained by a DB trigger, so we don't set it here.

  const { data, error } = await supabase
    .from("knowledge_base_articles")
    .update(update)
    .eq("slug", slug)
    .select("*")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Article not found" }, { status: 404 });
  }
  return NextResponse.json({ article: data });
}

/**
 * DELETE /api/admin/knowledge-base/[slug]
 *
 * Hard delete — the row is removed permanently.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  if (!slug) {
    return NextResponse.json({ error: "slug is required" }, { status: 400 });
  }

  const sec = await securityCheck(request, "admin-kb-delete", {
    capacity: 10,
    refillPerSecond: 0.5,
  });
  if (sec) return sec;

  const supabase = await createClient();
  const auth = await requireStaff(supabase);
  if (!auth.ok) return auth.response;

  const { error, count } = await supabase
    .from("knowledge_base_articles")
    .delete({ count: "exact" })
    .eq("slug", slug);

  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }
  if (!count || count === 0) {
    return NextResponse.json({ error: "Article not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
