// Turns Garmin JSON into Bloomie rows.
//
// Garmin's personal API docs do not publish response schemas, so the field
// names below follow Garmin Connect's usual JSON and are read defensively.
// The full JSON is always kept in `raw`. After the first real sync, check a
// few rows (see README, "First sync check") and adjust the pickers here.

import { healthFromSleep, healthFromSummary, type HealthExt, type SleepExt } from "../../engine/metrics/health-ext.ts";

type Json = Record<string, unknown>;

export type ActivityRow = {
  garmin_id: number;
  start_time: string;
  local_date: string;
  name: string | null;
  sport: string;
  duration_s: number | null;
  moving_s: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_speed_mps: number | null;
  gap_speed_mps: number | null;
  elevation_gain_m: number | null;
  raw: Json;
};

export type HealthRow = Partial<HealthExt> & Partial<SleepExt> & {
  date: string;
  hrv_ms?: number | null;
  hrv_weekly_ms?: number | null;
  resting_hr?: number | null;
  sleep_h?: number | null;
  sleep_score?: number | null;
  stress_avg?: number | null;
  raw: Json;
};

/** Finds the list of records in a response: the array itself, or the first array property. */
export function records(json: unknown): Json[] {
  if (Array.isArray(json)) return json.filter(isObject);
  if (isObject(json)) {
    for (const v of Object.values(json)) {
      if (Array.isArray(v) && v.some(isObject)) return v.filter(isObject);
    }
  }
  return [];
}

export function mapActivity(a: Json): ActivityRow | null {
  const id = num(a.activityId);
  const startGmt = str(a.startTimeGMT) ?? str(a.startTimeGmt);
  const startLocal = str(a.startTimeLocal);
  if (!id || (!startGmt && !startLocal)) return null;
  const type = isObject(a.activityType) ? a.activityType : {};
  return {
    garmin_id: id,
    start_time: toIsoUtc(startGmt ?? (startLocal as string)),
    local_date: (startLocal ?? (startGmt as string)).slice(0, 10),
    name: str(a.activityName),
    sport: str(type.typeKey) ?? "other",
    duration_s: num(a.duration) ?? num(a.elapsedDuration),
    moving_s: num(a.movingDuration),
    distance_m: num(a.distance),
    avg_hr: num(a.averageHR) ?? num(a.averageHeartRate),
    max_hr: num(a.maxHR) ?? num(a.maxHeartRate),
    avg_speed_mps: num(a.averageSpeed),
    gap_speed_mps: num(a.avgGradeAdjustedSpeed),
    elevation_gain_m: num(a.elevationGain),
    raw: a,
  };
}

export function mapHrv(json: unknown): HealthRow[] {
  return records(json).flatMap((r) => {
    const date = str(r.calendarDate);
    if (!date) return [];
    return [{ date, hrv_ms: num(r.lastNightAvg), hrv_weekly_ms: num(r.weeklyAvg), raw: { hrv: r } }];
  });
}

export function mapSleep(json: unknown): HealthRow[] {
  return records(json).flatMap((r) => {
    const dto = isObject(r.dailySleepDTO) ? r.dailySleepDTO : r;
    const date = str(dto.calendarDate) ?? str(r.calendarDate);
    if (!date) return [];
    const seconds = num(dto.sleepTimeSeconds);
    const scores = isObject(dto.sleepScores) ? dto.sleepScores : {};
    const overall = isObject(scores.overall) ? scores.overall : {};
    return [{
      date,
      sleep_h: seconds === null ? null : Math.round((seconds / 3600) * 100) / 100,
      sleep_score: num(overall.value) ?? num(dto.sleepScore) ?? num(dto.overallSleepScore),
      ...healthFromSleep(r),
      raw: { sleep: r },
    }];
  });
}

export function mapDailySummaries(json: unknown): HealthRow[] {
  return records(json).flatMap((r) => {
    const date = str(r.calendarDate);
    if (!date) return [];
    return [{
      date,
      // Personal API nests these: heartRate.restingValue, stress.avgLevel.
      resting_hr: num(obj(r.heartRate).restingValue) ?? num(r.restingHeartRate) ?? num(r.restingHeartRateValue),
      stress_avg: num(obj(r.stress).avgLevel) ?? num(r.averageStressLevel),
      ...healthFromSummary(r),
      raw: { summary: r },
    }];
  });
}

/** Merges partial rows for the same date, keeping non-null values and all raw parts. */
export function mergeHealth(...lists: HealthRow[][]): HealthRow[] {
  const byDate = new Map<string, HealthRow>();
  for (const row of lists.flat()) {
    const prev = byDate.get(row.date);
    if (!prev) {
      byDate.set(row.date, { ...row });
      continue;
    }
    const merged: HealthRow = { ...prev, raw: { ...prev.raw, ...row.raw } };
    for (const [k, v] of Object.entries(row)) {
      if (k !== "raw" && k !== "date" && v !== null && v !== undefined) {
        (merged as Record<string, unknown>)[k] = v;
      }
    }
    byDate.set(row.date, merged);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Garmin often writes "2026-12-10 06:30:00" meaning UTC. */
export function toIsoUtc(s: string): string {
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(s)) return new Date(s).toISOString();
  return new Date(`${s.replace(" ", "T")}Z`).toISOString();
}

function isObject(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function obj(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}
