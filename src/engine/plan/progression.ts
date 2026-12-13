// Progression levels per zone, and how one session moves them.
//
// After a graded session (reps marked hit, close or missed against the plan):
//   - 2 or more reps missed, or under 70% of reps on or near target → down 0.3
//   - every rep on target (at most one close) and RPE no higher than expected →
//     up, by at most 0.5: more when the session was above your level, less
//     when it was below it; no rise from a session 1 level or more under yours
//   - RPE 2 or more above what the level should feel like → no rise, and down
//     0.2 if a rep was missed too
//   - otherwise the level holds
// Long runs: finished (95%+ of planned) with decoupling under 5% → up 0.3;
// under 80% finished or decoupling over 8% → down 0.3.
// Without the zone for 14 days a level slowly fades: 0.1 for every 7 days past
// that, never below 1. Detraining is slow at first (Mujika & Padilla 2000),
// so the fade is gentle.
import { addDays, daysBetween } from "../metrics/dates.ts";
import { expectedRpe, PROG_ZONES, ZONE_LABEL, type ProgZone } from "./levels.ts";

export type LevelState = { level: number; updatedOn: string; lastSessionOn: string | null; reason: string };
export type Levels = Record<ProgZone, LevelState>;

const r1 = (x: number) => Math.round(x * 10) / 10;
const clamp = (x: number) => r1(Math.min(10, Math.max(1, x)));

export const DEFAULT_LEVELS: Record<ProgZone, number> = { threshold: 3, vo2: 2, long: 3 };

export function defaultLevels(today: string): Levels {
  return Object.fromEntries(PROG_ZONES.map((z) => [z, { level: DEFAULT_LEVELS[z], updatedOn: today, lastSessionOn: null, reason: "Starting level" }])) as Levels;
}

export type SessionOutcome = {
  date: string;
  zone: ProgZone;
  plannedLevel: number;
  /** Interval grades; null for an ungraded session. */
  reps: { total: number; hit: number; close: number; missed: number } | null;
  rpe: number | null;
  /** Long runs: done ÷ planned time, and decoupling %. */
  completion?: number | null;
  decouplingPct?: number | null;
  /** For the reason, e.g. "Tue 5 × 6 min". */
  label: string;
};

export type LevelChange = { zone: ProgZone; from: number; to: number; reason: string };

export function applyOutcome(cur: LevelState, o: SessionOutcome): { state: LevelState; change: LevelChange } {
  const L = cur.level;
  let delta = 0;
  let why = "";
  if (o.zone === "long") {
    const c = o.completion ?? null;
    const d = o.decouplingPct ?? null;
    if ((c !== null && c < 0.8) || (d !== null && d > 8)) {
      delta = -0.3;
      why = c !== null && c < 0.8 ? `${o.label} cut to ${Math.round(c * 100)}% of planned` : `${o.label} drifted ${d!.toFixed(1)}% (heart rate against pace)`;
    } else if ((c === null || c >= 0.95) && d !== null && d < 5 && o.plannedLevel >= L - 1) {
      delta = 0.3;
      why = `${o.label} finished steady (drift ${d.toFixed(1)}%)`;
    } else why = `${o.label}: level holds`;
  } else if (o.reps && o.reps.total > 0) {
    const { total, hit, close, missed } = o.reps;
    const exp = expectedRpe(o.zone);
    const tooHard = o.rpe !== null && o.rpe >= exp + 2;
    if (missed >= 2 || (hit + close) / total < 0.7) {
      delta = -0.3;
      why = `${o.label}: ${missed} of ${total} reps missed`;
    } else if (tooHard) {
      delta = missed >= 1 ? -0.2 : 0;
      why = `${o.label} felt harder than expected (RPE ${o.rpe}, about ${exp} expected)`;
    } else if (missed === 0 && close <= 1) {
      if (o.plannedLevel <= L - 1) why = `${o.label}: all reps on target, but below your level`;
      else {
        delta = Math.min(0.5, Math.max(0.1, 0.3 + (o.plannedLevel - L) * 0.4));
        why = `${o.label}: all ${total} reps on target${o.rpe !== null ? ` at RPE ${o.rpe}` : ""}`;
      }
    } else why = `${o.label}: ${hit} of ${total} on target, level holds`;
  } else why = `${o.label}: not graded (no planned targets), level holds`;
  const to = clamp(L + delta);
  return {
    state: { level: to, updatedOn: o.date, lastSessionOn: o.date, reason: why },
    change: { zone: o.zone, from: L, to, reason: why },
  };
}

/** Fade levels for zones not trained for over 14 days. Returns only the zones that changed. */
export function decay(levels: Levels, today: string): LevelChange[] {
  const out: LevelChange[] = [];
  for (const z of PROG_ZONES) {
    const s = levels[z];
    if (!s.lastSessionOn) continue;
    const since = daysBetween(s.lastSessionOn, today);
    if (since <= 14) continue;
    // Fade already applied up to updatedOn; add 0.1 per further 7 days.
    const fromDay = s.updatedOn > addDays(s.lastSessionOn, 14) ? s.updatedOn : addDays(s.lastSessionOn, 14);
    const weeks = Math.floor(daysBetween(fromDay, today) / 7);
    if (weeks < 1) continue;
    const to = clamp(s.level - 0.1 * weeks);
    if (to === s.level) continue;
    out.push({ zone: z, from: s.level, to, reason: `No ${ZONE_LABEL[z].toLowerCase()} session for ${since} days` });
    levels[z] = { ...s, level: to, updatedOn: addDays(fromDay, weeks * 7), reason: out[out.length - 1].reason };
  }
  return out;
}

/** Starting levels from history: the best recent session in each zone, a little under it, older sessions counting less. */
export function seedLevels(history: { date: string; zone: ProgZone; level: number }[], today: string): Levels {
  const lv = defaultLevels(today);
  for (const z of PROG_ZONES) {
    const recent = history.filter((h) => h.zone === z && daysBetween(h.date, today) <= 84);
    if (!recent.length) continue;
    const best = recent.map((h) => h.level - 0.5 - Math.max(0, daysBetween(h.date, today) - 28) / 56).reduce((a, b) => Math.max(a, b));
    const last = recent.map((h) => h.date).sort().at(-1)!;
    lv[z] = { level: clamp(Math.max(1, best)), updatedOn: today, lastSessionOn: last, reason: `From your sessions since ${addDays(today, -84)}` };
  }
  return lv;
}
