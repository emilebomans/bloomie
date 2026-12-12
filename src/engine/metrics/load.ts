// Training load, TrainingPeaks style.
//
// Session load (TSS): one hour at threshold = 100. For each segment,
//   TSS = hours x IF^2 x 100
// where IF (intensity factor) is speed / threshold speed for runs (rTSS),
// or heart-rate reserve / threshold heart-rate reserve otherwise (hrTSS).
// Lap-level averages are used, which slightly understates interval sessions;
// moving to second-by-second records is a later refinement.
//
// Fitness (CTL) and fatigue (ATL) are exponentially weighted averages of
// daily TSS with 42- and 7-day constants. Form (TSB) is yesterday's CTL
// minus yesterday's ATL, as TrainingPeaks shows it.

import { addDays } from "./dates.ts";

export type Thresholds = {
  /** Lactate threshold (LT2) heart rate, bpm. */
  lthr: number;
  restingHr: number;
  /** LT2 running speed in m/s, null if unknown. */
  thresholdSpeedMps: number | null;
};

export type Segment = {
  durationS: number;
  distanceM: number | null;
  avgHr: number | null;
};

export type SessionInput = {
  sport: string;
  durationS: number;
  distanceM: number | null;
  avgHr: number | null;
  /** Grade-adjusted average speed from Garmin, m/s, if present. */
  gradeAdjustedSpeedMps?: number | null;
  laps?: Segment[];
};

export type TssMethod = "rTSS" | "hrTSS" | "none";

const MAX_IF = 1.6; // guards against GPS glitches and HR spikes

export function isRun(sport: string): boolean {
  return sport.toLowerCase().includes("running");
}

export function hrIntensity(avgHr: number, t: Thresholds): number {
  const reserve = t.lthr - t.restingHr;
  if (reserve <= 0) return 0;
  return clamp((avgHr - t.restingHr) / reserve, 0, MAX_IF);
}

export function speedIntensity(speedMps: number, t: Thresholds): number {
  if (!t.thresholdSpeedMps || t.thresholdSpeedMps <= 0) return 0;
  return clamp(speedMps / t.thresholdSpeedMps, 0, MAX_IF);
}

export function tssFromIntensity(durationS: number, intensity: number): number {
  return (durationS / 3600) * intensity * intensity * 100;
}

export function sessionTss(s: SessionInput, t: Thresholds): { tss: number; method: TssMethod } {
  const laps = (s.laps ?? []).filter((l) => l.durationS > 0);

  if (isRun(s.sport) && t.thresholdSpeedMps) {
    // Prefer Garmin's grade-adjusted speed for the whole run when available,
    // because hills distort lap speeds.
    if (s.gradeAdjustedSpeedMps && s.durationS > 0) {
      return { tss: round1(tssFromIntensity(s.durationS, speedIntensity(s.gradeAdjustedSpeedMps, t))), method: "rTSS" };
    }
    const withDistance = laps.filter((l) => l.distanceM !== null && l.distanceM > 0);
    if (withDistance.length > 0) {
      const tss = withDistance.reduce(
        (sum, l) => sum + tssFromIntensity(l.durationS, speedIntensity((l.distanceM as number) / l.durationS, t)),
        0,
      );
      return { tss: round1(tss), method: "rTSS" };
    }
    if (s.distanceM && s.durationS > 0) {
      return { tss: round1(tssFromIntensity(s.durationS, speedIntensity(s.distanceM / s.durationS, t))), method: "rTSS" };
    }
  }

  const withHr = laps.filter((l) => l.avgHr !== null && l.avgHr > 0);
  if (withHr.length > 0) {
    const tss = withHr.reduce((sum, l) => sum + tssFromIntensity(l.durationS, hrIntensity(l.avgHr as number, t)), 0);
    return { tss: round1(tss), method: "hrTSS" };
  }
  if (s.avgHr && s.durationS > 0) {
    return { tss: round1(tssFromIntensity(s.durationS, hrIntensity(s.avgHr, t))), method: "hrTSS" };
  }
  return { tss: 0, method: "none" };
}

export type DailyLoad = {
  date: string;
  tss: number;
  ctl: number;
  atl: number;
  tsb: number;
  /** CTL change over the last 7 days, null until 7 days of history exist. */
  ramp7: number | null;
};

export const CTL_DAYS = 42;
export const ATL_DAYS = 7;

/**
 * Builds one row per calendar day from `from` to `to`, inclusive.
 * Days without training count as 0 TSS.
 */
export function loadSeries(
  dailyTss: Record<string, number>,
  from: string,
  to: string,
  seed: { ctl: number; atl: number } = { ctl: 0, atl: 0 },
): DailyLoad[] {
  const out: DailyLoad[] = [];
  let ctl = seed.ctl;
  let atl = seed.atl;
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const tss = dailyTss[date] ?? 0;
    const tsb = ctl - atl;
    ctl = ctl + (tss - ctl) / CTL_DAYS;
    atl = atl + (tss - atl) / ATL_DAYS;
    const weekAgo = out.length >= 7 ? out[out.length - 7].ctl : null;
    out.push({
      date,
      tss: round1(tss),
      ctl: round1(ctl),
      atl: round1(atl),
      tsb: round1(tsb),
      ramp7: weekAgo === null ? null : round1(ctl - weekAgo),
    });
  }
  return out;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function round1(x: number): number {
  return Math.round(x * 10) / 10 || 0; // "|| 0" turns -0 into 0
}

/** A zones row as stored: the thresholds valid from one date on. */
export type ZoneHistoryRow = { valid_from: string; lthr: number | string; resting_hr: number | string; threshold_pace_s_per_km: number | string | null };

/** The thresholds valid on a date: the latest zones row from on or before it (or the first, for older dates). */
export function thresholdsOn(zones: ZoneHistoryRow[], date: string): Thresholds {
  const sorted = [...zones].sort((a, b) => (a.valid_from < b.valid_from ? -1 : 1));
  const z = [...sorted].reverse().find((r) => r.valid_from <= date) ?? sorted[0];
  const pace = z.threshold_pace_s_per_km === null ? null : Number(z.threshold_pace_s_per_km);
  return { lthr: Number(z.lthr), restingHr: Number(z.resting_hr), thresholdSpeedMps: pace ? 1000 / pace : null };
}
