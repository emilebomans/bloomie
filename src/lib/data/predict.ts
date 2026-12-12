import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { num } from "../../engine/shared/format.ts";
import { readinessFor } from "../../engine/metrics/readiness.ts";
import { loadEfforts } from "./peaks.ts";
import { loadSessions } from "./plan.ts";
import { loadExperiments } from "./insights.ts";
import { predictRace, type CsInput, type Prediction } from "../../engine/predict/race.ts";
import { loadForecast, raceDayVerdict, trend, type Trend } from "../../engine/predict/forecast.ts";
import { riskReport, type RiskReport } from "../../engine/predict/risk.ts";
import { calibrate, type Calibration } from "../../engine/predict/lactate.ts";
import { experimentResult, EXPERIMENT_METRICS, type ExperimentMetric } from "../../engine/insights/engine.ts";
import type { DailyLoad } from "../../engine/metrics/load.ts";
import type { Ctx } from "../../engine/insights/types.ts";

export const STANDARD = [
  { label: "5K", m: 5000 },
  { label: "10K", m: 10000 },
  { label: "Half marathon", m: 21097.5 },
  { label: "Marathon", m: 42195 },
];

export type EventLite = { id: number; name: string; date: string; priority: string; distance_m: number | null; goal_time_s: number | null };

export type Predictions = {
  cs: CsInput | null;
  standard: { label: string; p: Prediction | null }[];
  events: { e: EventLite; p: Prediction | null }[];
  forecast: { history: DailyLoad[]; ahead: DailyLoad[]; to: string; event: EventLite | null; verdict: ReturnType<typeof raceDayVerdict>; planned: boolean };
  hrv: { trend: Trend | null; band: [number, number] | null };
  rhr: { trend: Trend | null; baseline: number | null };
  risk: RiskReport;
  calibration: Calibration;
  worked: { metric: string; label: string; items: { title: string; verdict: string; d: number | null }[] }[];
};

/** Everything the Forecast view and the coach need. Reuses the Insights context for health and load. */
export async function loadPredictions(db: SupabaseClient, ctx: Ctx): Promise<Predictions> {
  const today = ctx.today;
  const [estRes, efforts, eventsRes, lacRes, experiments, logsRes] = await Promise.all([
    db.from("threshold_estimates").select("date, quality, cs_mps, d_prime_m, cs_se_pct").eq("quality", "good").lte("date", today).order("date", { ascending: false }).limit(1),
    loadEfforts(db),
    db.from("events").select("id, name, date, priority, distance_m, goal_time_s").gte("date", today).order("date"),
    db.from("lactate_readings").select("mmol, pace_s_per_km"),
    loadExperiments(db),
    db.from("workout_logs").select("feel, activities(local_date)").lte("feel", 2),
  ]);
  const est = estRes.data?.[0] as { date: string; cs_mps: number; d_prime_m: number; cs_se_pct: number | null } | undefined;
  const cs: CsInput | null = est && num(est.cs_mps) ? { date: est.date, csMps: num(est.cs_mps) as number, dPrimeM: num(est.d_prime_m) ?? 150, seCsPct: num(est.cs_se_pct) } : null;
  const events = ((eventsRes.data ?? []) as EventLite[]).map((e) => ({ ...e, distance_m: num(e.distance_m) }));

  // Fitness, fatigue and form ahead: to the A race, else the end of the plan, else 6 weeks.
  const aRace = events.find((e) => e.priority === "A") ?? events[0] ?? null;
  const sessionsTo = aRace?.date && aRace.date > addDays(today, 42) ? aRace.date : addDays(today, 42);
  const to = aRace && aRace.date <= addDays(today, 365) ? aRace.date : sessionsTo;
  const sessions = (await loadSessions(db, addDays(today, 1), to)).filter((s) => s.status !== "skipped");
  const planned: Record<string, number> = {};
  for (const s of sessions) planned[s.date] = (planned[s.date] ?? 0) + (s.planned_tss ?? 0);
  if (aRace && !planned[aRace.date] && aRace.distance_m) planned[aRace.date] = 80;
  const last = [...ctx.load].reverse().find((l) => l.date <= today);
  const ahead = last ? loadForecast(last, planned, to) : [];
  const history = ctx.load.filter((l) => l.date > addDays(today, -42)).map((l) => ({ ...l, ramp7: null }));

  const r = readinessFor(
    today,
    ctx.days.map((d) => ({ date: d.date, hrvMs: d.hrv, restingHr: d.rhr, sleepH: d.sleepH })),
  );

  const bad = new Set<string>(ctx.logs.filter((l) => l.illness || l.pain).map((l) => l.date));
  for (const w of (logsRes.data ?? []) as { activities: { local_date: string } | { local_date: string }[] | null }[]) {
    const a = Array.isArray(w.activities) ? w.activities[0] : w.activities;
    if (a?.local_date) bad.add(a.local_date);
  }

  // What worked: finished experiments, by metric.
  const done = experiments.filter((e) => e.status !== "running");
  const results = done.map((e) => ({ e, r: experimentResult(ctx.days, e, today) }));
  const worked = (Object.keys(EXPERIMENT_METRICS) as ExperimentMetric[])
    .map((m) => ({
      metric: m,
      label: EXPERIMENT_METRICS[m].label,
      items: results.flatMap(({ e, r: res }) => res.metrics.filter((x) => x.metric === m).map((x) => ({ title: e.title, verdict: x.verdict, d: x.d }))),
    }))
    .filter((x) => x.items.length);

  return {
    cs,
    standard: STANDARD.map((s) => ({ label: s.label, p: predictRace(s.m, cs, efforts, today) })),
    events: events.filter((e) => e.distance_m).map((e) => ({ e, p: predictRace(e.distance_m as number, cs, efforts, today) })),
    forecast: { history, ahead, to, event: aRace, verdict: aRace ? raceDayVerdict(ahead, aRace.date) : null, planned: sessions.length > 0 },
    hrv: { trend: trend(ctx.days.map((d) => ({ date: d.date, value: d.hrv })), today), band: r.hrv.bandLow !== null && r.hrv.bandHigh !== null ? [r.hrv.bandLow, r.hrv.bandHigh] : null },
    rhr: { trend: trend(ctx.days.map((d) => ({ date: d.date, value: d.rhr })), today), baseline: r.restingHr.baseline30 },
    risk: riskReport({ health: ctx.days.map((d) => ({ date: d.date, hrvMs: d.hrv, restingHr: d.rhr, sleepH: d.sleepH, stress: d.stress })), load: ctx.load.map((l) => ({ date: l.date, tss: l.tss, tsb: l.tsb })), badDays: bad, logs: ctx.logs }, today),
    calibration: calibrate(((lacRes.data ?? []) as { mmol: number; pace_s_per_km: number | null }[]).map((x) => ({ mmol: Number(x.mmol), paceSPerKm: num(x.pace_s_per_km) })), cs?.csMps ?? null),
    worked,
  };
}
