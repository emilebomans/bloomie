// Sprint 17: running, cycling and swim dynamics.
//
// Two sources. Garmin's activity summary (stored for every activity since
// 2020) gives averages: cadence, ground contact, vertical oscillation and
// ratio, stride, power, training effect, swim SWOLF. The .FIT file (stored
// since Aug 2025, more after the backfill) adds what averages hide: lap by
// lap form, how form drifts from the first third of a run to the last,
// ground-contact balance, pedal balance and temperature.

export type Drift = {
  /** Seconds in each third that were compared (moving only). */
  thirdS: number;
  first: ThirdStats;
  last: ThirdStats;
  /** Last third against first, in %. Positive GCT and negative cadence = tiring. */
  pct: { cadence: number | null; gct: number | null; vo: number | null; power: number | null; speed: number | null };
  /** Ground contact up 4% or more while pace held or slowed: a sign of fatigue. */
  fatigue: boolean;
};
export type ThirdStats = { speed: number | null; cadence: number | null; gct: number | null; vo: number | null; power: number | null; hr: number | null };

export type DynLap = { lap: number; durationS: number | null; speedMps: number | null; cadenceSpm: number | null; gctMs: number | null; voCm: number | null; strideM: number | null; vratioPct: number | null; powerW: number | null };

export type DynamicsRow = {
  source: "summary" | "fit";
  cadence_spm: number | null;
  gct_ms: number | null;
  gct_balance_pct: number | null;
  vo_cm: number | null;
  vratio_pct: number | null;
  stride_m: number | null;
  power_w: number | null;
  np_w: number | null;
  bike_cadence_rpm: number | null;
  lr_balance_pct: number | null;
  te_aerobic: number | null;
  te_anaerobic: number | null;
  te_label: string | null;
  resp_avg: number | null;
  temp_avg_c: number | null;
  swolf: number | null;
  strokes_per_len: number | null;
  pool_m: number | null;
  lengths: number | null;
  drift: Drift | null;
  laps: DynLap[] | null;
};

type J = Record<string, unknown>;
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v !== 0 ? v : null);
const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
const r2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

/** Averages from Garmin's activity summary (activities.raw). Mirrored by the SQL backfill in migration 0016. */
export function dynamicsFromSummary(raw: unknown): DynamicsRow {
  const a = (raw && typeof raw === "object" ? raw : {}) as J;
  const stride = n(a.avgStrideLength);
  const pool = n(a.poolLength);
  return {
    source: "summary",
    cadence_spm: r1(n(a.averageRunningCadenceInStepsPerMinute)),
    gct_ms: r1(n(a.avgGroundContactTime)),
    gct_balance_pct: null,
    vo_cm: r2(n(a.avgVerticalOscillation)),
    vratio_pct: r2(n(a.avgVerticalRatio)),
    stride_m: stride === null ? null : r2(stride / 100),
    power_w: r1(n(a.avgPower)),
    np_w: r1(n(a.normPower)),
    bike_cadence_rpm: r1(n(a.averageBikingCadenceInRevPerMinute)),
    lr_balance_pct: null,
    te_aerobic: r1(n(a.aerobicTrainingEffect)),
    te_anaerobic: r1(n(a.anaerobicTrainingEffect)),
    te_label: typeof a.trainingEffectLabel === "string" ? a.trainingEffectLabel : null,
    resp_avg: r1(n(a.avgRespirationRate)),
    temp_avg_c: null,
    swolf: r1(n(a.averageSwolf)),
    strokes_per_len: r1(n(a.avgStrokes)),
    // Stored in centimetres: 1400 is a 14 m pool.
    pool_m: pool === null ? null : r1(pool / 100),
    lengths: n(a.activeLengths),
    drift: null,
    laps: null,
  };
}

/** One second of the file, with the dynamics fields the watch recorded. */
export type DynRecord = {
  t: number;
  speedMps: number | null;
  hr: number | null;
  cadenceSpm?: number | null;
  bikeRpm?: number | null;
  gctMs?: number | null;
  gctBalance?: number | null;
  voMm?: number | null;
  vratio?: number | null;
  stepMm?: number | null;
  powerW?: number | null;
  /** Right leg's share of power, % (from FIT left_right_balance with the right flag). */
  rightPct?: number | null;
  tempC?: number | null;
};

const mean = (xs: (number | null | undefined)[]): number | null => {
  const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x) && x > 0);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
const meanAny = (xs: (number | null | undefined)[]): number | null => {
  const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
const pctChange = (a: number | null, b: number | null) => (a && b ? Math.round(((b - a) / a) * 1000) / 10 : null);

/** Minimum moving time for a drift reading: thirds of a short run say little. */
export const DRIFT_MIN_S = 30 * 60;
/** Running counts as moving from 1.5 m/s (11:07/km). */
export const RUN_MOVING_MPS = 1.5;

/** First third against last third of the moving time. Runs of 30 minutes or more only. */
export function driftFromRecords(recs: DynRecord[], minS = DRIFT_MIN_S): Drift | null {
  const moving = recs.filter((r) => (r.speedMps ?? 0) >= RUN_MOVING_MPS);
  if (moving.length < minS * 0.9) return null;
  const k = Math.floor(moving.length / 3);
  const stats = (xs: DynRecord[]): ThirdStats => ({
    speed: r2(mean(xs.map((x) => x.speedMps))),
    cadence: r1(mean(xs.map((x) => x.cadenceSpm))),
    gct: r1(mean(xs.map((x) => x.gctMs))),
    vo: r2(mean(xs.map((x) => (x.voMm ? x.voMm / 10 : null)))),
    power: r1(mean(xs.map((x) => x.powerW))),
    hr: r1(mean(xs.map((x) => x.hr))),
  });
  const first = stats(moving.slice(0, k));
  const last = stats(moving.slice(-k));
  const pct = {
    cadence: pctChange(first.cadence, last.cadence),
    gct: pctChange(first.gct, last.gct),
    vo: pctChange(first.vo, last.vo),
    power: pctChange(first.power, last.power),
    speed: pctChange(first.speed, last.speed),
  };
  return { thirdS: k, first, last, pct, fatigue: pct.gct !== null && pct.gct >= 4 && (pct.speed ?? 0) <= 1 };
}

/** What the file adds to the summary: balance, temperature, drift and laps. */
export function dynamicsFromFit(base: DynamicsRow, recs: DynRecord[], laps: DynLap[], swim?: { lengths: number; strokesPerLen: number | null } | null): DynamicsRow {
  const isRun = recs.some((r) => r.gctMs);
  return {
    ...base,
    source: "fit",
    cadence_spm: base.cadence_spm ?? r1(mean(recs.map((r) => r.cadenceSpm))),
    gct_ms: base.gct_ms ?? r1(mean(recs.map((r) => r.gctMs))),
    gct_balance_pct: r1(mean(recs.map((r) => r.gctBalance))),
    vo_cm: base.vo_cm ?? r2(mean(recs.map((r) => (r.voMm ? r.voMm / 10 : null)))),
    power_w: base.power_w ?? r1(mean(recs.map((r) => r.powerW))),
    bike_cadence_rpm: base.bike_cadence_rpm ?? r1(mean(recs.map((r) => r.bikeRpm))),
    lr_balance_pct: r1(mean(recs.map((r) => r.rightPct))),
    temp_avg_c: r1(meanAny(recs.map((r) => r.tempC))),
    lengths: base.lengths ?? swim?.lengths ?? null,
    strokes_per_len: base.strokes_per_len ?? r1(swim?.strokesPerLen ?? null),
    drift: isRun ? driftFromRecords(recs) : null,
    laps: laps.length && laps.some((l) => l.cadenceSpm || l.gctMs || l.powerW) ? laps : null,
  };
}

/** FIT left_right_balance: bit 0x80 says the value is the right leg's share. Without it the side is unknown. */
export function rightShare(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  if (!(v & 0x80)) return null;
  const pct = v & 0x7f;
  return pct > 0 && pct < 100 ? pct : null;
}

// ---------- trends ----------

export type FormPoint = { date: string; speedMps: number | null; cadence: number | null; gct: number | null; vo: number | null; vratio: number | null; stride: number | null; power: number | null; gctBalance: number | null };
export type FormMonth = {
  month: string;
  runs: number;
  cadence: number | null;
  gct: number | null;
  vo: number | null;
  vratio: number | null;
  stride: number | null;
  /** Cadence at 5:00/km from that month's cadence–speed line (5 runs or more). */
  cadenceAt5: number | null;
  /** Watts per m/s: the power it costs to run a given speed. Lower is more economical. */
  wattsPerMps: number | null;
};

export const PACE_5_MPS = 1000 / 300;

const median = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};

/** Least squares y = a + b·x; null under 5 points or no spread. */
export function fitLine(pts: { x: number; y: number }[]): { a: number; b: number } | null {
  if (pts.length < 5) return null;
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const sxx = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0);
  if (sxx < 1e-6) return null;
  const b = pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / sxx;
  return { a: my - b * mx, b };
}

/** Month by month medians of running form, for Metrics → Performance. */
export function formByMonth(points: FormPoint[]): FormMonth[] {
  const by = new Map<string, FormPoint[]>();
  for (const p of points) {
    if (!p.cadence && !p.gct) continue;
    const m = p.date.slice(0, 7);
    by.set(m, [...(by.get(m) ?? []), p]);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, ps]) => {
      const line = fitLine(ps.filter((p) => p.speedMps && p.cadence).map((p) => ({ x: p.speedMps as number, y: p.cadence as number })));
      const at5 = line ? line.a + line.b * PACE_5_MPS : null;
      // Only trust the line near the speeds actually run.
      const speeds = ps.map((p) => p.speedMps ?? 0).filter((s) => s > 0);
      const inRange = speeds.length && Math.min(...speeds) <= PACE_5_MPS + 0.4 && Math.max(...speeds) >= PACE_5_MPS - 0.4;
      return {
        month,
        runs: ps.length,
        cadence: r1(median(ps.map((p) => p.cadence))),
        gct: r1(median(ps.map((p) => p.gct))),
        vo: r2(median(ps.map((p) => p.vo))),
        vratio: r2(median(ps.map((p) => p.vratio))),
        stride: r2(median(ps.map((p) => p.stride))),
        cadenceAt5: inRange && at5 !== null ? r1(at5) : null,
        wattsPerMps: r1(median(ps.map((p) => (p.power && p.speedMps ? p.power / p.speedMps : null)))),
      };
    });
}

/** Ground-contact balance off 50/50 by more than 1.5 points, on average over the last 5 runs that have it. */
export function imbalance(points: FormPoint[]): { mean: number; runs: number; flag: boolean } | null {
  const xs = points.filter((p) => p.gctBalance !== null).slice(-5).map((p) => p.gctBalance as number);
  if (xs.length < 3) return null;
  const m = Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10;
  return { mean: m, runs: xs.length, flag: Math.abs(m - 50) > 1.5 };
}
