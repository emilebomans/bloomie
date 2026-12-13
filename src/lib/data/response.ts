// Loads what the personal response model needs: daily load and steady runs.
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectAll } from "./load.ts";
import { latestZones, hrBands } from "./zones.ts";
import { efficiency, responseReport, type Marker, type ResponseReport } from "../../engine/predict/response.ts";
import { num } from "../../engine/shared/format.ts";

export async function loadResponse(db: SupabaseClient): Promise<ResponseReport> {
  const [load, runs, zones] = await Promise.all([
    selectAll(db, "daily_load", "date, tss", (q) => q.order("date")) as Promise<{ date: string; tss: number }[]>,
    selectAll(db, "activities", "local_date, sport, duration_s, distance_m, avg_hr, avg_speed_mps, gap_speed_mps", (q) => q.ilike("sport", "%running%").order("local_date")) as Promise<
      { local_date: string; sport: string; duration_s: number | null; distance_m: number | null; avg_hr: number | null; avg_speed_mps: number | null; gap_speed_mps: number | null }[]
    >,
    latestZones(db),
  ]);
  const rest = num(zones?.resting_hr) ?? 52;
  const lthr = hrBands(zones).lthr;
  const markers: Marker[] = [];
  for (const r of runs) {
    const v = efficiency({ sport: r.sport, durationS: Number(r.duration_s ?? 0), distanceM: num(r.distance_m), avgHr: num(r.avg_hr), speedMps: num(r.avg_speed_mps), gapMps: num(r.gap_speed_mps) }, rest, lthr);
    if (v !== null) markers.push({ date: r.local_date, value: v });
  }
  return responseReport(load.map((l) => ({ date: l.date, tss: Number(l.tss) })), markers);
}
