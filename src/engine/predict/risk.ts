// A personal risk model: which of your own morning signals came before bad
// days (sickness or pain logged, or a workout you rated weak or very weak)
// in the next 2 days. L2-regularised logistic regression on standardised
// features, refitted on every page load. Until there are enough bad days to
// learn from, Bloomie keeps the fixed thresholds of the risk check.
import { addDays } from "../metrics/dates.ts";
import { readinessFor, type HealthDay } from "../metrics/readiness.ts";

export const MIN_DAYS = 60;
export const MIN_EVENTS = 8;
export const HORIZON_DAYS = 2;

export const FEATURES = [
  { key: "hrvZ", label: "HRV against your normal (SDs)" },
  { key: "rhrDelta", label: "Resting HR above baseline" },
  { key: "sleepH", label: "Sleep" },
  { key: "acwr", label: "Load ratio (7 days over 28)" },
  { key: "tsb", label: "Form (TSB)" },
  { key: "stress", label: "Garmin stress" },
  { key: "fatigue", label: "Fatigue you logged (1–5)" },
  { key: "soreness", label: "Soreness you logged (1–5)" },
] as const;
export type FeatureKey = (typeof FEATURES)[number]["key"];
export type Row = { date: string; x: Record<FeatureKey, number>; y: 0 | 1 };

export type RiskInputs = {
  health: (HealthDay & { stress: number | null })[];
  load: { date: string; tss: number; tsb: number }[];
  badDays: Set<string>; // days with sickness, pain or a weak workout
  /** Morning check-ins. A day without one counts as 2 (fresh, not sore). */
  logs?: { date: string; fatigue: number | null; soreness: number | null }[];
};

/** Feature rows for every day with complete data, labelled by whether a bad day follows within 2 days. */
export function buildRows(inp: RiskInputs, from: string, to: string, labelled = true): Row[] {
  const loadBy = new Map(inp.load.map((l) => [l.date, l]));
  const stressBy = new Map(inp.health.map((h) => [h.date, h.stress]));
  const logBy = new Map((inp.logs ?? []).map((l) => [l.date, l]));
  const rows: Row[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const r = readinessFor(d, inp.health);
    const l = loadBy.get(d);
    if (r.hrv.value === null || r.hrv.mean60 === null || r.hrv.bandLow === null || r.restingHr.delta === null || r.sleepH === null || !l) continue;
    const sd = (r.hrv.mean60 - r.hrv.bandLow) || 1;
    let a7 = 0;
    let a28 = 0;
    for (let i = 0; i < 28; i++) {
      const t = loadBy.get(addDays(d, -i))?.tss ?? 0;
      a28 += t;
      if (i < 7) a7 += t;
    }
    const acwr = a28 > 0 ? a7 / 7 / (a28 / 28) : 1;
    const y = labelled ? ([1, 2].some((k) => inp.badDays.has(addDays(d, k))) ? 1 : 0) : 0;
    rows.push({ date: d, x: { hrvZ: (r.hrv.value - r.hrv.mean60) / sd, rhrDelta: r.restingHr.delta, sleepH: r.sleepH, acwr, tsb: l.tsb, stress: stressBy.get(d) ?? 35, fatigue: logBy.get(d)?.fatigue ?? 2, soreness: logBy.get(d)?.soreness ?? 2 }, y });
  }
  return rows;
}

export type Model = {
  means: Record<FeatureKey, number>;
  sds: Record<FeatureKey, number>;
  weights: Record<FeatureKey, number>;
  bias: number;
  baseRate: number;
  auc: number;
  n: number;
  events: number;
};

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function fitLogistic(rows: Row[], l2 = 1, iters = 1500, lr = 0.2): Model {
  const keys = FEATURES.map((f) => f.key);
  const means = Object.fromEntries(keys.map((k) => [k, rows.reduce((a, r) => a + r.x[k], 0) / rows.length])) as Record<FeatureKey, number>;
  const sds = Object.fromEntries(keys.map((k) => [k, Math.sqrt(rows.reduce((a, r) => a + (r.x[k] - means[k]) ** 2, 0) / rows.length) || 1])) as Record<FeatureKey, number>;
  const X = rows.map((r) => keys.map((k) => (r.x[k] - means[k]) / sds[k]));
  const y = rows.map((r) => r.y);
  const w = keys.map(() => 0);
  const base = y.reduce((a: number, b) => a + b, 0) / y.length;
  let b = Math.log(Math.max(base, 1e-3) / Math.max(1 - base, 1e-3));
  const n = rows.length;
  for (let it = 0; it < iters; it++) {
    const gw = w.map(() => 0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      const p = sigmoid(b + X[i].reduce((a, x, j) => a + x * w[j], 0));
      const e = p - y[i];
      gb += e;
      for (let j = 0; j < w.length; j++) gw[j] += e * X[i][j];
    }
    for (let j = 0; j < w.length; j++) w[j] -= lr * (gw[j] / n + (l2 / n) * w[j]);
    b -= lr * (gb / n);
  }
  const model: Model = { means, sds, weights: Object.fromEntries(keys.map((k, j) => [k, w[j]])) as Record<FeatureKey, number>, bias: b, baseRate: base, auc: 0, n, events: y.filter((v) => v).length };
  model.auc = auc(rows.map((r) => predict(model, r.x)), y);
  return model;
}

export function predict(m: Model, x: Record<FeatureKey, number>): number {
  let z = m.bias;
  for (const f of FEATURES) z += m.weights[f.key] * ((x[f.key] - m.means[f.key]) / m.sds[f.key]);
  return sigmoid(z);
}

/** Area under the ROC curve: the chance a bad-day row scores above a normal one. */
export function auc(scores: number[], y: number[]): number {
  let pos = 0;
  let wins = 0;
  for (let i = 0; i < y.length; i++) {
    if (!y[i]) continue;
    for (let j = 0; j < y.length; j++) {
      if (y[j]) continue;
      pos++;
      wins += scores[i] > scores[j] ? 1 : scores[i] === scores[j] ? 0.5 : 0;
    }
  }
  return pos ? wins / pos : 0.5;
}

export type RiskReport =
  | { status: "learning"; days: number; events: number; needDays: number; needEvents: number }
  | {
      status: "ready";
      model: Model;
      today: number | null;
      /** Odds ratio per 1 SD of each signal, strongest first. */
      signals: { key: FeatureKey; label: string; oddsPerSd: number; sd: number }[];
    };

export function riskReport(inp: RiskInputs, today: string): RiskReport {
  // Train on days whose 2-day outcome is known.
  const rows = buildRows(inp, addDays(today, -365), addDays(today, -HORIZON_DAYS));
  const events = rows.filter((r) => r.y).length;
  if (rows.length < MIN_DAYS || events < MIN_EVENTS) return { status: "learning", days: rows.length, events, needDays: MIN_DAYS, needEvents: MIN_EVENTS };
  const model = fitLogistic(rows);
  const now = buildRows(inp, today, today, false)[0];
  const signals = FEATURES.map((f) => ({ key: f.key, label: f.label, oddsPerSd: Math.exp(model.weights[f.key]), sd: model.sds[f.key] })).sort(
    (a, b) => Math.abs(Math.log(b.oddsPerSd)) - Math.abs(Math.log(a.oddsPerSd)),
  );
  return { status: "ready", model, today: now ? predict(model, now.x) : null, signals };
}
