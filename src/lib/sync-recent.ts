import { createAdminClient } from "./supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "./env.ts";
import { runSync } from "./sync.ts";
import { addDays, todayIso } from "../engine/metrics/dates.ts";
import { applyMorningRules } from "./data/plan.ts";
import { writeAthleteState } from "./data/state.ts";
import { storeWeather } from "./weather.ts";

/** The daily job: re-pulls the last few days so late uploads and edits are caught, then runs the morning rules on today's plan. */
export async function syncRecent(days = 3) {
  const to = todayIso(TIME_ZONE);
  const db = createAdminClient();
  const userId = requireEnv("BLOOMIE_USER_ID");
  const summary = await runSync({ db, userId, apiKey: requireEnv("GARMIN_PERSONAL_API_KEY"), from: addDays(to, -days), to });
  try {
    const morning = await applyMorningRules(db, to, userId);
    if (morning.changed) summary.warnings.push(`Morning rules changed ${morning.changed} of ${morning.checked} sessions today`);
    if (morning.waiting) summary.warnings.push("Morning rules waiting for last night's HRV and sleep");
  } catch (e) {
    summary.warnings.push(`Morning rules failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  // The forecast for today's and tomorrow's training hour, for heat-adjusted pace targets.
  try {
    await storeWeather(db, to, TIME_ZONE, userId);
  } catch (e) {
    summary.warnings.push(`Weather: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Today's snapshot, built once everything above is in.
  try {
    await writeAthleteState(db, to, userId);
  } catch (e) {
    summary.warnings.push(`Snapshot failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return summary;
}
