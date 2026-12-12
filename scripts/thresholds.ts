// Rolling threshold estimates from your runs (method: docs/threshold-estimation.md).
//   npm run thresholds                         weekly estimates for the last year
//   npm run thresholds -- --from 2024-01-01    from a date
//   npm run thresholds -- --every 1            daily instead of weekly
// Needs .FIT files: run `npm run backfill -- --from <date>` (without --no-files) first.
// Writes to threshold_estimates. Never changes your zones.

import { createAdminClient } from "../src/lib/supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "../src/lib/env.ts";
import { backfillProfiles, computeEstimates } from "../src/lib/thresholds.ts";
import { paceText } from "../src/engine/metrics/threshold.ts";
import { addDays, todayIso } from "../src/engine/metrics/dates.ts";

const args = process.argv.slice(2);
const argValue = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const to = todayIso(TIME_ZONE);
const from = argValue("--from") ?? addDays(to, -365);
const every = Number(argValue("--every") ?? 7);

const db = createAdminClient();
const userId = requireEnv("BLOOMIE_USER_ID");

console.log("Computing run profiles from stored .FIT files...");
const made = await backfillProfiles(db, userId, (m) => console.log(m));
console.log(`${made} new run profiles.\n`);

const dates: string[] = [];
for (let d = to; d >= from; d = addDays(d, -every)) dates.unshift(d);
const estimates = await computeEstimates(db, userId, dates);

const pad = (s: string | number | null, n: number) => String(s ?? "-").padEnd(n);
console.log(`${pad("date", 11)}${pad("quality", 8)}${pad("CS", 10)}${pad("LT2 pace", 10)}${pad("LTHR", 6)}${pad("LT1 pace", 10)}${pad("LT1 HR", 7)}${pad("HR@12", 6)}${pad("D'", 5)}VO2max LT2`);
for (const e of estimates) {
  console.log(
    `${pad(e.date, 11)}${pad(e.quality, 8)}${pad(paceText(e.csMps).replace("/km", ""), 10)}${pad(paceText(e.lt2Mps).replace("/km", ""), 10)}${pad(e.lthr, 6)}${pad(
      paceText(e.lt1Mps).replace("/km", ""),
      10,
    )}${pad(e.lt1Hr, 7)}${pad(e.hrAtRefSpeed, 6)}${pad(e.dPrimeM, 5)}${paceText(e.vo2maxLt2Mps).replace("/km", "")}`,
  );
}
const last = estimates[estimates.length - 1];
if (last) {
  console.log(`\nLatest (${last.date}):`);
  console.log(`  Threshold (LT2) pace ${paceText(last.lt2Mps)}, HR ${last.lthr ?? "-"}; easy ceiling (LT1) ${paceText(last.lt1Mps)}, HR ${last.lt1Hr ?? "-"}.`);
  console.log(`  Based on ${last.csPoints} best efforts and ${last.hrSegments} steady segments. Quality: ${last.quality}.`);
  for (const n of last.notes) console.log(`  - ${n}`);
}
