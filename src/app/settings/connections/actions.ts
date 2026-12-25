"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { testConnection } from "@/lib/connections.ts";
import { saveWatchSettings, syncWatch } from "@/lib/watch/push.ts";

async function signedIn() {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (!data.user) redirect("/login");
  return { db, userId: data.user.id };
}
const back = (id: string, ok: boolean, msg: string) => `/settings/connections?id=${encodeURIComponent(id)}&ok=${ok ? 1 : 0}&msg=${encodeURIComponent(msg.slice(0, 400))}#${encodeURIComponent(id)}`;
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function testNow(f: FormData) {
  await signedIn();
  const id = String(f.get("id") ?? "").slice(0, 30);
  let to: string;
  try {
    to = back(id, true, await testConnection(id));
  } catch (e) {
    to = back(id, false, why(e));
  }
  redirect(to);
}

/** Saves the switch and brings the watch in line at once; turning it off takes the upcoming workouts away. */
export async function saveWatch(f: FormData) {
  const { db, userId } = await signedIn();
  const enabled = f.get("enabled") === "on";
  const n = Math.round(Number(f.get("days")));
  const days = n >= 1 && n <= 14 ? n : 7;
  let to: string;
  try {
    await saveWatchSettings(db, { enabled, days });
    await emitEvent(db, { type: "settings.watch", source: "you", entity: "settings", entityId: "watch", payload: { enabled, days } });
    const r = await syncWatch(db, userId, todayIso(TIME_ZONE));
    to = back("intervals", !r.skipped || !enabled, r.skipped ? `Saved. ${r.skipped}.` : `Saved. ${r.sent} workout${r.sent === 1 ? "" : "s"} sent, ${r.removed} removed.${r.warnings.length ? ` ${r.warnings.join(". ")}.` : ""}`);
  } catch (e) {
    to = back("intervals", false, why(e));
  }
  revalidatePath("/settings/connections");
  redirect(to);
}
