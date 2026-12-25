// Sprint 17: reads every stored .FIT file again for running, cycling and swim
// dynamics (lap by lap form, drift from the first third to the last, ground
// contact and pedal balance, temperature, pool lengths). Run from your Mac:
//   npm run dynamics                 every activity with a file
//   npm run dynamics -- --from 2025-08-01
// Garmin's averages for every activity are already filled in by migration
// 0016 and by each sync; this adds what only the file has. Safe to re-run.

import { createAdminClient } from "../src/lib/supabase/admin.ts";
import { requireEnv } from "../src/lib/env.ts";
import { extractFit, parseFit } from "../src/lib/garmin/fit.ts";
import { saveDynamics } from "../src/lib/data/dynamics.ts";

const args = process.argv.slice(2);
const from = args.includes("--from") ? args[args.indexOf("--from") + 1] : "2000-01-01";
const db = createAdminClient();
const userId = requireEnv("BLOOMIE_USER_ID");

const { data, error } = await db.from("activities").select("id, local_date, sport, raw, fit_path").eq("user_id", userId).not("fit_path", "is", null).gte("local_date", from).order("local_date");
if (error) throw new Error(error.message);
const acts = (data ?? []) as { id: number; local_date: string; sport: string; raw: unknown; fit_path: string }[];
console.log(`${acts.length} activities with a .FIT file since ${from}`);

let done = 0;
let drift = 0;
const failed: string[] = [];
for (const a of acts) {
  try {
    const { data: blob, error: e } = await db.storage.from("fit-files").download(a.fit_path);
    if (e || !blob) throw new Error(e?.message ?? "no file");
    const fit = extractFit(new Uint8Array(await blob.arrayBuffer()));
    if (!fit) throw new Error("no .FIT inside");
    const parsed = parseFit(fit);
    await saveDynamics(db, [{ id: a.id, raw: a.raw, fit: parsed.dyn }], userId);
    done++;
    if (parsed.dyn.records.some((r) => r.gctMs)) drift++;
    if (done % 20 === 0) console.log(`  ${done} of ${acts.length}`);
  } catch (e) {
    failed.push(`${a.local_date} ${a.sport} #${a.id}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
console.log(`\nDone: ${done} activities, ${drift} with running dynamics in the file.`);
if (failed.length) console.log(`Failed (${failed.length}):\n  ${failed.join("\n  ")}`);
