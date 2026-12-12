// Pulls Garmin data into Supabase and recomputes load.
// Used by the daily cron (/api/sync), the "Sync now" button and scripts/backfill.ts.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createGarminClient, getAccessToken, type GarminClient } from "./garmin/client.ts";
import { mapActivity, mapDailySummaries, mapHrv, mapSleep, mergeHealth, records, type ActivityRow } from "./garmin/map.ts";
import { extractFit, parseFit } from "./garmin/fit.ts";
import { computeEstimates, isOutdoorRun, saveProfile } from "./thresholds.ts";
import { loadSeries, sessionTss, type Thresholds } from "../engine/metrics/load.ts";
import { emitEvent } from "./data/events.ts";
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

export async function runSync(o: SyncOptions): Promise<SyncSummary> {
  const log = o.log ?? (() => {});
  const { db, userId } = o;
  const summary: SyncSummary = { from: o.from, to: o.to, activities: 0, newFiles: 0, healthDays: 0, loadDays: 0, warnings: [] };

  const run = must(await db.from("sync_runs").insert({ user_id: userId }).select("id").single()) as { id: number };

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
            .select("id, garmin_id, fit_path, sport, local_date, duration_s, distance_m, avg_hr, gap_speed_mps"),
        ) as StoredActivity[])
      : [];
    summary.activities = stored.length;

    // 2. Original files and laps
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
          const laps = parsed.laps.map((l) => ({ ...l, user_id: userId, activity_id: a.id }));
          if (laps.length) must(await db.from("laps").upsert(laps, { onConflict: "activity_id,lap_index" }));
          if (isOutdoorRun(a.sport)) await saveProfile(db, userId, a, parsed.records);
          must(await db.from("activities").update({ fit_path: path }).eq("id", a.id));
          a.fit_path = path;
          summary.newFiles++;
          log(`file ${a.garmin_id}: ${laps.length} laps`);
        } catch (e) {
          summary.warnings.push(`File for activity ${a.garmin_id}: ${errText(e)}`);
        }
      }
    }

    // 3. Session load (TSS)
    const zones = must(await db.from("zones").select("*").eq("user_id", userId).order("valid_from")) as ZoneRow[];
    if (!zones.length) {
      summary.warnings.push("No zones set yet, so TSS was skipped. Add your thresholds (README, step 6).");
    } else if (stored.length) {
      for (const r of await scoreActivities(db, stored, zones)) {
        must(await db.from("activities").update({ tss: r.tss, tss_method: r.method }).eq("id", r.id));
      }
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
    summary.loadDays = await rebuildDailyLoad(db, userId, o.to);

    // 6. Rolling threshold estimate for the last day of the window (never changes zones)
    await attempt(() => computeEstimates(db, userId, [o.to]), "threshold estimate", summary);

    must(await db.from("sync_runs").update({ finished_at: new Date().toISOString(), ok: true, summary }).eq("id", run.id));
    await emitEvent(db, { type: "sync.run", source: "sync", entity: "sync_run", entityId: run.id, payload: { ok: true, activities: summary.activities, healthDays: summary.healthDays, warnings: summary.warnings.length } }, userId);
    return summary;
  } catch (e) {
    await db.from("sync_runs").update({ finished_at: new Date().toISOString(), ok: false, summary: { ...summary, error: errText(e) } }).eq("id", run.id);
    await emitEvent(db, { type: "sync.run", source: "sync", entity: "sync_run", entityId: run.id, payload: { ok: false, error: errText(e) } }, userId);
    throw e;
  }
}

/** Session load (TSS) for each activity, from its laps and the zones valid on its date. Writes nothing. */
export async function scoreActivities(db: SupabaseClient, acts: StoredActivity[], zones: ZoneRow[]): Promise<{ id: number; tss: number | null; method: string | null }[]> {
  if (!zones.length || !acts.length) return [];
  const laps: LapRow[] = [];
  for (let i = 0; i < acts.length; i += 200) {
    const ids = acts.slice(i, i + 200).map((s) => s.id);
    laps.push(...((await selectAll(db, "laps", "activity_id, duration_s, distance_m, avg_hr", (q) => q.in("activity_id", ids))) as LapRow[]));
  }
  const lapsBy = new Map<number, LapRow[]>();
  for (const l of laps) lapsBy.set(l.activity_id, [...(lapsBy.get(l.activity_id) ?? []), l]);
  return acts.map((a) => {
    const r = sessionTss(
      {
        sport: a.sport,
        durationS: Number(a.duration_s ?? 0),
        distanceM: a.distance_m === null ? null : Number(a.distance_m),
        avgHr: a.avg_hr === null ? null : Number(a.avg_hr),
        gradeAdjustedSpeedMps: a.gap_speed_mps === null ? null : Number(a.gap_speed_mps),
        laps: (lapsBy.get(a.id) ?? []).map((l) => ({ durationS: Number(l.duration_s ?? 0), distanceM: nullableNum(l.distance_m), avgHr: nullableNum(l.avg_hr) })),
      },
      thresholdsFor(zones, a.local_date),
    );
    return { id: a.id, tss: r.tss, method: r.method };
  });
}

/** All activities with what scoreActivities needs, and the zones history. For the rebuild. */
export async function loadScoringInput(db: SupabaseClient, userId: string): Promise<{ acts: (StoredActivity & { tss: number | null; tss_method: string | null })[]; zones: ZoneRow[] }> {
  const acts = (await selectAll(db, "activities", "id, garmin_id, fit_path, sport, local_date, duration_s, distance_m, avg_hr, gap_speed_mps, tss, tss_method", (q) => q.eq("user_id", userId).order("id"))) as (StoredActivity & { tss: number | null; tss_method: string | null })[];
  const zones = must(await db.from("zones").select("*").eq("user_id", userId).order("valid_from")) as ZoneRow[];
  return { acts, zones };
}

/** Fitness, fatigue and form for every day from the first activity, from stored TSS. Writes nothing. */
export async function computeDailyLoad(db: SupabaseClient, userId: string, through: string, tssOverride?: Map<number, number | null>) {
  const acts = (await selectAll(db, "activities", "id, local_date, tss", (q) => q.eq("user_id", userId))) as { id: number; local_date: string; tss: number | null }[];
  if (!acts.length) return [];
  const daily: Record<string, number> = {};
  for (const a of acts) {
    const tss = tssOverride?.has(a.id) ? tssOverride.get(a.id) : a.tss;
    daily[a.local_date] = (daily[a.local_date] ?? 0) + Number(tss ?? 0);
  }
  const first = Object.keys(daily).sort()[0];
  const last = maxDate(through, Object.keys(daily).sort().at(-1) as string);
  return loadSeries(daily, first, last).map((d) => ({ ...d, user_id: userId }));
}

export async function rebuildDailyLoad(db: SupabaseClient, userId: string, through: string): Promise<number> {
  const series = await computeDailyLoad(db, userId, through);
  if (!series.length) return 0;
  for (let i = 0; i < series.length; i += 500) {
    must(await db.from("daily_load").upsert(series.slice(i, i + 500), { onConflict: "user_id,date" }));
  }
  return series.length;
}

// --- helpers ---------------------------------------------------------------

export type StoredActivity = {
  id: number;
  garmin_id: number;
  fit_path: string | null;
  sport: string;
  local_date: string;
  duration_s: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  gap_speed_mps: number | null;
};
type LapRow = { activity_id: number; duration_s: number | null; distance_m: number | null; avg_hr: number | null };
export type ZoneRow = { valid_from: string; lthr: number; resting_hr: number; threshold_pace_s_per_km: number | null };

async function fetchActivities(garmin: GarminClient, from: string, to: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let page = 0; page < 50; page++) {
    const batch = records(await garmin.searchActivities({ start: page * PAGE, limit: PAGE, startDate: from, endDate: to }));
    out.push(...batch);
    if (batch.length < PAGE) break;
  }
  return out;
}

function thresholdsFor(zones: ZoneRow[], date: string): Thresholds {
  const z = [...zones].reverse().find((r) => r.valid_from <= date) ?? zones[0];
  const pace = z.threshold_pace_s_per_km === null ? null : Number(z.threshold_pace_s_per_km);
  return { lthr: Number(z.lthr), restingHr: Number(z.resting_hr), thresholdSpeedMps: pace ? 1000 / pace : null };
}

// Supabase returns at most 1000 rows per request, so page through.
async function selectAll(
  db: SupabaseClient,
  table: string,
  columns: string,
  // The query builder's generic types are deep; `any` keeps this helper simple.
  filter: (q: any) => any,
): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const page = must(await filter(db.from(table).select(columns)).range(from, from + 999)) as unknown[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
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

function nullableNum(v: unknown): number | null {
  return v === null || v === undefined ? null : Number(v);
}

function minDate(a: string, b: string): string {
  return a < b ? a : b;
}

function maxDate(a: string, b: string): string {
  return a > b ? a : b;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
