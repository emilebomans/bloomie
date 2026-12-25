// Daily Garmin sync. Vercel Cron calls GET with "Authorization: Bearer <CRON_SECRET>".
import { NextResponse, type NextRequest } from "next/server";
import { syncRecent } from "@/lib/sync-recent.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300; // the nightly job does more since Sprint 13; Vercel's Fluid compute allows up to 300 s

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const summary = await syncRecent();
    return NextResponse.json({ ok: true, summary });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
