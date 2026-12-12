// Heat-adjusted pace targets. Pace targets slow on warm, humid days; heart
// rate caps never move, so HR stays the real limit.
//
// The slowdown uses the runners' temperature + dew point rule of thumb (both
// in °F, added; e.g. Mark Hadley's table, widely used by coaches): up to 100
// no change, then about 0.5% per 10 points to 120, rising to 8–10% near 180.
// It's an approximation; the research (Ely et al. 2007, Med Sci Sports Exerc
// 39:487) shows the same shape for marathon times as temperature rises.

import type { PlanZones } from "./library.ts";

const cToF = (c: number) => (c * 9) / 5 + 32;

/** Points of (temp °F + dew point °F) → slowdown %, interpolated between. */
const TABLE: [number, number][] = [
  [100, 0],
  [110, 0.25],
  [120, 0.75],
  [130, 1.5],
  [140, 2.5],
  [150, 3.75],
  [160, 5.25],
  [170, 7],
  [180, 9],
];

export type Heat = { tempC: number; dewC: number; sum: number; slowdownPct: number; tooHot: boolean; note: string | null };

export function heatSlowdown(tempC: number, dewC: number): Heat {
  const sum = Math.round(cToF(tempC) + cToF(dewC));
  let pct = 0;
  if (sum > TABLE[0][0]) {
    pct = TABLE[TABLE.length - 1][1];
    for (let i = 1; i < TABLE.length; i++) {
      const [x1, y1] = TABLE[i];
      const [x0, y0] = TABLE[i - 1];
      if (sum <= x1) {
        pct = y0 + ((sum - x0) / (x1 - x0)) * (y1 - y0);
        break;
      }
    }
  }
  pct = Math.round(pct * 10) / 10;
  const tooHot = sum > 180;
  const note =
    pct < 0.5
      ? null
      : `${Math.round(tempC)} °C with a dew point of ${Math.round(dewC)} °C: pace targets ${pct.toFixed(1)}% slower. Keep to the heart-rate caps; they don't change.${tooHot ? " Too hot for hard running: move quality indoors or to a cooler hour." : ""}`;
  return { tempC, dewC, sum, slowdownPct: pct, tooHot, note };
}

/** Zones for a hot day: threshold pace slower by the slowdown; HR targets untouched. */
export function heatZones(z: PlanZones, slowdownPct: number): PlanZones {
  if (!slowdownPct) return z;
  return { ...z, thresholdPace: z.thresholdPace * (1 + slowdownPct / 100) };
}
