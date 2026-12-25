// Sprint 23: what the debrief card on Overview shows for one session.
import type { SupabaseClient } from "@supabase/supabase-js";
import { compare, question, type Past } from "../../engine/coach/debrief.ts";
import { addDays } from "../../engine/metrics/dates.ts";
import { num } from "../../engine/shared/format.ts";
import { sportFamily, sportLabel } from "../../engine/shared/sports.ts";
import type { ActivityAnalysis } from "../../engine/analysis/analyze.ts";
import { hrBands, latestZones } from "./zones.ts";

export type Debrief = { id: number; title: string; date: string; summary: string | null; comparison: string | null; question: string };
type Act = { id: number; local_date: string; name: string | null; sport: string; duration_s: unknown; avg_speed_mps: unknown; avg_hr: unknown };
const COLS = "id, local_date, name, sport, duration_s, avg_speed_mps, avg_hr";
const past = (a: Act): Past => ({ date: a.local_date, durationS: num(a.duration_s as number), speedMps: num(a.avg_speed_mps as number) || null, hr: num(a.avg_hr as number) });

export async function loadDebrief(db: SupabaseClient, id: number): Promise<Debrief | null> {
  const { data } = await db.from("activities").select(COLS).eq("id", id).maybeSingle();
  const a = data as Act | null;
  if (!a || (num(a.duration_s as number) ?? 0) < 300) return null;
  const isRun = sportFamily(a.sport) === "run";
  const [before, sum, an, zones] = await Promise.all([
    db.from("activities").select(COLS).eq("sport", a.sport).lt("local_date", a.local_date).gte("local_date", addDays(a.local_date, -120)).order("local_date", { ascending: false }).limit(40),
    db.from("activity_summaries").select("title, summary").eq("activity_id", id).maybeSingle(),
    db.from("activity_analysis").select("hr:result->hrCheck").eq("activity_id", id).maybeSingle(),
    latestZones(db),
  ]);
  const s = sum.data as { title: string; summary: string } | null;
  const hr = (an.data as unknown as { hr: ActivityAnalysis["hrCheck"] } | null)?.hr;
  return {
    id,
    title: s?.title ?? a.name ?? sportLabel(a.sport),
    date: a.local_date,
    summary: s?.summary ?? null,
    comparison: compare(past(a), ((before.data ?? []) as Act[]).map(past), isRun),
    question: question({ isRun, hr: num(a.avg_hr as number), lt1: hrBands(zones).lt1, sensorKnown: !!hr && hr.sensor !== "unknown" }),
  };
}
