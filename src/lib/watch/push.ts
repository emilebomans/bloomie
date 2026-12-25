// Planned workouts to the watch by themselves: Bloomie keeps the coming days'
// sessions as events in intervals.icu, which uploads them to Garmin Connect.
// Garmin's personal API can't take workouts, so this is the way round.
//
// Needs INTERVALS_API_KEY and, in intervals.icu, Garmin connected with "upload
// planned workouts" on. Only events Bloomie made (external_id bloomie-s…) are
// ever changed or deleted.
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { icuEvent, pushable, type IcuEvent } from "../../engine/plan/intervals.ts";
import { heatZones } from "../../engine/plan/heat.ts";
import { sessionWorkout, SESSION_COLS, type SessionRow } from "../data/plan.ts";
import { planZonesFull } from "../data/tri.ts";
import { heatFor } from "../weather.ts";
import { TIME_ZONE } from "../env.ts";

const BASE = "https://intervals.icu/api/v1/athlete/0"; // 0 = the key's own athlete
const KEY = "watch";

export type WatchSettings = { enabled: boolean; days: number };
export const WATCH_DEFAULTS: WatchSettings = { enabled: false, days: 7 };

export async function getWatchSettings(db: SupabaseClient, userId?: string): Promise<WatchSettings> {
  let q = db.from("settings").select("value").eq("key", KEY);
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q.maybeSingle();
  if (error) throw new Error(`Watch settings: ${error.message}`);
  return { ...WATCH_DEFAULTS, ...((data as { value: Partial<WatchSettings> } | null)?.value ?? {}) };
}

export async function saveWatchSettings(db: SupabaseClient, s: WatchSettings): Promise<void> {
  const { error } = await db.from("settings").upsert({ key: KEY, value: s, updated_at: new Date().toISOString() }, { onConflict: "user_id,key" });
  if (error) throw new Error(`Watch settings: ${error.message}`);
}

async function icu(path: string, init: { method?: string; body?: unknown } = {}): Promise<unknown> {
  const key = process.env.INTERVALS_API_KEY;
  if (!key) throw new Error("Missing INTERVALS_API_KEY");
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: { authorization: `Basic ${Buffer.from(`API_KEY:${key}`).toString("base64")}`, accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`intervals.icu ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export type SportSetting = { types?: string[]; lthr?: number | null };
export const sportSettings = async () => (await icu("/sport-settings")) as SportSetting[];
export const lthrFor = (settings: SportSetting[], type: string): number | null => settings.find((s) => s.types?.includes(type))?.lthr || null;

type Push = { id: number; session_id: number | null; external_id: string; date: string; hash: string };
export type WatchResult = { skipped?: string; sent: number; removed: number; warnings: string[] };

/** Brings intervals.icu in line with the plan for the coming days. Turned off, it takes the upcoming ones away. */
export async function syncWatch(db: SupabaseClient, userId: string, today: string): Promise<WatchResult> {
  const r: WatchResult = { sent: 0, removed: 0, warnings: [] };
  const s = await getWatchSettings(db, userId);
  const { data: pushed, error: pushErr } = await db.from("workout_pushes").select("id, session_id, external_id, date, hash").eq("user_id", userId).eq("status", "active").gte("date", today);
  if (pushErr) throw new Error(`Workout pushes: ${pushErr.message}`);
  const active = (pushed ?? []) as Push[];
  if (!s.enabled && !active.length) return { ...r, skipped: "Sending workouts to the watch is off" };
  if (!process.env.INTERVALS_API_KEY) return { ...r, skipped: "Missing INTERVALS_API_KEY" };

  let rows: SessionRow[] = [];
  if (s.enabled) {
    const { data, error } = await db.from("plan_sessions").select(SESSION_COLS).eq("user_id", userId).gte("date", today).lte("date", addDays(today, s.days - 1)).in("status", ["planned", "done"]);
    // Without the plan, everything would look removed: stop instead.
    if (error) throw new Error(`Plan sessions: ${error.message}`);
    rows = ((data ?? []) as SessionRow[]).filter((x) => pushable(x.session_type));
  }

  const wanted: { event: IcuEvent; hash: string; row: SessionRow; warnings: string[] }[] = [];
  const planned = rows.filter((x) => x.status === "planned");
  if (planned.length) {
    const [zones, settings] = await Promise.all([planZonesFull(db), sportSettings()]);
    for (const row of planned) {
      const workout = sessionWorkout(row);
      if (!workout) continue;
      // The same heat adjustment as the .FIT download; without a forecast, the normal targets.
      const heat = await heatFor(db, row.date, today, TIME_ZONE).catch(() => null);
      const session = { id: Number(row.id), date: row.date, slot: row.slot, startTime: row.start_time ?? null, type: row.session_type, title: row.title, seconds: row.planned_duration_s ? Number(row.planned_duration_s) : null, workout };
      const type = icuEvent(session, zones, null).event.type;
      const { event, warnings } = icuEvent(session, heatZones(zones, heat?.slowdownPct ?? 0), lthrFor(settings, type));
      wanted.push({ event, warnings, row, hash: createHash("sha256").update(JSON.stringify(event)).digest("hex").slice(0, 32) });
      r.warnings.push(...warnings);
    }
  }
  r.warnings = [...new Set(r.warnings)];

  // A finished session keeps its event; one that was skipped, moved away or deleted loses it.
  const keep = new Set(rows.map((x) => `bloomie-s${x.id}`));
  const gone = active.filter((p) => !keep.has(p.external_id));
  if (gone.length) {
    await icu("/events/bulk-delete", { method: "PUT", body: gone.map((p) => ({ external_id: p.external_id })) });
    const { error } = await db.from("workout_pushes").update({ status: "removed" }).in("id", gone.map((p) => p.id));
    if (error) throw new Error(`Workout pushes: ${error.message}`);
    r.removed = gone.length;
  }

  const known = new Map(active.map((p) => [p.external_id, p.hash]));
  const send = wanted.filter((w) => known.get(w.event.external_id) !== w.hash);
  if (send.length) {
    await icu("/events/bulk?upsert=true", { method: "POST", body: send.map((w) => w.event) });
    const { error } = await db.from("workout_pushes").upsert(
      send.map((w) => ({ user_id: userId, session_id: w.row.id, external_id: w.event.external_id, date: w.row.date, title: w.event.name, hash: w.hash, status: "active", warnings: w.warnings, pushed_at: new Date().toISOString() })),
      { onConflict: "user_id,external_id" },
    );
    if (error) throw new Error(`Workout pushes: ${error.message}`);
    r.sent = send.length;
  }
  return r;
}
