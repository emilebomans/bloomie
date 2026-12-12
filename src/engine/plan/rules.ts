// Morning adjustment rules. Each morning, once last night's HRV, resting HR and
// sleep are in, today's planned sessions are checked. Rules only ever make a
// day easier, never harder, and every change carries its reason.
//
//   1. Sickness logged today or yesterday  -> rest
//   2. Pain logged today or yesterday      -> runs become easy cross-training, strength is dropped
//   3. Strong signal (HRV under the band today and as a 7-day mean), or two
//      of: HRV low today, resting HR +5 bpm, sleep under 6 h, form under -30
//                                          -> quality becomes easy, the long run is cut 30%,
//                                             the second session of a double day is dropped
//   4. One of those signals                -> quality is trimmed (about 20% fewer reps),
//                                             a double day keeps only the morning session,
//                                             the long run is cut 15% after a short night
import type { Readiness } from "../metrics/readiness.ts";
import { easyRun, longRun, scaled, totals, workoutByKey, type PlanZones, type SessionType, type Workout } from "./library.ts";

export const REST: Workout = { key: "rest", name: "Rest day", type: "rest", sport: "training", group: "Other", summary: "No training. Walk if you like.", blocks: [] };
export const crossEasy = (min: number): Workout => {
  const w = workoutByKey("cross_45") as Workout;
  return { ...w, key: `cross_${min}`, name: `Easy cross-training ${min} min`, blocks: [{ kind: "active", label: "Easy, under LT1, no impact", seconds: min * 60, zone: "easy" }] };
};

export type DaySession = {
  id: number;
  slot: "am" | "pm" | "single";
  type: SessionType;
  workout: Workout;
};

export type MorningInputs = {
  readiness: Readiness;
  tsb: number | null;
  illness: boolean;
  pain: boolean;
  /** From the morning check-in, e.g. "you feel exhausted". */
  extraFlags?: string[];
};

export type Adjustment = { id: number; changed: boolean; rule: string | null; reason: string | null; type: SessionType; workout: Workout };

const QUALITY: SessionType[] = ["threshold", "hard"];
const RUN: SessionType[] = ["easy", "threshold", "hard", "long", "strides"];

export function signals(i: MorningInputs): { strong: boolean; flags: string[] } {
  const r = i.readiness;
  const flags: string[] = [];
  const hrvToday = r.hrv.status === "below";
  const hrvWeek = r.hrv.mean7 !== null && r.hrv.bandLow !== null && r.hrv.mean7 < r.hrv.bandLow;
  if (hrvToday) flags.push(`HRV ${Math.round(r.hrv.value as number)} ms, under your normal band${hrvWeek ? " today and as a 7-day mean" : ""}`);
  if (r.restingHr.delta !== null && r.restingHr.delta >= 5) flags.push(`resting HR ${Math.round(r.restingHr.delta)} bpm above baseline`);
  if (r.sleepH !== null && r.sleepH < 6) {
    const m = Math.round(r.sleepH * 60);
    flags.push(`${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} of sleep`);
  }
  if (i.tsb !== null && i.tsb < -30) flags.push(`form at ${Math.round(i.tsb)}`);
  flags.push(...(i.extraFlags ?? []));
  return { strong: hrvToday && hrvWeek, flags };
}

const join = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function morningRules(day: DaySession[], i: MorningInputs, z: PlanZones): Adjustment[] {
  const same = (s: DaySession): Adjustment => ({ id: s.id, changed: false, rule: null, reason: null, type: s.type, workout: s.workout });
  const change = (s: DaySession, rule: string, reason: string, type: SessionType, workout: Workout): Adjustment => ({ id: s.id, changed: true, rule, reason, type, workout });
  const minutes = (w: Workout) => Math.round(totals(w, z).seconds / 60);
  const isDoublePm = (s: DaySession) => s.slot === "pm" && QUALITY.includes(s.type) && day.some((o) => o.slot === "am" && QUALITY.includes(o.type));

  if (i.illness) return day.map((s) => (s.type === "rest" ? same(s) : change(s, "illness", "Sickness logged: rest today, and run easy only from 2 days after symptoms clear.", "rest", REST)));

  if (i.pain)
    return day.map((s) => {
      if (RUN.includes(s.type)) return change(s, "pain", "Pain logged: no running today. Easy cross-training instead, if it doesn't hurt.", "cross", crossEasy(Math.min(40, Math.max(20, minutes(s.workout)))));
      if (s.type === "strength" || s.type === "core") return change(s, "pain", "Pain logged: strength dropped today.", "rest", REST);
      return same(s);
    });

  const { strong, flags } = signals(i);
  if (strong || flags.length >= 2) {
    const why = cap(join(flags));
    return day.map((s) => {
      if (isDoublePm(s)) return change(s, "recover", `${why}: second session dropped.`, "rest", REST);
      if (QUALITY.includes(s.type)) return change(s, "recover", `${why}: ${s.workout.name.toLowerCase()} swapped for an easy run. Threshold work moves to a day you're recovered.`, "easy", easyRun(Math.min(40, Math.max(25, minutes(s.workout) - 20))));
      if (s.type === "long") {
        const min = Math.max(30, Math.round((minutes(s.workout) * 0.7) / 5) * 5);
        return change(s, "recover", `${why}: long run cut to ${min} min.`, "long", longRun(min));
      }
      if (s.type === "strides") return change(s, "recover", `${why}: no strides today.`, "easy", easyRun(Math.max(25, minutes(s.workout) - 5)));
      return same(s);
    });
  }

  if (flags.length === 1) {
    const why = cap(flags[0]);
    const short = i.readiness.sleepH !== null && i.readiness.sleepH < 6;
    return day.map((s) => {
      if (isDoublePm(s)) return change(s, "trim", `${why}: double day becomes single, afternoon session swapped for 30 min easy.`, "easy", easyRun(30));
      if (QUALITY.includes(s.type)) {
        const w = scaled(s.workout, 0.8);
        if (totals(w, z).seconds >= totals(s.workout, z).seconds) return same(s);
        return change(s, "trim", `${why}: ${s.workout.name.toLowerCase()} trimmed to ${minutes(w)} min. Keep HR at the low end of the range.`, s.type, { ...w, name: `${s.workout.name} (trimmed)` });
      }
      if (s.type === "long" && short) {
        const min = Math.max(30, Math.round((minutes(s.workout) * 0.85) / 5) * 5);
        return change(s, "trim", `${why}: long run cut to ${min} min.`, "long", longRun(min));
      }
      return same(s);
    });
  }
  return day.map(same);
}
