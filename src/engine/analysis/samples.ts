// Second-by-second samples from an activity file, as the analysis engines see
// them. Mirrors lib/garmin/fit.ts FitRecord without importing it (engines are pure).

export type Sample = {
  /** Unix time, seconds. */
  t: number;
  distanceM: number | null;
  speedMps: number | null;
  hr: number | null;
  altitudeM: number | null;
  powerW?: number | null;
};

/** Samples sorted by time, without duplicates or empty timestamps. */
export function clean(samples: Sample[]): Sample[] {
  const s = samples.filter((r) => r.t > 0).sort((a, b) => a.t - b.t);
  return s.filter((r, i) => i === 0 || r.t > s[i - 1].t);
}

/** Seconds each sample stands for, capped so pauses don't count. */
export function weights(s: Sample[], cap = 5): number[] {
  return s.map((r, i) => (i === 0 ? 1 : Math.min(cap, Math.max(0, r.t - s[i - 1].t))));
}

export function mean(xs: (number | null | undefined)[]): number | null {
  let sum = 0;
  let n = 0;
  for (const x of xs) {
    if (x === null || x === undefined || !Number.isFinite(x)) continue;
    sum += x;
    n++;
  }
  return n ? sum / n : null;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Speed from distance over a trailing window (steadier than instant speed). */
export function windowSpeed(s: Sample[], seconds = 10): (number | null)[] {
  let j = 0;
  return s.map((r, i) => {
    while (j < i && r.t - s[j].t > seconds) j++;
    const a = s[j];
    if (a === r || r.distanceM === null || a.distanceM === null) return r.speedMps;
    const dt = r.t - a.t;
    return dt > 0 ? (r.distanceM - a.distanceM) / dt : r.speedMps;
  });
}

/** Trailing rolling mean over `seconds`. */
export function rolling(s: Sample[], v: (number | null | undefined)[], seconds: number): (number | null)[] {
  let j = 0;
  let sum = 0;
  let n = 0;
  return s.map((r, i) => {
    const x = v[i];
    if (x !== null && x !== undefined && Number.isFinite(x)) {
      sum += x;
      n++;
    }
    while (j < i && r.t - s[j].t >= seconds) {
      const y = v[j];
      if (y !== null && y !== undefined && Number.isFinite(y)) {
        sum -= y;
        n--;
      }
      j++;
    }
    return n ? sum / n : null;
  });
}

/** Samples whose time falls in [from, to) seconds after the first sample. */
export function slice(s: Sample[], from: number, to: number): Sample[] {
  if (!s.length) return [];
  const t0 = s[0].t;
  return s.filter((r) => r.t - t0 >= from && r.t - t0 < to);
}

/** Distance over time for a run of samples, or the mean of instant speed. */
export function avgSpeed(s: Sample[]): number | null {
  if (s.length < 2) return mean(s.map((r) => r.speedMps));
  const a = s.find((r) => r.distanceM !== null);
  const b = [...s].reverse().find((r) => r.distanceM !== null);
  if (a && b && b.t > a.t && b.distanceM! > a.distanceM!) return (b.distanceM! - a.distanceM!) / (b.t - a.t);
  return mean(s.map((r) => r.speedMps));
}
