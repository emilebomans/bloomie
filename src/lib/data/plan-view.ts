// Shared loaders for the Plan sub-tabs (Sprint 16): events with predictions,
// the plan's weeks planned against done, and the starting-volume suggestion.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { num } from "../../engine/shared/format.ts";
import { sportFamily } from "../../engine/shared/sports.ts";
import { predictRace, type CsInput, type Prediction } from "../../engine/predict/race.ts";
import type { TriPrediction } from "../../engine/predict/tri.ts";
import { RACE_EST } from "../../engine/plan/triathlon.ts";
import type { PlanWeek } from "../../engine/plan/generator.ts";
import type { AtpWeek } from "../../components/plan/AtpChart.tsx";
import { loadEfforts } from "./peaks.ts";
import { triContext, triPredictionFor } from "./tri.ts";
import type { PlanRow } from "./plan.ts";

export type EventRow = { id: number; name: string; date: string; priority: "A" | "B" | "C"; distance_m: number | null; goal_time_s: number | null; notes: string | null; kind: string };

export async function loadEvents(db: SupabaseClient, today: string): Promise<EventRow[]> {
  const { data } = await db.from("events").select("id, name, date, priority, distance_m, goal_time_s, notes, kind").gte("date", addDays(today, -60)).order("date");
  return (data ?? []) as EventRow[];
}

export async function latestCs(db: SupabaseClient, today: string): Promise<CsInput | null> {
  const { data } = await db.from("threshold_estimates").select("date, cs_mps, d_prime_m, cs_se_pct").eq("quality", "good").lte("date", today).order("date", { ascending: false }).limit(1);
  const est = data?.[0] as { date: string; cs_mps: number; d_prime_m: number; cs_se_pct: number | null } | undefined;
  return est && num(est.cs_mps) ? { date: est.date, csMps: num(est.cs_mps) as number, dPrimeM: num(est.d_prime_m) ?? 150, seCsPct: num(est.cs_se_pct) } : null;
}

export type EventPrediction = { kind: "run"; p: Prediction | null } | { kind: "tri"; p: TriPrediction | null };

/** Today's predicted finish for each upcoming event: run races from critical speed and best efforts, triathlons leg by leg. */
export async function predictEvents(db: SupabaseClient, events: EventRow[], today: string): Promise<Map<number, EventPrediction>> {
  const out = new Map<number, EventPrediction>();
  if (!events.length) return out;
  const [cs, efforts] = await Promise.all([latestCs(db, today), loadEfforts(db)]);
  const tri = events.filter((e) => e.kind in RACE_EST);
  const tctx = tri.length ? await triContext(db, today) : null;
  for (const e of events) {
    if (e.kind in RACE_EST) out.set(e.id, { kind: "tri", p: await triPredictionFor(db, e.kind as keyof typeof RACE_EST, today, cs, efforts, tctx!) });
    else out.set(e.id, { kind: "run", p: e.distance_m ? predictRace(Number(e.distance_m), cs, efforts, today) : null });
  }
  return out;
}

export type SportWeek = { week: string; phase: string; planned: NonNullable<PlanWeek["bySport"]>; done: NonNullable<PlanWeek["bySport"]> };

/** The plan's weeks with running hours and TSS done (the ATP chart), and hours by sport when the plan has them. */
export async function planWeeksDone(db: SupabaseClient, plan: PlanRow, today: string): Promise<{ atp: AtpWeek[]; bySport: SportWeek[] }> {
  const weeks = plan.weeks as PlanWeek[];
  const from = weeks[0]?.week_start ?? plan.start_date;
  const to = addDays(weeks[weeks.length - 1]?.week_start ?? plan.end_date, 6);
  const { data } = await db.from("activities").select("local_date, sport, duration_s, tss").gte("local_date", from).lte("local_date", to < today ? to : today);
  const rows = (data ?? []) as { local_date: string; sport: string; duration_s: number | null; tss: number | null }[];
  const inWeek = (w: string) => rows.filter((a) => a.local_date >= w && a.local_date <= addDays(w, 6));
  const hours = (xs: typeof rows, f: string[]) => Math.round((xs.filter((a) => f.includes(sportFamily(a.sport))).reduce((t, a) => t + Number(a.duration_s ?? 0), 0) / 3600) * 10) / 10;
  const atp = weeks.map((w) => {
    const xs = inWeek(w.week_start);
    return { ...w, doneHours: hours(xs, ["run"]), doneTss: Math.round(xs.reduce((s, a) => s + Number(a.tss ?? 0), 0)) };
  });
  const bySport = weeks
    .filter((w) => w.bySport)
    .map((w) => {
      const xs = inWeek(w.week_start);
      return { week: w.week_start, phase: w.phase, planned: w.bySport!, done: { swim: hours(xs, ["swim"]), bike: hours(xs, ["bike"]), run: hours(xs, ["run"]), strength: hours(xs, ["strength"]) } };
    });
  return { atp, bySport };
}

/** Week-1 hours to suggest for a new plan: the last 4 weeks' running, or 60% of all endurance. */
export async function suggestedVolume(db: SupabaseClient, today: string): Promise<{ runH: number; endH: number; suggested: number }> {
  const { data } = await db.from("activities").select("sport, duration_s").gte("local_date", addDays(today, -27)).lte("local_date", today);
  const rec = (data ?? []) as { sport: string; duration_s: number | null }[];
  const runH = rec.filter((a) => sportFamily(a.sport) === "run").reduce((s, a) => s + Number(a.duration_s ?? 0), 0) / 3600 / 4;
  const endH = rec.filter((a) => sportFamily(a.sport) !== "strength").reduce((s, a) => s + Number(a.duration_s ?? 0), 0) / 3600 / 4;
  return { runH, endH, suggested: Math.max(1, Math.round(Math.max(runH, endH * 0.6) * 2) / 2) };
}
