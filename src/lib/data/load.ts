// Session load and fitness in the database: score activities with the right
// method for their sport, store fitness per sport and combined, and keep
// Garmin's VO2max readings. Used by the sync, the rebuild, Settings → Sports
// and the activity page.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ZoneHistoryRow } from "../../engine/metrics/load.ts";
import { availableMethods, scoreSession, type LoadMethod, type Score, type ScoreInput } from "../../engine/load/score.ts";
import { sportThresholdsOn, type SportProfileRow } from "../../engine/load/profiles.ts";
import { loadByFamily, type FamilyLoad } from "../../engine/load/series.ts";
import type { DailyLoad } from "../../engine/metrics/load.ts";
import { sportFamily } from "../../engine/shared/sports.ts";

/** What scoring needs from an activity row. */
export const SCORE_COLS =
  "id, sport, local_date, duration_s, distance_m, avg_hr, gap_speed_mps, tss, tss_method, load_override, np:raw->>normPower, moving:moving_s, vo2:raw->>vO2MaxValue";

export type ScoreRow = {
  id: number;
  sport: string;
  local_date: string;
  duration_s: number | string | null;
  distance_m: number | string | null;
  avg_hr: number | string | null;
  gap_speed_mps: number | string | null;
  tss: number | string | null;
  tss_method: string | null;
  load_override: LoadMethod | null;
  np: string | null;
  moving: string | null;
  vo2: string | null;
};
export type ThresholdContext = { zones: ZoneHistoryRow[]; profiles: SportProfileRow[] };
export type ScoreResult = Score & { id: number; normalizedPowerW: number | null };

const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Filter = (q: any) => any;

export async function selectAll(db: SupabaseClient, table: string, columns: string, filter: Filter): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await filter(db.from(table).select(columns)).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data as unknown[]));
    if ((data as unknown[]).length < 1000) return out;
  }
}

export async function loadThresholdContext(db: SupabaseClient, userId: string): Promise<ThresholdContext> {
  const [z, p] = await Promise.all([
    db.from("zones").select("valid_from, lthr, resting_hr, threshold_pace_s_per_km").eq("user_id", userId).order("valid_from"),
    db.from("sport_profiles").select("sport, valid_from, lthr, ftp_w, css_s_per_100m").eq("user_id", userId).order("valid_from"),
  ]);
  if (z.error) throw new Error(`zones: ${z.error.message}`);
  // Before migration 0008 the table doesn't exist; scoring then uses the defaults.
  return { zones: (z.data ?? []) as ZoneHistoryRow[], profiles: p.error ? [] : ((p.data ?? []) as SportProfileRow[]) };
}

export async function loadScoreRows(db: SupabaseClient, userId: string, ids?: number[]): Promise<ScoreRow[]> {
  if (!ids) return (await selectAll(db, "activities", SCORE_COLS, (q) => q.eq("user_id", userId).order("id"))) as ScoreRow[];
  const out: ScoreRow[] = [];
  for (let i = 0; i < ids.length; i += 200) out.push(...((await selectAll(db, "activities", SCORE_COLS, (q) => q.in("id", ids.slice(i, i + 200)))) as ScoreRow[]));
  return out;
}

/** Scores activities with their laps, RPE and the thresholds valid on their date. Writes nothing. */
export async function scoreActivities(db: SupabaseClient, acts: ScoreRow[], ctx: ThresholdContext): Promise<ScoreResult[]> {
  if (!ctx.zones.length || !acts.length) return [];
  type Lap = { activity_id: number; duration_s: number | null; distance_m: number | null; avg_hr: number | null };
  const laps: Lap[] = [];
  const rpe = new Map<number, number>();
  for (let i = 0; i < acts.length; i += 200) {
    const ids = acts.slice(i, i + 200).map((s) => s.id);
    laps.push(...((await selectAll(db, "laps", "activity_id, duration_s, distance_m, avg_hr", (q) => q.in("activity_id", ids))) as Lap[]));
    for (const l of (await selectAll(db, "workout_logs", "activity_id, rpe", (q) => q.in("activity_id", ids).not("rpe", "is", null))) as { activity_id: number; rpe: number }[]) rpe.set(l.activity_id, Number(l.rpe));
  }
  const lapsBy = new Map<number, Lap[]>();
  for (const l of laps) lapsBy.set(l.activity_id, [...(lapsBy.get(l.activity_id) ?? []), l]);
  return acts.map((a) => {
    const input = toInput(a, lapsBy.get(a.id) ?? [], rpe.get(a.id) ?? null);
    const s = scoreSession(input, sportThresholdsOn(ctx.zones, ctx.profiles, a.local_date), a.load_override);
    return { ...s, id: a.id, normalizedPowerW: input.normalizedPowerW ?? null };
  });
}

type LapIn = { duration_s: number | null; distance_m: number | null; avg_hr: number | null };
function toInput(a: ScoreRow, laps: LapIn[], rpe: number | null): ScoreInput {
  return {
    sport: a.sport,
    durationS: Number(a.duration_s ?? 0),
    distanceM: n(a.distance_m),
    avgHr: n(a.avg_hr),
    gradeAdjustedSpeedMps: n(a.gap_speed_mps),
    laps: laps.map((l) => ({ durationS: Number(l.duration_s ?? 0), distanceM: n(l.distance_m), avgHr: n(l.avg_hr) })),
    movingS: n(a.moving),
    normalizedPowerW: n(a.np),
    rpe,
  };
}

export type LoadExplanation = { auto: Score; current: Score; available: LoadMethod[]; override: LoadMethod | null; thresholds: ReturnType<typeof sportThresholdsOn> };

/** For the activity page: what the automatic method gives, what's used, and which methods the data allows. */
export async function explainLoad(db: SupabaseClient, userId: string, id: number): Promise<LoadExplanation | null> {
  const [[a], ctx] = await Promise.all([loadScoreRows(db, userId, [id]), loadThresholdContext(db, userId)]);
  if (!a || !ctx.zones.length) return null;
  const [laps, log] = await Promise.all([
    db.from("laps").select("duration_s, distance_m, avg_hr").eq("activity_id", id),
    db.from("workout_logs").select("rpe").eq("activity_id", id).maybeSingle(),
  ]);
  const input = toInput(a, (laps.data ?? []) as LapIn[], n((log.data as { rpe: number | null } | null)?.rpe));
  const t = sportThresholdsOn(ctx.zones, ctx.profiles, a.local_date);
  return { auto: scoreSession(input, t, null), current: scoreSession(input, t, a.load_override), available: availableMethods(input, t), override: a.load_override, thresholds: t };
}

export async function writeScores(db: SupabaseClient, results: ScoreResult[]): Promise<void> {
  for (const r of results) {
    const { error } = await db.from("activities").update({ tss: r.tss, tss_method: r.method, intensity_factor: r.intensity, normalized_power: r.normalizedPowerW }).eq("id", r.id);
    if (error) throw new Error(`activities: ${error.message}`);
  }
}

/** Fitness per sport and combined, for every day from the first activity. `tss` overrides stored values. Writes nothing. */
export async function computeDailyLoad(db: SupabaseClient, userId: string, through: string, tss?: Map<number, number | null>): Promise<{ combined: (DailyLoad & { user_id: string })[]; byFamily: FamilyLoad[] }> {
  const acts = (await selectAll(db, "activities", "id, sport, local_date, tss", (q) => q.eq("user_id", userId))) as { id: number; sport: string; local_date: string; tss: number | null }[];
  if (!acts.length) return { combined: [], byFamily: [] };
  const days = acts.map((a) => ({ date: a.local_date, family: sportFamily(a.sport), tss: Number((tss?.has(a.id) ? tss.get(a.id) : a.tss) ?? 0) }));
  const dates = days.map((d) => d.date).sort();
  const last = through > (dates.at(-1) as string) ? through : (dates.at(-1) as string);
  const r = loadByFamily(days, dates[0], last);
  return { combined: r.combined.map((d) => ({ ...d, user_id: userId })), byFamily: r.byFamily };
}

export async function writeDailyLoad(db: SupabaseClient, userId: string, series: Awaited<ReturnType<typeof computeDailyLoad>>): Promise<number> {
  for (let i = 0; i < series.combined.length; i += 500) {
    const { error } = await db.from("daily_load").upsert(series.combined.slice(i, i + 500), { onConflict: "user_id,date" });
    if (error) throw new Error(`daily_load: ${error.message}`);
  }
  const rows = series.byFamily.map((r) => ({ ...r, user_id: userId }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("daily_load_by_sport").upsert(rows.slice(i, i + 500), { onConflict: "user_id,family,date" });
    // Before migration 0008 the table doesn't exist: the combined line is what matters.
    if (error) {
      console.error(`daily_load_by_sport: ${error.message}`);
      break;
    }
  }
  return series.combined.length;
}

/** Garmin's VO2max from activities: runs (and walks, which carry the run estimate) and rides. */
export async function storeVo2(db: SupabaseClient, userId: string, acts: Pick<ScoreRow, "sport" | "local_date" | "vo2">[]): Promise<number> {
  const rows = new Map<string, { user_id: string; date: string; sport: "run" | "bike"; value: number; source: string }>();
  for (const a of acts) {
    const v = n(a.vo2);
    if (!v || v < 10 || v > 100) continue;
    const fam = sportFamily(a.sport);
    const sport = fam === "bike" ? "bike" : fam === "run" || a.sport === "walking" ? "run" : null;
    if (!sport) continue;
    rows.set(`${a.local_date}|${sport}`, { user_id: userId, date: a.local_date, sport, value: v, source: "garmin" });
  }
  const list = [...rows.values()];
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await db.from("vo2max_readings").upsert(list.slice(i, i + 500), { onConflict: "user_id,date,sport,source" });
    if (error) {
      console.error(`vo2max_readings: ${error.message}`);
      return 0;
    }
  }
  return list.length;
}

/** Re-score every activity, store VO2max, and rebuild fitness per sport and combined. */
export async function rescoreAll(db: SupabaseClient, userId: string, through: string): Promise<{ activities: number; changed: number; days: number; vo2: number }> {
  const [acts, ctx] = await Promise.all([loadScoreRows(db, userId), loadThresholdContext(db, userId)]);
  const results = await scoreActivities(db, acts, ctx);
  const before = new Map(acts.map((a) => [a.id, a]));
  const changed = results.filter((r) => {
    const b = before.get(r.id);
    return !b || n(b.tss) !== r.tss || b.tss_method !== r.method;
  });
  await writeScores(db, results);
  const vo2 = await storeVo2(db, userId, acts);
  const days = await writeDailyLoad(db, userId, await computeDailyLoad(db, userId, through));
  return { activities: results.length, changed: changed.length, days, vo2 };
}

/** Re-score one activity (after an RPE or an override) and rebuild fitness. */
export async function rescoreActivity(db: SupabaseClient, userId: string, id: number, through: string): Promise<ScoreResult | null> {
  const [acts, ctx] = await Promise.all([loadScoreRows(db, userId, [id]), loadThresholdContext(db, userId)]);
  const [r] = await scoreActivities(db, acts, ctx);
  if (!r) return null;
  await writeScores(db, [r]);
  await writeDailyLoad(db, userId, await computeDailyLoad(db, userId, through));
  return r;
}
