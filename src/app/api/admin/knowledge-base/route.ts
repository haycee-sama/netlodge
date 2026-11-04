import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * Knowledge base admin API.
 *
 * Read/write access is restricted to `super_admin` and `support_staff`.
 * RLS on the `knowledge_base_articles` table also enforces this on the
 * database side (anon/public users can only read published rows).
 */

const ALLOWED_SORT_COLUMNS = [
  "title",
  "category",
  "views",
  "updated_at",
] as const;
type SortColumn = (typeof ALLOWED_SORT_COLUMNS)[number];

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
    return input
      .map((t) => String(t).trim())
      .filter(Boolean);
  }
  if (typeof input === "string") {
    return input
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
  }
  return [];
}

/** Shared auth + role check for super_admin / support_staff. */
async function requireStaff(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<
  | { ok: true; userId: string }
  | { ok: false; response: NextResponse }
> {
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
  const allowed = userRoles.includes("super_admin") || userRoles.includes("support_staff");
  if (!allowed) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }
  return { ok: true, userId: user.id };
}

/**
 * Generate a unique slug for the given base text. If the slug already
 * exists, append a numeric suffix (-2, -3, ...) until a free one is found.
 */
async function uniqueSlug(
  supabase: Awaited<ReturnType<typeof createClient>>,
  title: string,
  excludeSlug?: string,
): Promise<string> {
  const base = slugify(title);
  let slug = base || `article-${Date.now()}`;
  if (excludeSlug && slug === excludeSlug) return slug;

  const { data: clash } = await supabase
    .from("knowledge_base_articles")
    .select("slug")
    .eq("slug", slug)
    .maybeSingle();

  if (!clash || (excludeSlug && slug === excludeSlug)) {
    return slug;
  }

  let suffix = 2;
  while (suffix < 100) {
    const candidate = `${base}-${suffix}`.slice(0, 80).replace(/-+$/g, "");
    if (excludeSlug && candidate === excludeSlug) {
      suffix += 1;
      continue;
    }
    const { data: dup } = await supabase
      .from("knowledge_base_articles")
      .select("slug")
      .eq("slug", candidate)
      .maybeSingle();
    if (!dup) return candidate;
    suffix += 1;
  }
  // Fallback — append a timestamp to guarantee uniqueness.
  return `${base}-${Date.now()}`.slice(0, 80).replace(/-+$/g, "");
}

/**
 * GET /api/admin/knowledge-base
 *
 * Paginated list with filters: category, published, q (title/excerpt),
 * sort (column + direction). Default sort: updated_at desc.
 *
 * Query: category, published (true|false|all), q, sort, dir, page, pageSize
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "admin-kb", {
    capacity: 30,
    refillPerSecond: 2,
  });
  if (sec) return sec;

  const supabase = await createClient();
  const auth = await requireStaff(supabase);
  if (!auth.ok) return auth.response;

  const sp = request.nextUrl.searchParams;
  const page = sp.get("page") ? Math.max(1, Number(sp.get("page"))) : 1;
  const pageSize = Math.min(sp.get("pageSize") ? Number(sp.get("pageSize")) : 50, 200);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const category = sp.get("category");
  const publishedParam = sp.get("published") ?? "all";
  const q = sp.get("q")?.trim() ?? "";

  const sortParam = sp.get("sort") ?? "updated_at";
  // Support both `sort=col` + `dir=asc|desc` and combined `sort=col:dir`.
  let sortColumn: SortColumn = "updated_at";
  let sortDir: "asc" | "desc" = "desc";
  const colonIdx = sortParam.indexOf(":");
  if (colonIdx > -1) {
    const col = sortParam.slice(0, colonIdx);
    const dir = sortParam.slice(colonIdx + 1);
    if ((ALLOWED_SORT_COLUMNS as readonly string[]).includes(col)) sortColumn = col as SortColumn;
    if (dir === "asc" || dir === "desc") sortDir = dir;
  } else if ((ALLOWED_SORT_COLUMNS as readonly string[]).includes(sortParam)) {
    sortColumn = sortParam as SortColumn;
    const dirParam = sp.get("dir");
    if (dirParam === "asc" || dirParam === "desc") sortDir = dirParam;
  }
  // category always sorts case-insensitively in Postgres — keep default behaviour.

  let query = supabase
    .from("knowledge_base_articles")
    .select("*", { count: "exact" });

  if (category && (ALLOWED_CATEGORIES as readonly string[]).includes(category)) {
    query = query.eq("category", category);
  }

  if (publishedParam === "true") {
    query = query.eq("published", true);
  } else if (publishedParam === "false") {
    query = query.eq("published", false);
  }

  if (q) {
    // ilike on both title and excerpt via OR.
    const escaped = q.replace(/,/g, "\\,").replace(/%/g, "\\%").replace(/_/g, "\\_");
    query = query.or(`title.ilike.%${escaped}%,excerpt.ilike.%${escaped}%`);
  }

  query = query.order(sortColumn, { ascending: sortDir === "asc" }).range(from, to);

  const { data, error, count } = await query;
  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }

  return NextResponse.json({ items: data ?? [], total: count ?? 0 });
}

/**
 * POST /api/admin/knowledge-base
 *
 * Create a new article. The slug is auto-generated from the title.
 * author_id is set to the current user.
 *
 * Body: { title, category, excerpt?, content?, tags?, published? }
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "admin-kb-create", {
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
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const title = body.title?.trim() ?? "";
  const category = body.category?.trim() ?? "";
  if (!title) {
    return NextResponse.json({ error: "title is required" }, { status: 400 });
  }
  if (!(ALLOWED_CATEGORIES as readonly string[]).includes(category)) {
    return NextResponse.json(
      { error: "category must be one of the predefined categories" },
      { status: 400 },
    );
  }

  const slug = await uniqueSlug(supabase, title);
  const tags = normalizeTags(body.tags);

  const { data, error } = await supabase
    .from("knowledge_base_articles")
    .insert({
      slug,
      title,
      category,
      excerpt: body.excerpt?.trim() ?? "",
      content: body.content?.trim() ?? "",
      tags,
      published: body.published === true,
      author_id: auth.userId,
    })
    .select("id, slug")
    .single();

  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }

  return NextResponse.json({ id: data.id, slug: data.slug }, { status: 201 });
}
