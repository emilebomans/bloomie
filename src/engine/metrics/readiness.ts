// Morning readiness from Garmin health data. These flags feed the coach rules
// (sprint 3). Thresholds are starting values from the spec, tuned after the
// first month of data.

import { addDays } from "./dates.ts";

export type HealthDay = {
  date: string;
  hrvMs: number | null;
  restingHr: number | null;
  sleepH: number | null;
};

export const READINESS_DEFAULTS = {
  hrvBandSd: 1, // normal band = 60-day mean +/- this many SDs
  hrvMinDays: 14, // fewer nights than this: no verdict
  rhrElevatedBpm: 5,
  shortSleepH: 6,
};

export type ReadinessFlag = "hrv_low" | "rhr_elevated" | "short_sleep";

export type Readiness = {
  date: string;
  hrv: {
    value: number | null;
    mean7: number | null;
    mean60: number | null;
    bandLow: number | null;
    bandHigh: number | null;
    status: "below" | "normal" | "above" | "unknown";
  };
  restingHr: { value: number | null; baseline30: number | null; delta: number | null };
  sleepH: number | null;
  flags: ReadinessFlag[];
};

export function readinessFor(date: string, history: HealthDay[], cfg = READINESS_DEFAULTS): Readiness {
  const byDate = new Map(history.map((h) => [h.date, h]));
  const today = byDate.get(date);

  // Baselines use the days BEFORE today, so a bad night does not pull its own baseline down.
  const window = (days: number) => {
    const rows: HealthDay[] = [];
    for (let i = 1; i <= days; i++) {
      const row = byDate.get(addDays(date, -i));
      if (row) rows.push(row);
    }
    return rows;
  };

  const hrv60 = values(window(60), "hrvMs");
  const hrv7 = values([...(today ? [today] : []), ...window(6)], "hrvMs");
  const mean60 = mean(hrv60);
  const sd60 = sd(hrv60);
  const enough = hrv60.length >= cfg.hrvMinDays && mean60 !== null && sd60 !== null;
  const bandLow = enough ? (mean60 as number) - cfg.hrvBandSd * (sd60 as number) : null;
  const bandHigh = enough ? (mean60 as number) + cfg.hrvBandSd * (sd60 as number) : null;
  const hrvValue = today?.hrvMs ?? null;

  let status: Readiness["hrv"]["status"] = "unknown";
  if (hrvValue !== null && bandLow !== null && bandHigh !== null) {
    status = hrvValue < bandLow ? "below" : hrvValue > bandHigh ? "above" : "normal";
  }

  const rhrBaseline = mean(values(window(30), "restingHr"));
  const rhrValue = today?.restingHr ?? null;
  const rhrDelta = rhrValue !== null && rhrBaseline !== null ? rhrValue - rhrBaseline : null;
  const sleepH = today?.sleepH ?? null;

  const flags: ReadinessFlag[] = [];
  if (status === "below") flags.push("hrv_low");
  if (rhrDelta !== null && rhrDelta > cfg.rhrElevatedBpm) flags.push("rhr_elevated");
  if (sleepH !== null && sleepH < cfg.shortSleepH) flags.push("short_sleep");

  return {
    date,
    hrv: { value: hrvValue, mean7: round1(mean(hrv7)), mean60: round1(mean60), bandLow: round1(bandLow), bandHigh: round1(bandHigh), status },
    restingHr: { value: rhrValue, baseline30: round1(rhrBaseline), delta: round1(rhrDelta) },
    sleepH,
    flags,
  };
}

function values(rows: HealthDay[], key: "hrvMs" | "restingHr"): number[] {
  return rows.map((r) => r[key]).filter((v): v is number => v !== null && Number.isFinite(v));
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function sd(xs: number[]): number | null {
  const m = mean(xs);
  if (m === null || xs.length < 2) return null;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

function round1(x: number | null): number | null {
  return x === null ? null : Math.round(x * 10) / 10 || 0;
}
