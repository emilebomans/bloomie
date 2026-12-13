// How long a planned session holds in the calendar, and when (Sprint 15+).
//
//   start = the session's time (set, dragged, or the default for its slot)
//   [ before ]  changing, travel to the start / gym / pool
//   [ warm-up ] from the workout (library sessions carry it; hand-made
//               quality sessions get the sport's default)
//   [ main ]
//   [ cool-down ]
//   [ after ]   stretching, shower, travel back
//
// Rounded to 5 minutes. Two sessions on one day never overlap: a later one
// starts when the earlier one's block ends.
import { totals, isRepeat, type Block, type PlanZones, type SessionType, type Workout } from "../plan/library.ts";
import { zoned } from "./ics.ts";

export type Family = "run" | "bike" | "swim" | "strength" | "other";
export type Buffers = Record<Family, { before: number; after: number }>;
export type CalendarSettings = {
  enabled: boolean;
  workEmail: string | null;
  /** Shown to anyone who can see the event; private events show only "busy" to colleagues. */
  title: string;
  /** Add the session name after the title, e.g. "Training · Easy run 45 min". */
  showSessionName: boolean;
  private: boolean;
  times: { am: string; pm: string; single: string };
  buffers: Buffers;
  /** Days ahead that get invites. */
  horizonDays: number;
  location: string | null;
};

export const DEFAULT_CALENDAR: CalendarSettings = {
  enabled: false,
  workEmail: null,
  title: "Training",
  showSessionName: true,
  private: true,
  times: { am: "07:00", pm: "18:30", single: "18:30" },
  buffers: {
    run: { before: 10, after: 20 },
    bike: { before: 15, after: 20 },
    swim: { before: 25, after: 25 },
    strength: { before: 20, after: 25 },
    other: { before: 10, after: 15 },
  },
  horizonDays: 14,
  location: null,
};

/** Warm-up and cool-down a hand-made quality session gets when its workout has none (minutes). */
export const DEFAULT_WU_CD: Record<Family, [number, number]> = { run: [15, 10], bike: [15, 10], swim: [10, 5], strength: [10, 5], other: [10, 5] };

const QUALITY: SessionType[] = ["threshold", "hard", "race"];

export function familyOf(w: Workout | null, type: SessionType): Family {
  if (w?.sport === "running") return "run";
  if (w?.sport === "cycling") return "bike";
  if (w?.sport === "swimming") return "swim";
  if (type === "strength" || type === "core") return "strength";
  return w ? "other" : type === "cross" ? "other" : "run";
}

export type SessionIn = {
  id: number;
  date: string;
  slot: "am" | "pm" | "single";
  startTime: string | null; // "HH:MM" local
  type: SessionType;
  title: string;
  plannedSeconds: number | null;
  workout: Workout | null;
};

export type BlockPlan = {
  sessionId: number;
  start: Date;
  end: Date;
  localStart: string; // HH:MM
  parts: { before: number; warmup: number; main: number; cooldown: number; after: number }; // minutes
  family: Family;
  summary: string;
  description: string;
};

const r5 = (m: number) => Math.max(0, Math.round(m / 5) * 5);

/** Warm-up, main and cool-down minutes of a workout (top-level steps marked warm-up or cool-down). */
export function workoutParts(w: Workout | null, totalSeconds: number, family: Family, type: SessionType): { warmup: number; main: number; cooldown: number } {
  let wu = 0;
  let cd = 0;
  for (const b of (w?.blocks ?? []) as Block[]) {
    if (isRepeat(b)) continue;
    if (b.kind === "warmup") wu += b.seconds ?? 0;
    else if (b.kind === "cooldown") cd += b.seconds ?? 0;
  }
  let main = Math.max(0, totalSeconds - wu - cd);
  if (wu === 0 && cd === 0 && QUALITY.includes(type)) {
    // A hand-made quality session: the duration given is the work; add a warm-up and cool-down around it.
    const [dw, dc] = DEFAULT_WU_CD[family];
    wu = dw * 60;
    cd = dc * 60;
    main = totalSeconds;
  }
  return { warmup: Math.round(wu / 60), main: Math.round(main / 60), cooldown: Math.round(cd / 60) };
}

const addMin = (hhmm: string, min: number) => {
  const [h, m] = hhmm.split(":").map(Number);
  const t = h * 60 + m + min;
  return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Calendar blocks for a set of planned sessions (any days), with same-day sessions kept apart. */
export function planBlocks(sessions: SessionIn[], s: CalendarSettings, zones: PlanZones, timeZone: string): BlockPlan[] {
  const out: BlockPlan[] = [];
  const byDay = new Map<string, SessionIn[]>();
  for (const x of sessions) {
    if (x.type === "rest") continue;
    byDay.set(x.date, [...(byDay.get(x.date) ?? []), x]);
  }
  for (const [date, list] of [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const withTime = list.map((x) => ({ x, t: x.startTime ?? s.times[x.slot] })).sort((a, b) => a.t.localeCompare(b.t) || a.x.id - b.x.id);
    let freeFrom = -1; // minutes of day when the previous block ends
    for (const { x, t } of withTime) {
      const fam = familyOf(x.workout, x.type);
      const total = x.plannedSeconds ?? (x.workout ? totals(x.workout, zones).seconds : 0);
      if (!total) continue;
      const wp = workoutParts(x.workout, total, fam, x.type);
      const buf = s.buffers[fam];
      const startMin = Math.max(toMin(t), freeFrom);
      const length = r5(buf.before + wp.warmup + wp.main + wp.cooldown + buf.after);
      if (startMin + length > 24 * 60) continue; // would run past midnight: leave it out rather than mis-place it
      const localStart = addMin("00:00", startMin);
      const start = zoned(date, localStart, timeZone);
      const end = new Date(start.getTime() + length * 60000);
      freeFrom = startMin + length;
      const name = x.workout?.name ?? x.title;
      out.push({
        sessionId: x.id,
        start,
        end,
        localStart,
        parts: { before: buf.before, ...wp, after: buf.after },
        family: fam,
        summary: s.showSessionName ? `${s.title} · ${name}` : s.title,
        description: describe(name, { before: buf.before, ...wp, after: buf.after }),
      });
    }
  }
  return out;
}

export function describe(name: string, p: BlockPlan["parts"]): string {
  const lines = [
    name,
    "",
    `${p.before} min  getting ready and getting there`,
    ...(p.warmup ? [`${p.warmup} min  warm-up`] : []),
    `${p.main} min  ${p.warmup || p.cooldown ? "main set" : "session"}`,
    ...(p.cooldown ? [`${p.cooldown} min  cool-down`] : []),
    `${p.after} min  stretching, shower, getting back`,
    "",
    "Planned by Bloomie. To move it, use Propose new time: Bloomie checks the plan and moves it if it fits. Declining tells Bloomie you can't make it.",
  ];
  return lines.join("\n");
}

/** A short fingerprint of what the invite says, to send only real changes. */
export function blockHash(b: Pick<BlockPlan, "start" | "end" | "summary" | "description">, extra = ""): string {
  const s = `${b.start.toISOString()}|${b.end.toISOString()}|${b.summary}|${b.description}|${extra}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

/**
 * A counter-proposal → the session's new date, local start time and workout length.
 * The proposed block keeps the same before/after buffers; the workout gets what's left, never more than planned.
 */
export function fromProposal(b: Pick<BlockPlan, "parts">, start: Date, end: Date, timeZone: string): { date: string; startTime: string; workoutMinutes: number; shortened: boolean } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(start);
  const g = (k: string) => parts.find((p) => p.type === k)?.value ?? "00";
  const date = `${g("year")}-${g("month")}-${g("day")}`;
  const startTime = `${g("hour")}:${g("minute")}`;
  const total = Math.round((end.getTime() - start.getTime()) / 60000);
  const planned = b.parts.warmup + b.parts.main + b.parts.cooldown;
  const room = total - b.parts.before - b.parts.after;
  const workoutMinutes = Math.max(0, Math.min(planned, room));
  return { date, startTime, workoutMinutes, shortened: room < planned - 2 };
}

export function validateSettings(x: Partial<CalendarSettings>): string[] {
  const p: string[] = [];
  if (x.workEmail != null && x.workEmail !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.workEmail)) p.push("That doesn't look like an email address.");
  for (const k of ["am", "pm", "single"] as const) if (x.times && !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.times[k])) p.push(`Time for ${k} must look like 07:00.`);
  if (x.buffers) for (const [f, v] of Object.entries(x.buffers)) if (!(v.before >= 0 && v.before <= 120 && v.after >= 0 && v.after <= 120)) p.push(`Buffers for ${f} must be 0 to 120 minutes.`);
  if (x.horizonDays != null && !(x.horizonDays >= 1 && x.horizonDays <= 42)) p.push("Days ahead must be 1 to 42.");
  if (x.title != null && !x.title.trim()) p.push("Give the event a title.");
  return p;
}
