// Loads your Garmin history into Bloomie. Run from your own computer:
//   npm run backfill                      last 365 days
//   npm run backfill -- --from 2024-01-01
//   npm run backfill -- --no-files        summaries only, much faster
// Needs .env.local filled in (see .env.example).

import { createAdminClient } from "../src/lib/supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "../src/lib/env.ts";
import { runSync } from "../src/lib/sync.ts";
import { addDays, todayIso } from "../src/lib/metrics/dates.ts";

const args = process.argv.slice(2);
const to = todayIso(TIME_ZONE);
const fromArg = args[args.indexOf("--from") + 1];
const from = args.includes("--from") && fromArg ? fromArg : addDays(to, -365);
const downloadFiles = !args.includes("--no-files");
const WINDOW_DAYS = 30;

const db = createAdminClient();
const userId = requireEnv("BLOOMIE_USER_ID");
const apiKey = requireEnv("GARMIN_PERSONAL_API_KEY");

console.log(`Backfilling ${from} to ${to}${downloadFiles ? " with .FIT files" : ""}`);
const warnings: string[] = [];
let activities = 0;
for (let start = from; start <= to; start = addDays(start, WINDOW_DAYS)) {
  const end = addDays(start, WINDOW_DAYS - 1) < to ? addDays(start, WINDOW_DAYS - 1) : to;
  const s = await runSync({ db, userId, apiKey, from: start, to: end, downloadFiles, log: (m) => console.log(`  ${m}`) });
  activities += s.activities;
  warnings.push(...s.warnings);
  console.log(`${start} to ${end}: ${s.activities} activities, ${s.newFiles} files, ${s.healthDays} health days`);
}
console.log(`Done: ${activities} activities.`);
if (warnings.length) console.log(`Warnings (${warnings.length}):\n- ${[...new Set(warnings)].join("\n- ")}`);
