// Loads what one activity's analysis needs (file, laps, plan, zones, critical
// speed, FTP), runs the analysis engine and stores the result; reads and
// imports strength sets; builds the fact sheet and keeps the summary current.
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseFit, type FitDynamics, type FitRecord, type ParsedLap } from "../garmin/fit.ts";
import { hrCheck } from "../../engine/analysis/hr-check.ts";
import { analyzeActivity, ANALYSIS_VERSION, type ActivityAnalysis } from "../../engine/analysis/analyze.ts";
import { liftSummaries, normCategory, volumeLoad, type StrengthSet } from "../../engine/analysis/strength.ts";
import { buildFactSheet, templateSummary, type FactInput, type FactSheet, type Summary } from "../../engine/analysis/facts.ts";
import { matchPlan, COMPLIANCE_LABEL, type Match } from "../../engine/plan/compliance.ts";
import { sportFamily, sportLabel } from "../../engine/shared/sports.ts";
import { todayIso } from "../../engine/metrics/dates.ts";
import { TIME_ZONE } from "../env.ts";
import { latestZones, type ZoneRow } from "./zones.ts";
import { loadSessions, planZones, sessionWorkout, type SessionRow } from "./plan.ts";

export type FitData = { records: FitRecord[]; laps: ParsedLap[]; sets: StrengthSet[]; dyn?: FitDynamics };

export async function loadFit(db: SupabaseClient, fitPath: string | null): Promise<FitData | null> {
  if (!fitPath) return null;
  const { data, error } = await db.storage.from("fit-files").download(fitPath);
  if (error || !data) return null;
  try {
    return parseFit(new Uint8Array(await data.arrayBuffer()));
  } catch {
    return null;
  }
}

export type ActRow = {
  id: number;
  local_date: string;
  sport: string;
  name: string | null;
  duration_s: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_speed_mps: number | null;
  elevation_gain_m: number | null;
  tss: number | null;
  fit_path: string | null;
  power?: string | null;
};
export const ACT_COLS = "id, local_date, sport, name, duration_s, distance_m, avg_hr, max_hr, avg_speed_mps, elevation_gain_m, tss, fit_path, power:raw->>avgPower";

const n = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** The planned session this activity completed, if any. */
export async function plannedFor(db: SupabaseClient, a: { id: number; local_date: string }): Promise<{ s: SessionRow; match: Match } | null> {
  const [sessions, acts] = await Promise.all([
    loadSessions(db, a.local_date, a.local_date),
    db.from("activities").select("id, local_date, sport, duration_s, tss").eq("local_date", a.local_date),
  ]);
  if (!sessions.length) return null;
  const m = matchPlan(
    sessions.map((x) => ({ id: x.id, date: x.date, type: x.session_type, seconds: x.planned_duration_s, tss: x.planned_tss, status: x.status })),
    ((acts.data ?? []) as { id: number; local_date: string; sport: string; duration_s: number | null; tss: number | null }[]).map((x) => ({ id: x.id, date: x.local_date, sport: x.sport, seconds: n(x.duration_s), tss: n(x.tss) })),
    todayIso(TIME_ZONE),
  ).byAct.get(a.id);
  const s = m ? sessions.find((x) => x.id === m.planId) : undefined;
  return s && m ? { s, match: m } : null;
}

async function criticalSpeed(db: SupabaseClient): Promise<{ csMps: number; dPrimeM: number | null } | null> {
  const { data } = await db.from("threshold_estimates").select("cs_mps, d_prime_m").not("cs_mps", "is", null).order("date", { ascending: false }).limit(1);
  const r = data?.[0] as { cs_mps: number; d_prime_m: number | null } | undefined;
  return r && n(r.cs_mps) ? { csMps: Number(r.cs_mps), dPrimeM: n(r.d_prime_m) } : null;
}

async function bikeFtp(db: SupabaseClient): Promise<number | null> {
  const { data } = await db.from("sport_profiles").select("ftp_w").eq("sport", "bike").not("ftp_w", "is", null).order("valid_from", { ascending: false }).limit(1);
  return n((data?.[0] as { ftp_w: number } | undefined)?.ftp_w);
}

/** Runs the analysis and stores it. Cheap enough to run on every page view (the file is already loaded). */
export async function analysisFor(db: SupabaseClient, a: ActRow, fit: FitData | null, planned: { s: SessionRow } | null, zones?: ZoneRow | null, userId?: string): Promise<ActivityAnalysis | null> {
  const fam = sportFamily(a.sport);
  if (fam === "strength" || fam === "swim") return null;
  const laps = fit?.laps.length ? fit.laps : (((await db.from("laps").select("lap_index, start_time, duration_s, distance_m, avg_hr, max_hr, avg_speed_mps, intensity").eq("activity_id", a.id).order("lap_index")).data ?? []) as ParsedLap[]);
  if (!fit && !laps.length) return null;
  const z = planZones(zones === undefined ? await latestZones(db) : zones);
  const [cs, ftp] = await Promise.all([fam === "run" ? criticalSpeed(db) : null, fam === "bike" ? bikeFtp(db) : null]);
  const result = analyzeActivity({
    family: fam,
    samples: fit?.records ?? [],
    laps: laps.map((l) => ({ ...l, duration_s: n(l.duration_s), distance_m: n(l.distance_m), avg_hr: n(l.avg_hr), max_hr: n(l.max_hr), avg_speed_mps: n(l.avg_speed_mps) })),
    workout: planned ? sessionWorkout(planned.s) : null,
    zones: z,
    cs,
    ftpW: ftp,
    hrCheck: fam === "run" && fit?.dyn ? hrCheck(fit.dyn.records, fit.dyn.hrSensor, z.lt1) : null,
  });
  // Stored for the fact sheet and later sprints; a failed write doesn't break the page.
  await db.from("activity_analysis").upsert({ ...(userId ? { user_id: userId } : {}), activity_id: a.id, version: ANALYSIS_VERSION, plan_session_id: planned?.s.id ?? null, result, computed_at: new Date().toISOString() }, { onConflict: "activity_id" });
  return result;
}

type SetRow = { set_order: number; exercise: string; category: string | null; reps: number | null; kg: number | null; duration_s: number | null; kind: "active" | "rest"; source: "watch" | "you" };

export const toSet = (r: SetRow): StrengthSet => ({ order: r.set_order, exercise: r.exercise, category: r.category, reps: n(r.reps), kg: n(r.kg), seconds: n(r.duration_s), kind: r.kind });

/** Stored sets for a strength activity; the first time, the watch's sets are imported if it logged any reps. */
export async function strengthSetsFor(db: SupabaseClient, activityId: number, fit: FitData | null, userId?: string): Promise<{ sets: StrengthSet[]; source: "watch" | "you" | null }> {
  const { data } = await db.from("strength_sets").select("set_order, exercise, category, reps, kg, duration_s, kind, source").eq("activity_id", activityId).order("set_order");
  const rows = (data ?? []) as SetRow[];
  if (rows.length) return { sets: rows.map(toSet), source: rows.some((r) => r.source === "you") ? "you" : "watch" };
  const fromWatch = (fit?.sets ?? []).filter((s) => s.kind === "rest" || (s.reps ?? 0) > 0);
  // A watch that logged one long "set" with no weight (as yours mostly do) isn't worth importing.
  const useful = fromWatch.filter((s) => s.kind === "active").length >= 2;
  if (!useful) return { sets: [], source: null };
  await db.from("strength_sets").insert(fromWatch.map((s, i) => ({ ...(userId ? { user_id: userId } : {}), activity_id: activityId, set_order: i + 1, exercise: s.exercise, category: s.category, reps: s.reps, kg: s.kg, duration_s: s.seconds, kind: s.kind, source: "watch" })));
  return { sets: fromWatch.map((s, i) => ({ ...s, order: i + 1 })), source: "watch" };
}

/** Replaces an activity's sets with what you entered, and remembers new exercise names. */
export async function saveSets(db: SupabaseClient, activityId: number, sets: StrengthSet[]): Promise<void> {
  const del = await db.from("strength_sets").delete().eq("activity_id", activityId);
  if (del.error) throw new Error(`Could not save sets: ${del.error.message}`);
  if (sets.length) {
    const ins = await db.from("strength_sets").insert(sets.map((s, i) => ({ activity_id: activityId, set_order: i + 1, exercise: s.exercise, category: s.category, reps: s.reps, kg: s.kg, duration_s: s.seconds, kind: s.kind, source: "you" })));
    if (ins.error) throw new Error(`Could not save sets: ${ins.error.message}`);
  }
  const names = [...new Map(sets.filter((s) => s.kind === "active").map((s) => [s.exercise.toLowerCase(), s])).values()];
  if (names.length) {
    const { data } = await db.from("exercises").select("name");
    const known = new Set(((data ?? []) as { name: string }[]).map((x) => x.name.toLowerCase()));
    const fresh = names.filter((s) => !known.has(s.exercise.toLowerCase()));
    if (fresh.length) await db.from("exercises").insert(fresh.map((s) => ({ name: s.exercise, category: normCategory(s.category), custom: true })));
  }
}

/** Every strength session with its sets, oldest first. */
export async function strengthHistory(db: SupabaseClient): Promise<{ date: string; activityId: number; name: string | null; durationS: number | null; rpe: number | null; sets: StrengthSet[] }[]> {
  const [acts, sets, logs] = await Promise.all([
    db.from("activities").select("id, local_date, name, duration_s, sport").order("local_date"),
    db.from("strength_sets").select("activity_id, set_order, exercise, category, reps, kg, duration_s, kind, source").order("set_order"),
    db.from("workout_logs").select("activity_id, rpe"),
  ]);
  const by = new Map<number, StrengthSet[]>();
  for (const r of (sets.data ?? []) as (SetRow & { activity_id: number })[]) by.set(r.activity_id, [...(by.get(r.activity_id) ?? []), toSet(r)]);
  const rpe = new Map(((logs.data ?? []) as { activity_id: number; rpe: number | null }[]).map((l) => [l.activity_id, l.rpe]));
  return ((acts.data ?? []) as { id: number; local_date: string; name: string | null; duration_s: number | null; sport: string }[])
    .filter((a) => sportFamily(a.sport) === "strength")
    .map((a) => ({ date: a.local_date, activityId: a.id, name: a.name, durationS: n(a.duration_s), rpe: rpe.get(a.id) ?? null, sets: by.get(a.id) ?? [] }));
}

/** The most recent earlier activity of the same sport and similar length. */
async function similarBefore(db: SupabaseClient, a: ActRow) {
  const d = n(a.duration_s);
  let q = db.from("activities").select("local_date, duration_s, avg_speed_mps, avg_hr").eq("sport", a.sport).lt("local_date", a.local_date).order("local_date", { ascending: false }).limit(1);
  if (d) q = q.gte("duration_s", d * 0.75).lte("duration_s", d * 1.25);
  const r = (await q).data?.[0] as { local_date: string; duration_s: number | null; avg_speed_mps: number | null; avg_hr: number | null } | undefined;
  return r ? { date: r.local_date, durationS: n(r.duration_s), avgSpeedMps: n(r.avg_speed_mps), avgHr: n(r.avg_hr) } : null;
}

export async function factsFor(
  db: SupabaseClient,
  a: ActRow,
  x: { analysis: ActivityAnalysis | null; sets: StrengthSet[] | null; planned: { s: SessionRow; match: Match } | null; medals?: string[] },
): Promise<{ input: FactInput; sheet: FactSheet }> {
  const fam = sportFamily(a.sport);
  const [log, similar] = await Promise.all([db.from("workout_logs").select("feel, rpe").eq("activity_id", a.id).maybeSingle(), similarBefore(db, a)]);
  const input: FactInput = {
    activity: {
      date: a.local_date,
      sportLabel: sportLabel(a.sport),
      family: fam,
      name: a.name,
      durationS: n(a.duration_s),
      distanceM: n(a.distance_m),
      avgSpeedMps: n(a.avg_speed_mps),
      avgHr: n(a.avg_hr),
      maxHr: n(a.max_hr),
      tss: n(a.tss),
      climbM: n(a.elevation_gain_m),
      avgPowerW: n(a.power),
    },
    planned: x.planned ? { title: x.planned.s.title ?? x.planned.s.session_type, durationS: x.planned.s.planned_duration_s, tss: x.planned.s.planned_tss, compliance: COMPLIANCE_LABEL[x.planned.match.compliance] } : null,
    intervals: x.analysis?.intervals ?? null,
    decoupling: x.analysis?.decoupling ?? null,
    gap: x.analysis?.gap ?? null,
    wbal: x.analysis?.wbal ?? null,
    split: x.analysis?.split.actual ?? null,
    log: (log.data as { feel: number | null; rpe: number | null } | null) ?? null,
    strength: fam === "strength" ? { lifts: liftSummaries(x.sets ?? []), volumeKg: volumeLoad(x.sets ?? []) } : null,
    similar,
    medals: x.medals,
  };
  return { input, sheet: buildFactSheet(input) };
}

export type StoredSummary = Summary & { model: string; fact_hash: string; created_at?: string };

/** The stored summary, replaced by a fresh template one when the facts have changed. */
export async function summaryFor(db: SupabaseClient, activityId: number, input: FactInput, sheet: FactSheet, userId?: string): Promise<StoredSummary> {
  const { data } = await db.from("activity_summaries").select("title, summary, note, model, fact_hash, created_at").eq("activity_id", activityId).maybeSingle();
  const cur = data as (StoredSummary & { note: string | null }) | null;
  if (cur && cur.fact_hash === sheet.hash) return { ...cur, note: cur.note ?? "" };
  const t = templateSummary(input);
  const row = { ...(userId ? { user_id: userId } : {}), activity_id: activityId, ...t, model: "template", fact_hash: sheet.hash, rejected: null, created_at: new Date().toISOString() };
  await db.from("activity_summaries").upsert(row, { onConflict: "activity_id" });
  return row;
}

/** Everything about one activity in one go, for the sync, the summary writer and the backfill. */
export async function prepareActivity(db: SupabaseClient, id: number, userId?: string) {
  const { data } = await db.from("activities").select(ACT_COLS).eq("id", id).maybeSingle();
  const a = data as ActRow | null;
  if (!a) return null;
  const fit = await loadFit(db, a.fit_path);
  const planned = await plannedFor(db, a);
  const fam = sportFamily(a.sport);
  const analysis = await analysisFor(db, a, fit, planned, undefined, userId);
  const sets = fam === "strength" ? (await strengthSetsFor(db, a.id, fit, userId)).sets : null;
  const facts = await factsFor(db, a, { analysis, sets, planned });
  return { a, fit, planned, analysis, sets, ...facts };
}
