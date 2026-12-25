// A sore spot changes the next days; the morning rules then look at today
// again. Used by the check-in and by a session's debrief.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { partLabel, soreSpot, type BodySpot } from "../../engine/plan/adapt.ts";
import { applyMorningRules, editsToOps, loadSessions, planZones, toPlanDays } from "./plan.ts";
import { applyPlanChange } from "./plan-changes.ts";
import { latestZones } from "./zones.ts";

/** Returns how many sessions were eased. */
export async function easeForSpots(db: SupabaseClient, spots: BodySpot[], today: string, from: string): Promise<number> {
  let changed = 0;
  const rows = await loadSessions(db, today, addDays(today, 2));
  const z = planZones(await latestZones(db));
  const edits = soreSpot(spots, today, toPlanDays(rows), z);
  if (edits.length) {
    const worst = spots.filter((s) => s.severity >= 3).sort((a, b) => b.severity - a.severity)[0];
    const r = await applyPlanChange(db, editsToOps(edits, rows, z, today), { source: "you", summary: `${from}: sore ${partLabel(worst)} (${worst.severity}/5), ${edits.length} session${edits.length === 1 ? "" : "s"} eased`, reason: edits[0].reason });
    changed += r.versionId ? edits.length : 0;
  }
  try {
    changed += (await applyMorningRules(db, today, undefined, { force: true })).changed;
  } catch {
    // What you told is saved; the rules run again on the next visit.
  }
  return changed;
}
