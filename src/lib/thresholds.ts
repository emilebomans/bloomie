// Stores per-run effort profiles and rolling threshold estimates.
// Used by the daily sync and by scripts/thresholds.ts.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { FitRecord } from "./garmin/fit.ts";
import { parseFit } from "./garmin/fit.ts";
import { effortProfile, type EffortProfile } from "../engine/metrics/efforts.ts";
import { CS_WINDOW_DAYS, estimateThreshold, type ProfileInput, type ThresholdEstimate } from "../engine/metrics/threshold.ts";
import { addDays } from "../engine/metrics/dates.ts";

/** Outdoor runs only: treadmill speed comes from the watch's own estimate, not GPS. */
export const OUTDOOR_RUN_SPORTS = ["running", "trail_running", "track_running", "street_running", "ultra_run"];

export function isOutdoorRun(sport: string): boolean {
  return OUTDOOR_RUN_SPORTS.includes(sport);
}

export async function saveProfile(
  db: SupabaseClient,
  userId: string,
  a: { id: number; local_date: string; sport: string },
  records: FitRecord[],
): Promise<EffortProfile> {
  const profile = effortProfile(records);
  const { error } = await db.from("activity_profiles").upsert(
    { activity_id: a.id, user_id: userId, local_date: a.local_date, sport: a.sport, best: profile.best, segments: profile.segments, computed_at: new Date().toISOString() },
    { onConflict: "activity_id" },
  );
  if (error) throw new Error(error.message);
  return profile;
}

/** The effort profile of every outdoor run with a stored .FIT file, computed from the file. Writes nothing. */
export async function computeAllProfiles(db: SupabaseClient, userId: string, log: (m: string) => void = () => {}): Promise<{ activityId: number; localDate: string; sport: string; profile: EffortProfile }[]> {
  const runs = (await pageAll(db, "activities", "id, local_date, sport, fit_path", (q) =>
    q.eq("user_id", userId).in("sport", OUTDOOR_RUN_SPORTS).not("fit_path", "is", null),
  )) as { id: number; local_date: string; sport: string; fit_path: string }[];
  const out: { activityId: number; localDate: string; sport: string; profile: EffortProfile }[] = [];
  for (const r of runs) {
    const { data, error } = await db.storage.from("fit-files").download(r.fit_path);
    if (error || !data) {
      log(`  skip ${r.local_date}: ${error?.message ?? "no file"}`);
      continue;
    }
    out.push({ activityId: r.id, localDate: r.local_date, sport: r.sport, profile: effortProfile(parseFit(new Uint8Array(await data.arrayBuffer())).records) });
    if (out.length % 25 === 0) log(`  ${out.length} run profiles computed`);
  }
  return out;
}

/** Profiles for runs that have a stored .FIT file but no profile yet (files from before this feature). */
export async function backfillProfiles(db: SupabaseClient, userId: string, log: (m: string) => void = () => {}): Promise<number> {
  const runs = (await pageAll(db, "activities", "id, local_date, sport, fit_path", (q) =>
    q.eq("user_id", userId).in("sport", OUTDOOR_RUN_SPORTS).not("fit_path", "is", null),
  )) as { id: number; local_date: string; sport: string; fit_path: string }[];
  const done = new Set(
    ((await pageAll(db, "activity_profiles", "activity_id", (q) => q.eq("user_id", userId))) as { activity_id: number }[]).map((p) => p.activity_id),
  );
  let n = 0;
  for (const r of runs.filter((r) => !done.has(r.id))) {
    const { data, error } = await db.storage.from("fit-files").download(r.fit_path);
    if (error || !data) {
      log(`  skip ${r.local_date}: ${error?.message ?? "no file"}`);
      continue;
    }
    const { records } = parseFit(new Uint8Array(await data.arrayBuffer()));
    await saveProfile(db, userId, r, records);
    n++;
    if (n % 25 === 0) log(`  ${n} run profiles computed`);
  }
  return n;
}

/** Computes and stores the estimate for each date. Loads the data once. */
export async function computeEstimates(db: SupabaseClient, userId: string, dates: string[], opts: { write?: boolean; profiles?: ProfileInput[] } = {}): Promise<ThresholdEstimate[]> {
  if (!dates.length) return [];
  const sorted = [...dates].sort();
  const from = addDays(sorted[0], -CS_WINDOW_DAYS);
  const to = sorted[sorted.length - 1];

  const profiles = (await pageAll(db, "activity_profiles", "local_date, sport, best, segments", (q) =>
    q.eq("user_id", userId).gte("local_date", from).lte("local_date", to),
  )) as { local_date: string; sport: string; best: EffortProfile["best"]; segments: EffortProfile["segments"] }[];
  const runs: ProfileInput[] =
    opts.profiles ??
    profiles.filter((p) => isOutdoorRun(p.sport)).map((p) => ({ date: p.local_date, profile: { best: p.best, segments: p.segments } }));

  const vo2Rows = (await pageAll(db, "activities", "local_date, vo2:raw->>vO2MaxValue", (q) =>
    q.eq("user_id", userId).gte("local_date", from).lte("local_date", to).not("raw->>vO2MaxValue", "is", null),
  )) as { local_date: string; vo2: string | null }[];

  const out: ThresholdEstimate[] = [];
  for (const date of sorted) {
    const latestVo2 = vo2Rows.filter((v) => v.local_date <= date && v.local_date > addDays(date, -CS_WINDOW_DAYS)).sort((a, b) => (a.local_date < b.local_date ? 1 : -1))[0];
    const e = estimateThreshold({ date, runs, vo2max: latestVo2?.vo2 ? Number(latestVo2.vo2) : null });
    out.push(e);
    if (opts.write === false) continue;
    const { error } = await db.from("threshold_estimates").upsert(
      {
        user_id: userId,
        date,
        quality: e.quality,
        cs_mps: e.csMps,
        d_prime_m: e.dPrimeM,
        cs_se_pct: e.csSePct,
        lt2_mps: e.lt2Mps,
        lt1_mps: e.lt1Mps,
        lthr: e.lthr,
        lt1_hr: e.lt1Hr,
        hr_at_12kmh: e.hrAtRefSpeed,
        vo2max: e.vo2max,
        vo2max_lt2_mps: e.vo2maxLt2Mps,
        details: { notes: e.notes, csR2: e.csR2, csPoints: e.csPoints, hrFitR2: e.hrFitR2, hrSegments: e.hrSegments, efforts: e.efforts },
        computed_at: new Date().toISOString(),
      },
      { onConflict: "user_id,date" },
    );
    if (error) throw new Error(error.message);
  }
  return out;
}

export async function pageAll(db: SupabaseClient, table: string, columns: string, filter: (q: any) => any): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await filter(db.from(table).select(columns)).range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as unknown[]));
    if ((data as unknown[]).length < 1000) return out;
  }
}
