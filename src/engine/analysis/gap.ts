// Grade-adjusted pace: what your pace on hills would have been on the flat,
// from the energy cost of running on a slope.
//
// Minetti et al. 2002, J Appl Physiol 93:1039–46, measured the cost of running
// at gradients from −45% to +45% and fitted
//   C(i) = 155.4 i⁵ − 30.4 i⁴ − 43.3 i³ + 46.3 i² + 19.5 i + 3.6   (J/kg/m)
// with i the gradient as a fraction. A metre at gradient i "counts as"
// C(i)/C(0) flat metres. Real runners gain a little less on steep descents than
// the curve says, so gradients are clamped to ±30%.
import { clean, rolling, type Sample } from "./samples.ts";

export function minettiCost(i: number): number {
  return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6;
}

/** How many flat metres one metre at gradient `i` is worth. */
export const flatFactor = (i: number) => minettiCost(Math.max(-0.3, Math.min(0.3, i))) / minettiCost(0);

/** Gradient per sample, from smoothed altitude over about `span` metres either side. */
export function gradients(samples: Sample[], span = 25): (number | null)[] {
  const s = clean(samples);
  const alt = rolling(s, s.map((r) => r.altitudeM), 10);
  return s.map((r, i) => {
    if (r.distanceM === null || alt[i] === null) return null;
    let a = i;
    while (a > 0 && s[a - 1].distanceM !== null && r.distanceM - s[a - 1].distanceM! <= span) a--;
    let b = i;
    while (b < s.length - 1 && s[b + 1].distanceM !== null && s[b + 1].distanceM! - r.distanceM <= span) b++;
    const dd = s[b].distanceM! - s[a].distanceM!;
    if (dd < 10 || alt[a] === null || alt[b] === null) return null;
    return (alt[b]! - alt[a]!) / dd;
  });
}

export type GapResult = { gapSpeedMps: number; avgSpeedMps: number; climbM: number; flatEquivalentM: number };

/** Grade-adjusted average speed over the moving part of a run. */
export function gradeAdjusted(samples: Sample[]): GapResult | null {
  const s = clean(samples);
  const g = gradients(s);
  let moving = 0;
  let dist = 0;
  let flat = 0;
  let climb = 0;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1];
    const b = s[i];
    if (a.distanceM === null || b.distanceM === null) continue;
    const dt = b.t - a.t;
    const dd = b.distanceM - a.distanceM;
    if (dt <= 0 || dt > 10 || dd <= 0 || dd / dt < 1.2) continue; // stopped or walking
    moving += dt;
    dist += dd;
    const gi = g[i] ?? 0;
    flat += dd * flatFactor(gi);
    if (gi > 0) climb += dd * gi;
  }
  if (moving < 120 || dist < 300) return null;
  return { gapSpeedMps: flat / moving, avgSpeedMps: dist / moving, climbM: climb, flatEquivalentM: flat };
}
