// Turns check results into what the page shows: cards in priority order,
// adapted to your responses and constraints, outcome reports, the daily line,
// the weekly review, the monthly deep dive and experiment results.
import { addDays, daysBetween } from "../metrics/dates.ts";
import { asOf, mean, midSleep, runChecks, sd } from "./checks.ts";
import type { Area, CheckOutput, Ctx, Day, Insight, Measure, Severity } from "./types.ts";

export type Response = "will_do" | "not_now" | "not_relevant" | "did_it";

export type ResponseRow = {
  id: number;
  insight_key: string;
  response: Response;
  constraints: string[];
  note: string | null;
  severity: number | null;
  metric_value: number | null;
  responded_on: string;
  created_at: string;
};

export type CardState = "open" | "working" | "snoozed" | "dismissed";

export type Outcome = {
  key: string;
  label: string;
  since: string; // date of the response
  response: Response;
  before: number;
  now: number;
  fmt: Measure["fmt"];
  verdict: "better" | "worse" | "same";
  gapClosed: boolean;
};

export type Card = Insight & {
  state: CardState;
  score: number;
  /** First day of the current unbroken run of days with this gap (up to 6 weeks back). */
  since: string;
  isNew: boolean;
  latest: ResponseRow | null;
  /** The action after constraints are applied, and which constraint chose it. */
  chosenAction: string;
  chosenBy: string | null;
  snoozedUntil: string | null;
  putOffCount: number;
  outcome: Outcome | null;
  measure: Measure | null;
};

export const SNOOZE_DAYS = 7;
export const DISMISS_DAYS = 90;
export const OUTCOME_AFTER_DAYS = 14;
const PERSIST_LOOKBACK = 42;
const AREA_WEIGHT: Partial<Record<Area, number>> = { risk: 6, recovery: 3, sleep: 2, load: 2, inputs: -4 };

/** Latest response per key, and how many times each was put off in the last 60 days. */
function byKey(responses: ResponseRow[], today: string) {
  const latest = new Map<string, ResponseRow>();
  const putOff = new Map<string, number>();
  const sorted = [...responses].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const r of sorted) {
    latest.set(r.insight_key, r);
    if (r.response === "not_now" && r.responded_on > addDays(today, -60)) putOff.set(r.insight_key, (putOff.get(r.insight_key) ?? 0) + 1);
  }
  return { latest, putOff };
}

export function outcomeFor(m: Measure | null, r: ResponseRow | null, today: string, gapOpen: boolean): Outcome | null {
  if (!m || m.value === null || !r || r.metric_value === null) return null;
  if (r.response !== "will_do" && r.response !== "did_it") return null;
  if (daysBetween(r.responded_on, today) < OUTCOME_AFTER_DAYS) return null;
  const before = Number(r.metric_value);
  const diff = m.value - before;
  const improved = m.better === "higher" ? diff : -diff;
  const verdict = improved >= m.minChange ? "better" : improved <= -m.minChange ? "worse" : "same";
  return { key: m.key, label: m.label, since: r.responded_on, response: r.response, before, now: m.value, fmt: m.fmt, verdict, gapClosed: !gapOpen };
}

/** First day of the unbroken run of days on which the check flagged this key. */
function persistence(ctx: Ctx, keys: string[]): { since: Map<string, string>; yesterday: Map<string, Severity> } {
  const since = new Map(keys.map((k) => [k, ctx.today]));
  const alive = new Set(keys);
  const yesterday = new Map<string, Severity>();
  for (let i = 1; i <= PERSIST_LOOKBACK && alive.size; i++) {
    const d = addDays(ctx.today, -i);
    const found = new Map(runChecks(asOf(ctx, d)).insights.map((x) => [x.key, x.severity]));
    if (i === 1) for (const [k, s] of found) yesterday.set(k, s);
    for (const k of [...alive]) {
      if (found.has(k)) since.set(k, d);
      else alive.delete(k);
    }
  }
  return { since, yesterday };
}

export type Evaluation = {
  today: string;
  checks: CheckOutput;
  cards: Card[];
  /** Outcomes for gaps that have closed since you acted on them. */
  closed: Outcome[];
};

export function evaluate(ctx: Ctx, responses: ResponseRow[], checks = runChecks(ctx)): Evaluation {
  const { latest, putOff } = byKey(responses, ctx.today);
  const measures = new Map(checks.measures.map((m) => [m.key, m]));
  const { since, yesterday } = persistence(ctx, checks.insights.map((i) => i.key));

  const cards: Card[] = checks.insights.map((ins) => {
    const r = latest.get(ins.key) ?? null;
    let state: CardState = "open";
    let snoozedUntil: string | null = null;
    if (r) {
      const age = daysBetween(r.responded_on, ctx.today);
      const worse = r.severity !== null && ins.severity > r.severity;
      if (r.response === "not_relevant" && age < DISMISS_DAYS && !worse) state = "dismissed";
      else if (r.response === "not_now" && age < SNOOZE_DAYS && !worse) {
        state = "snoozed";
        snoozedUntil = addDays(r.responded_on, SNOOZE_DAYS);
      } else if (r.response === "will_do" || r.response === "did_it") state = "working";
    }
    // Constraints: the latest answer that named any wins, so they stick across "Will do" and "Did it".
    const withConstraints = [...responses].filter((x) => x.insight_key === ins.key && x.constraints.length).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const chosen = withConstraints ? ins.constraints.find((c) => withConstraints.constraints.includes(c.key)) : undefined;

    const s = since.get(ins.key) ?? ctx.today;
    const days = daysBetween(s, ctx.today);
    const isNew = !yesterday.has(ins.key) || (yesterday.get(ins.key) as number) < ins.severity;
    const offs = putOff.get(ins.key) ?? 0;
    const score = ins.severity * 10 + Math.min(days, PERSIST_LOOKBACK) / 7 + (AREA_WEIGHT[ins.area] ?? 0) + (isNew ? 2 : 0) - 3 * offs;
    const m = measures.get(ins.key) ?? null;
    return {
      ...ins,
      state,
      score: Math.round(score * 10) / 10,
      since: s,
      isNew,
      latest: r,
      chosenAction: chosen?.action ?? ins.action,
      chosenBy: chosen?.label ?? null,
      snoozedUntil,
      putOffCount: offs,
      outcome: outcomeFor(m, r, ctx.today, true),
      measure: m,
    };
  });
  cards.sort((a, b) => b.score - a.score);

  const open = new Set(checks.insights.map((i) => i.key));
  const closed: Outcome[] = [];
  for (const [key, r] of latest) {
    if (open.has(key)) continue;
    const o = outcomeFor(measures.get(key) ?? null, r, ctx.today, false);
    if (o) closed.push(o);
  }
  return { today: ctx.today, checks, cards, closed };
}

// ---------- Cadence ----------

/** At most one line for Today: an urgent card, or one that appeared today. */
export function dailyLine(ev: Evaluation): Card | null {
  return ev.cards.find((c) => (c.state === "open" || c.state === "working") && (c.severity === 3 || (c.isNew && c.severity >= 2))) ?? null;
}

export type MeasureChange = { key: string; label: string; before: number; now: number; fmt: Measure["fmt"]; verdict: "better" | "worse" };

function compareMeasures(before: Measure[], now: Measure[]): MeasureChange[] {
  const prev = new Map(before.map((m) => [m.key, m]));
  const out: MeasureChange[] = [];
  for (const m of now) {
    const p = prev.get(m.key);
    if (!p || p.value === null || m.value === null) continue;
    const d = (m.value - p.value) * (m.better === "higher" ? 1 : -1);
    if (Math.abs(d) >= m.minChange) out.push({ key: m.key, label: m.label, before: p.value, now: m.value, fmt: m.fmt, verdict: d > 0 ? "better" : "worse" });
  }
  return out;
}

export type WeeklyReview = {
  weekOf: string;
  top: Card[];
  resolved: { key: string; title: string }[];
  improved: MeasureChange[];
  slipped: MeasureChange[];
  next: Card | null;
};

/** Sunday review: top 3 gaps, what improved on a week ago, and what to try next. */
export function weeklyReview(ctx: Ctx, ev: Evaluation): WeeklyReview {
  const before = runChecks(asOf(ctx, addDays(ctx.today, -7)));
  const nowKeys = new Set(ev.checks.insights.map((i) => i.key));
  const changes = compareMeasures(before.measures, ev.checks.measures);
  const active = ev.cards.filter((c) => c.state !== "dismissed");
  return {
    weekOf: addDays(ctx.today, -6),
    top: active.slice(0, 3),
    resolved: before.insights.filter((i) => !nowKeys.has(i.key)).map((i) => ({ key: i.key, title: i.title })),
    improved: changes.filter((c) => c.verdict === "better"),
    slipped: changes.filter((c) => c.verdict === "worse"),
    next: active.find((c) => c.state === "open") ?? null,
  };
}

export type MonthlyRow = {
  area: Area;
  measures: { key: string; label: string; fmt: Measure["fmt"]; better: Measure["better"]; values: (number | null)[] }[];
  gapDays: number; // days in the last 30 with a gap in this area
  status: "gap" | "ok" | "nodata";
  note: string;
};

export const MONTH_POINTS = [90, 60, 30, 0];

/** Monthly deep dive: each area's measures 90, 60 and 30 days ago and now, and how many of the last 30 days showed a gap. */
export function monthlyReview(ctx: Ctx, ev: Evaluation): MonthlyRow[] {
  const snaps = MONTH_POINTS.map((d) => (d === 0 ? ev.checks : runChecks(asOf(ctx, addDays(ctx.today, -d)))));
  const gapDays = new Map<Area, number>();
  for (let i = 0; i < 30; i++) {
    const out = i === 0 ? ev.checks : runChecks(asOf(ctx, addDays(ctx.today, -i)));
    for (const a of new Set(out.insights.filter((x) => x.area !== "inputs").map((x) => x.area))) gapDays.set(a, (gapDays.get(a) ?? 0) + 1);
  }
  return ev.checks.areas.map((a) => ({
    area: a.area,
    status: a.status,
    note: a.note,
    gapDays: gapDays.get(a.area) ?? 0,
    measures: ev.checks.measures
      .filter((m) => m.key.startsWith(`${a.area}.`))
      .map((m) => ({ key: m.key, label: m.label, fmt: m.fmt, better: m.better, values: snaps.map((s) => s.measures.find((x) => x.key === m.key)?.value ?? null) })),
  }));
}

// ---------- Experiments ----------

export type ExperimentMetric = "sleep_h" | "hrv" | "rhr" | "stress" | "sleep_mid";

export const EXPERIMENT_METRICS: Record<ExperimentMetric, { label: string; fmt: Measure["fmt"]; better: "higher" | "lower" | "steadier"; pick: (d: Day) => number | null }> = {
  sleep_h: { label: "Sleep", fmt: "h", better: "higher", pick: (d) => d.sleepH },
  hrv: { label: "HRV", fmt: "int", better: "higher", pick: (d) => d.hrv },
  rhr: { label: "Resting HR", fmt: "dec1", better: "lower", pick: (d) => d.rhr },
  stress: { label: "Garmin stress", fmt: "int", better: "lower", pick: (d) => d.stress },
  sleep_mid: { label: "Mid-sleep time", fmt: "clock", better: "steadier", pick: midSleep },
};

export const EXPERIMENT_TEMPLATES: { key: string; title: string; intervention: string; metrics: ExperimentMetric[] }[] = [
  { key: "sleep75", title: "7.5 h of sleep for 14 days", intervention: "In bed early enough for 7.5 h asleep every night, weekends included.", metrics: ["sleep_h", "hrv", "rhr"] },
  { key: "fixed_wake", title: "Same wake time every day", intervention: "Wake within 30 min of the same time all 14 days.", metrics: ["sleep_mid", "sleep_h", "hrv"] },
  { key: "caffeine", title: "No caffeine after 14:00", intervention: "Coffee, tea and energy drinks only before 14:00.", metrics: ["sleep_h", "hrv", "rhr"] },
  { key: "no_alcohol", title: "No alcohol for 14 days", intervention: "No alcohol at all for two weeks.", metrics: ["hrv", "rhr", "sleep_h"] },
  { key: "easy_cap", title: "Easy runs under LT1 for 14 days", intervention: "Every easy run capped at LT1 heart rate.", metrics: ["hrv", "rhr", "stress"] },
];

export type ExperimentRow = {
  id: number;
  template: string;
  title: string;
  intervention: string | null;
  start_date: string;
  end_date: string;
  metrics: string[];
  status: "running" | "done" | "stopped";
  notes: string | null;
};

export type MetricResult = {
  metric: ExperimentMetric;
  label: string;
  fmt: Measure["fmt"];
  before: { mean: number | null; sd: number | null; n: number };
  during: { mean: number | null; sd: number | null; n: number };
  diff: number | null;
  d: number | null;
  verdict: "better" | "worse" | "noise" | "too_little_data";
};

export type ExperimentResult = { daysIn: number; daysTotal: number; finished: boolean; metrics: MetricResult[] };

/** The experiment's days against the same number of days just before it. */
export function experimentResult(days: Day[], e: ExperimentRow, today: string): ExperimentResult {
  const total = daysBetween(e.start_date, e.end_date) + 1;
  const end = e.end_date < today ? e.end_date : today;
  const daysIn = Math.max(0, daysBetween(e.start_date, end) + 1);
  const baseFrom = addDays(e.start_date, -total);
  const during = days.filter((d) => d.date >= e.start_date && d.date <= end);
  const before = days.filter((d) => d.date >= baseFrom && d.date < e.start_date);
  const metrics = e.metrics.filter((m): m is ExperimentMetric => m in EXPERIMENT_METRICS).map((metric) => {
    const def = EXPERIMENT_METRICS[metric];
    const b = before.map(def.pick).filter((v): v is number => v !== null);
    const x = during.map(def.pick).filter((v): v is number => v !== null);
    const stats = (xs: number[]) => ({ mean: mean(xs), sd: sd(xs), n: xs.length });
    const bs = stats(b);
    const ds = stats(x);
    let diff: number | null = null;
    let d: number | null = null;
    let verdict: MetricResult["verdict"] = "too_little_data";
    if (bs.n >= 10 && ds.n >= 10 && bs.mean !== null && ds.mean !== null && bs.sd !== null && ds.sd !== null) {
      if (def.better === "steadier") {
        // For timing, the question is the spread, not the mean.
        diff = ds.sd - bs.sd;
        const pooled = (bs.sd + ds.sd) / 2 || 1;
        d = -diff / pooled;
      } else {
        diff = ds.mean - bs.mean;
        const pooled = Math.sqrt(((bs.n - 1) * bs.sd ** 2 + (ds.n - 1) * ds.sd ** 2) / (bs.n + ds.n - 2)) || 1;
        d = (def.better === "higher" ? diff : -diff) / pooled;
      }
      verdict = Math.abs(d) < 0.5 ? "noise" : d > 0 ? "better" : "worse";
    }
    return { metric, label: def.label, fmt: def.fmt, before: bs, during: ds, diff, d: d === null ? null : Math.round(d * 100) / 100, verdict };
  });
  return { daysIn, daysTotal: total, finished: today > e.end_date, metrics };
}
