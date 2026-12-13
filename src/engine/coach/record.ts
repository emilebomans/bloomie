// The coach's track record: forecasts saved when made and scored when their
// date passes, and how accepted proposals turned out.

export type Forecast = { kind: string; madeOn: string; targetDate: string; predicted: number; low: number; high: number; actual: number | null };

export type Scored = Forecast & { error: number; hit: boolean };

export function score(f: Forecast, actual: number): Scored {
  return { ...f, actual, error: actual - f.predicted, hit: actual >= f.low && actual <= f.high };
}

/** Share of scored forecasts whose actual fell inside the band (80% bands should land near 0.8). */
export function hitRate(xs: Scored[]): { n: number; rate: number | null; meanAbsError: number | null } {
  if (!xs.length) return { n: 0, rate: null, meanAbsError: null };
  return { n: xs.length, rate: xs.filter((x) => x.hit).length / xs.length, meanAbsError: xs.reduce((a, x) => a + Math.abs(x.error), 0) / xs.length };
}

export type ProposalOutcome = { at: string; summary: string; sessions: { date: string; done: boolean }[] };

/** "Kept to" when every touched session that is now in the past was done. */
export function outcomeLabel(o: ProposalOutcome, today: string): "kept to" | "not kept" | "pending" {
  const past = o.sessions.filter((s) => s.date < today);
  if (!past.length) return "pending";
  return past.every((s) => s.done) ? "kept to" : "not kept";
}
