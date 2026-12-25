import { syncInvites } from "./calendar/invites.ts";
import { createAdminClient } from "./supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "./env.ts";
import { runSync } from "./sync.ts";
import { addDays, todayIso } from "../engine/metrics/dates.ts";
import { applyMorningRules } from "./data/plan.ts";
import { writeAthleteState } from "./data/state.ts";
import { storeWeather } from "./weather.ts";
import { learnFacts } from "./data/memory.ts";
import { saveForecasts, scoreForecasts } from "./data/record.ts";
import { writeDailyNote, writeWeeklyNote } from "./data/notes.ts";
import { syncWatch } from "./watch/push.ts";
import { syncBricks } from "./data/tri.ts";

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
  // Sprint 13: what the coach learned, its forecasts and their scores, and the notes on Today.
  const steps: [string, () => Promise<unknown>][] = [
    ["Bricks", () => syncBricks(db, addDays(to, -14), to, userId)],
    ["Memory", () => learnFacts(db, to, userId)],
    ["Forecasts", () => saveForecasts(db, to, userId)],
    ["Forecast scores", () => scoreForecasts(db, to)],
    ["Weekly note", () => writeWeeklyNote(db, to, userId)],
    ["Coach note", () => writeDailyNote(db, to, userId)],
    // Work calendar invites, after the morning rules may have changed today.
    ["Calendar invites", () => syncInvites(db, userId, to, TIME_ZONE)],
    ["Workouts to the watch", async () => {
      const r = await syncWatch(db, userId, to);
      if (r.warnings.length) summary.warnings.push(`Workouts to the watch: ${r.warnings.join("; ")}`);
    }],
  ];
  for (const [what, fn] of steps) {
    try {
      await fn();
    } catch (e) {
      summary.warnings.push(`${what}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return summary;
}
