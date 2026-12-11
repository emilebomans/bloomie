import { createAdminClient } from "./supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "./env.ts";
import { runSync } from "./sync.ts";
import { addDays, todayIso } from "./metrics/dates.ts";

/** The daily job: re-pulls the last few days so late uploads and edits are caught. */
export async function syncRecent(days = 3) {
  const to = todayIso(TIME_ZONE);
  return runSync({
    db: createAdminClient(),
    userId: requireEnv("BLOOMIE_USER_ID"),
    apiKey: requireEnv("GARMIN_PERSONAL_API_KEY"),
    from: addDays(to, -days),
    to,
  });
}
