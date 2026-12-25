"use server";
import { createClient } from "@/lib/supabase/server.ts";
import { refreshSummary } from "@/lib/summaries.ts";

/** Called by the page after it loads: writes a model summary if the facts changed. */
export async function writeSummaryAction(id: number): Promise<{ written: boolean; reason?: string }> {
  if (!Number.isInteger(id)) return { written: false, reason: "Bad id" };
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) return { written: false, reason: "Signed out" };
  return refreshSummary(db, id).catch((e) => ({ written: false, reason: e instanceof Error ? e.message : String(e) }));
}
