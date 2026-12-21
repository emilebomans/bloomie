// Sprint 17: the rest of Garmin's daily data, as columns. Everything here was
// already in the daily summary and sleep JSON Bloomie stores each day; this
// pulls it out so it can be charted, fed to readiness and (Sprint 18) to
// nutrition. The SQL backfill in migration 0016 mirrors these paths.

export type HealthExt = {
  steps: number | null;
  floors: number | null;
  active_kcal: number | null;
  resting_kcal: number | null;
  total_kcal: number | null;
  im_moderate: number | null;
  im_vigorous: number | null;
  bb_charged: number | null;
  bb_drained: number | null;
  bb_max: number | null;
  bb_min: number | null;
  resp_avg: number | null;
  spo2_avg: number | null;
  hr_min: number | null;
  hr_max: number | null;
};

export type SleepExt = {
  deep_s: number | null;
  light_s: number | null;
  rem_s: number | null;
  awake_s: number | null;
  nap_s: number | null;
  resp_sleep: number | null;
  resp_sleep_low: number | null;
  sleep_stress: number | null;
};

type J = Record<string, unknown>;
const o = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const i = (v: unknown): number | null => {
  const x = n(v);
  return x === null ? null : Math.round(x);
};

/** From one day's summary (usersummary-service/v2/dailysummaries record). */
export function healthFromSummary(s: unknown): HealthExt {
  const r = o(s);
  const mv = o(r.movement);
  const cal = o(r.calories);
  const im = o(r.intensityMinutes);
  const bb = o(r.bodyBattery);
  const hr = o(r.heartRate);
  return {
    steps: i(o(mv.steps).value),
    floors: i(o(mv.floorsAscended).value),
    active_kcal: i(cal.burnedActive),
    resting_kcal: i(cal.burnedResting),
    total_kcal: i(cal.burnedTotal),
    im_moderate: i(im.moderate),
    im_vigorous: i(im.vigorous),
    bb_charged: i(bb.chargedValue),
    bb_drained: i(bb.drainedValue),
    bb_max: i(bb.maxValue),
    bb_min: i(bb.minValue),
    resp_avg: n(o(r.respiration).avgValue),
    spo2_avg: n(o(r.pulseOx).avgValue),
    hr_min: i(hr.minValue),
    hr_max: i(hr.maxValue),
  };
}

/** From one night's sleep record (flat, or nested under dailySleepDTO in older answers). */
export function healthFromSleep(s: unknown): SleepExt {
  const top = o(s);
  const d = Object.keys(o(top.dailySleepDTO)).length ? o(top.dailySleepDTO) : top;
  return {
    deep_s: i(d.deepSleepSeconds),
    light_s: i(d.lightSleepSeconds),
    rem_s: i(d.remSleepSeconds),
    awake_s: i(d.awakeSleepSeconds),
    nap_s: i(d.napTimeSeconds),
    resp_sleep: n(d.averageRespirationValue),
    resp_sleep_low: n(d.lowestRespirationValue),
    sleep_stress: n(d.avgSleepStress),
  };
}

/** Intensity minutes the way WHO and Garmin count them: vigorous minutes count double. */
export const intensityMinutes = (h: Pick<HealthExt, "im_moderate" | "im_vigorous">) =>
  h.im_moderate === null && h.im_vigorous === null ? null : (h.im_moderate ?? 0) + 2 * (h.im_vigorous ?? 0);

/** Breathing rate in sleep against your own normal (30-night median before the night). Rises often come before a cold. */
export function sleepRespDelta(rows: { date: string; resp_sleep: number | null }[], date: string): { value: number | null; baseline: number | null; delta: number | null } {
  const tonight = rows.find((r) => r.date === date)?.resp_sleep ?? null;
  const prior = rows.filter((r) => r.date < date && r.resp_sleep !== null).slice(-30).map((r) => r.resp_sleep as number);
  if (prior.length < 10) return { value: tonight, baseline: null, delta: null };
  const s = [...prior].sort((a, b) => a - b);
  const m = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return { value: tonight, baseline: Math.round(m * 10) / 10, delta: tonight === null ? null : Math.round((tonight - m) * 10) / 10 };
}
