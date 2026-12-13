// GET /api/export: builds the zip of all your data and redirects to a
// private signed link (valid 1 hour). Needs you signed in.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server.ts";
import { buildExport } from "@/lib/export.ts";
import { emitEvent } from "@/lib/data/events.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET() {
  const db = await createClient();
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const x = await buildExport(db, auth.user.id);
    const { data, error } = await db.storage.from("exports").createSignedUrl(x.path, 3600, { download: true });
    if (error || !data) throw new Error(error?.message ?? "no link");
    await emitEvent(db, { type: "data.exported", source: "you", entity: "export", entityId: x.path, payload: { bytes: x.bytes, rows: x.rows } });
    return NextResponse.redirect(data.signedUrl, 303);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
