// Loads your Garmin history into Bloomie. Run from your own computer:
//   npm run backfill                                 last 365 days
//   npm run backfill -- --from 2024-01-01            from a date to today
//   npm run backfill -- --from 2024-01-01 --to 2024-06-30
//   npm run backfill -- --no-files                   summaries only, much faster
// Needs .env.local filled in (see .env.example). Safe to re-run: nothing is duplicated.
// A window that still fails after retries is skipped and listed at the end.

import { createAdminClient } from "../src/lib/supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "../src/lib/env.ts";
import { runSync } from "../src/lib/sync.ts";
import { addDays, todayIso } from "../src/engine/metrics/dates.ts";

const args = process.argv.slice(2);
const argValue = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const today = todayIso(TIME_ZONE);
const to = argValue("--to") ?? today;
const from = argValue("--from") ?? addDays(to, -365);
const downloadFiles = !args.includes("--no-files");
const WINDOW_DAYS = 30;

const db = createAdminClient();
const userId = requireEnv("BLOOMIE_USER_ID");
const apiKey = requireEnv("GARMIN_PERSONAL_API_KEY");

console.log(`Backfilling ${from} to ${to}${downloadFiles ? " with .FIT files" : ""}`);
const warnings: string[] = [];
const failed: { start: string; end: string; error: string }[] = [];
let activities = 0;
let firstActivityWindow: string | null = null;
let firstHealthWindow: string | null = null;

for (let start = from; start <= to; start = addDays(start, WINDOW_DAYS)) {
  const end = addDays(start, WINDOW_DAYS - 1) < to ? addDays(start, WINDOW_DAYS - 1) : to;
  try {
    const s = await runSync({ db, userId, apiKey, from: start, to: end, downloadFiles, log: (m) => console.log(`  ${m}`) });
    activities += s.activities;
    warnings.push(...s.warnings);
    if (s.activities > 0 && !firstActivityWindow) firstActivityWindow = start;
    if (s.healthDays > 0 && !firstHealthWindow) firstHealthWindow = start;
    console.log(`${start} to ${end}: ${s.activities} activities, ${s.newFiles} files, ${s.healthDays} health days`);
  } catch (e) {
    const error = e instanceof Error ? e.message.split("\n")[0].slice(0, 160) : String(e);
    failed.push({ start, end, error });
    console.log(`${start} to ${end}: FAILED, skipped (${error})`);
  }
}

console.log(`\nDone: ${activities} activities.`);
console.log(`First activities in the window starting ${firstActivityWindow ?? "(none found)"}.`);
console.log(`First health data in the window starting ${firstHealthWindow ?? "(none found)"}.`);
if (warnings.length) console.log(`\nWarnings (${warnings.length}):\n- ${[...new Set(warnings)].slice(0, 20).join("\n- ")}`);
if (failed.length) {
  console.log(`\n${failed.length} window(s) failed. Re-run each one with:`);
  for (const f of failed) console.log(`  npm run backfill -- --from ${f.start} --to ${f.end}${downloadFiles ? "" : " --no-files"}`);
  process.exitCode = 1;
}
