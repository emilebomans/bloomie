// Everything Bloomie works out about one endurance activity from its file,
// laps and plan, in one storable object.
import type { PlanZones, Workout } from "../plan/library.ts";
import type { Split } from "../shared/intensity.ts";
import { decoupling, type Decoupling } from "./decoupling.ts";
import { gradeAdjusted, type GapResult } from "./gap.ts";
import type { HrCheck } from "./hr-check.ts";
import { analyzeIntervals, type IntervalSummary, type LapIn } from "./intervals.ts";
import { clean, type Sample } from "./samples.ts";
import { DEFAULT_D_PRIME_M, DEFAULT_W_PRIME_J, wPrimeBalance, type WbalResult } from "./wbal.ts";
import { actualSplit, plannedReps, plannedSplit } from "./zones.ts";

/** Bump when the analysis changes, so stored results are recomputed. */
export const ANALYSIS_VERSION = 2; // 2: heart-rate check (Sprint 23)

export type AnalysisInput = {
  family: string; // run, bike, swim, strength, other (from sportFamily)
  samples: Sample[];
  laps: LapIn[];
  workout: Workout | null;
  zones: PlanZones;
  /** Critical speed (m/s) and D′ (m) from the latest threshold estimate. */
  cs?: { csMps: number; dPrimeM: number | null } | null;
  /** Bike FTP as a stand-in for CP, W. */
  ftpW?: number | null;
  hrCheck?: HrCheck | null;
};

export type ActivityAnalysis = {
  version: number;
  intervals: IntervalSummary | null;
  decoupling: Decoupling | null;
  gap: GapResult | null;
  wbal: WbalResult | null;
  /** Runs with a file, from version 2. */
  hrCheck?: HrCheck | null;
  split: { planned: Split | null; actual: Split | null };
};

export function analyzeActivity(x: AnalysisInput): ActivityAnalysis {
  const s = clean(x.samples);
  const run = x.family === "run";
  const hasPower = s.filter((r) => (r.powerW ?? 0) > 0).length > s.length * 0.5;
  const basis: "speed" | "power" = run || !hasPower ? "speed" : "power";
  const reps = x.workout ? plannedReps(x.workout, x.zones) : null;

  const intervals = run || x.family === "bike" || x.family === "row" ? analyzeIntervals({ samples: s, laps: x.laps, planned: reps, basis }) : null;
  const dec = run ? decoupling(s, "pace") : hasPower ? decoupling(s, "power") : null;
  const gap = run ? gradeAdjusted(s) : null;

  let wbal: WbalResult | null = null;
  if (run && x.cs?.csMps) wbal = wPrimeBalance(s, x.cs.csMps, x.cs.dPrimeM && x.cs.dPrimeM > 50 ? x.cs.dPrimeM : DEFAULT_D_PRIME_M, "speed");
  else if (basis === "power" && x.ftpW) wbal = wPrimeBalance(s, x.ftpW, DEFAULT_W_PRIME_J, "power");
  // A session that never went near the reserve doesn't need the chart.
  if (wbal && wbal.minFraction > 0.97) wbal = null;

  return {
    version: ANALYSIS_VERSION,
    intervals,
    decoupling: dec,
    gap,
    wbal,
    hrCheck: x.hrCheck ?? null,
    split: { planned: x.workout ? plannedSplit(x.workout, x.zones) : null, actual: actualSplit(s, x.zones.lthr, x.zones.lt1) },
  };
}
