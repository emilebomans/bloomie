// Database side of triathlon: zones with swim and bike thresholds, bricks found
// in your activities, and the per-leg race prediction.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { sportFamily } from "../../engine/shared/sports.ts";
import { findBricks, offBikeCost, type Act, type Brick } from "../../engine/analysis/bricks.ts";
import { predictTri, type TriKind, type TriPrediction } from "../../engine/predict/tri.ts";
import { predictRace, type CsInput } from "../../engine/predict/race.ts";
import { RACE_EST } from "../../engine/plan/triathlon.ts";
import type { PlanZones } from "../../engine/plan/library.ts";
import type { Effort } from "../../engine/shared/analytics.ts";
import { latestZones } from "./zones.ts";
import { planZones } from "./plan.ts";

const n = (v: unknown): number | null => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

/** Run zones plus your swim CSS, bike FTP and bike LTHR from Settings → Sports. */
export async function planZonesFull(db: SupabaseClient): Promise<PlanZones> {
  const [zones, prof] = await Promise.all([latestZones(db), db.from("sport_profiles").select("sport, valid_from, lthr, ftp_w, css_s_per_100m").order("valid_from", { ascending: false })]);
  const z = planZones(zones);
  const rows = (prof.data ?? []) as { sport: string; lthr: number | null; ftp_w: number | null; css_s_per_100m: number | null }[];
  const bike = rows.find((r) => r.sport === "bike");
  const swim = rows.find((r) => r.sport === "swim");
  return { ...z, ftpW: n(bike?.ftp_w), bikeLthr: n(bike?.lthr), css: n(swim?.css_s_per_100m) };
}

type ActRow = { id: number; local_date: string; sport: string; start_time: string; duration_s: number | null; distance_m: number | null; avg_hr: number | null; avg_speed_mps: number | null };
const toAct = (a: ActRow): Act => ({ id: a.id, date: a.local_date, sport: a.sport, startTime: a.start_time, durationS: Number(a.duration_s ?? 0), distanceM: n(a.distance_m), avgHr: n(a.avg_hr) });

/** Finds bricks over a window and stores them; returns all bricks in it. */
export async function syncBricks(db: SupabaseClient, from: string, to: string, userId?: string): Promise<Brick[]> {
  const { data } = await db.from("activities").select("id, local_date, sport, start_time, duration_s, distance_m, avg_hr, avg_speed_mps").gte("local_date", addDays(from, -90)).lte("local_date", to).order("start_time");
  const acts = ((data ?? []) as ActRow[]).filter((a) => ["run", "bike"].includes(sportFamily(a.sport))).map(toAct);
  const bricks = findBricks(acts).filter((b) => b.date >= from);
  if (bricks.length) {
    await db.from("brick_groups").upsert(
      bricks.map((b) => ({ ...(userId ? { user_id: userId } : {}), run_activity_id: b.runId, bike_activity_id: b.bikeId, date: b.date, gap_min: b.gapMin, cost_pct: b.costPct === null ? null : Math.round(b.costPct * 10) / 10 })),
      { onConflict: "run_activity_id" },
    );
  }
  return bricks;
}

/** Bricks of the last year, the off-the-bike cost, and recent outdoor ride speed. */
export async function triContext(db: SupabaseClient, today: string): Promise<{ bricks: Brick[]; offBike: number | null; rideSpeedMps: number | null }> {
  const bricks = await syncBricks(db, addDays(today, -365), today).catch(() => [] as Brick[]);
  const { data } = await db.from("activities").select("sport, duration_s, distance_m").gte("local_date", addDays(today, -120)).in("sport", ["road_biking", "cycling", "gravel_cycling"]);
  const rides = ((data ?? []) as { duration_s: number | null; distance_m: number | null }[]).filter((r) => Number(r.duration_s) >= 45 * 60 && Number(r.distance_m) > 0);
  const t = rides.reduce((a, r) => a + Number(r.duration_s), 0);
  const d = rides.reduce((a, r) => a + Number(r.distance_m), 0);
  return { bricks, offBike: offBikeCost(bricks), rideSpeedMps: rides.length >= 2 && t ? d / t : null };
}

export async function triPredictionFor(db: SupabaseClient, kind: TriKind, today: string, cs: CsInput | null, efforts: Map<string, Effort[]>, ctx?: Awaited<ReturnType<typeof triContext>>): Promise<TriPrediction | null> {
  const [z, c] = await Promise.all([planZonesFull(db), ctx ?? triContext(db, today)]);
  const run = predictRace(RACE_EST[kind].legs.runKm * 1000, cs, efforts, today);
  return predictTri(kind, { cssSPer100: z.css ?? null, ftpW: z.ftpW ?? null, rideSpeedMps: c.rideSpeedMps, run, offBikePct: c.offBike });
}
