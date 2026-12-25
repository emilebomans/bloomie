// Health check: which keys are set (yes or no, never values) and the last
// sync. For a signed-in user, or with "Authorization: Bearer <CRON_SECRET>".
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server.ts";
import { createAdminClient } from "@/lib/supabase/admin.ts";
import { systemHealth } from "@/lib/health.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const viaSecret = !!secret && request.headers.get("authorization") === `Bearer ${secret}`;
  const db = viaSecret ? createAdminClient() : await createClient();
  if (!viaSecret) {
    const { data } = await db.auth.getUser();
    if (!data.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const h = await systemHealth(db);
  return NextResponse.json(
    { ok: h.ok, environment: h.environment, problems: h.problems.map((p) => p.text), keys: h.keys, lastSync: h.lastSync ? { finishedAt: h.lastSync.finished_at, ok: h.lastSync.ok } : null },
    { status: h.ok ? 200 : 503 },
  );
}
