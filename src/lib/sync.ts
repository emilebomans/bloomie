// Pulls Garmin data into Supabase and recomputes load.
// Used by the scheduled jobs (sync-recent.ts), the "Sync now" button and scripts/backfill.ts.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createGarminClient, getAccessToken, type GarminClient } from "./garmin/client.ts";
import { mapActivity, mapDailySummaries, mapHrv, mapSleep, mergeHealth, records, type ActivityRow } from "./garmin/map.ts";
import { extractFit, parseFit } from "./garmin/fit.ts";
import { computeEstimates, isOutdoorRun, saveProfile } from "./thresholds.ts";
import { computeDailyLoad, loadThresholdContext, scoreActivities, storeVo2, writeDailyLoad, writeScores, SCORE_COLS, type ScoreRow } from "./data/load.ts";
import { emitEvent } from "./data/events.ts";
import { refreshSummary } from "./summaries.ts";
import { decayLevels, progressFromActivities } from "./data/compiler.ts";
import { saveDynamics } from "./data/dynamics.ts";
import type { FitDynamics } from "./garmin/fit.ts";
import { addDays } from "../engine/metrics/dates.ts";

export type SyncOptions = {
  db: SupabaseClient;
  userId: string;
  apiKey: string;
  /** Inclusive "YYYY-MM-DD" window. */
  from: string;
  to: string;
  /** Download original .FIT files and parse laps. Default true. */
  downloadFiles?: boolean;
  log?: (msg: string) => void;
};

export type SyncSummary = {
  runId: number;
  from: string;
  to: string;
  activities: number;
  newFiles: number;
  healthDays: number;
  loadDays: number;
  warnings: string[];
};

const HEALTH_CHUNK_DAYS = 28;
const PAGE = 100;
/** Model summaries written per sync; the nightly catch-up does the rest. */
const SUMMARY_LIMIT = 6;

export async function runSync(o: SyncOptions): Promise<SyncSummary> {
  const log = o.log ?? (() => {});
  const { db, userId } = o;
  const run = must(await db.from("sync_runs").insert({ user_id: userId }).select("id").single()) as { id: number };
  const summary: SyncSummary = { runId: run.id, from: o.from, to: o.to, activities: 0, newFiles: 0, healthDays: 0, loadDays: 0, warnings: [] };

  try {
    const garmin = createGarminClient(await getAccessToken(o.apiKey));

    // 1. Activities
    const rows = (await fetchActivities(garmin, o.from, o.to)).map(mapActivity).filter((r): r is ActivityRow => r !== null);
    log(`${rows.length} activities from Garmin`);
    const stored = rows.length
      ? (must(
          await db
            .from("activities")
            .upsert(rows.map((r) => ({ ...r, user_id: userId, synced_at: new Date().toISOString() })), { onConflict: "user_id,garmin_id" })
            .select(`garmin_id, fit_path, ${SCORE_COLS}`),
        ) as StoredActivity[])
      : [];
    summary.activities = stored.length;

    // 2. Original files and laps
    const newIds = new Set<number>();
    const dynById = new Map<number, FitDynamics>();
    if (o.downloadFiles !== false) {
      for (const a of stored.filter((s) => !s.fit_path)) {
        try {
          const fit = extractFit(await garmin.downloadActivityZip(a.garmin_id));
          if (!fit) {
            summary.warnings.push(`No .FIT file in download for activity ${a.garmin_id}`);
            continue;
          }
          const path = `${userId}/${a.garmin_id}.fit`;
          must(await db.storage.from("fit-files").upload(path, fit, { contentType: "application/octet-stream", upsert: true }));
          const parsed = parseFit(fit);
          dynById.set(a.id, parsed.dyn);
          const laps = parsed.laps.map((l) => ({ ...l, user_id: userId, activity_id: a.id }));
          if (laps.length) must(await db.from("laps").upsert(laps, { onConflict: "activity_id,lap_index" }));
          if (isOutdoorRun(a.sport)) await saveProfile(db, userId, a, parsed.records);
          must(await db.from("activities").update({ fit_path: path }).eq("id", a.id));
          a.fit_path = path;
          newIds.add(a.id);
          summary.newFiles++;
          log(`file ${a.garmin_id}: ${laps.length} laps`);
        } catch (e) {
          summary.warnings.push(`File for activity ${a.garmin_id}: ${errText(e)}`);
        }
      }
    }

    // 3. Session load, with the right method for each sport, and Garmin's VO2max
    const ctx = await loadThresholdContext(db, userId);
    if (!ctx.zones.length) {
      summary.warnings.push("No zones set yet, so TSS was skipped. Add your thresholds (README, step 6).");
    } else if (stored.length) {
      await writeScores(db, await scoreActivities(db, stored, ctx));
    }
    await attempt(() => storeVo2(db, userId, stored), "VO2max", summary);

    // 3a. Running, cycling and swim dynamics: Garmin's averages for every activity, the file's detail for new files (Sprint 17)
    const rawByGarmin = new Map(rows.map((r) => [r.garmin_id, r.raw]));
    await attempt(() => saveDynamics(db, stored.map((a) => ({ id: a.id, raw: rawByGarmin.get(a.garmin_id) ?? null, fit: dynById.get(a.id) ?? null })), userId), "dynamics", summary);

    // 3b. Strength sets from new files, then titles and summaries for new activities (Sprint 11)
    const fresh = stored.filter((a) => newIds.has(a.id));
    for (const a of fresh.slice(0, SUMMARY_LIMIT)) {
      const w = (await attempt(() => refreshSummary(db, a.id, undefined, userId), `summary for activity ${a.garmin_id}`, summary)) as { written: boolean; reason?: string } | null;
      if (w && !w.written && w.reason !== "Up to date") summary.warnings.push(`Summary for activity ${a.garmin_id} not written: ${w.reason ?? "no reason given"}`);
    }

    // 4. Daily health, in chunks
    for (let start = o.from; start <= o.to; start = addDays(start, HEALTH_CHUNK_DAYS)) {
      const end = minDate(addDays(start, HEALTH_CHUNK_DAYS - 1), o.to);
      const parts = await Promise.all([
        attempt(() => garmin.getDailyHrv(start, end), "HRV", summary).then(mapHrv),
        attempt(() => garmin.getSleepSummaries(start, end), "sleep", summary).then(mapSleep),
        attempt(() => garmin.getDailySummaries(start, end), "daily summaries", summary).then(mapDailySummaries),
      ]);
      const health = mergeHealth(...parts).map((h) => ({ ...h, user_id: userId, synced_at: new Date().toISOString() }));
      if (health.length) must(await db.from("daily_health").upsert(health, { onConflict: "user_id,date" }));
      summary.healthDays += health.length;
    }

    // 5. Fitness, fatigue and form, rebuilt from the full history
    summary.loadDays = await writeDailyLoad(db, userId, await computeDailyLoad(db, userId, o.to));

    // 6. Rolling threshold estimate for the last day of the window (never changes zones)
    await attempt(() => computeEstimates(db, userId, [o.to]), "threshold estimate", summary);

    // 7. Levels from new graded sessions (re-picking the coming week if they moved), and the slow fade (Sprint 12)
    await attempt(() => progressFromActivities(db, fresh.map((a) => a.id), o.to, userId), "progression levels", summary);
    await attempt(() => decayLevels(db, o.to, userId), "level fade", summary);

    must(await db.from("sync_runs").update({ finished_at: new Date().toISOString(), ok: true, summary }).eq("id", run.id));
    // Most runs find nothing new; only the others belong in the activity log.
    if (summary.newFiles) await emitEvent(db, { type: "sync.run", source: "sync", entity: "sync_run", entityId: run.id, payload: { ok: true, activities: summary.activities, healthDays: summary.healthDays, warnings: summary.warnings.length } }, userId);
    return summary;
  } catch (e) {
    await db.from("sync_runs").update({ finished_at: new Date().toISOString(), ok: false, summary: { ...summary, error: errText(e) } }).eq("id", run.id);
    await emitEvent(db, { type: "sync.run", source: "sync", entity: "sync_run", entityId: run.id, payload: { ok: false, error: errText(e) } }, userId);
    throw e;
  }
}

// --- helpers ---------------------------------------------------------------

type StoredActivity = ScoreRow & { garmin_id: number; fit_path: string | null };

async function fetchActivities(garmin: GarminClient, from: string, to: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let page = 0; page < 50; page++) {
    const batch = records(await garmin.searchActivities({ start: page * PAGE, limit: PAGE, startDate: from, endDate: to }));
    out.push(...batch);
    if (batch.length < PAGE) break;
  }
  return out;
}

async function attempt(fn: () => Promise<unknown>, what: string, summary: SyncSummary): Promise<unknown> {
  try {
    return await fn();
  } catch (e) {
    summary.warnings.push(`${what}: ${errText(e)}`);
    return null;
  }
}

function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

function minDate(a: string, b: string): string {
  return a < b ? a : b;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
