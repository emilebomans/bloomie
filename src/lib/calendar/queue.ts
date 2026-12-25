// Re-syncs the work-calendar invites and the workouts on the watch after a plan
// change, without making the
// change wait: in a request it runs after the response (next/server `after`),
// elsewhere (scripts, cron) it simply runs in the background.
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIso } from "../../engine/metrics/dates.ts";
import { TIME_ZONE } from "../env.ts";

export function queueCalendarSync(db: SupabaseClient, userId?: string, opts: { invites?: boolean } = {}): void {
  const run = async () => {
    const uid = userId ?? (await db.auth.getUser().catch(() => null))?.data.user?.id ?? process.env.BLOOMIE_USER_ID;
    if (!uid) return;
    // One failing must not stop the other.
    try {
      if (opts.invites !== false) {
        const { syncInvites } = await import("./invites.ts");
        await syncInvites(db, uid, todayIso(TIME_ZONE), TIME_ZONE);
      }
    } catch (e) {
      console.error(`calendar sync: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const { syncWatch } = await import("../watch/push.ts");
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
