// Export your training history as the replay-test fixture.
//   npm run fixture
// Writes test/fixtures/history.json (git-ignored: it stays on this computer).
// The replay tests (src/engine/replay.test.ts) recompute load, fitness and
// threshold estimates from it and check them against the stored values.

import { mkdirSync, writeFileSync } from "node:fs";
import { createAdminClient } from "../src/lib/supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "../src/lib/env.ts";
import { todayIso } from "../src/engine/metrics/dates.ts";
import { pageAll } from "../src/lib/thresholds.ts";

const db = createAdminClient();
const userId = requireEnv("BLOOMIE_USER_ID");
const own = (q: any) => q.eq("user_id", userId); // eslint-disable-line @typescript-eslint/no-explicit-any

const activities = await pageAll(db, "activities", "id, local_date, sport, duration_s, distance_m, avg_hr, gap_speed_mps, tss, tss_method, load_override, np:raw->>normPower, moving:raw->>movingDuration, vo2:raw->>vO2MaxValue", (q) => own(q).order("id"));
const ids = (activities as { id: number }[]).map((a) => a.id);
const laps: unknown[] = [];
for (let i = 0; i < ids.length; i += 200) {
  const part = ids.slice(i, i + 200);
  laps.push(...(await pageAll(db, "laps", "activity_id, lap_index, duration_s, distance_m, avg_hr", (q) => q.in("activity_id", part).order("activity_id").order("lap_index"))));
}
const fixture = {
  exportedOn: todayIso(TIME_ZONE),
  activities,
  laps,
  sportProfiles: await pageAll(db, "sport_profiles", "sport, valid_from, lthr, ftp_w, css_s_per_100m", (q) => own(q).order("valid_from")),
  rpe: await pageAll(db, "workout_logs", "activity_id, rpe", (q) => own(q).not("rpe", "is", null)),
  zones: await pageAll(db, "zones", "valid_from, lthr, resting_hr, threshold_pace_s_per_km", (q) => own(q).order("valid_from")),
  dailyLoad: await pageAll(db, "daily_load", "date, tss, ctl, atl, tsb, ramp7", (q) => own(q).order("date")),
  profiles: await pageAll(db, "activity_profiles", "activity_id, local_date, sport, best, segments", (q) => own(q).order("activity_id")),
  estimates: await pageAll(db, "threshold_estimates", "date, quality, cs_mps, lt2_mps, lt1_mps, lthr, lt1_hr, hr_at_12kmh", (q) => own(q).order("date")),
};
mkdirSync("test/fixtures", { recursive: true });
writeFileSync("test/fixtures/history.json", JSON.stringify(fixture));
console.log(
  `test/fixtures/history.json: ${fixture.activities.length} activities, ${fixture.laps.length} laps, ${fixture.dailyLoad.length} load days, ${fixture.profiles.length} run profiles, ${fixture.estimates.length} threshold estimates.`,
);
