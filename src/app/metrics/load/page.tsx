import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { mondayOf } from "@/engine/shared/format.ts";
import { hrBands, latestZones } from "@/lib/data/zones.ts";
import { weekly, type ActRow, type LapRow } from "@/engine/shared/analytics.ts";
import { DashboardView, WEEK_RANGES } from "@/components/DashboardView.tsx";

export const dynamic = "force-dynamic";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ weeks?: string }> }) {
  const { weeks: w } = await searchParams;
  const range = WEEK_RANGES.some((r) => r.key === w) ? (w as string) : "26";
  const today = todayIso(TIME_ZONE);
  const from = addDays(mondayOf(today), -7 * (Number(range) - 1));
  const db = await createClient();
  const [acts, zones] = await Promise.all([
    db.from("activities").select("id, local_date, sport, duration_s, distance_m, tss, avg_hr").gte("local_date", from).lte("local_date", today),
    latestZones(db),
  ]);
  const activities = (acts.data ?? []) as ActRow[];
  const laps: LapRow[] = [];
  const ids = activities.map((a) => a.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("laps").select("activity_id, duration_s, avg_hr").in("activity_id", ids.slice(i, i + 200));
    laps.push(...((data ?? []) as LapRow[]));
  }
  const bands = hrBands(zones);
  return <DashboardView range={range} weeks={weekly(activities, laps, from, today, bands)} bands={bands} />;
}
