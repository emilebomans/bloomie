// The thresholds valid on a date, for every sport. Running comes from
// `zones`; bike and swim from `sport_profiles`. As with zones, the latest
// row on or before the date applies, and the first row applies to older
// dates. A missing bike or swim LTHR falls back to the run LTHR minus a
// typical gap.

import { thresholdsOn, type ZoneHistoryRow } from "../metrics/load.ts";
import { defaultBikeLthr, defaultSwimLthr } from "../metrics/sport-thresholds.ts";
import type { SportThresholds } from "./score.ts";

export type SportProfileRow = {
  sport: "bike" | "swim";
  valid_from: string;
  lthr: number | string | null;
  ftp_w: number | string | null;
  css_s_per_100m: number | string | null;
};

function fieldOn(rows: SportProfileRow[], field: "lthr" | "ftp_w" | "css_s_per_100m", date: string): number | null {
  const has = rows.filter((r) => r[field] !== null && r[field] !== undefined && r[field] !== "").sort((a, b) => (a.valid_from < b.valid_from ? -1 : 1));
  if (!has.length) return null;
  const r = [...has].reverse().find((x) => x.valid_from <= date) ?? has[0];
  return Number(r[field]);
}

export function sportThresholdsOn(zones: ZoneHistoryRow[], profiles: SportProfileRow[], date: string): SportThresholds {
  const run = thresholdsOn(zones, date);
  const bike = profiles.filter((p) => p.sport === "bike");
  const swim = profiles.filter((p) => p.sport === "swim");
  const css = fieldOn(swim, "css_s_per_100m", date);
  return {
    run,
    bike: { lthr: fieldOn(bike, "lthr", date) ?? defaultBikeLthr(run.lthr), restingHr: run.restingHr, ftpW: fieldOn(bike, "ftp_w", date) },
    swim: { lthr: fieldOn(swim, "lthr", date) ?? defaultSwimLthr(run.lthr), restingHr: run.restingHr, cssMps: css ? 100 / css : null },
  };
}
