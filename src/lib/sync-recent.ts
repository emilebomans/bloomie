// The scheduled jobs. Times are in vercel.json, in Brussels time:
//   light    through the day: new activities and health, then everything that
//            follows from them (summary, load, thresholds, levels, morning rules,
//            readiness, coach note, workouts on the watch)
//   nightly  the same over 14 days, forecasts, and the catch-up of older activities
//   weekly   Sunday evening, after the week's last session: re-plan and weekly note
// Every step can run again without harm.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "./supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "./env.ts";
import { runSync, type SyncSummary } from "./sync.ts";
import { addDays, todayIso } from "../engine/metrics/dates.ts";
import { LIGHT_DAYS, NIGHT_DAYS, noteReady, windowStart } from "../engine/shared/schedule.ts";
import { applyMorningRules } from "./data/plan.ts";
import { writeAthleteState } from "./data/state.ts";
import { storeWeather } from "./weather.ts";
import { learnFacts } from "./data/memory.ts";
import { saveForecasts, scoreForecasts } from "./data/record.ts";
import { writeDailyNote, writeWeeklyNote } from "./data/notes.ts";
import { syncBricks } from "./data/tri.ts";
import { weeklyReplan } from "./data/compiler.ts";
import { syncWatch } from "./watch/push.ts";
import { catchUp, type CatchUp } from "./data/catch-up.ts";

type Step = [string, () => Promise<unknown>];
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function runSteps(steps: Step[], warnings: string[]): Promise<void> {
  for (const [what, fn] of steps) {
    try {
      await fn();
    } catch (e) {
      warnings.push(`${what}: ${why(e)}`);
    }
  }
}

const watchStep = (db: SupabaseClient, userId: string, to: string, warnings: string[]): Step => [
  "Workouts to the watch",
  async () => {
    const r = await syncWatch(db, userId, to);
    if (r.warnings.length) warnings.push(`Workouts to the watch: ${r.warnings.join("; ")}`);
  },
];

/** Warnings from the steps after the sync are only known once its row is closed, so the row is completed here. */
async function keepWarnings(db: SupabaseClient, summary: SyncSummary, extra: Record<string, unknown> = {}): Promise<void> {
  await db.from("sync_runs").update({ summary: { ...summary, ...extra } }).eq("id", summary.runId);
}

export async function syncRecent(days = LIGHT_DAYS): Promise<SyncSummary> {
  const to = todayIso(TIME_ZONE);
  const db = createAdminClient();
  const userId = requireEnv("BLOOMIE_USER_ID");
  const { data: last } = await db.from("sync_runs").select("finished_at").eq("user_id", userId).eq("ok", true).order("started_at", { ascending: false }).limit(1);
  const lastOk = (last?.[0] as { finished_at: string } | undefined)?.finished_at?.slice(0, 10) ?? null;
  const summary = await runSync({ db, userId, apiKey: requireEnv("GARMIN_PERSONAL_API_KEY"), from: windowStart(to, days, lastOk), to });
  const w = summary.warnings;
  await runSteps(
    [
      ["Morning rules", async () => {
        const m = await applyMorningRules(db, to, userId);
        if (m.changed) w.push(`Morning rules changed ${m.changed} of ${m.checked} sessions today`);
        if (m.waiting) w.push("Morning rules waiting for last night's HRV and sleep");
      }],
      // The forecast for today's and tomorrow's training hour, for heat-adjusted pace targets.
      ["Weather", () => storeWeather(db, to, TIME_ZONE, userId)],
      ["Bricks", () => syncBricks(db, addDays(to, -14), to, userId)],
      ["Memory", () => learnFacts(db, to, userId)],
      // Today's snapshot, built once everything above is in.
      ["Snapshot", () => writeAthleteState(db, to, userId)],
      ["Coach note", async () => {
        const { data } = await db.from("daily_health").select("hrv_ms, sleep_h").eq("user_id", userId).eq("date", to).maybeSingle();
        const h = data as { hrv_ms: number | null; sleep_h: number | null } | null;
        const hour = Number(new Date().toLocaleString("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", hour12: false }));
        if (noteReady(hour, !!h && (h.hrv_ms !== null || h.sleep_h !== null))) await writeDailyNote(db, to, userId);
      }],
      watchStep(db, userId, to, w),
    ],
    w,
  );
  await keepWarnings(db, summary);
  return summary;
}

export async function nightlyJob(started = Date.now()): Promise<SyncSummary & { catchUp: CatchUp | null }> {
  const summary = await syncRecent(NIGHT_DAYS);
  const db = createAdminClient();
  const userId = requireEnv("BLOOMIE_USER_ID");
  const to = todayIso(TIME_ZONE);
  let caught: CatchUp | null = null;
  await runSteps(
    [
      ["Forecasts", () => saveForecasts(db, to, userId)],
      // Yesterday is complete; today's HRV isn't in yet.
      ["Forecast scores", () => scoreForecasts(db, addDays(to, -1))],
      // The function may run 300 s; leave room to finish and save.
      ["Catch-up", async () => {
        caught = await catchUp(db, userId, { filesUntil: started + 170_000, summariesUntil: started + 250_000, summaryLimit: 40 });
        summary.warnings.push(...(caught as CatchUp).warnings.slice(0, 5));
      }],
    ],
    summary.warnings,
  );
  await keepWarnings(db, summary, { catchUp: caught });
  return { ...summary, catchUp: caught };
}

export async function weeklyJob(): Promise<{ warnings: string[] }> {
  const { warnings } = await syncRecent();
  const db = createAdminClient();
  const userId = requireEnv("BLOOMIE_USER_ID");
  const to = todayIso(TIME_ZONE);
  await runSteps(
    [
      ["Weekly re-plan", () => weeklyReplan(db, to, { userId })],
      ["Weekly note", () => writeWeeklyNote(db, to, userId)],
      watchStep(db, userId, to, warnings),
    ],
    warnings,
  );
  return { warnings };
}

/** Another run still going (a late start, or Sync now)? Then this one can wait for the next slot. */
export async function busy(): Promise<boolean> {
  const { data } = await createAdminClient().from("sync_runs").select("id").is("finished_at", null).gte("started_at", new Date(Date.now() - 5 * 60_000).toISOString()).limit(1);
  return !!data?.length;
}
