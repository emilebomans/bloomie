// Rolling threshold estimate from training data.
//
// Method (sources in docs/threshold-estimation.md):
//
// 1. Critical speed (CS). Take the best effort at each duration from 3 to
//    15 min across the last 16 weeks of outdoor runs, and fit the linear
//    distance-time model  D = D' + CS x t  (Smyth & Muniz-Pumares 2020, who
//    did this with 16 weeks of Strava data from >25,000 runners). Trial
//    durations follow Jones et al. (2019): shortest 2-3 min, longest 10-15 min.
//    The fit is trusted when SE(CS) < 5% of CS (Jones et al. 2019) and D' is
//    physiologically plausible. Training efforts are not always all-out, so a
//    small D' flags a window without hard running.
//
// 2. Threshold pace (MLSS / LT2). CS sits on average ~7% above the maximal
//    lactate steady state (Jones et al. 2019), so LT2 pace = CS / 1.07.
//    The Norwegian-method "threshold" (about 2-3.5 mmol/L) sits at or a little
//    below this.
//
// 3. LT1 / easy ceiling. The moderate-heavy boundary averages 82.3% of CS,
//    rising with fitness: x0.806 (CS <= 12 km/h), x0.832 (12-14), x0.842 (>14)
//    (meta-analysis of 26 running studies, Table 3).
//
// 4. Heart rates. A robust linear fit of HR on speed over steady 5-min
//    segments from the last 6 weeks (HR-speed relation, cf. Vesterinen et al.
//    2014) gives the HR at LT2 pace (LTHR) and at LT1 pace (easy cap). HR at a
//    fixed 12 km/h is kept as a fitness marker: it falls as you get fitter.
//
// 5. Cross-check. Garmin's VO2max converted with the Daniels-Gilbert running
//    economy equation, threshold at 88% of VO2max. Watch VO2max estimates
//    are known to be loose (Heiber et al. 2024, Lu et al. 2025), so this is
//    shown, never used as the main estimate.

import type { EffortProfile, SteadySegment } from "./efforts.ts";
import { addDays } from "./dates.ts";

export const CS_WINDOW_DAYS = 112; // 16 weeks
export const HR_WINDOW_DAYS = 42;
export const CS_FIT_DURATIONS = [180, 240, 300, 360, 480, 600, 720, 900] as const;
export const CP_ABOVE_MLSS = 1.07;
export const DANIELS_T_FRACTION = 0.88;
export const REF_SPEED_MPS = 12 / 3.6;

export type CsFit = { csMps: number; dPrimeM: number; seCsMps: number; r2: number; n: number };
export type LinearFit = { intercept: number; slope: number; r2: number; n: number; xMin: number; xMax: number; residualSd: number };

export type ProfileInput = { date: string; profile: EffortProfile };

export type ThresholdEstimate = {
  date: string;
  quality: "good" | "low" | "none";
  notes: string[];
  csMps: number | null;
  dPrimeM: number | null;
  csSePct: number | null;
  csR2: number | null;
  csPoints: number;
  lt2Mps: number | null;
  lt1Mps: number | null;
  lthr: number | null;
  lt1Hr: number | null;
  hrAtRefSpeed: number | null;
  hrFitR2: number | null;
  hrSegments: number;
  vo2max: number | null;
  vo2maxLt2Mps: number | null;
  /** Which run gave each best effort used in the CS fit. */
  efforts: { durationS: number; distanceM: number; date: string }[];
};

/** Least-squares fit of D = D' + CS t, with the standard error of CS. */
export function fitCriticalSpeed(points: { t: number; d: number }[]): CsFit | null {
  const n = points.length;
  if (n < 3) return null;
  const f = linearFit(points.map((p) => p.t), points.map((p) => p.d));
  if (!f) return null;
  const tMean = points.reduce((a, p) => a + p.t, 0) / n;
  const sxx = points.reduce((a, p) => a + (p.t - tMean) ** 2, 0);
  const sse = points.reduce((a, p) => a + (p.d - (f.intercept + f.slope * p.t)) ** 2, 0);
  const seCs = Math.sqrt(sse / (n - 2) / sxx);
  return { csMps: f.slope, dPrimeM: f.intercept, seCsMps: seCs, r2: f.r2, n };
}

export function linearFit(xs: number[], ys: number[]): LinearFit | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, x) => a + x, 0) / n;
  const my = ys.reduce((a, y) => a + y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const sse = syy - slope * sxy;
  return {
    intercept,
    slope,
    r2: syy === 0 ? 1 : 1 - sse / syy,
    n,
    xMin: Math.min(...xs),
    xMax: Math.max(...xs),
    residualSd: Math.sqrt(Math.max(sse, 0) / Math.max(n - 2, 1)),
  };
}

/**
 * HR on speed, refitted once without outliers. Outliers are judged against the
 * median absolute residual (robust scale, 1.4826 x MAD), so a single bad
 * reading, such as a wrist sensor locking onto cadence, cannot hide itself.
 */
export function hrSpeedFit(segments: SteadySegment[]): LinearFit | null {
  const first = linearFit(segments.map((s) => s.v), segments.map((s) => s.hr));
  if (!first) return null;
  const residuals = segments.map((s) => Math.abs(s.hr - (first.intercept + first.slope * s.v)));
  const scale = Math.max(1.4826 * median(residuals), 2); // at least 2 bpm
  const kept = segments.filter((_, i) => residuals[i] <= 3 * scale);
  return linearFit(kept.map((s) => s.v), kept.map((s) => s.hr)) ?? first;
}

/** LT1 as a fraction of CS, by CS band (km/h). */
export function lt1Fraction(csMps: number): number {
  const kmh = csMps * 3.6;
  if (kmh <= 12) return 0.806;
  if (kmh <= 14) return 0.832;
  return 0.842;
}

/** Speed (m/s) at a VO2 (ml/kg/min), from Daniels & Gilbert (1979): VO2 = -4.60 + 0.182258 v + 0.000104 v^2, v in m/min. */
export function speedAtVo2(vo2: number): number {
  const a = 0.000104;
  const b = 0.182258;
  const c = -4.6 - vo2;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a) / 60;
}

export function estimateThreshold(o: {
  date: string;
  /** Profiles of outdoor runs; only those inside each window are used. */
  runs: ProfileInput[];
  vo2max?: number | null;
}): ThresholdEstimate {
  const notes: string[] = [];
  const csFrom = addDays(o.date, -CS_WINDOW_DAYS + 1);
  const hrFrom = addDays(o.date, -HR_WINDOW_DAYS + 1);
  const csRuns = o.runs.filter((r) => r.date >= csFrom && r.date <= o.date);
  const hrRuns = o.runs.filter((r) => r.date >= hrFrom && r.date <= o.date);

  // 1. Critical speed from the best effort per duration in the window.
  const efforts: ThresholdEstimate["efforts"] = [];
  for (const t of CS_FIT_DURATIONS) {
    let best: { d: number; date: string } | null = null;
    for (const r of csRuns) {
      const e = r.profile.best[String(t)];
      if (e && (!best || e.d > best.d)) best = { d: e.d, date: r.date };
    }
    if (best) efforts.push({ durationS: t, distanceM: best.d, date: best.date });
  }
  const cs = fitCriticalSpeed(efforts.map((e) => ({ t: e.durationS, d: e.distanceM })));

  let quality: ThresholdEstimate["quality"] = "none";
  if (!cs) {
    notes.push(`Not enough runs with records in the last ${CS_WINDOW_DAYS} days for a critical speed fit.`);
  } else {
    const sePct = cs.seCsMps / cs.csMps;
    const distinctRuns = new Set(efforts.map((e) => e.date)).size;
    quality = "good";
    if (sePct > 0.05) {
      quality = "low";
      notes.push(`Critical speed is uncertain (SE ${(sePct * 100).toFixed(1)}% of CS, target under 5%).`);
    }
    if (cs.dPrimeM < 50) {
      quality = "low";
      notes.push("D' is very small: the window has no hard efforts, so CS is probably underestimated.");
    }
    if (cs.dPrimeM > 450) {
      quality = "low";
      notes.push("D' is implausibly large: short efforts dominate, so CS may be off.");
    }
    if (distinctRuns < 2) notes.push("All best efforts come from one run.");
  }

  const csMps = cs?.csMps ?? null;
  const lt2Mps = csMps !== null ? csMps / CP_ABOVE_MLSS : null;
  const lt1Mps = csMps !== null ? csMps * lt1Fraction(csMps) : null;

  // 2. Heart rates from the HR-speed relation.
  const segments = hrRuns.flatMap((r) => r.profile.segments);
  const hrFit = segments.length >= 8 ? hrSpeedFit(segments) : null;
  const hrUsable = hrFit !== null && hrFit.r2 >= 0.3 && hrFit.slope > 0;
  if (segments.length < 8) notes.push(`Only ${segments.length} steady segments in the last ${HR_WINDOW_DAYS} days; need 8 for heart rates.`);
  else if (!hrUsable) notes.push("Heart rate does not track pace well in recent runs (check the HR sensor).");
  const hrAt = (v: number | null) => (v !== null && hrUsable && hrFit ? Math.round(hrFit.intercept + hrFit.slope * v) : null);
  if (hrUsable && hrFit && lt2Mps !== null && lt2Mps > hrFit.xMax * 1.1) {
    notes.push("Threshold HR is extrapolated: recent steady running is much slower than threshold pace.");
  }

  const vo2max = o.vo2max ?? null;

  return {
    date: o.date,
    quality,
    notes,
    csMps: round3(csMps),
    dPrimeM: cs ? Math.round(cs.dPrimeM) : null,
    csSePct: cs ? Math.round((cs.seCsMps / cs.csMps) * 1000) / 10 : null,
    csR2: cs ? Math.round(cs.r2 * 10000) / 10000 : null,
    csPoints: efforts.length,
    lt2Mps: round3(lt2Mps),
    lt1Mps: round3(lt1Mps),
    lthr: hrAt(lt2Mps),
    lt1Hr: hrAt(lt1Mps),
    hrAtRefSpeed: hrAt(REF_SPEED_MPS),
    hrFitR2: hrFit ? Math.round(hrFit.r2 * 100) / 100 : null,
    hrSegments: segments.length,
    vo2max,
    vo2maxLt2Mps: vo2max ? round3(speedAtVo2(vo2max * DANIELS_T_FRACTION)) : null,
    efforts,
  };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function paceText(mps: number | null): string {
  if (!mps) return "-";
  const s = Math.round(1000 / mps);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}/km`;
}

function round3(x: number | null): number | null {
  return x === null ? null : Math.round(x * 1000) / 1000;
}

