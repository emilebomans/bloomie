// Shared by the scheduled routes: only Vercel's scheduler gets in, with
// "Authorization: Bearer <CRON_SECRET>".
import { NextResponse, type NextRequest } from "next/server";
import { busy } from "./sync-recent.ts";

export async function runJob(request: NextRequest, job: () => Promise<unknown>): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    if (await busy()) return NextResponse.json({ ok: true, skipped: "another sync is running" });
    return NextResponse.json({ ok: true, summary: await job() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
