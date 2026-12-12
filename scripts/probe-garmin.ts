// Checks which of Garmin's own physiology estimates the personal API key can read.
//   npm run probe
// Prints the HTTP status and a short sample per endpoint. Read-only.

import { getAccessToken, GARMIN_BASE_URL } from "../src/lib/garmin/client.ts";
import { requireEnv, TIME_ZONE } from "../src/lib/env.ts";
import { addDays, todayIso } from "../src/engine/metrics/dates.ts";

const token = await getAccessToken(requireEnv("GARMIN_PERSONAL_API_KEY"));
const to = todayIso(TIME_ZONE);
const from = addDays(to, -730);
const range = `${from}/${to}`;
const lt = "aggregation=daily&aggregationStrategy=LATEST&sport=RUNNING";

const probes: [string, string][] = [
  ["Garmin HR zones (incl. LTHR, max HR, resting HR)", "/biometric-service/heartRateZones/v2"],
  ["Lactate threshold HR, history", `/biometric-service/stats/lactateThresholdHeartRate/range/${range}?${lt}`],
  ["Lactate threshold pace, history", `/biometric-service/stats/lactateThresholdSpeed/range/${range}?${lt}`],
  ["Lactate threshold, latest", "/biometric-service/biometric/latestLactateThreshold"],
  ["Cycling FTP, history", `/biometric-service/stats/functionalThresholdPower/range/${range}?aggregation=daily&aggregationStrategy=LATEST&sport=CYCLING`],
  ["User settings (max HR, weight)", "/userprofile-service/userprofile/user-settings"],
];

for (const [label, path] of probes) {
  try {
    const res = await fetch(`${GARMIN_BASE_URL}${path}`, {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.text()).replace(/\s+/g, " ");
    console.log(`\n${res.ok ? "OK " : "NO "} ${res.status}  ${label}\n    ${path.split("?")[0]}`);
    if (res.ok) console.log(`    ${body.slice(0, 600)}`);
  } catch (e) {
    console.log(`\nERR      ${label}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
