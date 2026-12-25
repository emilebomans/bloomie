import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { readinessFor, type HealthDay } from "../../engine/metrics/readiness.ts";
import { num } from "../../engine/shared/format.ts";
import { hrBands, latestZones, type ZoneRow } from "./zones.ts";
import { totals, workoutByKey, type PlanZones, type SessionType, type Workout } from "../../engine/plan/library.ts";
import { morningRules, type DaySession } from "../../engine/plan/rules.ts";
import { applyPlanChange, type PlanOp } from "./plan-changes.ts";
import { checkinFlags } from "../../engine/metrics/readiness2.ts";
import type { PlanWeek } from "../../engine/plan/generator.ts";

export type SessionRow = {
  id: number;
  plan_id: number | null;
  date: string;
  slot: "am" | "pm" | "single";
  session_type: SessionType;
  title: string | null;
  workout_key: string | null;
  phase: string | null;
  structure: { workout?: Workout };
  status: "planned" | "done" | "skipped" | "moved";
  reason: string | null;
  rule: string | null;
  original: { session_type: SessionType; title: string | null; structure: { workout?: Workout }; planned_duration_s: number | null; planned_tss: number | null } | null;
  adjusted_on: string | null;
  created_by: "rules" | "chat" | "user";
  variant?: "productive" | "stretch" | "recovery" | "maintenance" | null;
  level?: number | null;
  planned_duration_s: number | null;
  planned_distance_m: number | null;
  planned_tss: number | null;
  /** Local clock time "HH:MM:SS" (used by Nutrition and the watch); null = the slot's default. */
  start_time?: string | null;
};

export const SESSION_COLS =
  "id, plan_id, date, slot, session_type, title, workout_key, phase, structure, status, reason, rule, original, adjusted_on, created_by, planned_duration_s, planned_distance_m, planned_tss, variant, level, start_time";

export function planZones(z: ZoneRow | null): PlanZones {
  const b = hrBands(z);
  return { lt1: b.lt1, lthr: b.lthr, thresholdPace: num(z?.threshold_pace_s_per_km) ?? 290 };
}

/** The workout a session holds, falling back to its library key. */
export function sessionWorkout(s: Pick<SessionRow, "structure" | "workout_key" | "title">): Workout | null {
  return s.structure?.workout ?? (s.workout_key ? workoutByKey(s.workout_key) : null);
}

export async function loadSessions(db: SupabaseClient, from: string, to: string): Promise<SessionRow[]> {
  const { data, error } = await db.from("plan_sessions").select(SESSION_COLS).gte("date", from).lte("date", to).order("date").order("slot");
  if (error) throw new Error(`Plan sessions: ${error.message}`);
  return (data ?? []).map((r) => ({ ...r, planned_duration_s: num(r.planned_duration_s), planned_tss: num(r.planned_tss), planned_distance_m: num(r.planned_distance_m) })) as SessionRow[];
}

export type PlanRow = { id: number; name: string; template: string; event_id: number | null; start_date: string; end_date: string; settings: Record<string, unknown>; weeks: PlanWeek[]; status: string; created_at: string };

export async function activePlan(db: SupabaseClient): Promise<PlanRow | null> {
  const { data } = await db.from("plans").select("id, name, template, event_id, start_date, end_date, settings, weeks, status, created_at").eq("status", "active").order("created_at", { ascending: false }).limit(1);
  return (data?.[0] as PlanRow | undefined) ?? null;
}

export type MorningResult = { checked: number; changed: number; waiting: boolean };

/**
 * Runs the morning rules on today's planned sessions, once a day, after
 * last night's data is in. Works with the user's client (RLS) or the admin
 * client with userId (the cron job).
 */
export async function applyMorningRules(db: SupabaseClient, today: string, userId?: string, opts: { force?: boolean } = {}): Promise<MorningResult> {
  // With the admin client, filter to the one user; with the user's client, RLS does it.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const own = (q: any) => (userId ? q.eq("user_id", userId) : q);
  const { data: rows, error } = await own(db.from("plan_sessions").select(SESSION_COLS).eq("date", today).eq("status", "planned"));
  if (error) throw new Error(`Morning rules: ${error.message}`);
  // force (after a check-in): look again at sessions the rules checked but didn't change.
  const pending = ((rows ?? []) as SessionRow[]).filter((r) => r.adjusted_on !== today || (opts.force && (!r.original || (r.rule ?? "").startsWith("compiler.")) && r.rule !== "kept"));
  if (!pending.length) return { checked: 0, changed: 0, waiting: false };

  const [health, load, logs, zoneRes] = await Promise.all([
    own(db.from("daily_health").select("date, hrv_ms, resting_hr, sleep_h").gte("date", addDays(today, -61)).lte("date", today)),
    own(db.from("daily_load").select("date, tsb").lte("date", today)).order("date", { ascending: false }).limit(1),
    own(db.from("daily_log").select("date, illness, pain, sleep_quality, fatigue, soreness, stress, mood").gte("date", addDays(today, -1)).lte("date", today)),
    userId ? own(db.from("zones").select("id, valid_from, lthr, resting_hr, max_hr, lt1_hr, threshold_pace_s_per_km, notes")).order("valid_from", { ascending: false }).limit(1) : null,
  ]);
  const hist: HealthDay[] = ((health.data ?? []) as { date: string; hrv_ms: number | null; resting_hr: number | null; sleep_h: number | null }[]).map((h) => ({ date: String(h.date), hrvMs: num(h.hrv_ms), restingHr: num(h.resting_hr), sleepH: num(h.sleep_h) }));
  const todayRow = hist.find((h) => h.date === today);
  const logsRows = (logs.data ?? []) as { date: string; illness: boolean; pain: boolean; sleep_quality: number | null; fatigue: number | null; soreness: number | null; stress: number | null; mood: number | null }[];
  const ci = logsRows.find((x) => String(x.date) === today);
  const extraFlags = checkinFlags(ci ? { sleepQuality: num(ci.sleep_quality), fatigue: num(ci.fatigue), soreness: num(ci.soreness), stress: num(ci.stress), mood: num(ci.mood), illness: !!ci.illness, pain: !!ci.pain } : null);
  const illness = logsRows.some((l) => l.illness);
  const pain = logsRows.some((l) => l.pain);
  // Wait for last night's data, unless a log or the check-in already decides the day.
  if (!todayRow || (todayRow.hrvMs === null && todayRow.sleepH === null)) {
    if (!illness && !pain && !extraFlags.length) return { checked: 0, changed: 0, waiting: true };
  }
  const zones = userId ? ((zoneRes?.data?.[0] as ZoneRow | undefined) ?? null) : await latestZones(db);
  const z = planZones(zones);
  const tsb = num((load.data?.[0] as { tsb: number } | undefined)?.tsb);

  const day: DaySession[] = pending.map((r) => ({ id: r.id, slot: r.slot, type: r.session_type, workout: sessionWorkout(r) ?? (workoutByKey("easy_30") as Workout) }));
  const out = morningRules(day, { readiness: readinessFor(today, hist), tsb, illness, pain, extraFlags }, z);

  let changed = 0;
  const ops: PlanOp[] = [];
  const reasons: string[] = [];
  for (const a of out) {
    const r = pending.find((x) => x.id === a.id) as SessionRow;
    const patch: Record<string, unknown> = { adjusted_on: today };
    if (a.changed) {
      changed++;
      const t = totals(a.workout, z);
      patch.original = r.original ?? { session_type: r.session_type, title: r.title, structure: r.structure, planned_duration_s: r.planned_duration_s, planned_tss: r.planned_tss };
      patch.session_type = a.type;
      patch.title = a.workout.name;
      patch.structure = { ...r.structure, workout: a.workout };
      patch.workout_key = a.workout.key;
      patch.planned_duration_s = t.seconds;
      patch.planned_distance_m = a.workout.sport === "running" ? t.metres : null;
      patch.planned_tss = t.tss;
      patch.reason = a.reason;
      patch.rule = a.rule;
      if (a.reason) reasons.push(a.reason);
    }
    ops.push({ op: "update", table: "plan_sessions", id: a.id, patch });
  }
  // Sessions the rules only looked at change nothing but adjusted_on, so they leave no version.
  if (ops.length) {
    try {
      await applyPlanChange(db, ops, { source: "rule", reason: [...new Set(reasons)].join(" ") || null, userId });
    } catch (e) {
      throw new Error(`Morning rules: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { checked: out.length, changed, waiting: false };
}

/** Turns plan edits (from the check-in or "Not feeling 100%") into plan-change operations, keeping each session's original. */
export function editsToOps(edits: { id: number; type: SessionType; workout: Workout; rule: string; reason: string }[], rows: SessionRow[], z: PlanZones, today: string): PlanOp[] {
  return edits.flatMap((e) => {
    const r = rows.find((x) => x.id === e.id);
    if (!r) return [];
    const t = totals(e.workout, z);
    return [
      {
        op: "update" as const,
        table: "plan_sessions" as const,
        id: e.id,
        patch: {
          session_type: e.type,
          title: e.workout.name,
          workout_key: e.workout.key,
          structure: { ...r.structure, workout: e.workout },
          planned_duration_s: t.seconds,
          planned_distance_m: e.workout.sport === "running" ? t.metres : null,
          planned_tss: t.tss,
          original: r.original ?? { session_type: r.session_type, title: r.title, structure: r.structure, planned_duration_s: r.planned_duration_s, planned_tss: r.planned_tss },
          rule: e.rule,
          reason: e.reason.slice(0, 500),
          // Today's session counts as looked at, so the morning rules don't stack another change on it.
          ...(r.date === today ? { adjusted_on: today } : {}),
        },
      },
    ];
  });
}

/** Planned sessions as the adapt engine sees them. */
export function toPlanDays(rows: SessionRow[]) {
  return rows.map((r) => ({ id: r.id, date: r.date, slot: r.slot, type: r.session_type, workout: sessionWorkout(r) ?? (workoutByKey("easy_30") as Workout), status: r.status }));
}
