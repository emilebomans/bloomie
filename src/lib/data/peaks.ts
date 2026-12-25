import type { SupabaseClient } from "@supabase/supabase-js";
import { DISTANCE_PEAKS, DURATION_PEAKS, type Effort } from "../../engine/shared/analytics.ts";

const RUNS = ["running", "trail_running", "track_running", "street_running", "treadmill_running", "ultra_run"];

/** Every run's best efforts, keyed by peak category. */
export async function loadEfforts(db: SupabaseClient): Promise<Map<string, Effort[]>> {
  const cols = DISTANCE_PEAKS.map((c) => `${c.key}:raw->>${c.key}`).join(", ");
  const [acts, profiles] = await Promise.all([
    pageAll(db, "activities", `id, local_date, name, sport, ${cols}`, (q) => q.in("sport", RUNS).not("raw->>fastestSplit_1000", "is", null)),
    pageAll(db, "activity_profiles", "activity_id, local_date, best, activities(name)", (q) => q),
  ]);
  const out = new Map<string, Effort[]>();
  for (const c of DISTANCE_PEAKS) out.set(c.key, []);
  for (const c of DURATION_PEAKS) out.set(c.key, []);
  for (const a of acts as Record<string, unknown>[]) {
    for (const c of DISTANCE_PEAKS) {
      const s = Number(a[c.key]);
      if (s > 0) out.get(c.key)!.push({ activityId: a.id as number, date: a.local_date as string, name: (a.name as string) ?? null, seconds: s, metres: c.value });
    }
  }
  for (const p of profiles as { activity_id: number; local_date: string; best: Record<string, { d: number }>; activities: { name: string | null } | null }[]) {
    for (const c of DURATION_PEAKS) {
      const b = p.best?.[c.key];
      if (b && b.d > 0) out.get(c.key)!.push({ activityId: p.activity_id, date: p.local_date, name: p.activities?.name ?? null, seconds: c.value, metres: b.d });
    }
  }
  return out;
}

async function pageAll(db: SupabaseClient, table: string, columns: string, filter: (q: any) => any): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await filter(db.from(table).select(columns)).range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as unknown[]));
    if ((data as unknown[]).length < 1000) return out;
  }
}
