// Turns FIT records into chart-ready series: minutes, speed, HR and altitude,
// averaged into at most `points` buckets. Speed is from distance over a rolling
// 15 s window, which is steadier than the watch's instant speed.
import type { FitRecord } from "./garmin/fit.ts";

export type Stream = {
  minutes: number[];
  speed: (number | null)[];
  hr: (number | null)[];
  altitude: (number | null)[];
  hrMin: number | null;
  hrMax: number | null;
  speedMax: number | null;
};

export function toStream(records: FitRecord[], points = 400): Stream | null {
  const rs = records.filter((r) => r.t > 0).sort((a, b) => a.t - b.t);
  if (rs.length < 10) return null;
  const t0 = rs[0].t;
  const speed: (number | null)[] = rs.map((r, i) => {
    let j = i;
    while (j > 0 && r.t - rs[j - 1].t <= 15) j--;
    const a = rs[j];
    if (a === r || r.distanceM === null || a.distanceM === null) return r.speedMps;
    const dt = r.t - a.t;
    return dt > 0 ? (r.distanceM - a.distanceM) / dt : r.speedMps;
  });
  const hrs = rs.map((r) => r.hr).filter((h): h is number => h !== null && h > 30);
  const fastest = speed.filter((v): v is number => v !== null && v < 12);
  const bucket = Math.max(1, Math.ceil(rs.length / points));
  const out: Stream = {
    minutes: [],
    speed: [],
    hr: [],
    altitude: [],
    hrMin: hrs.length ? Math.min(...hrs) : null,
    hrMax: hrs.length ? Math.max(...hrs) : null,
    speedMax: fastest.length ? Math.max(...fastest) : null,
  };
  for (let i = 0; i < rs.length; i += bucket) {
    const slice = rs.slice(i, i + bucket);
    out.minutes.push((slice[0].t - t0) / 60);
    out.speed.push(mean(speed.slice(i, i + bucket)));
    out.hr.push(mean(slice.map((r) => r.hr)));
    out.altitude.push(mean(slice.map((r) => r.altitudeM)));
  }
  return out;
}

function mean(xs: (number | null)[]): number | null {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
