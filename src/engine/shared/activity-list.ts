// The Activities list (Sprint 16): filter, totals, pages and PR badges.
import { addDays } from "../metrics/dates.ts";
import { sportFamily, type SportFamily } from "./sports.ts";
import { PEAK_WINDOWS, top3, type Effort, type PeakCategory } from "./analytics.ts";

export type ListActivity = {
  id: number;
  local_date: string;
  start_time: string | null;
  name: string | null;
  sport: string;
  duration_s: number | null;
  distance_m: number | null;
  tss: number | null;
  avg_hr: number | null;
  elevation_gain_m: number | null;
  source: string | null;
};

export const LIST_RANGES = [
  { key: "30", label: "30 days", days: 30 },
  { key: "90", label: "90 days", days: 90 },
  { key: "365", label: "12 months", days: 365 },
  { key: "all", label: "All", days: null },
] as const;
export const PAGE_SIZE = 50;

export type ListFilter = { q: string; family: SportFamily | null; range: string; today: string };

export function rangeStart(range: string, today: string): string | null {
  const r = LIST_RANGES.find((x) => x.key === range) ?? LIST_RANGES[1];
  return r.days === null ? null : addDays(today, -r.days + 1);
}

/** Newest first; name search is case- and accent-insensitive and matches the sport too. */
export function filterActivities(rows: ListActivity[], f: ListFilter): ListActivity[] {
  const from = rangeStart(f.range, f.today);
  const words = fold(f.q).split(/\s+/).filter(Boolean);
  return rows
    .filter((a) => (from === null || a.local_date >= from) && a.local_date <= f.today)
    .filter((a) => f.family === null || sportFamily(a.sport) === f.family)
    .filter((a) => {
      if (!words.length) return true;
      const hay = fold(`${a.name ?? ""} ${a.sport.replace(/_/g, " ")}`);
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => b.local_date.localeCompare(a.local_date) || (b.start_time ?? "").localeCompare(a.start_time ?? "") || b.id - a.id);
}

export type Totals = { count: number; seconds: number; metres: number; tss: number; climb: number };
export function totals(rows: ListActivity[]): Totals {
  return rows.reduce<Totals>(
    (t, a) => ({
      count: t.count + 1,
      seconds: t.seconds + Number(a.duration_s ?? 0),
      metres: t.metres + Number(a.distance_m ?? 0),
      tss: t.tss + Number(a.tss ?? 0),
      climb: t.climb + Number(a.elevation_gain_m ?? 0),
    }),
    { count: 0, seconds: 0, metres: 0, tss: 0, climb: 0 },
  );
}

export function pageOf<T>(rows: T[], page: number): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const p = Math.min(pages, Math.max(1, Math.floor(page) || 1));
  return { rows: rows.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE), page: p, pages };
}

export type Badge = { category: string; rank: 1 | 2 | 3; window: string };

/** Each activity's best medal per category (all time beats 12 months beats 90 days), computed once for the whole list. */
export function badgesByActivity(efforts: Map<string, Effort[]>, categories: PeakCategory[], today: string): Map<number, Badge[]> {
  const best = new Map<number, Map<string, Badge>>();
  categories.forEach((c) => {
    PEAK_WINDOWS.forEach((w, wi) => {
      for (const r of top3(efforts.get(c.key) ?? [], today, w.days)) {
        const per = best.get(r.effort.activityId) ?? new Map<string, Badge>();
        const prev = per.get(c.label);
        const prevIdx = prev ? PEAK_WINDOWS.findIndex((x) => x.label === prev.window) : -1;
        if (wi > prevIdx) per.set(c.label, { category: c.label, rank: r.rank, window: w.label });
        best.set(r.effort.activityId, per);
      }
    });
  });
  return new Map([...best].map(([id, m]) => [id, [...m.values()].sort((a, b) => a.rank - b.rank)]));
}

function fold(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
