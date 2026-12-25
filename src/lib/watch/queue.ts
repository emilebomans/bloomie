// Re-syncs the workouts on the watch after a plan change, without making the
// change wait: in a request it runs after the response (next/server `after`),
// elsewhere (scripts, cron) it simply runs in the background.
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIso } from "../../engine/metrics/dates.ts";
import { TIME_ZONE } from "../env.ts";

export function queueWatchSync(db: SupabaseClient, userId?: string): void {
  const run = async () => {
    try {
      const uid = userId ?? (await db.auth.getUser()).data.user?.id ?? process.env.BLOOMIE_USER_ID;
      if (!uid) return;
      const { syncWatch } = await import("./push.ts");
      await syncWatch(db, uid, todayIso(TIME_ZONE));
    } catch (e) {
      console.error(`watch sync: ${e instanceof Error ? e.message : String(e)}`);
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
