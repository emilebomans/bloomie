// Threshold calibration from your own lactate readings. Lactate rises roughly
// exponentially with speed, so ln(mmol) is fitted as a straight line on speed.
// LT1 and LT2 are read off at the classic fixed concentrations, 2 and 4 mmol
// (Heck et al., 1985). Comparing LT2 with your critical speed gives your own
// CS-to-LT2 ratio, in place of the 1.07 default from the literature.
import { linearFit } from "../metrics/threshold.ts";

export const DEFAULT_CS_LT2 = 1.07;
export const MIN_READINGS = 5;

export type Reading = { mmol: number; paceSPerKm: number | null };
export type Calibration =
  | { status: "learning"; readings: number; speeds: number; need: string }
  | { status: "ready"; lt1Mps: number; lt2Mps: number; r2: number; n: number; csLt2: number | null; fit: { a: number; b: number } };

export function calibrate(readings: Reading[], csMps: number | null): Calibration {
  const pts = readings.filter((r) => r.paceSPerKm && r.paceSPerKm > 120 && r.paceSPerKm < 900 && r.mmol > 0).map((r) => ({ v: 1000 / (r.paceSPerKm as number), l: r.mmol }));
  const speeds = new Set(pts.map((p) => Math.round(p.v * 10))).size;
  const lo = pts.some((p) => p.l < 2.5);
  const hi = pts.some((p) => p.l > 3.5);
  if (pts.length < MIN_READINGS || speeds < 3 || !lo || !hi) {
    return { status: "learning", readings: pts.length, speeds, need: `${MIN_READINGS} readings with pace, at 3 or more speeds, some under 2.5 and some over 3.5 mmol` };
  }
  const fit = linearFit(
    pts.map((p) => p.v),
    pts.map((p) => Math.log(p.l)),
  );
  if (!fit || fit.slope <= 0) return { status: "learning", readings: pts.length, speeds, need: "readings where lactate rises with speed" };
  const at = (mmol: number) => (Math.log(mmol) - fit.intercept) / fit.slope;
  const lt2 = at(4);
  return { status: "ready", lt1Mps: at(2), lt2Mps: lt2, r2: fit.r2, n: pts.length, csLt2: csMps ? csMps / lt2 : null, fit: { a: fit.intercept, b: fit.slope } };
}
