import type { SupabaseClient } from "@supabase/supabase-js";
import { lt1HrOrDefault } from "../../engine/shared/intensity.ts";

export type ZoneRow = {
  id: number;
  valid_from: string;
  lthr: number;
  resting_hr: number;
  max_hr: number | null;
  lt1_hr: number | null;
  threshold_pace_s_per_km: number | null;
  notes: string | null;
};

export async function latestZones(db: SupabaseClient): Promise<ZoneRow | null> {
  const { data } = await db.from("zones").select("id, valid_from, lthr, resting_hr, max_hr, lt1_hr, threshold_pace_s_per_km, notes").order("valid_from", { ascending: false }).limit(1);
  return (data?.[0] as ZoneRow | undefined) ?? null;
}

export function hrBands(z: ZoneRow | null): { lthr: number; lt1: number } {
  const lthr = z?.lthr ?? 182;
  return { lthr, lt1: lt1HrOrDefault(lthr, z?.lt1_hr) };
}
