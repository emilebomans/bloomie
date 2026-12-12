// Recompute every derived table from raw data and compare with what's stored.
//   npm run rebuild               compare only, writes nothing
//   npm run rebuild -- --write    replace the stored values with the rebuilt ones
// Derived: activities.tss, daily_load, activity_profiles, threshold_estimates, athlete_state.
// Raw data (activities, laps, .FIT files, health, zones, logs, plans) is never touched.

import { createAdminClient } from "../src/lib/supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "../src/lib/env.ts";
import { todayIso } from "../src/engine/metrics/dates.ts";
import { runRebuild } from "../src/lib/rebuild.ts";

const write = process.argv.includes("--write");
const report = await runRebuild(createAdminClient(), requireEnv("BLOOMIE_USER_ID"), todayIso(TIME_ZONE), { write, log: (m) => console.log(m) });
console.log(`\n${report.text}`);
process.exitCode = report.identical || write ? 0 : 1;
