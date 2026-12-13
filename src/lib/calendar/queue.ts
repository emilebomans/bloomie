// Re-syncs the work-calendar invites after a plan change, without making the
// change wait: in a request it runs after the response (next/server `after`),
// elsewhere (scripts, cron) it simply runs in the background.
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIso } from "../../engine/metrics/dates.ts";
import { TIME_ZONE } from "../env.ts";

export function queueCalendarSync(db: SupabaseClient, userId?: string): void {
  const run = async () => {
    try {
      const uid = userId ?? (await db.auth.getUser()).data.user?.id ?? process.env.BLOOMIE_USER_ID;
      if (!uid) return;
      const { syncInvites } = await import("./invites.ts");
      await syncInvites(db, uid, todayIso(TIME_ZONE), TIME_ZONE);
    } catch (e) {
      console.error(`calendar sync: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  // Loaded lazily so scripts and tests outside Next don't need it.
  void (async () => {
    try {
      const { after } = await import("next/server.js");
      after(run);
    } catch {
      await run();
    }
  })();
}
