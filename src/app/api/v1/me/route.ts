import { apiHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";

export const dynamic = "force-dynamic";

/** GET /api/v1/me — current authenticated user + profile. */
export const GET = apiHandler(
  { auth: "required" },
  async ({ user, supabase }) => {
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, email, first_name, last_name, avatar_url, account_status, email_verified_at, phone_verified_at, created_at")
      .eq("id", user.profileId)
      .single();
    return ok({
      id: user.user.id,
      profile,
    });
  },
);
