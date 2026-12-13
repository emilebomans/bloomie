// Your own response to training (Sprint 15): a Banister impulse-response
// model fitted to your history, shown only when it predicts better than the
// default one.
//
//   performance(t) = p0 + k1·g(t) − k2·h(t)
//   g(t) = Σ load(s)·e^(−(t−s)/τ1)   (fitness, slow)
//   h(t) = Σ load(s)·e^(−(t−s)/τ2)   (fatigue, fast)
//
// Performance is aerobic efficiency on steady runs: metres a minute per beat
// above resting HR (grade-adjusted speed where there is one). It rises with
// fitness and falls when you're tired, and it needs no races or tests.
//
// The default model is the one the fitness and fatigue lines use: τ1 = 42,
// τ2 = 7. The personal model searches τ1 15–70 and τ2 2–20 days. Both fit
// p0, k1 and k2 by least squares on the first 70% of runs (in time order)
// and are scored on the last 30%, which neither saw. The personal model is
// shown only if it has at least 30 runs, positive gains and at least 5% less
// error on those later runs than the default.
//
// Busso 2003 and Hellard et al. 2006 describe the model and its limits: the
// gains are unstable with few points, which is why it has to win out of sample.

export type Marker = { date: string; value: number };
export type Fit = { tau1: number; tau2: number; p0: number; k1: number; k2: number; trainRmse: number; testRmse: number; r2Test: number };
export type ResponseReport =
  | { status: "learning"; markers: number; need: number; reason: string }
  | { status: "default-better"; markers: number; personal: Fit; standard: Fit; reason: string }
  | { status: "personal"; markers: number; personal: Fit; standard: Fit; improvementPct: number; peakDays: number | null; fatigueClearDays: number; taperDays: number | null };

export const DEFAULT_TAUS = { tau1: 42, tau2: 7 };
const MIN_MARKERS = 30;
const MIN_GAIN = 0.05;

function dayIndex(iso: string): number {
  return Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000);
}

/** g and h on each marker date: load up to the day before, decayed. */
export function impulses(load: { date: string; tss: number }[], markerDates: string[], tau1: number, tau2: number): { g: number; h: number }[] {
  if (!markerDates.length) return [];
  const byDay = new Map<number, number>();
  for (const l of load) byDay.set(dayIndex(l.date), (byDay.get(dayIndex(l.date)) ?? 0) + (Number(l.tss) || 0));
  const days = [...byDay.keys(), ...markerDates.map(dayIndex)];
  const start = Math.min(...days);
  const end = Math.max(...markerDates.map(dayIndex));
  const d1 = Math.exp(-1 / tau1);
  const d2 = Math.exp(-1 / tau2);
  const at = new Map<number, { g: number; h: number }>();
  let g = 0;
  let h = 0;
  for (let d = start; d <= end; d++) {
    at.set(d, { g, h });
    const w = byDay.get(d) ?? 0;
    g = g * d1 + w;
    h = h * d2 + w;
  }
  return markerDates.map((m) => at.get(dayIndex(m)) ?? { g: 0, h: 0 });
}

/** Least squares for y = a + b·x1 + c·x2 (3×3 normal equations). Null when singular. */
export function ols3(x1: number[], x2: number[], y: number[]): [number, number, number] | null {
  const n = y.length;
  let s1 = 0, s2 = 0, s11 = 0, s22 = 0, s12 = 0, sy = 0, s1y = 0, s2y = 0;
  for (let i = 0; i < n; i++) {
    s1 += x1[i]; s2 += x2[i]; s11 += x1[i] * x1[i]; s22 += x2[i] * x2[i]; s12 += x1[i] * x2[i];
    sy += y[i]; s1y += x1[i] * y[i]; s2y += x2[i] * y[i];
  }
  const A = [[n, s1, s2], [s1, s11, s12], [s2, s12, s22]];
  const b = [sy, s1y, s2y];
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(A);
  if (!Number.isFinite(D) || Math.abs(D) < 1e-9 * Math.max(1, Math.abs(s11 * s22))) return null;
  const col = (j: number) => A.map((r, i) => r.map((v, k) => (k === j ? b[i] : v)));
  return [det(col(0)) / D, det(col(1)) / D, det(col(2)) / D];
}

const rmse = (e: number[]) => Math.sqrt(e.reduce((a, x) => a + x * x, 0) / Math.max(1, e.length));

/** Fit p0, k1, k2 for fixed τs on the training markers, score on the test ones. */
export function fitWith(load: { date: string; tss: number }[], train: Marker[], test: Marker[], tau1: number, tau2: number): Fit | null {
  const all = [...train, ...test];
  const imp = impulses(load, all.map((m) => m.date), tau1, tau2);
  const tr = imp.slice(0, train.length);
  const te = imp.slice(train.length);
  const c = ols3(tr.map((x) => x.g), tr.map((x) => -x.h), train.map((m) => m.value));
  if (!c) return null;
  const [p0, k1, k2] = c;
  const pred = (x: { g: number; h: number }) => p0 + k1 * x.g - k2 * x.h;
  const trainRmse = rmse(train.map((m, i) => m.value - pred(tr[i])));
  const testErr = test.map((m, i) => m.value - pred(te[i]));
  const mean = test.reduce((a, m) => a + m.value, 0) / Math.max(1, test.length);
  const ssTot = test.reduce((a, m) => a + (m.value - mean) ** 2, 0);
  const ssRes = testErr.reduce((a, e) => a + e * e, 0);
  return { tau1, tau2, p0, k1, k2, trainRmse, testRmse: rmse(testErr), r2Test: ssTot > 0 ? 1 - ssRes / ssTot : 0 };
}

/** Days from one session to its biggest positive effect (k1·e^(−t/τ1) − k2·e^(−t/τ2) at its peak). */
export function peakDay(f: Pick<Fit, "tau1" | "tau2" | "k1" | "k2">): number | null {
  if (f.k1 <= 0 || f.k2 <= 0 || f.tau1 <= f.tau2) return null;
  const t = ((f.tau1 * f.tau2) / (f.tau1 - f.tau2)) * Math.log((f.k2 * f.tau1) / (f.k1 * f.tau2));
  return Number.isFinite(t) && t > 0 && t < 120 ? Math.round(t) : null;
}

/** Days until a session's net effect turns positive (fatigue cleared): k1·e^(−t/τ1) = k2·e^(−t/τ2). */
export function crossoverDay(f: Pick<Fit, "tau1" | "tau2" | "k1" | "k2">): number {
  if (f.k1 <= 0 || f.k2 <= f.k1 || f.tau1 <= f.tau2) return 0;
  const t = Math.log(f.k2 / f.k1) / (1 / f.tau2 - 1 / f.tau1);
  return Math.max(0, Math.round(t));
}

export function responseReport(load: { date: string; tss: number }[], markers: Marker[]): ResponseReport {
  const m = [...markers].filter((x) => Number.isFinite(x.value)).sort((a, b) => a.date.localeCompare(b.date));
  if (m.length < MIN_MARKERS) return { status: "learning", markers: m.length, need: MIN_MARKERS, reason: `It needs ${MIN_MARKERS} steady runs with heart rate; there are ${m.length}.` };
  const cut = Math.floor(m.length * 0.7);
  const train = m.slice(0, cut);
  const test = m.slice(cut);
  const standard = fitWith(load, train, test, DEFAULT_TAUS.tau1, DEFAULT_TAUS.tau2);
  let best: Fit | null = null;
  for (let t1 = 15; t1 <= 70; t1 += 5) {
    for (let t2 = 2; t2 <= 20; t2 += t2 < 10 ? 1 : 2) {
      if (t2 >= t1) continue;
      const f = fitWith(load, train, test, t1, t2);
      if (!f || f.k1 <= 0 || f.k2 <= 0) continue;
      if (!best || f.trainRmse < best.trainRmse) best = f;
    }
  }
  if (!standard || !best) return { status: "learning", markers: m.length, need: MIN_MARKERS, reason: "Your steady-run efficiency doesn't follow your training load the way the model needs (more load should raise it over weeks and lower it for days); with noisy wrist heart rate or long breaks that is common, and more logged runs with steady effort will help." };
  const improvement = (standard.testRmse - best.testRmse) / standard.testRmse;
  if (improvement < MIN_GAIN) {
    return { status: "default-better", markers: m.length, personal: best, standard, reason: improvement < 0 ? "Your own time constants predicted your later runs worse than the standard 42 and 7 days, so the standard model stays." : `Your own time constants were only ${Math.round(improvement * 100)}% better on your later runs (it needs 5%), so the standard model stays.` };
  }
  const peak = peakDay(best);
  return { status: "personal", markers: m.length, personal: best, standard, improvementPct: Math.round(improvement * 100), peakDays: peak, fatigueClearDays: crossoverDay(best), taperDays: peak ? Math.max(5, Math.min(21, peak)) : null };
}

/** Aerobic efficiency of a steady run: metres a minute per beat above resting HR. Null when it isn't a usable steady run. */
export function efficiency(x: { sport: string; durationS: number; distanceM: number | null; avgHr: number | null; speedMps: number | null; gapMps: number | null }, restingHr: number, lthr: number): number | null {
  if (!/running/.test(x.sport) || /treadmill|indoor|virtual/.test(x.sport)) return null;
  if (x.durationS < 20 * 60 || !x.avgHr || !x.distanceM || x.distanceM < 3000) return null;
  // Steady aerobic runs only: below threshold and well above rest.
  if (x.avgHr > lthr * 0.95 || x.avgHr < restingHr + 40) return null;
  const v = x.gapMps ?? x.speedMps ?? x.distanceM / x.durationS;
  if (!(v > 1.5 && v < 7)) return null;
  return Math.round(((v * 60) / (x.avgHr - restingHr)) * 1000) / 1000;
}
