// Fitness, fatigue and form per sport family and combined. The combined line
// weights each family's load (WEIGHTS in score.ts): strength counts fully
// for fatigue but only 30% for fitness. Because the averages are linear,
// the weighted per-family fitness lines add up to the combined one.

import { addDays } from "../metrics/dates.ts";
import { ATL_DAYS, CTL_DAYS, type DailyLoad } from "../metrics/load.ts";
import type { SportFamily } from "../shared/sports.ts";
import { WEIGHTS } from "./score.ts";

export const FAMILIES: SportFamily[] = ["run", "bike", "swim", "strength", "row", "other"];
export type DayLoad = { date: string; family: SportFamily; tss: number };
export type FamilyLoad = DailyLoad & { family: SportFamily };

const round1 = (x: number) => Math.round(x * 10) / 10;

/** One row per day. Fitness averages `fit`, fatigue averages `fat`; `tss` is what's shown as the day's load. */
export function weightedSeries(days: { date: string; tss: number; fit: number; fat: number }[], from: string, to: string): DailyLoad[] {
  const by = new Map(days.map((d) => [d.date, d]));
  const out: DailyLoad[] = [];
  let ctl = 0;
  let atl = 0;
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const d = by.get(date);
    const tsb = ctl - atl;
    ctl = ctl + ((d?.fit ?? 0) - ctl) / CTL_DAYS;
    atl = atl + ((d?.fat ?? 0) - atl) / ATL_DAYS;
    const weekAgo = out.length >= 7 ? out[out.length - 7].ctl : null;
    out.push({ date, tss: round1(d?.tss ?? 0), ctl: round1(ctl), atl: round1(atl), tsb: round1(tsb), ramp7: weekAgo === null ? null : round1(ctl - weekAgo) });
  }
  return out;
}

export function loadByFamily(acts: DayLoad[], from: string, to: string): { combined: DailyLoad[]; byFamily: FamilyLoad[] } {
  const sum = new Map<string, { date: string; tss: number; fit: number; fat: number }>();
  const fam = new Map<SportFamily, Map<string, number>>();
  for (const a of acts) {
    const w = WEIGHTS[a.family];
    const s = sum.get(a.date) ?? { date: a.date, tss: 0, fit: 0, fat: 0 };
    s.tss += a.tss;
    s.fit += a.tss * w.fitness;
    s.fat += a.tss * w.fatigue;
    sum.set(a.date, s);
    const m = fam.get(a.family) ?? new Map<string, number>();
    m.set(a.date, (m.get(a.date) ?? 0) + a.tss);
    fam.set(a.family, m);
  }
  const combined = weightedSeries([...sum.values()], from, to);
  const byFamily: FamilyLoad[] = [];
  for (const [f, m] of fam) {
    const rows = [...m].map(([date, tss]) => ({ date, tss, fit: tss, fat: tss }));
    byFamily.push(...weightedSeries(rows, from, to).map((r) => ({ ...r, family: f })));
  }
  return { combined, byFamily };
}
