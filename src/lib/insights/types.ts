// Shapes shared by the insight checks, the engine and the page.
import type { SourceKey } from "./sources.ts";

export type Area = "sleep" | "recovery" | "intensity" | "load" | "consistency" | "strength" | "aerobic" | "stress" | "risk" | "inputs";

export const AREAS: { key: Area; label: string }[] = [
  { key: "risk", label: "Injury and illness risk" },
  { key: "recovery", label: "Recovery" },
  { key: "sleep", label: "Sleep" },
  { key: "load", label: "Load" },
  { key: "intensity", label: "Intensity distribution" },
  { key: "consistency", label: "Consistency" },
  { key: "strength", label: "Strength and mobility" },
  { key: "aerobic", label: "Aerobic fitness" },
  { key: "stress", label: "Stress and life load" },
  { key: "inputs", label: "Inputs" },
];
export const areaLabel = (a: Area) => AREAS.find((x) => x.key === a)?.label ?? a;

// ---------- Inputs ----------

export type Day = {
  date: string;
  hrv: number | null;
  rhr: number | null;
  sleepH: number | null;
  stress: number | null;
  /** Garmin's local sleep start and end, as epoch ms on the local wall clock. */
  sleepStart: number | null;
  sleepEnd: number | null;
};
export type Act = { id: number; date: string; sport: string; durationS: number; distanceM: number; tss: number; avgHr: number | null };
export type Lap = { activityId: number; durationS: number; avgHr: number | null };
export type LoadDay = { date: string; tss: number; ctl: number; atl: number; tsb: number };
export type ThresholdEst = { date: string; quality: string; lt2Mps: number | null; hrAt12: number | null; vo2max: number | null };
export type LogDay = {
  date: string;
  workLoad: number | null;
  soreness: number | null;
  fatigue: number | null;
  stress: number | null;
  illness: boolean;
  pain: boolean;
};

export type Ctx = {
  today: string;
  days: Day[];
  acts: Act[];
  laps: Lap[];
  load: LoadDay[];
  thresholds: ThresholdEst[];
  logs: LogDay[];
  zones: { lthr: number; lt1: number };
  /** Today's chance of a bad day from the personal model, once it has learned (Sprint 7). */
  personalRisk?: { prob: number; base: number; top: string } | null;
};

// ---------- Outputs ----------

export type Fmt = "h" | "min" | "int" | "dec1" | "dec2" | "pct" | "clock" | "pace";

/** A number a card is judged on, computed whether or not there is a gap, so outcomes can be checked later. */
export type Measure = {
  key: string; // same as the insight key
  label: string;
  value: number | null;
  fmt: Fmt;
  better: "higher" | "lower";
  /** Smallest change that counts as real movement. */
  minChange: number;
};

export type Chart = {
  labels: string[];
  values: (number | null)[];
  fmt: Fmt;
  /** Target line. */
  ref?: { value: number; label: string };
  /** Normal band, shaded. */
  band?: [number, number];
  kind: "line" | "bars";
};

export type Constraint = { key: string; label: string; action: string };

export type Severity = 1 | 2 | 3;

export type Insight = {
  key: string;
  area: Area;
  severity: Severity;
  title: string;
  finding: string;
  target: string;
  why: string;
  sources: SourceKey[];
  action: string;
  constraints: Constraint[];
  chart?: Chart;
};

export type AreaStatus = { area: Area; status: "gap" | "ok" | "nodata"; note: string };

export type CheckOutput = { areas: AreaStatus[]; insights: Insight[]; measures: Measure[] };
