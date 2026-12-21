// One snapshot of the athlete for a day: fitness, readiness, the plan, the
// top insights and the next race. Pages, the coach and (later) the summaries
// all read it, so they never disagree. Pure: src/lib/data/state.ts loads the
// inputs and stores the result in athlete_state.

import { readinessFor, type HealthDay, type Readiness } from "../metrics/readiness.ts";
import { acwr, readiness2, type Checkin, type Overnight, type Readiness2 } from "../metrics/readiness2.ts";
import type { BodySpot } from "../plan/adapt.ts";
import { daysBetween } from "../metrics/dates.ts";
import type { Evaluation } from "../insights/engine.ts";
import type { Severity } from "../insights/types.ts";

/** Bump when the shape or the calculation changes: stored snapshots with an older version are rebuilt. */
export const ENGINE_VERSION = 3; // 3: breathing rate in sleep and Body Battery (Sprint 17)

export type StateSession = { id: number; date: string; title: string; type: string; status: string; seconds: number | null; tss: number | null };
export type StateInsight = { key: string; title: string; severity: Severity; action: string };

export type AthleteState = {
  date: string;
  engineVersion: number;
  load: { ctl: number; atl: number; tsb: number; ramp7: number | null } | null;
  readiness: Readiness;
  /** The morning score and its parts (Sprint 10). */
  score: Readiness2;
  checkin: (Checkin & { bodyMap: BodySpot[]; at: string | null }) | null;
  plan: { today: StateSession[]; tomorrow: StateSession[] };
  insights: { daily: StateInsight | null; top: StateInsight[] };
  nextRace: { name: string; date: string; priority: string; daysTo: number } | null;
  zones: { lthr: number | null; lt1Hr: number | null; restingHr: number | null; thresholdPaceSPerKm: number | null } | null;
  threshold: { date: string; quality: string; csMps: number | null; lt2Mps: number | null; lthr: number | null } | null;
};

export type StateInput = {
  date: string;
  load: { ctl: number; atl: number; tsb: number; ramp7: number | null } | null;
  health: HealthDay[];
  /** Daily TSS for the last 28 days, for the load ratio. */
  recentLoad?: { date: string; tss: number }[];
  checkin?: (Checkin & { bodyMap: BodySpot[]; at: string | null }) | null;
  sessions: StateSession[];
  evaluation: Pick<Evaluation, "cards"> | null;
  daily: StateInsight | null;
  nextRace: { name: string; date: string; priority: string } | null;
  zones: AthleteState["zones"];
  threshold: AthleteState["threshold"];
  /** Sprint 17: breathing rate in sleep and Body Battery charged overnight. */
  overnight?: Overnight | null;
};

const r1 = (v: number | null) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

export function buildAthleteState(i: StateInput): AthleteState {
  const tomorrow = new Date(Date.parse(`${i.date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const top = (i.evaluation?.cards ?? [])
    .filter((c) => c.state === "open" || c.state === "working")
    .slice(0, 3)
    .map((c) => ({ key: c.key, title: c.title, severity: c.severity, action: c.chosenAction }));
  const readiness = readinessFor(i.date, i.health);
  const checkin = i.checkin ?? null;
  return {
    date: i.date,
    engineVersion: ENGINE_VERSION,
    load: i.load ? { ctl: r1(i.load.ctl) ?? 0, atl: r1(i.load.atl) ?? 0, tsb: r1(i.load.tsb) ?? 0, ramp7: r1(i.load.ramp7) } : null,
    readiness,
    score: readiness2(readiness, { acwr: i.recentLoad ? acwr(i.recentLoad, i.date) : null, tsb: i.load?.tsb ?? null }, checkin, i.overnight ?? null),
    checkin,
    plan: { today: i.sessions.filter((s) => s.date === i.date), tomorrow: i.sessions.filter((s) => s.date === tomorrow) },
    insights: { daily: i.daily, top },
    nextRace: i.nextRace ? { ...i.nextRace, daysTo: daysBetween(i.date, i.nextRace.date) } : null,
    zones: i.zones,
    threshold: i.threshold,
  };
}

/** A stored snapshot is stale when it's from an older engine, or anything happened after it was built (a sync, a log, a plan change). */
export function isStale(row: { engine_version: number; built_at: string } | null, lastChangeAt: string | null): boolean {
  if (!row) return true;
  if (row.engine_version !== ENGINE_VERSION) return true;
  return lastChangeAt !== null && Date.parse(lastChangeAt) > Date.parse(row.built_at);
}
