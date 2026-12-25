// The nightly catch-up: whatever older activities still miss. Reads their .FIT
// files for form and analysis, then writes summaries, newest first, until the
// time is up; the next night goes on from there.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ANALYSIS_VERSION } from "../../engine/analysis/analyze.ts";
import { sportFamily } from "../../engine/shared/sports.ts";
import { missingSummaries, refreshSummary } from "../summaries.ts";
import { backfillProfiles, pageAll } from "../thresholds.ts";
import { prepareActivity } from "./analysis.ts";
import { saveDynamics } from "./dynamics.ts";

export type CatchUp = { profiles: number; analysed: number; analysisLeft: number; summaries: number; warnings: string[] };
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Act = { id: number; sport: string; local_date: string };
/** Activities whose file hasn't been fully used yet, newest first. */
export function filesToRead(acts: Act[], fromFile: Set<number>, analysed: Set<number>): Act[] {
  const needsAnalysis = (s: string) => ["run", "bike"].includes(sportFamily(s));
  return acts.filter((a) => !fromFile.has(a.id) || (needsAnalysis(a.sport) && !analysed.has(a.id))).sort((a, b) => b.local_date.localeCompare(a.local_date));
}

export async function catchUp(db: SupabaseClient, userId: string, o: { filesUntil: number; summariesUntil: number; summaryLimit: number }): Promise<CatchUp> {
  const r: CatchUp = { profiles: 0, analysed: 0, analysisLeft: 0, summaries: 0, warnings: [] };
  const [acts, dyn, done] = await Promise.all([
    pageAll(db, "activities", "id, sport, local_date", (q) => q.eq("user_id", userId).not("fit_path", "is", null).order("id")) as Promise<Act[]>,
    pageAll(db, "activity_dynamics", "activity_id", (q) => q.eq("user_id", userId).eq("source", "fit").order("activity_id")) as Promise<{ activity_id: number }[]>,
    pageAll(db, "activity_analysis", "activity_id", (q) => q.eq("user_id", userId).eq("version", ANALYSIS_VERSION).order("activity_id")) as Promise<{ activity_id: number }[]>,
  ]);
  const todo = filesToRead(acts, new Set(dyn.map((d) => d.activity_id)), new Set(done.map((d) => d.activity_id)));
  let tried = 0;
  for (const a of todo) {
    if (Date.now() > o.filesUntil) break;
    tried++;
    try {
      const p = await prepareActivity(db, a.id, userId);
      if (!p?.fit?.dyn) throw new Error("the file couldn't be read");
      const { data, error } = await db.from("activities").select("raw").eq("id", a.id).single();
      if (error) throw new Error(error.message);
      await saveDynamics(db, [{ id: a.id, raw: (data as { raw: unknown }).raw, fit: p.fit.dyn }], userId);
      r.analysed++;
    } catch (e) {
      r.warnings.push(`Activity ${a.local_date} #${a.id}: ${why(e)}`);
    }
  }
  r.analysisLeft = todo.length - tried;
  if (Date.now() < o.filesUntil) r.profiles = await backfillProfiles(db, userId).catch((e) => (r.warnings.push(`Run profiles: ${why(e)}`), 0));

  let misses = 0;
  for (const id of await missingSummaries(db, o.summaryLimit)) {
    // Three in a row without an answer means no model is available, not a bad activity.
    if (Date.now() > o.summariesUntil || misses >= 3) break;
    const w = await refreshSummary(db, id, undefined, userId).catch((e) => ({ written: false, reason: why(e) }));
    if (w.written) {
      r.summaries++;
      misses = 0;
    } else if (!/not in the facts|Rejected before|Up to date/.test(w.reason ?? "")) {
      misses++;
      if (misses === 3) r.warnings.push(`Summaries stopped: ${w.reason ?? "no answer"}`);
    }
  }
  return r;
}
