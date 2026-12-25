import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { num } from "../../engine/shared/format.ts";
import { readinessFor } from "../../engine/metrics/readiness.ts";
import { sportFamily } from "../../engine/shared/sports.ts";
import { latestZones } from "../data/zones.ts";
import { activePlan, loadSessions, planZones, sessionWorkout, SESSION_COLS, type SessionRow } from "../data/plan.ts";
import { signals } from "../../engine/plan/rules.ts";
import { totals, type Workout } from "../../engine/plan/library.ts";
import type { PlanWeek } from "../../engine/plan/generator.ts";
import { applyPlanChange } from "../data/plan-changes.ts";
import { checkinFlags } from "../../engine/metrics/readiness2.ts";
import { BODY_PARTS, partLabel, type BodySpot } from "../../engine/plan/adapt.ts";
import { workoutFor, type Change, type GuardSession, type GuardState } from "../../engine/guard/guard.ts";

export async function guardState(db: SupabaseClient, today: string): Promise<GuardState> {
  const [sessions, plan, zones, health, load, logs, acts] = await Promise.all([
    loadSessions(db, addDays(today, -7), addDays(today, 63)),
    activePlan(db),
    latestZones(db),
    db.from("daily_health").select("date, hrv_ms, resting_hr, sleep_h").gte("date", addDays(today, -61)).lte("date", today),
    db.from("daily_load").select("tsb").lte("date", today).order("date", { ascending: false }).limit(1),
    db.from("daily_log").select("date, illness, pain, sleep_quality, fatigue, soreness, stress, mood, body_map").gte("date", addDays(today, -1)).lte("date", today),
    db.from("activities").select("sport, duration_s").gte("local_date", addDays(today, -27)).lte("local_date", today),
  ]);
  const z = planZones(zones);
  const r = readinessFor(
    today,
    ((health.data ?? []) as { date: string; hrv_ms: number | null; resting_hr: number | null; sleep_h: number | null }[]).map((h) => ({ date: h.date, hrvMs: num(h.hrv_ms), restingHr: num(h.resting_hr), sleepH: num(h.sleep_h) })),
  );
  const l = (logs.data ?? []) as { date: string; illness: boolean; pain: boolean; sleep_quality: number | null; fatigue: number | null; soreness: number | null; stress: number | null; mood: number | null; body_map: BodySpot[] | null }[];
  const ci = l.find((x) => String(x.date) === today);
  const extraFlags = checkinFlags(ci ? { sleepQuality: num(ci.sleep_quality), fatigue: num(ci.fatigue), soreness: num(ci.soreness), stress: num(ci.stress), mood: num(ci.mood), illness: !!ci.illness, pain: !!ci.pain } : null);
  const sig = signals({ readiness: r, tsb: num((load.data?.[0] as { tsb: number } | undefined)?.tsb), illness: false, pain: false, extraFlags });
  const sore = (ci?.body_map ?? []).filter((s) => s.severity >= 3 && BODY_PARTS.find((b) => b.key === s.part)?.lower).sort((a, b) => b.severity - a.severity)[0];
  const weekTargets: Record<string, number> = {};
  for (const w of (plan?.weeks ?? []) as PlanWeek[]) weekTargets[w.week_start] = w.hours;
  const runSec = ((acts.data ?? []) as { sport: string; duration_s: number | null }[]).filter((a) => sportFamily(a.sport) === "run").reduce((a, x) => a + Number(x.duration_s ?? 0), 0);
  return {
    today,
    sessions: sessions.map((s) => toGuard(s, z)),
    signals: sig,
    illnessOrPain: l.some((x) => x.illness || x.pain),
    weekTargets,
    recentRunHours: runSec / 3600 / 4,
    zones: z,
    soreSpot: sore ? { label: partLabel(sore), until: addDays(today, sore.trend === "better" ? 1 : 2) } : null,
  };
}

export function toGuard(s: SessionRow, z: ReturnType<typeof planZones>): GuardSession {
  const w = sessionWorkout(s);
  const t = w ? totals(w, z) : { seconds: s.planned_duration_s ?? 0, tss: s.planned_tss ?? 0 };
  return {
    id: s.id,
    date: s.date,
    slot: s.slot,
    type: s.session_type,
    title: s.title ?? w?.name ?? s.session_type,
    seconds: s.planned_duration_s ?? t.seconds,
    tss: s.planned_tss ?? t.tss,
    running: (w?.sport ?? "running") === "running" && !["strength", "core", "cross", "rest"].includes(s.session_type),
    status: s.status,
    sport: w?.sport ?? "running",
    key: w?.key ?? s.workout_key ?? undefined,
  };
}

/** Writes an accepted change. The caller has already checked it with checkChange. */
export async function applyChange(db: SupabaseClient, c: Change, z: ReturnType<typeof planZones>, note: string): Promise<void> {
  if (c.kind === "add") {
    const w = workoutFor(c.workout_key) as Workout;
    const t = totals(w, z);
    await applyPlanChange(db, [{ op: "insert", table: "plan_sessions", rows: [{
      date: c.date,
      slot: c.slot ?? "single",
      session_type: w.type,
      title: w.name,
      workout_key: w.key,
      structure: { workout: w },
      planned_duration_s: t.seconds,
      planned_distance_m: w.sport === "running" ? t.metres : null,
      planned_tss: t.tss,
      created_by: "chat",
      reason: note,
    }] }], { source: "coach", reason: note });
    return;
  }
  const { data } = await db.from("plan_sessions").select(SESSION_COLS).eq("id", c.session_id).maybeSingle();
  const s = data as SessionRow | null;
  if (!s) throw new Error("That session no longer exists.");
  const original = s.original ?? { session_type: s.session_type, title: s.title, structure: s.structure, planned_duration_s: s.planned_duration_s, planned_tss: s.planned_tss };
  let patch: Record<string, unknown>;
  if (c.kind === "swap") {
    const w = workoutFor(c.workout_key) as Workout;
    const t = totals(w, z);
    patch = { session_type: w.type, title: w.name, workout_key: w.key, structure: { ...s.structure, workout: w }, planned_duration_s: t.seconds, planned_distance_m: w.sport === "running" ? t.metres : null, planned_tss: t.tss, original, rule: "coach", reason: note, created_by: "chat" };
  } else if (c.kind === "move") {
    patch = { date: c.new_date, status: "planned", rule: "coach", reason: note, adjusted_on: null };
  } else {
    patch = { status: "skipped", rule: "coach", reason: note };
  }
  await applyPlanChange(db, [{ op: "update", table: "plan_sessions", id: c.session_id, patch }], { source: "coach", reason: note });
}
