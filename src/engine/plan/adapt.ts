// Changes to the coming days when you're not 100%, and when the check-in
// reports a sore spot. Like the morning rules, these only make days easier,
// and every change carries its reason. The caller saves them through
// applyPlanChange, so each one can be undone.

import { addDays, daysBetween } from "../metrics/dates.ts";
import { easyRun, longRun, scaled, totals, type PlanZones, type SessionType, type Workout } from "./library.ts";
import { crossEasy, REST } from "./rules.ts";

export type PlanDay = { id: number; date: string; slot: "am" | "pm" | "single"; type: SessionType; workout: Workout; status: string };
export type Edit = { id: number; type: SessionType; workout: Workout; rule: string; reason: string };

export type NotFeeling = "ill" | "sore" | "tired" | "no_time";
export const NOT_FEELING_LABEL: Record<NotFeeling, string> = { ill: "Ill", sore: "Sore or injured", tired: "Tired", no_time: "No time" };

const QUALITY: SessionType[] = ["threshold", "hard", "race"];
const RUN: SessionType[] = ["easy", "threshold", "hard", "long", "strides"];

export const BODY_PARTS = [
  { key: "foot", label: "Foot", lower: true },
  { key: "heel_achilles", label: "Heel or Achilles", lower: true },
  { key: "ankle", label: "Ankle", lower: true },
  { key: "calf", label: "Calf", lower: true },
  { key: "shin", label: "Shin", lower: true },
  { key: "knee", label: "Knee", lower: true },
  { key: "hamstring", label: "Hamstring", lower: true },
  { key: "quad", label: "Quad", lower: true },
  { key: "hip_glute", label: "Hip or glute", lower: true },
  { key: "lower_back", label: "Lower back", lower: true },
  { key: "upper_back", label: "Upper back", lower: false },
  { key: "shoulder", label: "Shoulder", lower: false },
  { key: "neck", label: "Neck", lower: false },
] as const;
export type BodyPart = (typeof BODY_PARTS)[number]["key"];
export type BodySpot = { part: BodyPart; side: "left" | "right" | "both"; severity: number; trend: "better" | "same" | "worse" };

export const partLabel = (s: Pick<BodySpot, "part" | "side">) => {
  const p = BODY_PARTS.find((b) => b.key === s.part)?.label ?? s.part;
  return s.side === "both" ? p.toLowerCase() : `${s.side} ${p.toLowerCase()}`;
};

const minutes = (w: Workout, z: PlanZones) => Math.round(totals(w, z).seconds / 60);
const clampMin = (m: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(m / 5) * 5));

function edit(s: PlanDay, type: SessionType, workout: Workout, rule: string, reason: string): Edit {
  return { id: s.id, type, workout, rule, reason };
}

/**
 * "Not feeling 100%" for `days` days from `today`. Sessions outside the
 * window are untouched, except after illness: a 3-day ramp back follows.
 */
export function notFeeling(kind: NotFeeling, days: number, today: string, sessions: PlanDay[], z: PlanZones, part?: BodyPart | null): Edit[] {
  const n = Math.min(14, Math.max(1, Math.round(days)));
  const end = addDays(today, n - 1);
  const live = sessions.filter((s) => s.status === "planned" && s.date >= today).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.slot === "pm" ? 1 : -1));
  const inWindow = live.filter((s) => s.date <= end);
  const out: Edit[] = [];
  const upper = part ? !BODY_PARTS.find((b) => b.key === part)?.lower : false;

  if (kind === "ill") {
    for (const s of inWindow) if (s.type !== "rest") out.push(edit(s, "rest", REST, "ill", `Ill: rest until ${dayLabel(end)}. Then 3 easier days to come back.`));
    for (const s of live.filter((x) => x.date > end && daysBetween(end, x.date) <= 3)) {
      const step = daysBetween(end, s.date); // 1, 2 or 3
      const why = `Back from illness, day ${step} of 3`;
      if (step === 1) {
        if (RUN.includes(s.type)) out.push(edit(s, "easy", easyRun(clampMin(Math.min(30, minutes(s.workout, z)), 20, 30)), "ill_ramp", `${why}: short and easy only.`));
        else if (s.type === "strength" || s.type === "core") out.push(edit(s, "rest", REST, "ill_ramp", `${why}: no strength yet.`));
      } else if (step === 2) {
        if (QUALITY.includes(s.type)) out.push(edit(s, "easy", easyRun(35), "ill_ramp", `${why}: easy instead of ${s.workout.name.toLowerCase()}.`));
        else if (s.type === "long") out.push(edit(s, "long", longRun(clampMin(minutes(s.workout, z) * 0.7, 30, 90)), "ill_ramp", `${why}: long run cut 30%.`));
      } else if (s.type === "long") {
        out.push(edit(s, "long", longRun(clampMin(minutes(s.workout, z) * 0.85, 30, 120)), "ill_ramp", `${why}: long run cut 15%.`));
      } else if (QUALITY.includes(s.type)) {
        const w = scaled(s.workout, 0.8);
        out.push(edit(s, s.type, { ...w, name: `${s.workout.name} (trimmed)` }, "ill_ramp", `${why}: about 20% fewer reps; stop if it feels hard.`));
      }
    }
    return out;
  }

  for (const s of inWindow) {
    const why = `Not feeling 100% (${NOT_FEELING_LABEL[kind].toLowerCase()}) until ${dayLabel(end)}`;
    if (kind === "sore") {
      if (upper) {
        if (s.type === "strength" || s.type === "core") out.push(edit(s, "rest", REST, "sore", `${why}: no strength until it settles.`));
        continue;
      }
      if (RUN.includes(s.type)) out.push(edit(s, "cross", crossEasy(clampMin(minutes(s.workout, z), 20, 45)), "sore", `${why}: no running. Easy cross-training instead, only if it doesn't hurt.`));
      else if (s.type === "strength") out.push(edit(s, "rest", REST, "sore", `${why}: strength dropped.`));
    } else if (kind === "tired") {
      if (s.slot === "pm" && QUALITY.includes(s.type) && inWindow.some((o) => o.date === s.date && o.slot === "am" && QUALITY.includes(o.type))) out.push(edit(s, "rest", REST, "tired", `${why}: second session dropped.`));
      else if (QUALITY.includes(s.type)) out.push(edit(s, "easy", easyRun(clampMin(minutes(s.workout, z) - 20, 25, 40)), "tired", `${why}: easy instead of ${s.workout.name.toLowerCase()}.`));
      else if (s.type === "long") out.push(edit(s, "long", longRun(clampMin(minutes(s.workout, z) * 0.7, 30, 90)), "tired", `${why}: long run cut 30%.`));
    } else if (kind === "no_time") {
      // Keep one key session a week; everything else gets short.
      const key = keySession(inWindow, s.date);
      if (key && key.id === s.id) continue;
      if (QUALITY.includes(s.type)) out.push(edit(s, "easy", easyRun(30), "no_time", `${why}: the week's key session stays; this one becomes 30 min easy.`));
      else if (s.type === "long") out.push(edit(s, "long", longRun(clampMin(Math.min(60, minutes(s.workout, z)), 30, 60)), "no_time", `${why}: long run capped at 60 min.`));
      else if (RUN.includes(s.type) && minutes(s.workout, z) > 30) out.push(edit(s, "easy", easyRun(30), "no_time", `${why}: cut to 30 min.`));
      else if (s.type === "core" || s.type === "cross") out.push(edit(s, "rest", REST, "no_time", `${why}: dropped.`));
    }
  }
  return out;
}

/** The session to protect in a week: the first quality session, or the long run. */
function keySession(sessions: PlanDay[], date: string): PlanDay | undefined {
  const mon = mondayOf(date);
  const week = sessions.filter((s) => mondayOf(s.date) === mon);
  return week.find((s) => QUALITY.includes(s.type)) ?? week.find((s) => s.type === "long");
}

/**
 * A sore spot from the morning check-in: at severity 3 or more on the legs
 * or lower back, the next 3 days have no running (easy cross-training, or
 * rest at 4 and 5) and no leg strength. Getting better shortens it to 2 days.
 */
export function soreSpot(spots: BodySpot[], today: string, sessions: PlanDay[], z: PlanZones): Edit[] {
  const bad = spots.filter((s) => s.severity >= 3 && BODY_PARTS.find((b) => b.key === s.part)?.lower).sort((a, b) => b.severity - a.severity);
  if (!bad.length) return [];
  const worst = bad[0];
  const days = worst.trend === "better" ? 2 : 3;
  const end = addDays(today, days - 1);
  const where = partLabel(worst);
  const out: Edit[] = [];
  for (const s of sessions.filter((x) => x.status === "planned" && x.date >= today && x.date <= end)) {
    const why = `Sore ${where} (${worst.severity}/5, ${worst.trend === "worse" ? "getting worse" : worst.trend === "better" ? "getting better" : "no change"})`;
    if (RUN.includes(s.type)) {
      if (worst.severity >= 4) out.push(edit(s, "rest", REST, "sore_spot", `${why}: no running until ${dayLabel(end)}. Rest, or walk if it doesn't hurt.`));
      else out.push(edit(s, "cross", crossEasy(clampMin(minutes(s.workout, z), 20, 45)), "sore_spot", `${why}: no running until ${dayLabel(end)}. Easy cross-training instead, only if it doesn't hurt.`));
    } else if (s.type === "strength") out.push(edit(s, "rest", REST, "sore_spot", `${why}: no strength until ${dayLabel(end)}.`));
  }
  return out;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function dayLabel(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
}
function mondayOf(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return addDays(iso, -((d.getUTCDay() + 6) % 7));
}
