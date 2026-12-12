// Forecasts: fitness, fatigue and form to race day from the planned sessions,
// and where HRV and resting HR are heading.
import { addDays, daysBetween } from "../metrics/dates.ts";
import { loadSeries, type DailyLoad } from "../metrics/load.ts";
import { linearFit } from "../metrics/threshold.ts";

export type LoadPoint = { date: string; ctl: number; atl: number; tsb: number };

/**
 * Fitness, fatigue and form from the day after `last` to `to`, if the planned
 * TSS is done as planned. Days without a session count as rest.
 */
export function loadForecast(last: LoadPoint, plannedTss: Record<string, number>, to: string): DailyLoad[] {
  if (to <= last.date) return [];
  return loadSeries(plannedTss, addDays(last.date, 1), to, { ctl: last.ctl, atl: last.atl });
}

/**
 * Race-day form. TrainingPeaks' rule of thumb for an A race is form (TSB)
 * between +5 and +25 with fitness close to its peak; this is a convention
 * among coaches, not a research finding.
 */
export function raceDayVerdict(f: DailyLoad[], raceDate: string): { tsb: number; ctl: number; peakCtl: number; verdict: "fresh" | "too_fresh" | "tired" } | null {
  const day = f.find((x) => x.date === raceDate);
  if (!day) return null;
  const peakCtl = Math.max(...f.map((x) => x.ctl));
  const tsb = day.tsb;
  const verdict = tsb < 5 ? "tired" : tsb > 25 ? "too_fresh" : "fresh";
  return { tsb, ctl: day.ctl, peakCtl, verdict };
}

export type Trend = {
  /** Change per week of the 7-day mean. */
  perWeek: number;
  now: number;
  projected: { date: string; value: number; low: number; high: number }[];
  r2: number;
};

/**
 * Straight-line trend of the 7-day mean over the last 28 days, projected
 * `ahead` days, with an 80% band (± 1.28 residual SD, widened with distance).
 */
export function trend(values: { date: string; value: number | null }[], today: string, ahead = 14): Trend | null {
  const pts: { x: number; y: number }[] = [];
  for (let i = 27; i >= 0; i--) {
    const d = addDays(today, -i);
    const win = values.filter((v) => v.date > addDays(d, -7) && v.date <= d && v.value !== null).map((v) => v.value as number);
    if (win.length >= 4) pts.push({ x: -i, y: win.reduce((a, b) => a + b, 0) / win.length });
  }
  if (pts.length < 14) return null;
  const fit = linearFit(
    pts.map((p) => p.x),
    pts.map((p) => p.y),
  );
  if (!fit) return null;
  const now = fit.intercept;
  const projected = [];
  for (let k = 1; k <= ahead; k++) {
    const value = fit.intercept + fit.slope * k;
    const spread = 1.28 * fit.residualSd * Math.sqrt(1 + k / 14);
    projected.push({ date: addDays(today, k), value, low: value - spread, high: value + spread });
  }
  return { perWeek: fit.slope * 7, now, projected, r2: fit.r2 };
}

/** Days until a projected trend leaves a band, if it does within the projection. */
export function daysUntilOutside(t: Trend, low: number, high: number, today: string): number | null {
  const hit = t.projected.find((p) => p.value < low || p.value > high);
  return hit ? daysBetween(today, hit.date) : null;
}
