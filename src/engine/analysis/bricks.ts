// Bricks: a ride and a run within 15 minutes of each other (or the bike and run
// parts of a Garmin multisport file), and what running off the bike costs you.
//
// The cost compares each brick run's efficiency (speed ÷ heart rate) with fresh
// runs of 15 min or more in the 90 days around it, at a similar average HR
// (within 8 bpm). Off-the-bike cost = 1 − brick efficiency ÷ fresh efficiency:
// how much slower you run at the same heart rate. With no fresh run that
// close, the brick is listed without a cost.

export type Act = { id: number; date: string; sport: string; startTime: string; durationS: number; distanceM: number | null; avgHr: number | null; parentId?: number | null };
export type Brick = { bikeId: number; runId: number; date: string; gapMin: number; runMin: number; runPaceS: number | null; runHr: number | null; costPct: number | null; freshPaceS: number | null };

const BIKE = /bik|cycl|ride|spin/i;
const RUN = /run/i;
const end = (a: Act) => Date.parse(a.startTime) + a.durationS * 1000;
const eff = (a: Act) => (a.distanceM && a.avgHr && a.durationS ? a.distanceM / a.durationS / a.avgHr : null);

export function findBricks(acts: Act[], maxGapMin = 15): Brick[] {
  const sorted = [...acts].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const runs = sorted.filter((a) => RUN.test(a.sport) && !BIKE.test(a.sport));
  const out: Brick[] = [];
  for (const b of sorted.filter((a) => BIKE.test(a.sport))) {
    const r = runs.find((x) => {
      const gap = (Date.parse(x.startTime) - end(b)) / 60000;
      return (x.parentId && x.parentId === b.parentId) || (gap >= -1 && gap <= maxGapMin);
    });
    if (!r || out.some((o) => o.runId === r.id)) continue;
    const gapMin = Math.max(0, Math.round((Date.parse(r.startTime) - end(b)) / 60000));
    // Fresh runs: 15 min+, not themselves brick runs, within 90 days and 8 bpm.
    const fresh = runs.filter((x) => x.id !== r.id && x.durationS >= 900 && Math.abs(Date.parse(x.startTime) - Date.parse(r.startTime)) <= 90 * 86400000 && x.avgHr !== null && r.avgHr !== null && Math.abs(x.avgHr - r.avgHr) <= 8 && !sorted.some((y) => BIKE.test(y.sport) && (Date.parse(x.startTime) - end(y)) / 60000 >= -1 && (Date.parse(x.startTime) - end(y)) / 60000 <= maxGapMin));
    const fe = fresh.map(eff).filter((v): v is number => v !== null);
    const be = eff(r);
    const freshEff = fe.length ? fe.reduce((a, v) => a + v, 0) / fe.length : null;
    const freshSpeed = fresh.length ? fresh.reduce((a, x) => a + (x.distanceM ?? 0) / x.durationS, 0) / fresh.length : null;
    out.push({
      bikeId: b.id,
      runId: r.id,
      date: r.date,
      gapMin,
      runMin: Math.round(r.durationS / 60),
      runPaceS: r.distanceM ? (r.durationS / r.distanceM) * 1000 : null,
      runHr: r.avgHr,
      costPct: be !== null && freshEff ? (1 - be / freshEff) * 100 : null,
      freshPaceS: freshSpeed ? 1000 / freshSpeed : null,
    });
  }
  return out;
}

/** Average off-the-bike cost (fraction) from bricks that have one; null under 2. */
export function offBikeCost(bricks: Brick[]): number | null {
  const c = bricks.map((b) => b.costPct).filter((v): v is number => v !== null);
  if (c.length < 2) return null;
  return Math.max(0, c.reduce((a, v) => a + v, 0) / c.length / 100);
}
