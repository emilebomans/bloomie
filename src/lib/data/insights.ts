import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { num } from "../../engine/shared/format.ts";
import { sportFamily } from "../../engine/shared/sports.ts";
import { hrBands, latestZones } from "./zones.ts";
import type { Ctx } from "../../engine/insights/types.ts";
import { riskReport } from "../../engine/predict/risk.ts";
import type { ExperimentRow, ResponseRow } from "../../engine/insights/engine.ts";

/** Days of history loaded: the longest lookback (90 days) on top of the oldest "as of" date (90 days back). */
export const HISTORY_DAYS = 200;

export async function loadInsightContext(db: SupabaseClient, today: string): Promise<Ctx> {
  const from = addDays(today, -HISTORY_DAYS);
  const [health, acts, load, thr, logs, zones] = await Promise.all([
    db
      .from("daily_health")
      .select("date, hrv_ms, resting_hr, sleep_h, stress_avg, sleep_start:raw->sleep->>sleepStartTimestampLocal, sleep_end:raw->sleep->>sleepEndTimestampLocal")
      .gte("date", from)
      .lte("date", today)
      .order("date"),
    db.from("activities").select("id, local_date, sport, duration_s, distance_m, tss, avg_hr").gte("local_date", from).lte("local_date", today).order("start_time"),
    db.from("daily_load").select("date, tss, ctl, atl, tsb").gte("date", from).lte("date", today).order("date"),
    db.from("threshold_estimates").select("date, quality, lt2_mps, hr_at_12kmh, vo2max").gte("date", addDays(from, -30)).lte("date", today).order("date"),
    db.from("daily_log").select("date, work_load, soreness, fatigue, stress, illness, pain").gte("date", from).lte("date", today).order("date"),
    latestZones(db),
  ]);
  for (const r of [health, acts, load, thr, logs]) if (r.error) throw new Error(`Insights: ${r.error.message}`);

  const activities = (acts.data ?? []).map((a) => ({
    id: Number(a.id),
    date: String(a.local_date),
    sport: String(a.sport),
    durationS: num(a.duration_s) ?? 0,
    distanceM: num(a.distance_m) ?? 0,
    tss: num(a.tss) ?? 0,
    avgHr: num(a.avg_hr),
  }));

  // Laps only for runs in the window the intensity check reads (28 days, plus room for "as of" runs).
  const runIds = activities.filter((a) => sportFamily(a.sport) === "run" && a.date >= addDays(today, -130)).map((a) => a.id);
  const laps: Ctx["laps"] = [];
  for (let i = 0; i < runIds.length; i += 200) {
    const { data, error } = await db.from("laps").select("activity_id, duration_s, avg_hr").in("activity_id", runIds.slice(i, i + 200));
    if (error) throw new Error(`Insights laps: ${error.message}`);
    for (const l of data ?? []) laps.push({ activityId: Number(l.activity_id), durationS: num(l.duration_s) ?? 0, avgHr: num(l.avg_hr) });
  }

  const ctx: Ctx = {
    today,
    days: (health.data ?? []).map((h) => ({
      date: String(h.date),
      hrv: num(h.hrv_ms),
      rhr: num(h.resting_hr),
      sleepH: num(h.sleep_h),
      stress: num(h.stress_avg),
      sleepStart: num(h.sleep_start),
      sleepEnd: num(h.sleep_end),
    })),
    acts: activities,
    laps,
    load: (load.data ?? []).map((l) => ({ date: String(l.date), tss: num(l.tss) ?? 0, ctl: num(l.ctl) ?? 0, atl: num(l.atl) ?? 0, tsb: num(l.tsb) ?? 0 })),
    thresholds: (thr.data ?? []).map((t) => ({ date: String(t.date), quality: String(t.quality), lt2Mps: num(t.lt2_mps), hrAt12: num(t.hr_at_12kmh), vo2max: num(t.vo2max) })),
    logs: (logs.data ?? []).map((l) => ({
      date: String(l.date),
      workLoad: num(l.work_load),
      soreness: num(l.soreness),
      fatigue: num(l.fatigue),
      stress: num(l.stress),
      illness: !!l.illness,
      pain: !!l.pain,
    })),
    zones: hrBands(zones),
  };
  ctx.personalRisk = await personalRisk(db, ctx);
  return ctx;
}

/** Today's chance of a bad day from the personal model, or null while it is still learning. */
async function personalRisk(db: SupabaseClient, ctx: Ctx): Promise<Ctx["personalRisk"]> {
  const { data } = await db.from("workout_logs").select("feel, activities(local_date)").lte("feel", 2);
  const bad = new Set<string>(ctx.logs.filter((l) => l.illness || l.pain).map((l) => l.date));
  for (const w of (data ?? []) as { activities: { local_date: string } | { local_date: string }[] | null }[]) {
    const a = Array.isArray(w.activities) ? w.activities[0] : w.activities;
    if (a?.local_date) bad.add(a.local_date);
  }
  const r = riskReport(
    {
      health: ctx.days.map((d) => ({ date: d.date, hrvMs: d.hrv, restingHr: d.rhr, sleepH: d.sleepH, stress: d.stress })),
      load: ctx.load.map((l) => ({ date: l.date, tss: l.tss, tsb: l.tsb })),
      logs: ctx.logs,
      badDays: bad,
    },
    ctx.today,
  );
  if (r.status !== "ready" || r.today === null) return null;
  return { prob: r.today, base: r.model.baseRate, top: r.signals[0].label.toLowerCase() };
}

export async function loadResponses(db: SupabaseClient): Promise<ResponseRow[]> {
  const { data, error } = await db
    .from("insight_responses")
    .select("id, insight_key, response, constraints, note, severity, metric_value, responded_on, created_at")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(`Insight responses: ${error.message}`);
  return (data ?? []).map((r) => ({ ...r, metric_value: num(r.metric_value), constraints: r.constraints ?? [] })) as ResponseRow[];
}

export async function loadExperiments(db: SupabaseClient): Promise<ExperimentRow[]> {
  const { data, error } = await db.from("experiments").select("id, template, title, intervention, start_date, end_date, metrics, status, notes").order("start_date", { ascending: false }).limit(50);
  if (error) throw new Error(`Experiments: ${error.message}`);
  return (data ?? []) as ExperimentRow[];
}
