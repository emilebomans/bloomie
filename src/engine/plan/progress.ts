// Plan → Progress: "am I ahead or behind?" Compares what was planned with what
// was done since the plan started (or the last 4 weeks, whichever is shorter):
// sessions done, key sessions hit, fitness against the fitness the plan's own
// sessions would have built, and the predicted race time against the goal.
import { loadSeries } from "../metrics/load.ts";
import { addDays } from "../metrics/dates.ts";
import type { Compliance, Match } from "./compliance.ts";
import type { SessionType } from "./library.ts";

export const PROGRESS_WINDOW_DAYS = 28;
/** Sessions that carry the plan: quality work, long sessions and races. */
export const KEY_TYPES: SessionType[] = ["threshold", "hard", "long", "race"];

export type ProgressSession = { id: number; date: string; type: SessionType; tss: number | null; status: string };
export type Verdict = "ahead" | "on_track" | "behind" | "unknown";
export const VERDICT_LABEL: Record<Verdict, string> = { ahead: "Ahead of plan", on_track: "On track", behind: "Behind plan", unknown: "Too early to tell" };

export type Signal = { key: "sessions" | "key" | "fitness" | "race"; label: string; value: string; detail: string; verdict: Verdict };

export type Progress = {
  from: string;
  verdict: Verdict;
  signals: Signal[];
  sessions: { done: number; due: number; pct: number | null };
  key: { done: number; due: number; pct: number | null };
  fitness: { actual: number | null; planned: number | null; gap: number | null };
  race: { predictedS: number; goalS: number; gapS: number } | null;
};

const DONE: Compliance[] = ["done", "partial", "off"];

function pctVerdict(pct: number | null, due: number): Verdict {
  if (pct === null || due < 3) return "unknown";
  return pct >= 0.75 ? "on_track" : "behind";
}

/**
 * @param sessions planned sessions in the window (any status)
 * @param byPlan compliance per session, from matchPlan
 * @param seed fitness and fatigue at the start of the window (actual values)
 * @param actualCtl fitness today
 */
export function planProgress(opts: {
  today: string;
  planStart: string;
  sessions: ProgressSession[];
  byPlan: Map<number, Match>;
  seed: { ctl: number; atl: number } | null;
  actualCtl: number | null;
  race?: { predictedS: number; goalS: number } | null;
}): Progress {
  const { today, sessions, byPlan } = opts;
  const windowStart = addDays(today, -PROGRESS_WINDOW_DAYS);
  const from = opts.planStart > windowStart ? opts.planStart : windowStart;
  const due = sessions.filter((s) => s.date >= from && s.date < today && s.type !== "rest");
  const isDone = (s: ProgressSession) => DONE.includes(byPlan.get(s.id)?.compliance ?? "missed");
  const doneN = due.filter(isDone).length;
  const keyDue = due.filter((s) => KEY_TYPES.includes(s.type));
  const keyDone = keyDue.filter(isDone).length;
  const pct = (a: number, b: number) => (b ? a / b : null);

  // The fitness the plan's own sessions would have built from the same start.
  let planned: number | null = null;
  if (opts.seed && from < today) {
    const tss: Record<string, number> = {};
    for (const s of sessions) if (s.date >= from && s.date < today && s.status !== "skipped") tss[s.date] = (tss[s.date] ?? 0) + Number(s.tss ?? 0);
    const series = loadSeries(tss, from, addDays(today, -1), opts.seed);
    planned = series.length ? series[series.length - 1].ctl : opts.seed.ctl;
  }
  const gap = planned !== null && opts.actualCtl !== null ? Math.round((opts.actualCtl - planned) * 10) / 10 : null;

  const signals: Signal[] = [];
  const sp = pct(doneN, due.length);
  signals.push({
    key: "sessions",
    label: "Sessions done",
    value: sp === null ? "–" : `${Math.round(sp * 100)}%`,
    detail: `${doneN} of ${due.length} since ${from}`,
    verdict: pctVerdict(sp, due.length),
  });
  const kp = pct(keyDone, keyDue.length);
  signals.push({
    key: "key",
    label: "Key sessions",
    value: kp === null ? "–" : `${keyDone} of ${keyDue.length}`,
    detail: "Threshold, hard, long and race days",
    verdict: keyDue.length < 2 ? "unknown" : kp! >= 0.8 ? "on_track" : "behind",
  });
  signals.push({
    key: "fitness",
    label: "Fitness vs plan",
    value: gap === null ? "–" : `${gap > 0 ? "+" : ""}${gap}`,
    detail: planned === null || opts.actualCtl === null ? "Needs load history" : `${Math.round(opts.actualCtl)} now, plan would give ${Math.round(planned)}`,
    verdict: gap === null ? "unknown" : gap >= 2 ? "ahead" : gap >= -3 ? "on_track" : "behind",
  });
  let race: Progress["race"] = null;
  if (opts.race) {
    const gapS = Math.round(opts.race.predictedS - opts.race.goalS);
    race = { ...opts.race, gapS };
    const rel = gapS / opts.race.goalS;
    signals.push({
      key: "race",
      label: "Race prediction vs goal",
      value: `${gapS <= 0 ? "−" : "+"}${fmtGap(Math.abs(gapS))}`,
      detail: gapS <= 0 ? "Faster than your goal today" : "Slower than your goal today",
      verdict: rel <= -0.01 ? "ahead" : rel <= 0.02 ? "on_track" : "behind",
    });
  }

  return {
    from,
    verdict: overall(signals),
    signals,
    sessions: { done: doneN, due: due.length, pct: sp },
    key: { done: keyDone, due: keyDue.length, pct: kp },
    fitness: { actual: opts.actualCtl, planned, gap },
    race,
  };
}

/** Behind if any known signal is behind; ahead if fitness or race is ahead and nothing is behind. */
export function overall(signals: Signal[]): Verdict {
  const known = signals.filter((s) => s.verdict !== "unknown");
  if (!known.length) return "unknown";
  if (known.some((s) => s.verdict === "behind")) return "behind";
  if (known.some((s) => s.verdict === "ahead")) return "ahead";
  return "on_track";
}

export function fmtGap(s: number): string {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}
