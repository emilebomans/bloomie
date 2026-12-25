// Threshold estimates for bike, swim and the run speed-at-VO2max marker.
// Each is a suggestion shown next to your setting, never applied by itself.
//
// Bike eFTP: critical power from your best 2 to 30 min powers. Work done
//   (power × time) against time is a straight line; its slope is CP, its
//   intercept W′ (Monod and Scherrer 1965; Jones et al. 2010). CP sits close
//   to FTP, so eFTP = CP. With too few durations, 95% of the best 20 min.
// Swim CSS: (400 − 200) ÷ (t400 − t200), from two best efforts (Wakayoshi 1992).
// Speed at VO2max: best average speed over 6 min, about how long vVO2max can
//   be held (Billat 1994).
// Bike and swim LTHR: when not set, the run LTHR minus a typical gap
//   (heart rate at threshold is lower on the bike, lower again swimming).

import { addDays } from "./dates.ts";

export type PowerCurve = { date: string; best: Record<number, number> };
export type FtpEstimate = {
  ftpW: number | null;
  wPrimeJ: number | null;
  method: "cp" | "p20" | "none";
  quality: "good" | "low" | "none";
  points: { t: number; w: number; date: string }[];
  note: string;
};

export const FTP_DURATIONS = [120, 300, 600, 1200, 1800];
export const BIKE_LTHR_GAP = 7;
export const SWIM_LTHR_GAP = 12;

export function estimateFtp(rides: PowerCurve[], today: string, windowDays = 90): FtpEstimate {
  const from = addDays(today, -windowDays);
  const points: { t: number; w: number; date: string }[] = [];
  for (const t of FTP_DURATIONS) {
    let best: { w: number; date: string } | null = null;
    for (const r of rides) {
      if (r.date < from || r.date > today) continue;
      const w = r.best[t];
      if (w && w > 0 && (!best || w > best.w)) best = { w, date: r.date };
    }
    if (best) points.push({ t, ...best });
  }
  if (points.length >= 3 && points.some((p) => p.t >= 600) && points.some((p) => p.t <= 300)) {
    const xs = points.map((p) => p.t);
    const ys = points.map((p) => p.w * p.t);
    const n = xs.length;
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    const sxy = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
    const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    const cp = sxy / sxx;
    const wPrime = my - cp * mx;
    if (cp > 0 && wPrime > 0) {
      const dates = new Set(points.map((p) => p.date));
      return {
        ftpW: Math.round(cp),
        wPrimeJ: Math.round(wPrime),
        method: "cp",
        quality: dates.size >= 2 && points.length >= 4 ? "good" : "low",
        points,
        note: dates.size < 2 ? "All from one ride, which may not have been all-out, so this is a floor rather than your FTP." : `From your best efforts on ${dates.size} rides in the last ${windowDays} days.`,
      };
    }
  }
  const p20 = points.find((p) => p.t === 1200);
  if (p20) return { ftpW: Math.round(p20.w * 0.95), wPrimeJ: null, method: "p20", quality: "low", points, note: "95% of your best 20 minutes; too few durations for a critical power fit." };
  return { ftpW: null, wPrimeJ: null, method: "none", quality: "none", points, note: `No ride with power in the last ${windowDays} days.` };
}

/** CSS in m/s from best 200 m and 400 m times in seconds. */
export function cssFromTimes(t200: number, t400: number): number | null {
  if (!(t200 > 0 && t400 > t200)) return null;
  return 200 / (t400 - t200);
}

/** Seconds per 100 m, the way swimmers say CSS. */
export const per100 = (mps: number) => 100 / mps;

export type RunBest = { date: string; best: Record<string, { d: number }> };

/** Best 6-minute average speed in the window, m/s. */
export function speedAtVo2max(runs: RunBest[], today: string, windowDays = 120): { mps: number | null; date: string | null } {
  const from = addDays(today, -windowDays);
  let out: { mps: number | null; date: string | null } = { mps: null, date: null };
  for (const r of runs) {
    if (r.date < from || r.date > today) continue;
    const d = r.best?.["360"]?.d;
    if (d && d > 0 && (!out.mps || d / 360 > out.mps)) out = { mps: d / 360, date: r.date };
  }
  return out;
}

export const defaultBikeLthr = (runLthr: number) => runLthr - BIKE_LTHR_GAP;
export const defaultSwimLthr = (runLthr: number) => runLthr - SWIM_LTHR_GAP;
