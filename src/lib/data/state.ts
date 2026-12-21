// Loads, builds and stores the daily athlete snapshot (athlete_state).
import { sleepRespDelta } from "../../engine/metrics/health-ext.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { buildAthleteState, ENGINE_VERSION, isStale, type AthleteState, type StateInput, type StateSession } from "../../engine/state/state.ts";
import { dailyLine, evaluate } from "../../engine/insights/engine.ts";
import { loadInsightContext, loadResponses } from "./insights.ts";
import { latestZones } from "./zones.ts";
import type { BodySpot } from "../../engine/plan/adapt.ts";

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** userId only with the admin client (cron, scripts). */
export async function loadStateInput(db: SupabaseClient, date: string, userId?: string): Promise<StateInput> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const own = (q: any) => (userId ? q.eq("user_id", userId) : q);
  const [load, health, sessions, race, thr, zones, recent, log] = await Promise.all([
    own(db.from("daily_load").select("date, ctl, atl, tsb, ramp7").lte("date", date)).order("date", { ascending: false }).limit(1),
    own(db.from("daily_health").select("date, hrv_ms, resting_hr, sleep_h").gte("date", addDays(date, -61)).lte("date", date)).order("date"),
    own(db.from("plan_sessions").select("id, date, title, session_type, status, planned_duration_s, planned_tss").gte("date", date).lte("date", addDays(date, 1))).order("date"),
    own(db.from("events").select("name, date, priority").gte("date", date)).order("priority").order("date").limit(1),
    own(db.from("threshold_estimates").select("date, quality, cs_mps, lt2_mps, lthr").lte("date", date).neq("quality", "none")).order("date", { ascending: false }).limit(1),
    userId ? own(db.from("zones").select("lthr, lt1_hr, resting_hr, threshold_pace_s_per_km").lte("valid_from", date)).order("valid_from", { ascending: false }).limit(1) : null,
    own(db.from("daily_load").select("date, tss").gte("date", addDays(date, -27)).lte("date", date)),
    own(db.from("daily_log").select("sleep_quality, fatigue, soreness, stress, mood, illness, pain, body_map, checked_in_at").eq("date", date)).maybeSingle(),
  ]);
  // Sprint 17 columns, read apart so the snapshot still works before migration 0016.
  let overnight: StateInput["overnight"] = null;
  const night = await own(db.from("daily_health").select("date, resp_sleep, bb_charged").gte("date", addDays(date, -45)).lte("date", date)).order("date");
  if (!night.error && night.data) {
    const rows = (night.data as { date: string; resp_sleep: unknown; bb_charged: unknown }[]).map((r) => ({ date: String(r.date), resp_sleep: num(r.resp_sleep), bb_charged: num(r.bb_charged) }));
    const d = sleepRespDelta(rows, date);
    overnight = { respDelta: d.delta, respBaseline: d.baseline, bbCharged: rows.find((r) => r.date === date)?.bb_charged ?? null };
  }
  let evaluation: StateInput["evaluation"] = null;
  let daily: StateInput["daily"] = null;
  try {
    const ev = evaluate(await loadInsightContext(db, date), await loadResponses(db));
    evaluation = ev;
    const d = dailyLine(ev);
    daily = d ? { key: d.key, title: d.title, severity: d.severity, action: d.chosenAction } : null;
  } catch {
    // Insights need enough history; the snapshot works without them.
  }
  const l = load.data?.[0] as { ctl: number; atl: number; tsb: number; ramp7: number | null } | undefined;
  const z = userId ? (zones?.data?.[0] as Record<string, unknown> | undefined) : ((await latestZones(db)) as unknown as Record<string, unknown> | null) ?? undefined;
  const t = thr.data?.[0] as Record<string, unknown> | undefined;
  const c = log.data as Record<string, unknown> | null;
  return {
    date,
    recentLoad: ((recent.data ?? []) as { date: string; tss: number }[]).map((r) => ({ date: String(r.date), tss: Number(r.tss) })),
    checkin: c
      ? {
          sleepQuality: num(c.sleep_quality),
          fatigue: num(c.fatigue),
          soreness: num(c.soreness),
          stress: num(c.stress),
          mood: num(c.mood),
          illness: !!c.illness,
          pain: !!c.pain,
          bodyMap: Array.isArray(c.body_map) ? (c.body_map as BodySpot[]) : [],
          at: (c.checked_in_at as string | null) ?? null,
        }
      : null,
    load: l ? { ctl: Number(l.ctl), atl: Number(l.atl), tsb: Number(l.tsb), ramp7: num(l.ramp7) } : null,
    health: ((health.data ?? []) as { date: string; hrv_ms: unknown; resting_hr: unknown; sleep_h: unknown }[]).map((h) => ({ date: String(h.date), hrvMs: num(h.hrv_ms), restingHr: num(h.resting_hr), sleepH: num(h.sleep_h) })),
    sessions: ((sessions.data ?? []) as Record<string, unknown>[]).map(
      (s): StateSession => ({ id: Number(s.id), date: String(s.date), title: String(s.title ?? s.session_type), type: String(s.session_type), status: String(s.status), seconds: num(s.planned_duration_s), tss: num(s.planned_tss) }),
    ),
    evaluation,
    daily,
    nextRace: (race.data?.[0] as { name: string; date: string; priority: string } | undefined) ?? null,
    zones: z ? { lthr: num(z.lthr), lt1Hr: num(z.lt1_hr), restingHr: num(z.resting_hr), thresholdPaceSPerKm: num(z.threshold_pace_s_per_km) } : null,
    overnight,
    threshold: t ? { date: String(t.date), quality: String(t.quality), csMps: num(t.cs_mps), lt2Mps: num(t.lt2_mps), lthr: num(t.lthr) } : null,
  };
}

export async function writeAthleteState(db: SupabaseClient, date: string, userId?: string): Promise<AthleteState> {
  const state = buildAthleteState(await loadStateInput(db, date, userId));
  const { error } = await db
    .from("athlete_state")
    .upsert({ ...(userId ? { user_id: userId } : {}), date, state, engine_version: ENGINE_VERSION, built_at: new Date().toISOString() }, { onConflict: "user_id,date" });
  if (error) console.error(`athlete_state: ${error.message}`);
  const r = await db
    .from("readiness_daily")
    .upsert({ ...(userId ? { user_id: userId } : {}), date, score: state.score.score, color: state.score.color, parts: state.score.parts, checked_in: state.score.checkedIn, built_at: new Date().toISOString() }, { onConflict: "user_id,date" });
  if (r.error) console.error(`readiness_daily: ${r.error.message}`);
  return state;
}

/** The snapshot for a day, rebuilt first if it's missing, from an older engine, or older than the last sync or action. */
export async function getAthleteState(db: SupabaseClient, date: string): Promise<AthleteState> {
  const [row, lastEvent, lastSync] = await Promise.all([
    db.from("athlete_state").select("state, engine_version, built_at").eq("date", date).maybeSingle(),
    db.from("athlete_events").select("at").order("at", { ascending: false }).limit(1),
    db.from("sync_runs").select("finished_at").not("finished_at", "is", null).order("finished_at", { ascending: false }).limit(1),
  ]);
  const stored = row.data as { state: AthleteState; engine_version: number; built_at: string } | null;
  const times = [(lastEvent.data?.[0] as { at: string } | undefined)?.at, (lastSync.data?.[0] as { finished_at: string } | undefined)?.finished_at].filter(Boolean) as string[];
  const last = times.length ? times.sort().at(-1) ?? null : null;
  if (stored && !isStale(stored, last)) return stored.state;
  return writeAthleteState(db, date);
}
