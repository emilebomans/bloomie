// Session load for every sport. One function per method, and a priority list
// per sport family that picks the first method the activity has data for.
// Running keeps exactly the Sprint 1 scoring (sessionTss in metrics/load.ts).
//
//   rTSS   running: hours × (speed ÷ threshold speed)² × 100
//   TSS    power: hours × IF² × 100, IF = normalized power ÷ FTP
//   sTSS   swimming: hours × (speed ÷ CSS)³ × 100 (TrainingPeaks' swim score)
//   hrTSS  any sport: heart-rate reserve against that sport's LTHR
//   sRPE   any sport: minutes × RPE ÷ 6, so 60 min at RPE 7 = 70 (Foster's session RPE, scaled)

import { hrIntensity, sessionTss, tssFromIntensity, type SessionInput, type Thresholds } from "../metrics/load.ts";
import { sportFamily, type SportFamily } from "../shared/sports.ts";

export type LoadMethod = "rTSS" | "TSS" | "sTSS" | "hrTSS" | "sRPE" | "none";
export const LOAD_METHODS: LoadMethod[] = ["rTSS", "TSS", "sTSS", "hrTSS", "sRPE"];
export const METHOD_LABEL: Record<LoadMethod, string> = {
  rTSS: "rTSS (pace)",
  TSS: "TSS (power)",
  sTSS: "sTSS (swim pace)",
  hrTSS: "hrTSS (heart rate)",
  sRPE: "sRPE (effort × time)",
  none: "No load",
};

/** Which method to try first, per family. */
export const PRIORITY: Record<SportFamily, LoadMethod[]> = {
  run: ["rTSS", "hrTSS", "sRPE"],
  bike: ["TSS", "hrTSS", "sRPE"],
  swim: ["sTSS", "hrTSS", "sRPE"],
  strength: ["sRPE", "hrTSS"],
  row: ["TSS", "hrTSS", "sRPE"],
  other: ["hrTSS", "sRPE"],
};

/** Fitness and fatigue weight per family. Strength tires you as much as anything but builds less aerobic fitness. */
export const WEIGHTS: Record<SportFamily, { fitness: number; fatigue: number }> = {
  run: { fitness: 1, fatigue: 1 },
  bike: { fitness: 1, fatigue: 1 },
  swim: { fitness: 1, fatigue: 1 },
  strength: { fitness: 0.3, fatigue: 1 },
  row: { fitness: 1, fatigue: 1 },
  other: { fitness: 1, fatigue: 1 },
};

/** Thresholds for one day, for every family. Bike and swim fall back to defaults derived from running. */
export type SportThresholds = {
  run: Thresholds;
  bike: { lthr: number; restingHr: number; ftpW: number | null };
  swim: { lthr: number; restingHr: number; cssMps: number | null };
};

export type ScoreInput = SessionInput & {
  /** Moving time for swims (pool rest excluded), seconds. */
  movingS?: number | null;
  normalizedPowerW?: number | null;
  rpe?: number | null;
};

export type Score = { tss: number; method: LoadMethod; intensity: number | null };

const MAX_IF = 1.6;
const round1 = (x: number) => Math.round(x * 10) / 10;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function powerTss(durationS: number, npW: number, ftpW: number): Score {
  const intensity = clamp(npW / ftpW, 0, MAX_IF);
  return { tss: round1(tssFromIntensity(durationS, intensity)), method: "TSS", intensity: round2(intensity) };
}

export function swimTss(movingS: number, distanceM: number, cssMps: number): Score {
  const intensity = clamp(distanceM / movingS / cssMps, 0, MAX_IF);
  return { tss: round1((movingS / 3600) * intensity ** 3 * 100), method: "sTSS", intensity: round2(intensity) };
}

export function srpe(durationS: number, rpe: number): Score {
  return { tss: round1(((durationS / 60) * clamp(rpe, 1, 10)) / 6), method: "sRPE", intensity: null };
}

export function hrTss(s: ScoreInput, t: { lthr: number; restingHr: number }): Score | null {
  const th: Thresholds = { lthr: t.lthr, restingHr: t.restingHr, thresholdSpeedMps: null };
  const laps = (s.laps ?? []).filter((l) => l.durationS > 0 && l.avgHr !== null && l.avgHr > 0);
  if (laps.length) {
    const tss = laps.reduce((sum, l) => sum + tssFromIntensity(l.durationS, hrIntensity(l.avgHr as number, th)), 0);
    const secs = laps.reduce((a, l) => a + l.durationS, 0);
    return { tss: round1(tss), method: "hrTSS", intensity: secs ? round2(Math.sqrt((tss / 100) * (3600 / secs))) : null };
  }
  if (s.avgHr && s.avgHr > 0 && s.durationS > 0) {
    const i = hrIntensity(s.avgHr, th);
    return { tss: round1(tssFromIntensity(s.durationS, i)), method: "hrTSS", intensity: round2(i) };
  }
  return null;
}

function tryMethod(m: LoadMethod, fam: SportFamily, s: ScoreInput, t: SportThresholds): Score | null {
  switch (m) {
    case "rTSS": {
      if (fam !== "run") return null;
      const r = sessionTss(s, t.run);
      if (r.method !== "rTSS") return null;
      const i = s.durationS > 0 ? Math.sqrt((r.tss / 100) * (3600 / s.durationS)) : null;
      return { tss: r.tss, method: "rTSS", intensity: i === null ? null : round2(i) };
    }
    case "TSS": {
      const ftp = fam === "bike" ? t.bike.ftpW : null;
      if (!ftp || !s.normalizedPowerW || s.normalizedPowerW <= 0 || s.durationS <= 0) return null;
      return powerTss(s.durationS, s.normalizedPowerW, ftp);
    }
    case "sTSS": {
      const moving = s.movingS ?? s.durationS;
      if (fam !== "swim" || !t.swim.cssMps || !s.distanceM || s.distanceM <= 0 || !moving || moving <= 0) return null;
      return swimTss(moving, s.distanceM, t.swim.cssMps);
    }
    case "hrTSS": {
      const th = fam === "bike" ? t.bike : fam === "swim" ? t.swim : t.run;
      // Running keeps its Sprint 1 hrTSS exactly, through sessionTss.
      if (fam === "run") {
        const r = sessionTss({ ...s, gradeAdjustedSpeedMps: null }, { ...t.run, thresholdSpeedMps: null });
        return r.method === "hrTSS" ? { tss: r.tss, method: "hrTSS", intensity: hrTss(s, th)?.intensity ?? null } : null;
      }
      return hrTss(s, th);
    }
    case "sRPE":
      return s.rpe && s.rpe > 0 && s.durationS > 0 ? srpe(s.durationS, s.rpe) : null;
    default:
      return null;
  }
}

/**
 * The load for one activity. `override` forces a method when the activity
 * has the data for it; otherwise the family's priority list decides.
 */
export function scoreSession(s: ScoreInput, t: SportThresholds, override?: LoadMethod | null): Score {
  const fam = sportFamily(s.sport);
  if (override && override !== "none") {
    const forced = tryMethod(override, fam, s, t);
    if (forced) return forced;
  }
  if (override === "none") return { tss: 0, method: "none", intensity: null };
  for (const m of PRIORITY[fam]) {
    const r = tryMethod(m, fam, s, t);
    if (r) return r;
  }
  return { tss: 0, method: "none", intensity: null };
}

/** Which methods this activity has data for, for the override menu. */
export function availableMethods(s: ScoreInput, t: SportThresholds): LoadMethod[] {
  const fam = sportFamily(s.sport);
  return LOAD_METHODS.filter((m) => tryMethod(m, fam, s, t) !== null);
}

function round2(x: number) {
  return Math.round(x * 100) / 100;
}
