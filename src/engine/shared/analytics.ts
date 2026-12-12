// Aggregations behind the Performance, Peaks and Dashboard screens. Pure
// functions over rows already loaded from the database, so they are testable.
import { addDays, daysBetween } from "../metrics/dates.ts";
import { mondayOf } from "./format.ts";
import { sportFamily, type SportFamily } from "./sports.ts";
import { intensitySplit, type Split } from "./intensity.ts";

export type LoadRow = { date: string; tss: number; ctl: number; atl: number; tsb: number };

/** Change in fitness (CTL) over the last n days, for each n. */
export function rampRates(load: LoadRow[], today: string, spans = [7, 28, 90, 365]): { days: number; change: number | null; now: number | null }[] {
  const by = new Map(load.map((l) => [l.date, Number(l.ctl)]));
  const lastOnOrBefore = (d: string) => {
    for (let i = 0; i < 10; i++) {
      const v = by.get(addDays(d, -i));
      if (v !== undefined) return v;
    }
    return null;
  };
  const now = lastOnOrBefore(today);
  return spans.map((days) => {
    const then = lastOnOrBefore(addDays(today, -days));
    return { days, now, change: now !== null && then !== null ? now - then : null };
  });
}

export type ActRow = {
  id: number;
  local_date: string;
  sport: string;
  duration_s: number | null;
  distance_m: number | null;
  tss: number | null;
  avg_hr: number | null;
};
export type LapRow = { activity_id: number; duration_s: number | null; avg_hr: number | null };

export type Week = {
  start: string;
  hours: Record<SportFamily, number>;
  km: Record<SportFamily, number>;
  tss: number;
  split: Split; // seconds
};

const FAMS: SportFamily[] = ["run", "bike", "swim", "strength", "row", "other"];
const zero = (): Record<SportFamily, number> => ({ run: 0, bike: 0, swim: 0, strength: 0, row: 0, other: 0 });

/**
 * Weekly totals from `from` (any day) to `to`. Intensity comes from laps where
 * the .FIT file is loaded; otherwise the whole session is placed in the band of
 * its average HR, which is coarser but keeps old weeks comparable.
 */
export function weekly(acts: ActRow[], laps: LapRow[], from: string, to: string, bands: { lthr: number; lt1: number }): Week[] {
  const lapsBy = new Map<number, LapRow[]>();
  for (const l of laps) {
    const arr = lapsBy.get(l.activity_id) ?? [];
    arr.push(l);
    lapsBy.set(l.activity_id, arr);
  }
  const weeks: Week[] = [];
  for (let w = mondayOf(from); w <= to; w = addDays(w, 7)) weeks.push({ start: w, hours: zero(), km: zero(), tss: 0, split: { easy: 0, threshold: 0, hard: 0 } });
  const first = weeks[0]?.start;
  if (!first) return weeks;
  for (const a of acts) {
    if (a.local_date < first || a.local_date > to) continue;
    const wk = weeks[Math.floor(daysBetween(first, a.local_date) / 7)];
    if (!wk) continue;
    const fam = sportFamily(a.sport);
    const dur = Number(a.duration_s ?? 0);
    wk.hours[fam] += dur / 3600;
    wk.km[fam] += Number(a.distance_m ?? 0) / 1000;
    wk.tss += Number(a.tss ?? 0);
    const own = lapsBy.get(a.id);
    const s = own?.length ? intensitySplit(own, bands.lthr, bands.lt1) : intensitySplit([{ duration_s: dur, avg_hr: a.avg_hr }], bands.lthr, bands.lt1);
    wk.split.easy += s.easy;
    wk.split.threshold += s.threshold;
    wk.split.hard += s.hard;
  }
  return weeks;
}

export function familiesPresent(weeks: Week[], key: "hours" | "km"): SportFamily[] {
  return FAMS.filter((f) => weeks.some((w) => w[key][f] > 0));
}

// ---------- Peaks ----------

export type PeakCategory = { key: string; label: string; kind: "distance" | "duration"; value: number };

export const DISTANCE_PEAKS: PeakCategory[] = [
  { key: "fastestSplit_1000", label: "1 km", kind: "distance", value: 1000 },
  { key: "fastestSplit_1609", label: "1 mile", kind: "distance", value: 1609 },
  { key: "fastestSplit_5000", label: "5 km", kind: "distance", value: 5000 },
  { key: "fastestSplit_10000", label: "10 km", kind: "distance", value: 10000 },
  { key: "fastestSplit_21098", label: "Half marathon", kind: "distance", value: 21098 },
];
export const DURATION_PEAKS: PeakCategory[] = [
  { key: "300", label: "5 min", kind: "duration", value: 300 },
  { key: "600", label: "10 min", kind: "duration", value: 600 },
  { key: "1200", label: "20 min", kind: "duration", value: 1200 },
  { key: "1800", label: "30 min", kind: "duration", value: 1800 },
  { key: "3600", label: "60 min", kind: "duration", value: 3600 },
];

/** One effort: for distance categories `seconds` is the time; for duration categories `metres` is the distance. */
export type Effort = { activityId: number; date: string; name: string | null; seconds: number; metres: number };

export type Ranked = { effort: Effort; rank: 1 | 2 | 3 };

/** Top 3 efforts (one per activity) within the window ending today. Fastest first. */
export function top3(efforts: Effort[], today: string, windowDays: number | null): Ranked[] {
  const from = windowDays === null ? "0000-00-00" : addDays(today, -windowDays + 1);
  return efforts
    .filter((e) => e.date >= from && e.date <= today)
    .sort((a, b) => b.metres / b.seconds - a.metres / a.seconds)
    .slice(0, 3)
    .map((effort, i) => ({ effort, rank: (i + 1) as 1 | 2 | 3 }));
}

export const PEAK_WINDOWS: { key: string; label: string; days: number | null }[] = [
  { key: "90", label: "Last 90 days", days: 90 },
  { key: "365", label: "Last 12 months", days: 365 },
  { key: "all", label: "All time", days: null },
];

/** Medals an activity holds today, across categories and windows. */
export function medalsFor(activityId: number, byCategory: Map<string, Effort[]>, categories: PeakCategory[], today: string) {
  const out: { category: string; window: string; rank: 1 | 2 | 3 }[] = [];
  for (const c of categories) {
    const efforts = byCategory.get(c.key) ?? [];
    for (const w of PEAK_WINDOWS) {
      const r = top3(efforts, today, w.days).find((x) => x.effort.activityId === activityId);
      if (r) out.push({ category: c.label, window: w.label, rank: r.rank });
    }
  }
  // Keep the most impressive window per category: all time beats 12 months beats 90 days.
  const best = new Map<string, (typeof out)[number]>();
  for (const m of out) {
    const prev = best.get(m.category);
    const order = (w: string) => PEAK_WINDOWS.findIndex((p) => p.label === w);
    if (!prev || order(m.window) > order(prev.window)) best.set(m.category, m);
  }
  return [...best.values()];
}
