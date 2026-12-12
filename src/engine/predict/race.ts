// Race-time predictions from two independent routes, shown side by side:
//  1. Critical speed (CS) and D' from your training (docs/threshold-estimation.md).
//     Up to 5 km: time = (distance − D′) / CS, the CS model itself.
//     Marathon: about 85% of CS, the average in 25,000 recreational marathoners
//     (Smyth & Muniz-Pumares, 2020; error about 8%).
//     In between, the share of CS falls in a straight line with log distance.
//  2. Your best recent effort at the nearest distance, scaled with Riegel's
//     exponent 1.06 (Riegel, 1981).
// The central prediction is the mean of the routes available; the range widens
// with distance.
import type { Effort } from "../shared/analytics.ts";
import { addDays } from "../metrics/dates.ts";
import { paceText } from "../metrics/threshold.ts";

export const MARATHON_M = 42195;
export const MARATHON_CS_SHARE = 0.85;
export const RIEGEL_K = 1.06;

export type CsInput = { date: string; csMps: number; dPrimeM: number; seCsPct: number | null };
export type Method = { key: "cs" | "riegel"; label: string; seconds: number; detail: string };
export type Prediction = { distanceM: number; seconds: number; low: number; high: number; methods: Method[] };

/** Time over a distance from CS and D′, with the share of CS falling past 5 km. */
export function csTime(d: number, cs: number, dPrime: number): number {
  const t5 = Math.max(5000 - dPrime, 1000) / cs;
  if (d <= 5000) return Math.max(d - dPrime, d * 0.5) / cs;
  const share5 = 5000 / t5 / cs;
  const x = Math.min(1, (Math.log(d) - Math.log(5000)) / (Math.log(MARATHON_M) - Math.log(5000)));
  const share = share5 + (MARATHON_CS_SHARE - share5) * x;
  const tM = MARATHON_M / (cs * (share5 + (MARATHON_CS_SHARE - share5)));
  return d <= MARATHON_M ? d / (cs * share) : riegel(tM, MARATHON_M, d);
}

export const riegel = (t1: number, d1: number, d2: number, k = RIEGEL_K) => t1 * (d2 / d1) ** k;

/** Best effort at 5 km or longer in the last `days`, nearest in distance to the target. */
export function bestEffortFor(d: number, efforts: Map<string, Effort[]>, today: string, days = 120): Effort | null {
  const from = addDays(today, -days);
  let best: Effort | null = null;
  let bestGap = Infinity;
  for (const [key, list] of efforts) {
    if (!key.startsWith("fastestSplit_")) continue;
    const metres = Number(key.split("_")[1]);
    if (metres < 5000) continue;
    const recent = list.filter((e) => e.date >= from && e.date <= today);
    if (!recent.length) continue;
    const fastest = recent.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    const gap = Math.abs(Math.log(metres / d));
    if (gap < bestGap) {
      best = { ...fastest, metres };
      bestGap = gap;
    }
  }
  return best;
}

export function predictRace(d: number, cs: CsInput | null, efforts: Map<string, Effort[]>, today: string): Prediction | null {
  const methods: Method[] = [];
  if (cs && cs.csMps > 0) {
    methods.push({ key: "cs", label: "Critical speed", seconds: csTime(d, cs.csMps, cs.dPrimeM), detail: `CS ${paceText(cs.csMps)}, D′ ${Math.round(cs.dPrimeM)} m, from training up to ${cs.date}` });
  }
  const e = bestEffortFor(d, efforts, today);
  if (e) methods.push({ key: "riegel", label: "Best recent effort", seconds: riegel(e.seconds, e.metres, d), detail: `${(e.metres / 1000).toFixed(e.metres % 1000 ? 1 : 0)} km in ${Math.floor(e.seconds / 60)}:${String(Math.round(e.seconds % 60)).padStart(2, "0")} on ${e.date}` });
  if (!methods.length) return null;
  const seconds = methods.reduce((a, m) => a + m.seconds, 0) / methods.length;
  const x = Math.max(0, Math.min(1, Math.log(Math.max(d, 5000) / 5000) / Math.log(MARATHON_M / 5000)));
  let pct = 0.03 + 0.05 * x + (cs?.seCsPct ? cs.seCsPct / 100 : 0);
  if (methods.length === 2) pct = Math.max(pct, Math.abs(methods[0].seconds - methods[1].seconds) / seconds / 2);
  return { distanceM: d, seconds, low: seconds * (1 - pct), high: seconds * (1 + pct), methods };
}

export const fmtRaceTime = (s: number) => {
  const r = Math.round(s);
  const h = Math.floor(r / 3600);
  const m = Math.floor((r % 3600) / 60);
  const sec = r % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};
