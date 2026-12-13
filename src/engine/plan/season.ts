// A season: A races in order, each built up to, then an automatic recovery
// block, then the next build starting from the fitness you carried over.
//
// Recovery after a race: 1 week after a sprint, Olympic or 10K; 2 weeks after a
// 70.3 or half marathon; 3 weeks after an Ironman or marathon. Easy only, at
// about 50% of the race block's peak hours. The next build starts at 80% of the
// previous block's peak hours (fitness carried over, minus what the recovery
// costs), and never below the hours you gave for the first block.
import { addDays, daysBetween } from "../metrics/dates.ts";
import { easyRun, totals, bikeEndurance, swimEndurance, type PlanZones, type Workout } from "./library.ts";
import { generatePlan, isTri, mondayOf, type GeneratedPlan, type PlanSettings, type PlanWeek, type TemplateKey } from "./generator.ts";
import { generateTri } from "./triathlon.ts";

export type SeasonRace = { eventId: number; name: string; date: string; template: TemplateKey; distanceM: number | null };
export type SeasonBlock = { kind: "build" | "recovery"; start: string; end: string; race: SeasonRace | null; startHours: number; peakHours: number };

export const RECOVERY_WEEKS: Record<TemplateKey, number> = { norwegian_base: 0, "10k": 1, half: 2, marathon: 3, tri_sprint: 1, tri_olympic: 1, tri_70_3: 2, tri_ironman: 3 };
export const MIN_BUILD_DAYS = 42;

export function generateAny(s: PlanSettings, z: PlanZones): GeneratedPlan {
  return isTri(s.template) ? generateTri(s, z) : generatePlan(s, z);
}

const totalHours = (w: PlanWeek) => (w.bySport ? w.bySport.swim + w.bySport.bike + w.bySport.run + w.bySport.strength : w.hours);

/** Easy recovery: alternate swim, bike and run for triathletes; easy runs every other day otherwise. */
function recoveryWeek(monday: string, from: string, hours: number, tri: boolean, z: PlanZones): GeneratedPlan["sessions"] {
  const out: GeneratedPlan["sessions"] = [];
  const days = tri ? [0, 1, 3, 5, 6] : [1, 3, 5, 6];
  const each = Math.max(20, Math.min(60, Math.round((hours * 60) / days.length / 5) * 5));
  days.forEach((d, i) => {
    const date = addDays(monday, d);
    if (date < from) return;
    const w: Workout = tri ? [swimEndurance(1200), bikeEndurance(each), easyRun(each)][i % 3] : easyRun(each);
    const t = totals(w, z);
    out.push({ date, slot: "single", type: w.type, phase: "recovery", workout: w, seconds: t.seconds, metres: t.metres, tss: t.tss });
  });
  return out;
}

export function buildSeason(races: SeasonRace[], base: Omit<PlanSettings, "template" | "startDate" | "eventDate" | "eventDistanceM">, startDate: string, z: PlanZones): GeneratedPlan & { blocks: SeasonBlock[]; skipped: { race: SeasonRace; why: string }[] } {
  const sorted = [...races].sort((a, b) => a.date.localeCompare(b.date));
  const blocks: SeasonBlock[] = [];
  const weeks: PlanWeek[] = [];
  const sessions: GeneratedPlan["sessions"] = [];
  const skipped: { race: SeasonRace; why: string }[] = [];
  let cursor = startDate;
  let hours = base.startHours;
  for (const r of sorted) {
    if (daysBetween(cursor, r.date) < MIN_BUILD_DAYS) {
      skipped.push({ race: r, why: `only ${daysBetween(cursor, r.date)} days after the previous block; a build needs ${MIN_BUILD_DAYS}. Race it as a B race inside the block, or move it.` });
      continue;
    }
    const s: PlanSettings = { ...base, template: r.template, startDate: cursor, eventDate: r.date, eventDistanceM: r.distanceM, startHours: hours, maxHours: Math.max(base.maxHours, hours) };
    const g = generateAny(s, z);
    const peak = Math.max(...g.weeks.map(totalHours));
    blocks.push({ kind: "build", start: cursor, end: r.date, race: r, startHours: hours, peakHours: Math.round(peak * 10) / 10 });
    for (const w of g.weeks) if (!weeks.some((x) => x.week_start === w.week_start)) weeks.push(w);
    sessions.push(...g.sessions);
    const recW = RECOVERY_WEEKS[r.template];
    const recStart = addDays(r.date, 1);
    const recEnd = addDays(r.date, recW * 7);
    if (recW > 0) {
      blocks.push({ kind: "recovery", start: recStart, end: recEnd, race: null, startHours: Math.round(peak * 5) / 10, peakHours: Math.round(peak * 5) / 10 });
      for (let mon = mondayOf(recStart); mon <= recEnd; mon = addDays(mon, 7)) {
        const ss = recoveryWeek(mon, recStart, peak * 0.5, isTri(r.template), z).filter((x) => x.date <= recEnd);
        sessions.push(...ss);
        const existing = weeks.find((x) => x.week_start === mon);
        const runH = Math.round((ss.filter((x) => x.workout.sport === "running").reduce((a, x) => a + x.seconds, 0) / 3600) * 10) / 10;
        if (existing) existing.hours = Math.round((existing.hours + runH) * 10) / 10;
        else weeks.push({ week_start: mon, phase: "recovery", hours: runH, tss: ss.reduce((a, x) => a + x.tss, 0), focus: "Recovery after the race: easy only" });
      }
    }
    cursor = addDays(recEnd, recW > 0 ? 1 : 1);
    hours = Math.max(base.startHours, Math.round(peak * 0.8 * 10) / 10);
  }
  weeks.sort((a, b) => a.week_start.localeCompare(b.week_start));
  sessions.sort((a, b) => a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot));
  return { weeks, sessions, blocks, skipped };
}

export type Marker = { label: string; before: number | null; after: number | null; unit: string; better: "up" | "down" };

/** A short story of a block from its markers. */
export function blockStory(b: SeasonBlock, m: Marker[], done: { planned: number; completed: number }): string {
  const parts: string[] = [];
  const pct = done.planned ? Math.round((done.completed / done.planned) * 100) : null;
  parts.push(`${b.kind === "build" ? `Build to ${b.race?.name ?? "the race"}` : "Recovery"}, ${b.start} to ${b.end}: ${pct !== null ? `${pct}% of planned sessions done` : "no planned sessions"}.`);
  const moved = m.filter((x) => x.before !== null && x.after !== null && x.before !== x.after);
  const better = moved.filter((x) => (x.better === "up" ? x.after! > x.before! : x.after! < x.before!));
  const worse = moved.filter((x) => !better.includes(x));
  if (better.length) parts.push(`Better: ${better.map((x) => `${x.label} ${x.before} → ${x.after}${x.unit}`).join(", ")}.`);
  if (worse.length) parts.push(`Lower: ${worse.map((x) => `${x.label} ${x.before} → ${x.after}${x.unit}`).join(", ")}.`);
  if (!moved.length) parts.push("No markers moved enough to read.");
  return parts.join(" ");
}
