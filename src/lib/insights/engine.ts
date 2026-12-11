// Turns gap findings into what you see: ordered by severity and how long a gap
// has lasted, adapted to your responses, with outcome checks on what you
// committed to, plus weekly and monthly comparisons.
import { addDays, daysBetween } from "../metrics/dates.ts";
import { mondayOf } from "../format.ts";
import { sportFamily } from "../sports.ts";
import { intensitySplit } from "../intensity.ts";
import { evaluate, type Data, type Finding } from "./rules.ts";

export type ResponseKind = "will_do" | "not_now" | "not_relevant" | "did_it";
export type Response = {
  insight_key: string;
  response: ResponseKind;
  constraint_key: string | null;
  note: string | null;
  baseline: number | null;
  created_at: string;
};

export type Card = Finding & {
  isNew: boolean;
  weeksOpen: number; // how many of the last 3 weekly checks also found it
  status: "open" | "in_progress";
  committedOn: string | null;
  constraintKey: string | null;
  outcome: string | null;
  score: number;
};

export type Win = { key: string; title: string; text: string; date: string };
export type Hidden = { key: string; title: string; response: ResponseKind; until: string };

const SNOOZE_DAYS: Partial<Record<ResponseKind, number>> = { not_now: 7, not_relevant: 60 };
const SEVERITY = { high: 3, medium: 2, low: 1 } as const;
const OUTCOME_AFTER_DAYS = 14;

export function buildInsights(d: Data, date: string, responses: Response[]) {
  const now = evaluate(d, date);
  const earlier = [7, 14, 21].map((n) => new Set(evaluate(d, addDays(date, -n)).map((f) => f.key)));
  const latest = new Map<string, Response>();
  for (const r of [...responses].sort((a, b) => (a.created_at < b.created_at ? -1 : 1))) latest.set(r.insight_key, r);
  const notNowCount = (key: string) => responses.filter((r) => r.insight_key === key && r.response === "not_now" && r.created_at.slice(0, 10) > addDays(date, -60)).length;

  const cards: Card[] = [];
  const hidden: Hidden[] = [];
  for (const f of now) {
    const resp = latest.get(f.key);
    const respDate = resp?.created_at.slice(0, 10) ?? null;
    const snooze = resp ? SNOOZE_DAYS[resp.response] : undefined;
    // Risk warnings are never hidden: they are about today.
    if (resp && snooze && respDate && daysBetween(respDate, date) < snooze && f.key !== "risk_combo") {
      hidden.push({ key: f.key, title: f.title, response: resp.response, until: addDays(respDate, snooze) });
      continue;
    }
    const committed = resp && (resp.response === "will_do" || resp.response === "did_it") ? resp : null;
    const constraint = resp?.constraint_key ? f.constraints.find((c) => c.key === resp.constraint_key) : undefined;
    const weeksOpen = earlier.filter((s) => s.has(f.key)).length;
    let outcome: string | null = null;
    if (committed && respDate && committed.baseline !== null && daysBetween(respDate, date) >= OUTCOME_AFTER_DAYS) {
      const delta = f.metric.value - committed.baseline;
      const better = f.metric.better === "higher" ? delta > 0 : delta < 0;
      outcome =
        Math.abs(delta) < 1e-9
          ? `No change yet since ${respDate}: ${f.metric.label.toLowerCase()} is still ${fmtMetric(f.metric.value, f.metric.unit)}.`
          : `Since ${respDate}, ${f.metric.label.toLowerCase()} went from ${fmtMetric(committed.baseline, f.metric.unit)} to ${fmtMetric(f.metric.value, f.metric.unit)}${better ? ", moving the right way" : ", the wrong way; try a different approach below"}.`;
    }
    cards.push({
      ...f,
      action: constraint?.action ?? f.action,
      isNew: earlier[0] !== undefined && !earlier[0].has(f.key),
      weeksOpen,
      status: committed ? "in_progress" : "open",
      committedOn: committed ? respDate : null,
      constraintKey: resp?.constraint_key ?? null,
      outcome,
      score: SEVERITY[f.severity] + weeksOpen * 0.5 + (committed ? -0.25 : 0) - notNowCount(f.key) * 0.5,
    });
  }
  cards.sort((a, b) => b.score - a.score);

  // Wins: gaps you committed to that are no longer found.
  const wins: Win[] = [];
  for (const [key, r] of latest) {
    if ((r.response === "will_do" || r.response === "did_it") && !now.some((f) => f.key === key)) {
      wins.push({ key, title: TITLES[key] ?? key, text: `Closed since you committed on ${r.created_at.slice(0, 10)}.`, date: r.created_at.slice(0, 10) });
    }
  }
  return { cards, hidden, wins };
}

const TITLES: Record<string, string> = {
  sleep_short: "Short sleep",
  hrv_low: "HRV below your normal range",
  intensity_easy_share: "Too little easy training",
  load_spike: "Running distance jumped",
  consistency: "Training is on and off",
  strength: "Not enough strength work",
  fitness_drop: "Aerobic fitness slipping",
  stress_load: "Heavy days stacking up",
  risk_combo: "Several warning signs at once",
};

export function fmtMetric(v: number, unit: string): string {
  return `${Math.round(v * 10) / 10}${unit ? (unit === "%" ? "%" : ` ${unit}`) : ""}`;
}

/** Headline numbers for one period, used by the weekly review and monthly trends. */
export type PeriodStats = {
  sleepH: number | null;
  hrv: number | null;
  restingHr: number | null;
  hours: number;
  sessions: number;
  runKm: number;
  strength: number;
  easyShare: number | null;
};

export function periodStats(d: Data, from: string, to: string): PeriodStats {
  const h = d.health.filter((x) => x.date >= from && x.date <= to);
  const avg = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null && Number(x) > 0).map(Number);
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
  };
  const acts = d.acts.filter((a) => a.local_date >= from && a.local_date <= to);
  let easy = 0;
  let total = 0;
  for (const a of acts) {
    const own = d.laps.filter((l) => l.activity_id === a.id);
    const s = own.length ? intensitySplit(own, d.bands.lthr, d.bands.lt1) : intensitySplit([{ duration_s: a.duration_s, avg_hr: a.avg_hr }], d.bands.lthr, d.bands.lt1);
    easy += s.easy;
    total += s.easy + s.threshold + s.hard;
  }
  return {
    sleepH: avg(h.map((x) => x.sleep_h)),
    hrv: avg(h.map((x) => x.hrv_ms)),
    restingHr: avg(h.map((x) => x.resting_hr)),
    hours: Math.round((acts.reduce((a, x) => a + Number(x.duration_s ?? 0), 0) / 3600) * 10) / 10,
    sessions: acts.length,
    runKm: Math.round(acts.filter((a) => sportFamily(a.sport) === "run").reduce((a, x) => a + Number(x.distance_m ?? 0) / 1000, 0) * 10) / 10,
    strength: acts.filter((a) => sportFamily(a.sport) === "strength").length,
    easyShare: total > 0 ? Math.round((easy / total) * 100) : null,
  };
}

export const STAT_ROWS: { key: keyof PeriodStats; label: string; unit: string; better: "higher" | "lower" | "neutral" }[] = [
  { key: "sleepH", label: "Sleep per night", unit: "h", better: "higher" },
  { key: "hrv", label: "HRV", unit: "ms", better: "higher" },
  { key: "restingHr", label: "Resting HR", unit: "bpm", better: "lower" },
  { key: "hours", label: "Training time", unit: "h", better: "neutral" },
  { key: "sessions", label: "Sessions", unit: "", better: "neutral" },
  { key: "runKm", label: "Running", unit: "km", better: "neutral" },
  { key: "strength", label: "Strength sessions", unit: "", better: "higher" },
  { key: "easyShare", label: "Easy share of time", unit: "%", better: "higher" },
];

export function lastFullWeek(date: string): { from: string; to: string; prevFrom: string; prevTo: string } {
  const thisMonday = mondayOf(date);
  const from = addDays(thisMonday, -7);
  return { from, to: addDays(thisMonday, -1), prevFrom: addDays(from, -7), prevTo: addDays(from, -1) };
}
