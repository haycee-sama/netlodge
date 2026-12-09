/** GET /api/cron/config-activate — auto-activate scheduled config changes. */
import { serviceClient } from "@/lib/api/service-client";
import { authenticateCronRequest } from "@/lib/api/cron-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";



export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const svc = serviceClient();
  // Find approved versions whose effective_from has arrived
  const { data: due, error: dueError } = await svc
    .from("platform_config_versions")
    .select("id")
    .eq("status", "approved")
    .lte("effective_from", new Date().toISOString());

  if (dueError) {
    return NextResponse.json({ error: "Could not load scheduled configuration versions" }, { status: 500 });
  }

  let activated = 0;
  let failed = 0;
  for (const v of due ?? []) {
    const { error } = await svc.rpc("activate_scheduled_config", { p_version_id: v.id });
    if (error) failed++;
    else activated++;
  }
  return NextResponse.json(
    { status: failed > 0 ? "partial_failure" : "completed", activated, failed, checked: due?.length ?? 0 },
    { status: failed > 0 ? 500 : 200 },
  );
}
