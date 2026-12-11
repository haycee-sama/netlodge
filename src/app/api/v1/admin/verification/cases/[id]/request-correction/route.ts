import { withErrorHandling, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/**
 * Case-wide correction requests are intentionally retired.
 * Reviewers must reject the individual evidence document and provide its
 * specific correction reason through the document decision endpoint.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    await requireAuth();
    return fail(
      "conflict",
      "Corrections must be requested on the specific document that needs replacement. Open the case and reject that document with a clear reason.",
    );
  });
}
