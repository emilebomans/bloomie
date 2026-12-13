// The plan compiler: one entry point that changes a stretch of the plan, in
// passes, and says why for every change.
//
//   1. layout  availability blocks: illness (rest, then 3 easier days),
//              travel (what's missing: pool, bike, gym or running) and heavy
//              work weeks (one key session kept, the rest short). A key session
//              lost to a block moves to a free day of the same week when the
//              rules allow, so the week's load is roughly kept.
//   2. pick    each key session set to your level in its zone (more or fewer
//              reps); long runs are only ever shortened, so weekly volume
//              stays the plan's.
//   3. check   the schedule rules: no quality on back-to-back days (a planned
//              am/pm double is one day), at most 2 hard days in a row, no VO2max
//              next to the long run, weekly running under its cap. A change of
//              the compiler's that breaks a rule is undone; a clash that was
//              already there is repaired by making the later session easy.
//   4. emit    the edits (all updates to existing sessions: new date, workout
//              or status) and one line per change.
// Sessions you kept (or that are done, skipped or in the past) are never touched.
import { addDays } from "../metrics/dates.ts";
import { mondayOf } from "../shared/format.ts";
import { easyRun, longRun, totals, workoutByKey, type PlanZones, type SessionType, type Workout } from "../plan/library.ts";
import { REST, crossEasy } from "../plan/rules.ts";
import { atLevel, workoutLevel, ZONE_LABEL } from "../plan/levels.ts";
import type { Levels } from "../plan/progression.ts";

export type Equipment = "pool" | "bike" | "gym" | "run";
export type BlockKind = "travel" | "illness" | "work";
export type AvailabilityBlock = { id: number; start: string; end: string; kind: BlockKind; missing: Equipment[]; note: string | null };

export type CSession = {
  id: number;
  date: string;
  slot: "am" | "pm" | "single";
  type: SessionType;
  workout: Workout;
  status: string;
  /** Kept by you, made by you, or otherwise not to be changed by the compiler. */
  locked: boolean;
};

export type CompileInput = {
  today: string;
  from: string;
  to: string;
  sessions: CSession[];
  blocks: AvailabilityBlock[];
  levels: Levels | null;
  zones: PlanZones;
  /** Running hours allowed per week (by Monday). */
  weekCaps: Record<string, number>;
  passes?: { layout?: boolean; pick?: boolean };
  /** Days you've asked to keep free, from confirmed memory facts (Sprint 13). */
  avoid?: { weekday: number; slot: "pm" | "any"; text: string }[];
};

export type SessionEdit = { id: number; before: CSession; after: CSession; rule: "block" | "level" | "repair" | "move"; reason: string };
export type CompileResult = { edits: SessionEdit[]; lines: string[]; problems: string[] };

const QUALITY: SessionType[] = ["threshold", "hard", "race"];
const HARD_DAY: SessionType[] = ["threshold", "hard", "race", "long"];
const KEY: SessionType[] = ["threshold", "hard", "long"];
const RUN_TYPES: SessionType[] = ["easy", "threshold", "hard", "long", "strides", "race"];
const isRun = (s: Pick<CSession, "type" | "workout">) => s.workout.sport === "running" && RUN_TYPES.includes(s.type);
const minutes = (w: Workout, z: PlanZones) => totals(w, z).seconds / 60;
const r5 = (m: number) => Math.max(20, Math.round(m / 5) * 5);
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

// ---------- rules ----------

/** Quality that loads the legs: run and bike quality (swims don't count against the run and bike rules). */
export const legsQuality = (s: Pick<CSession, "type" | "workout">) => QUALITY.includes(s.type) && s.workout.sport !== "swimming";
export const isHeavyLegs = (s: Pick<CSession, "workout">) => s.workout.key === "strength_heavy" || s.workout.key === "strength_gym";

export type Problem = { key: string; ids: number[]; text: string };

/** Every schedule rule broken by a set of live sessions. */
export function scheduleProblems(all: CSession[], z: PlanZones, weekCaps: Record<string, number> = {}): Problem[] {
  const live = all.filter((s) => s.status === "planned" || s.status === "done");
  const out: Problem[] = [];
  const byDate = new Map<string, CSession[]>();
  for (const s of live) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
  const dates = [...byDate.keys()].sort();
  for (const d of dates) {
    const day = byDate.get(d)!;
    const q = day.filter((s) => legsQuality(s));
    if (q.length >= 2 && !(q.length === 2 && q.some((s) => s.slot === "am") && q.some((s) => s.slot === "pm"))) out.push({ key: `double:${d}`, ids: q.map((s) => s.id), text: `Two quality sessions on ${dayLabel(d)} outside a planned double.` });
    const next = byDate.get(addDays(d, 1)) ?? [];
    const qn = next.filter((s) => legsQuality(s));
    // Heavy leg strength never the day before a run or bike quality session, nor in the 2 days before a race.
    const heavy = day.filter(isHeavyLegs);
    if (heavy.length && qn.length) out.push({ key: `heavylegs:${d}`, ids: [...heavy, ...qn].map((s) => s.id), text: `Heavy leg strength on ${dayLabel(d)}, the day before ${qn[0].workout.name}.` });
    const raceSoon = [1, 2].some((k) => (byDate.get(addDays(d, k)) ?? []).some((s) => s.type === "race"));
    if (heavy.length && raceSoon) out.push({ key: `heavyrace:${d}`, ids: heavy.map((s) => s.id), text: `Heavy leg strength on ${dayLabel(d)}, within 2 days of the race.` });
    if (q.length && qn.length) out.push({ key: `b2b:${d}`, ids: [...q, ...qn].map((s) => s.id), text: `Quality on back-to-back days (${dayLabel(d)} and ${dayLabel(addDays(d, 1))}).` });
    const longToday = day.filter((s) => s.type === "long");
    const hardNext = next.filter((s) => s.type === "hard");
    if (longToday.length && hardNext.length) out.push({ key: `vo2afterlong:${d}`, ids: [...longToday, ...hardNext].map((s) => s.id), text: `VO2max on ${dayLabel(addDays(d, 1))}, the day after the long run.` });
    const hardToday = day.filter((s) => s.type === "hard");
    const longNext = next.filter((s) => s.type === "long");
    if (hardToday.length && longNext.length) out.push({ key: `longaftervo2:${d}`, ids: [...hardToday, ...longNext].map((s) => s.id), text: `Long run on ${dayLabel(addDays(d, 1))}, the day after VO2max work.` });
  }
  const hardDays = new Set(dates.filter((d) => byDate.get(d)!.some((s) => HARD_DAY.includes(s.type) && s.workout.sport !== "swimming")));
  for (const d of [...hardDays].sort()) {
    if (hardDays.has(addDays(d, -1))) continue;
    let n = 1;
    while (hardDays.has(addDays(d, n))) n++;
    if (n > 2) {
      const ids = live.filter((s) => HARD_DAY.includes(s.type) && s.workout.sport !== "swimming" && s.date >= d && s.date <= addDays(d, n - 1)).map((s) => s.id);
      out.push({ key: `hardrun:${d}`, ids, text: `${n} hard days in a row from ${dayLabel(d)}.` });
    }
  }
  const weeks = new Map<string, number>();
  for (const s of live) if (isRun(s) && s.status === "planned") weeks.set(mondayOf(s.date), (weeks.get(mondayOf(s.date)) ?? 0) + minutes(s.workout, z) / 60);
  for (const [mon, h] of weeks) {
    const cap = weekCaps[mon];
    if (cap && h > cap + 0.05) out.push({ key: `cap:${mon}`, ids: live.filter((s) => mondayOf(s.date) === mon && isRun(s)).map((s) => s.id), text: `Week of ${dayLabel(mon)}: ${h.toFixed(1)} h of running, over its ${cap.toFixed(1)} h cap.` });
  }
  return out;
}

// ---------- the compiler ----------

export function compile(input: CompileInput): CompileResult {
  const { today, from, to, zones: z } = input;
  const passes = { layout: true, pick: true, ...input.passes };
  const cur = new Map(input.sessions.map((s) => [s.id, { ...s }]));
  const orig = new Map(input.sessions.map((s) => [s.id, s]));
  const edits = new Map<number, { rule: SessionEdit["rule"]; reason: string }>();
  const problems: string[] = [];
  const editable = (s: CSession) => !s.locked && s.status === "planned" && s.date >= today && s.date >= from && s.date <= to;
  const blockOn = (d: string) => input.blocks.find((b) => b.start <= d && d <= b.end);
  const set = (id: number, patch: Partial<CSession>, rule: SessionEdit["rule"], reason: string) => {
    const s = cur.get(id)!;
    Object.assign(s, patch);
    if (patch.workout && !patch.type) s.type = patch.workout.type;
    edits.set(id, { rule, reason });
  };
  const list = () => [...cur.values()];

  // 1. layout
  if (passes.layout) {
    for (const s of list().filter(editable).sort((a, b) => a.date.localeCompare(b.date))) {
      const b = blockOn(s.date);
      if (!b) continue;
      const min = minutes(s.workout, z);
      const label = b.note ? ` (${b.note})` : "";
      if (b.kind === "illness") {
        if (s.type !== "rest") set(s.id, { workout: REST, type: "rest" }, "block", `Ill${label}: rest.`);
        continue;
      }
      if (b.kind === "travel") {
        const noRun = b.missing.includes("run");
        if (s.workout.sport === "swimming" && b.missing.includes("pool")) {
          if (!noRun) set(s.id, { workout: easyRun(r5(min * 0.7)) }, "block", `Travel${label}, no pool: an easy run instead.`);
          else set(s.id, { status: "skipped" }, "block", `Travel${label}: no pool.`);
        } else if ((s.workout.key === "strength_gym" || s.workout.key === "strength_heavy") && b.missing.includes("gym")) set(s.id, { workout: workoutByKey("strength_home") as Workout }, "block", `Travel${label}, no gym: strength at home instead.`);
        else if (s.workout.sport === "cycling" && b.missing.includes("bike")) {
          if (!noRun) set(s.id, { workout: easyRun(r5(min * 0.7)) }, "block", `Travel${label}, no bike: an easy run instead.`);
          else set(s.id, { status: "skipped" }, "block", `Travel${label}: no bike.`);
        } else if (noRun && isRun(s)) {
          if (KEY.includes(s.type) && relocate(s, `Travel${label}, no running`)) continue;
          if (!b.missing.includes("bike") || !b.missing.includes("gym")) set(s.id, { workout: crossEasy(r5(Math.min(60, min))), type: "cross" }, "block", `Travel${label}, no running: easy cross-training instead.`);
          else set(s.id, { status: "skipped" }, "block", `Travel${label}, no running.`);
        }
        continue;
      }
      // heavy work week: the week's first key session stays, everything else 45 min at most, no second sessions
      const weekKeys = list()
        .filter((o) => mondayOf(o.date) === mondayOf(s.date) && KEY.includes(o.type) && o.status === "planned" && blockOn(o.date)?.kind === "work")
        .sort((a, c) => a.date.localeCompare(c.date) || a.slot.localeCompare(c.slot));
      const sameDay = list().filter((o) => o.date === s.date && o.status === "planned" && o.id !== s.id);
      if (s.slot === "pm" && sameDay.length) set(s.id, { status: "skipped" }, "block", `Heavy work week${label}: one session a day.`);
      else if (KEY.includes(s.type) && weekKeys[0]?.id !== s.id) {
        if (s.type === "long") set(s.id, { workout: longRun(Math.min(75, r5(min))) }, "block", `Heavy work week${label}: long run capped at 75 min.`);
        else set(s.id, { workout: easyRun(Math.min(45, r5(min))) }, "block", `Heavy work week${label}: one key session this week; this one becomes easy.`);
      } else if (!KEY.includes(s.type) && min > 46 && s.type !== "rest") {
        set(s.id, { workout: isRun(s) ? easyRun(45) : { ...s.workout, blocks: [{ kind: "active", label: "Shortened", seconds: 45 * 60, zone: "easy" }], name: `${s.workout.name}, 45 min` } }, "block", `Heavy work week${label}: 45 min at most.`);
      }
    }
    // Days you've asked to keep free: the session moves to a free day of the week (an evening one to the morning).
    for (const a of input.avoid ?? []) {
      for (const s of list().filter((o) => editable(o) && !edits.has(o.id) && o.type !== "rest" && new Date(`${o.date}T00:00:00Z`).getUTCDay() === a.weekday && (a.slot === "any" || o.slot === "pm"))) {
        const others = list().filter((o) => o.date === s.date && o.id !== s.id && o.status === "planned");
        if (a.slot === "pm" && !others.length) {
          set(s.id, { slot: "am" }, "move", `You asked to ${a.text.toLowerCase()}: moved to the morning.`);
          continue;
        }
        if (!relocate(s, `You asked to ${a.text.toLowerCase()}`, true)) problems.push(`Couldn't move ${s.workout.name} off ${dayLabel(s.date)}: no free day that week fits the rules.`);
      }
    }

    // Coming back after illness: three easier days.
    for (const b of input.blocks.filter((x) => x.kind === "illness")) {
      for (let i = 1; i <= 3; i++) {
        const d = addDays(b.end, i);
        for (const s of list().filter((o) => o.date === d && editable(o) && !blockOn(o.date))) {
          const min = minutes(s.workout, z);
          if (QUALITY.includes(s.type)) set(s.id, { workout: easyRun(Math.min(40, r5(min))) }, "block", `Day ${i} back after illness: easy only.`);
          else if (s.type === "long") set(s.id, { workout: longRun(r5(min * 0.7)) }, "block", `Day ${i} back after illness: long run cut 30%.`);
          else if (min > 40 && isRun(s)) set(s.id, { workout: easyRun(40) }, "block", `Day ${i} back after illness: 40 min at most.`);
        }
      }
    }
  }

  // 2. pick: key sessions at your level
  if (passes.pick && input.levels) {
    for (const s of list().filter((o) => editable(o) && KEY.includes(o.type) && !edits.has(o.id))) {
      const wl = workoutLevel(s.workout, z);
      if (!wl) continue;
      const L = input.levels[wl.zone].level;
      if (wl.zone === "long" && wl.level <= L + 1) continue; // long runs only ever shortened, when well above your level
      const w = atLevel(s.workout, wl.zone === "long" ? L + 1 : L, z);
      const nl = workoutLevel(w, z)?.level ?? wl.level;
      if (w.key === s.workout.key || Math.abs(nl - wl.level) < 0.4) continue;
      set(s.id, { workout: w }, "level", `Matched to your ${ZONE_LABEL[wl.zone].toLowerCase()} level ${L.toFixed(1)}: ${s.workout.name} (level ${wl.level.toFixed(1)}) → ${w.name} (level ${nl.toFixed(1)}).`);
    }
  }

  // 3. check and repair
  const before = new Set(scheduleProblems(input.sessions, z, input.weekCaps).map((p) => p.key));
  for (let round = 0; round < 40; round++) {
    const ps = scheduleProblems(list(), z, input.weekCaps);
    if (!ps.length) break;
    let fixed = false;
    for (const p of ps) {
      // A clash the compiler made: undo the latest of its edits involved.
      const mine = p.ids.filter((id) => edits.has(id) && editable(orig.get(id)!)).sort((a, c) => cur.get(c)!.date.localeCompare(cur.get(a)!.date));
      if (mine.length && !before.has(p.key)) {
        const id = mine[0];
        const was = edits.get(id)!;
        Object.assign(cur.get(id)!, orig.get(id)!);
        edits.delete(id);
        problems.push(`Left ${orig.get(id)!.workout.name} on ${dayLabel(orig.get(id)!.date)} as planned: the change (${was.reason.replace(/\.$/, "")}) would break a rule. ${p.text}`);
        fixed = true;
        break;
      }
      if (p.key.startsWith("cap:")) {
        // Trim the longest editable easy run in the week by 10 min.
        const easy = p.ids.map((id) => cur.get(id)!).filter((s) => editable(s) && (s.type === "easy" || s.type === "strides") && minutes(s.workout, z) > 25).sort((a, c) => minutes(c.workout, z) - minutes(a.workout, z))[0];
        if (easy) {
          set(easy.id, { workout: easyRun(r5(minutes(easy.workout, z) - 10)) }, "repair", "Shortened to keep the week under its running cap.");
          fixed = true;
          break;
        }
        continue;
      }
      // Heavy legs too close to quality or a race: strength at home instead.
      if (p.key.startsWith("heavy")) {
        const h = p.ids.map((id) => cur.get(id)!).find((s) => editable(s) && isHeavyLegs(s));
        if (h) {
          set(h.id, { workout: workoutByKey("strength_home") as Workout }, "repair", `Lighter strength: ${p.text}`);
          fixed = true;
          break;
        }
      }
      // A clash already in the plan: make the later editable hard session easy.
      const later = p.ids.map((id) => cur.get(id)!).filter((s) => editable(s) && HARD_DAY.includes(s.type)).sort((a, c) => c.date.localeCompare(a.date))[0];
      if (later) {
        const min = minutes(later.workout, z);
        set(later.id, { workout: easyRun(Math.min(60, r5(min))) }, "repair", `Made easy: ${p.text}`);
        fixed = true;
        break;
      }
    }
    if (!fixed) {
      for (const p of ps) if (!problems.some((x) => x.includes(p.text))) problems.push(`Can't fix: ${p.text}`);
      break;
    }
  }

  // 4. emit
  const out: SessionEdit[] = [];
  for (const [id, e] of edits) {
    const b = orig.get(id)!;
    const a = cur.get(id)!;
    if (b.date === a.date && b.slot === a.slot && b.status === a.status && b.workout.key === a.workout.key && b.workout.name === a.workout.name) continue;
    out.push({ id, before: b, after: { ...a }, rule: e.rule, reason: e.reason });
  }
  out.sort((x, y) => x.after.date.localeCompare(y.after.date) || x.id - y.id);
  return { edits: out, lines: out.map(describeEdit), problems };

  /** Move a key session to a free day of its week; the easy run there takes its place (or is dropped). */
  function relocate(s: CSession, why: string, emptyOnly = false): boolean {
    const mon = mondayOf(s.date);
    const avoided = (d: string) => (input.avoid ?? []).some((a) => a.slot === "any" && new Date(`${d}T00:00:00Z`).getUTCDay() === a.weekday);
    for (let i = 0; i < 7; i++) {
      const d = addDays(mon, i);
      if (d === s.date || d < today || d < from || d > to || blockOn(d) || avoided(d)) continue;
      const there = list().filter((o) => o.date === d && o.status === "planned");
      if (emptyOnly && there.length) continue;
      if (there.some((o) => !editable(o) || HARD_DAY.includes(o.type) || o.type === "strength")) continue;
      const trial = list().map((o) => (o.id === s.id ? { ...o, date: d } : there.some((t) => t.id === o.id) ? { ...o, status: "skipped" } : o));
      const was = new Set(scheduleProblems(list(), z, input.weekCaps).map((p) => p.key));
      if (scheduleProblems(trial, z, input.weekCaps).some((p) => !was.has(p.key) && p.ids.includes(s.id))) continue;
      const from0 = s.date;
      set(s.id, { date: d }, "move", `${why} on ${dayLabel(from0)}: moved to ${dayLabel(d)} to keep the week's load.`);
      for (const o of there) set(o.id, { status: "skipped" }, "move", `Made room for ${s.workout.name}, moved here from ${dayLabel(from0)}.`);
      return true;
    }
    return false;
  }
}

export function describeEdit(e: SessionEdit): string {
  const b = e.before;
  const a = e.after;
  if (a.status === "skipped" && b.status !== "skipped") return `${dayLabel(b.date)}: ${b.workout.name} dropped. ${e.reason}`;
  if (a.date !== b.date) return `${b.workout.name}: ${dayLabel(b.date)} → ${dayLabel(a.date)}. ${e.reason}`;
  if (a.slot !== b.slot) return `${dayLabel(a.date)}: ${b.workout.name}, ${b.slot === "pm" ? "evening" : b.slot} → ${a.slot === "am" ? "morning" : a.slot}. ${e.reason}`;
  return `${dayLabel(a.date)}: ${b.workout.name} → ${a.workout.name}. ${e.reason}`;
}
