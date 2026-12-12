// Recompute every derived table from raw data (activities, laps, .FIT files,
// health, zones) and compare with what's stored. With write: true, replace
// the stored values. Used by `npm run rebuild`.
//
// Derived tables: activities.tss (and tss_method), daily_load,
// activity_profiles, threshold_estimates, athlete_state.

import type { SupabaseClient } from "@supabase/supabase-js";
import { compareRows, describe, identical, type Comparison } from "../engine/shared/compare.ts";
import { computeDailyLoad, loadScoringInput, scoreActivities } from "./sync.ts";
import { computeAllProfiles, computeEstimates, isOutdoorRun, pageAll } from "./thresholds.ts";
import { writeAthleteState } from "./data/state.ts";
import { emitEvent } from "./data/events.ts";
import type { ProfileInput } from "../engine/metrics/threshold.ts";

export type RebuildReport = { tss: Comparison; load: Comparison; profiles: Comparison; estimates: Comparison; written: boolean; identical: boolean; text: string };

const EST_FIELDS = ["quality", "cs_mps", "lt2_mps", "lt1_mps", "lthr", "lt1_hr", "hr_at_12kmh"];

export async function runRebuild(db: SupabaseClient, userId: string, today: string, opts: { write?: boolean; log?: (m: string) => void } = {}): Promise<RebuildReport> {
  const log = opts.log ?? (() => {});

  // 1. Session load for every activity
  log("Scoring every activity...");
  const { acts, zones } = await loadScoringInput(db, userId);
  const scores = await scoreActivities(db, acts, zones);
  const tss = compareRows(
    acts.map((a) => ({ id: a.id, tss: a.tss, method: a.tss_method })),
    scores.map((s) => ({ id: s.id, tss: s.tss, method: s.method })),
    (r) => String(r.id),
    ["tss", "method"],
    0.001,
  );

  // 2. Fitness, fatigue and form from the fresh scores
  log("Rebuilding fitness, fatigue and form...");
  const fresh = await computeDailyLoad(db, userId, today, new Map(scores.map((s) => [s.id, s.tss])));
  const storedLoad = (await pageAll(db, "daily_load", "date, tss, ctl, atl, tsb, ramp7", (q) => q.eq("user_id", userId).order("date"))) as Record<string, unknown>[];
  // A day stored after today (from a sync in another time zone) isn't an error.
  const load = compareRows(storedLoad.filter((r) => String(r.date) <= today), fresh as unknown as Record<string, unknown>[], (r) => String(r.date), ["tss", "ctl", "atl", "tsb", "ramp7"], 0.0011);

  // 3. Effort profiles from the .FIT files
  log("Recomputing run profiles from .FIT files...");
  const freshProfiles = await computeAllProfiles(db, userId, log);
  const storedProfiles = (await pageAll(db, "activity_profiles", "activity_id, best", (q) => q.eq("user_id", userId))) as Record<string, unknown>[];
  const profiles = compareRows(storedProfiles, freshProfiles.map((p) => ({ activity_id: p.activityId, best: p.profile.best })), (r) => String(r.activity_id), ["best"], 0.001);

  // 4. Threshold estimates, for every date that has one, from the fresh profiles
  log("Recomputing threshold estimates...");
  const storedEst = (await pageAll(db, "threshold_estimates", `date, ${EST_FIELDS.join(", ")}`, (q) => q.eq("user_id", userId).order("date"))) as Record<string, unknown>[];
  const runs: ProfileInput[] = freshProfiles.filter((p) => isOutdoorRun(p.sport)).map((p) => ({ date: p.localDate, profile: p.profile }));
  const est = await computeEstimates(db, userId, storedEst.map((r) => String(r.date)), { write: false, profiles: runs });
  const estimates = compareRows(
    storedEst,
    est.map((e) => ({ date: e.date, quality: e.quality, cs_mps: e.csMps, lt2_mps: e.lt2Mps, lt1_mps: e.lt1Mps, lthr: e.lthr, lt1_hr: e.lt1Hr, hr_at_12kmh: e.hrAtRefSpeed })),
    (r) => String(r.date),
    EST_FIELDS,
    0.001,
  );

  const same = [tss, load, profiles, estimates].every(identical);

  if (opts.write) {
    log("Writing...");
    const changed = new Set(tss.mismatches.map((m) => m.key));
    for (const s of scores.filter((x) => changed.has(String(x.id)))) {
      const { error } = await db.from("activities").update({ tss: s.tss, tss_method: s.method }).eq("id", s.id);
      if (error) throw new Error(`activities: ${error.message}`);
    }
    await must(db.from("daily_load").delete().eq("user_id", userId), "daily_load");
    for (let i = 0; i < fresh.length; i += 500) await must(db.from("daily_load").insert(fresh.slice(i, i + 500)), "daily_load");

    await must(db.from("activity_profiles").delete().eq("user_id", userId), "activity_profiles");
    const now = new Date().toISOString();
    const rows = freshProfiles.map((p) => ({ activity_id: p.activityId, user_id: userId, local_date: p.localDate, sport: p.sport, best: p.profile.best, segments: p.profile.segments, computed_at: now }));
    for (let i = 0; i < rows.length; i += 100) await must(db.from("activity_profiles").insert(rows.slice(i, i + 100)), "activity_profiles");

    const dates = storedEst.map((r) => String(r.date));
    await must(db.from("threshold_estimates").delete().eq("user_id", userId), "threshold_estimates");
    await computeEstimates(db, userId, dates, { profiles: runs });

    await must(db.from("athlete_state").delete().eq("user_id", userId), "athlete_state");
    await writeAthleteState(db, today, userId);
  }

  await emitEvent(db, { type: opts.write ? "rebuild.written" : "rebuild.compared", source: "sync", payload: { identical: same, tss: tss.mismatches.length, load: load.mismatches.length, profiles: profiles.mismatches.length, estimates: estimates.mismatches.length } }, userId);

  const text = [
    describe("Session load (TSS)", tss),
    describe("Fitness, fatigue and form", load),
    describe("Run profiles", profiles),
    describe("Threshold estimates", estimates),
    same ? "\nIdentical: rebuilding from raw data gives the stored numbers." : "\nDifferences found (listed above).",
    opts.write ? "Stored values replaced with the rebuilt ones." : "Nothing written. Run with --write to replace the stored values.",
  ].join("\n");
  return { tss, load, profiles, estimates, written: !!opts.write, identical: same, text };
}

async function must(q: PromiseLike<{ error: { message: string } | null }>, what: string) {
  const { error } = await q;
  if (error) throw new Error(`${what}: ${error.message}`);
}
