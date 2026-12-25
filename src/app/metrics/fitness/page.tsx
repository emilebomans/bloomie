// Metrics → Fitness: fitness, fatigue and form (the PMC), ramp rates and daily
// load, for all sports or one.
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { PerformanceView } from "@/components/PerformanceView.tsx";
import type { LoadRow } from "@/engine/shared/analytics.ts";
import { selectAll } from "@/lib/data/load.ts";
import { sportFamily, type SportFamily } from "@/engine/shared/sports.ts";
import { FAMILIES } from "@/engine/load/series.ts";

export const dynamic = "force-dynamic";

export default async function FitnessPage({ searchParams }: { searchParams: Promise<{ range?: string; sport?: string }> }) {
  const { range, sport } = await searchParams;
  const db = await createClient();
  const family = FAMILIES.includes(sport as SportFamily) ? (sport as SportFamily) : null;
  const [load, sports] = await Promise.all([
    family
      ? (selectAll(db, "daily_load_by_sport", "date, tss, ctl, atl, tsb", (q) => q.eq("family", family).order("date")).catch(() => []) as Promise<LoadRow[]>)
      : (selectAll(db, "daily_load", "date, tss, ctl, atl, tsb", (q) => q.order("date")) as Promise<LoadRow[]>),
    selectAll(db, "activities", "sport", (q) => q),
  ]);
  const present = FAMILIES.filter((f) => (sports as { sport: string }[]).some((a) => sportFamily(a.sport) === f));
  return <PerformanceView part="fitness" range={range ?? "365"} today={todayIso(TIME_ZONE)} load={load} sport={family} sports={present} estimates={[]} lactate={[]} />;
}
