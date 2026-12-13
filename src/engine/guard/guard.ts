// The safety rules every coach proposal must pass, checked when it is proposed
// and again when you accept it. The coach can only suggest; a change is saved
// only after you accept and these rules allow it.
//
//  - Only planned sessions from today on can change; dates stay within 60 days.
//  - Nothing gets harder while sickness or pain is logged (today or yesterday).
//  - Nothing gets harder today when this morning's signals are up, and no
//    quality today when they are strong (the morning rules' own thresholds).
//  - No quality sessions on back-to-back days (a planned am/pm double day is one day).
//  - At most 2 runs and 3 sessions a day.
//  - At most 2 hard days in a row (a day with quality or a long run is hard).
//  - Swims don't count toward the quality and hard-day rules; heavy leg
//    strength is never the day before a run or bike quality session, nor
//    within 2 days of a race (Sprint 14).
//  - No VO2max (hard) session the day after a long run, and no long run the
//    day after a VO2max session: both lean on the same legs (Sprint 12).
//  - No running while a sore spot on the legs or lower back is at 3/5 or worse.
//  - A week's planned running may not go past 110% of the plan's target for
//    that week (the plan itself rises at most 8% a week), or, without a plan,
//    past 108% of your last 4 weeks plus 30 min.
import { addDays, daysBetween } from "../metrics/dates.ts";
import { mondayOf } from "../shared/format.ts";
import { totals, workoutByKey, type PlanZones, type SessionType, type Workout } from "../plan/library.ts";
import { REST } from "../plan/rules.ts";

export type Change =
  | { kind: "swap"; session_id: number; workout_key: string; reason: string }
  | { kind: "move"; session_id: number; new_date: string; reason: string }
  | { kind: "skip"; session_id: number; reason: string }
  | { kind: "add"; date: string; workout_key: string; slot?: "am" | "pm" | "single"; reason: string; /** A hand-made workout (Calendar → Add), checked as is instead of a library key. */ workout?: Workout };

export type GuardSession = { id: number; date: string; slot: "am" | "pm" | "single"; type: SessionType; title: string; seconds: number; tss: number; running: boolean; status: string; sport?: string; key?: string };

export type GuardState = {
  today: string;
  sessions: GuardSession[];
  signals: { strong: boolean; flags: string[] };
  illnessOrPain: boolean;
  /** Plan targets: running hours by Monday. */
  weekTargets: Record<string, number>;
  /** Average running hours a week over the last 4 weeks. */
  recentRunHours: number;
  zones: PlanZones;
  /** From this morning's check-in: no running through `until` because of a sore spot. */
  soreSpot?: { label: string; until: string } | null;
};

export type Check = { ok: boolean; problems: string[]; summary: string };

const QUALITY: SessionType[] = ["threshold", "hard", "race"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const SHORT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const day = (iso: string) => SHORT.format(new Date(`${iso}T00:00:00Z`));

export function workoutFor(key: string): Workout | null {
  if (key === "rest") return REST;
  const w = workoutByKey(key);
  return w && w.type !== "race" ? w : null;
}

/** The sessions as they would be after the change, and what changed. */
export function applyToState(c: Change, st: GuardState): { after: GuardSession[]; touched: GuardSession[]; harder: boolean; summary: string; problems: string[] } {
  const problems: string[] = [];
  let after = st.sessions.map((s) => ({ ...s }));
  let touched: GuardSession[] = [];
  let harder = false;
  let summary = "";
  const find = (id: number) => {
    const s = after.find((x) => x.id === id);
    if (!s) problems.push(`Session ${id} isn't in the plan.`);
    else if (s.status !== "planned") problems.push(`${s.title} on ${day(s.date)} is already ${s.status}.`);
    else if (s.date < st.today) problems.push(`${s.title} on ${day(s.date)} is in the past.`);
    return s;
  };
  if (!c.reason?.trim()) problems.push("Every change needs a reason.");

  if (c.kind === "swap" || c.kind === "add") {
    const w = c.kind === "add" && c.workout ? c.workout : workoutFor(c.workout_key);
    if (!w) {
      problems.push(`"${c.workout_key}" isn't in the workout library.`);
      return { after, touched, harder, summary: "", problems };
    }
    const t = totals(w, st.zones);
    if (c.kind === "swap") {
      const s = find(c.session_id);
      if (s) {
        harder = t.tss > s.tss + 2;
        summary = `${day(s.date)}: ${s.title} → ${w.name}`;
        Object.assign(s, { type: w.type, title: w.name, seconds: t.seconds, tss: t.tss, running: w.sport === "running", sport: w.sport, key: w.key });
        touched = [s];
      }
    } else {
      if (!ISO.test(c.date) || c.date < st.today || daysBetween(st.today, c.date) > 60) problems.push("New sessions must be between today and 60 days ahead.");
      const s: GuardSession = { id: -1, date: c.date, slot: c.slot ?? "single", type: w.type, title: w.name, seconds: t.seconds, tss: t.tss, running: w.sport === "running", status: "planned", sport: w.sport, key: w.key };
      after = [...after, s];
      touched = [s];
      harder = w.type !== "rest";
      summary = `${ISO.test(c.date) ? day(c.date) : c.date}: add ${w.name}`;
    }
  } else if (c.kind === "move") {
    const s = find(c.session_id);
    if (!ISO.test(c.new_date) || c.new_date < st.today || daysBetween(st.today, c.new_date) > 60) problems.push("Sessions can only move to a day between today and 60 days ahead.");
    if (s && ISO.test(c.new_date)) {
      summary = `${s.title}: ${day(s.date)} → ${day(c.new_date)}`;
      // Moving load into an earlier day of the same week, or into another week, counts as harder for those checks.
      harder = c.new_date === st.today || mondayOf(c.new_date) !== mondayOf(s.date);
      s.date = c.new_date;
      touched = [s];
      if (c.new_date === st.today) harder = true;
    }
  } else if (c.kind === "skip") {
    const s = find(c.session_id);
    if (s) {
      s.status = "skipped";
      summary = `${day(s.date)}: skip ${s.title}`;
    }
  }
  return { after, touched, harder, summary, problems };
}

export function checkChange(c: Change, st: GuardState): Check {
  const { after, touched, harder, summary, problems } = applyToState(c, st);
  if (problems.length) return { ok: false, problems, summary };
  const live = after.filter((s) => s.status !== "skipped");

  if (harder && st.illnessOrPain) problems.push("Sickness or pain is logged: only easier changes until it clears.");
  for (const s of touched) {
    if (s.date !== st.today || !harder) continue;
    if (st.signals.strong || st.signals.flags.length >= 2) problems.push(`Not today: ${st.signals.flags.join(", ")}. The morning rules made today easy for a reason.`);
    else if (st.signals.flags.length === 1) problems.push(`Not harder today: ${st.signals.flags[0]}.`);
  }

  // No run or bike quality on back-to-back days (swims don't count).
  const legsQ = (x: GuardSession) => QUALITY.includes(x.type) && x.sport !== "swimming";
  const heavy = (x: GuardSession) => x.key === "strength_heavy" || x.key === "strength_gym";
  for (const s of touched) {
    for (const o of live) {
      if (o === s) continue;
      const gap = daysBetween(o.date, s.date);
      if (heavy(s) && legsQ(o) && gap === -1) problems.push(`Heavy leg strength on ${day(s.date)} is the day before ${o.title}: keep heavy legs away from the day before a key session.`);
      if (legsQ(s) && heavy(o) && gap === 1) problems.push(`${s.title} on ${day(s.date)} would come the day after heavy leg strength.`);
      if (heavy(s) && o.type === "race" && (gap === -1 || gap === -2)) problems.push(`Heavy leg strength on ${day(s.date)} is within 2 days of the race.`);
    }
  }
  for (const s of touched) {
    if (!legsQ(s)) continue;
    for (const o of live) {
      if (o === s || !legsQ(o)) continue;
      if (Math.abs(daysBetween(s.date, o.date)) === 1) problems.push(`${s.title} on ${day(s.date)} would sit next to ${o.title} on ${day(o.date)}: keep an easy day between quality days.`);
      if (o.date === s.date && !(s.slot !== "single" && o.slot !== "single" && s.slot !== o.slot)) problems.push(`Two quality sessions on ${day(s.date)} only as a planned morning and afternoon double.`);
    }
  }

  // At most 2 hard days in a row.
  const HARD_DAY: SessionType[] = [...QUALITY, "long"];
  const hardDays = new Set(live.filter((o) => HARD_DAY.includes(o.type) && o.sport !== "swimming").map((o) => o.date));
  for (const s of touched) {
    if (!HARD_DAY.includes(s.type) || s.sport === "swimming") continue;
    let run = 1;
    for (let d = addDays(s.date, -1); hardDays.has(d); d = addDays(d, -1)) run++;
    for (let d = addDays(s.date, 1); hardDays.has(d); d = addDays(d, 1)) run++;
    if (run > 2) problems.push(`${s.title} on ${day(s.date)} would make ${run} hard days in a row; keep it to 2.`);
  }

  // No VO2max next to the long run.
  for (const s of touched) {
    for (const o of live) {
      if (o === s) continue;
      const gap = daysBetween(o.date, s.date);
      if (s.type === "hard" && o.type === "long" && gap === 1) problems.push(`${s.title} on ${day(s.date)} is the day after the long run (${day(o.date)}): VO2max work needs fresh legs.`);
      if (s.type === "long" && o.type === "hard" && gap === 1) problems.push(`The long run on ${day(s.date)} would come the day after ${o.title}.`);
      if (s.type === "long" && o.type === "hard" && gap === -1) problems.push(`${o.title} on ${day(o.date)} would come the day after the long run.`);
      if (s.type === "hard" && o.type === "long" && gap === -1) problems.push(`The long run on ${day(o.date)} would come the day after ${s.title}.`);
    }
  }

  // A sore spot from the check-in: no running until it settles.
  if (st.soreSpot) {
    for (const s of touched) if (s.running && s.date <= st.soreSpot.until && (harder || c.kind === "move")) problems.push(`Sore ${st.soreSpot.label}: no running until ${day(st.soreSpot.until)}.`);
  }

  // Per-day limits.
  for (const s of touched) {
    const same = live.filter((o) => o.date === s.date);
    if (same.filter((o) => o.running).length > 2) problems.push(`More than 2 runs on ${day(s.date)}.`);
    if (same.length > 3) problems.push(`More than 3 sessions on ${day(s.date)}.`);
  }

  // Weekly running cap, only when the change adds load.
  if (harder) {
    for (const mon of new Set(touched.map((s) => mondayOf(s.date)))) {
      const sec = live.filter((o) => o.running && mondayOf(o.date) === mon).reduce((a, o) => a + o.seconds, 0);
      const target = st.weekTargets[mon];
      const cap = capFor(mon, st);
      if (sec / 3600 > cap + 1e-6) {
        problems.push(
          `Week of ${day(mon)} would have ${(sec / 3600).toFixed(1)} h of running, over the ${cap.toFixed(1)} h limit (${target ? `110% of the plan's ${target} h` : `108% of your recent ${st.recentRunHours.toFixed(1)} h a week, plus 30 min`}).`,
        );
      }
    }
  }
  return { ok: problems.length === 0, problems: [...new Set(problems)], summary };
}

/** For the prompt: the weekly cap the coach is held to. */
export function capFor(mon: string, st: GuardState): number {
  return st.weekTargets[mon] ? st.weekTargets[mon] * 1.1 : st.recentRunHours * 1.08 + 0.5;
}


