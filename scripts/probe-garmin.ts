// Checks which of Garmin's own physiology estimates and daily health data the
// personal API key can read. Sprint 17 added the health endpoints below the
// line: body composition, skin temperature, pulse ox, respiration, VO2max and
// fitness age, training readiness and status, endurance score. Bloomie only
// starts pulling one once this shows OK for it.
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
  // ---- Sprint 17: daily health beyond the daily summary and sleep ----
  ["Body composition (weight, body fat)", `/weight-service/weight/dateRange?startDate=${addDays(to, -90)}&endDate=${to}`],
  ["Skin temperature (overnight change)", `/wellness-service/wellness/daily/skinTemp/${to}`],
  ["Pulse ox, all day and in sleep", `/wellness-service/wellness/daily/spo2/${to}`],
  ["Respiration, all day", `/wellness-service/wellness/daily/respiration/${to}`],
  ["All-day heart rate", `/wellness-service/wellness/dailyHeartRate?date=${to}`],
  ["VO2max history", `/metrics-service/metrics/maxmet/daily/${addDays(to, -90)}/${to}`],
  ["Fitness age", `/fitnessage-service/fitnessage/${to}`],
  ["Training readiness", `/metrics-service/metrics/trainingreadiness/${to}`],
  ["Training status", `/metrics-service/metrics/trainingstatus/aggregated/${to}`],
  ["Endurance score", `/metrics-service/metrics/endurancescore?calendarDate=${to}`],
  ["Hill score", `/metrics-service/metrics/hillscore?calendarDate=${to}`],
  ["15-minute activity blocks (steps)", `/wellness-service/wellness/dailySummaryChart?date=${to}`],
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
